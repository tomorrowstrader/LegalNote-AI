import { describe, it, expect, vi, beforeEach } from "vitest";

const { testStorageRef } = vi.hoisted(() => ({
  testStorageRef: { current: null as import("../storage").MemStorage | null },
}));

vi.mock("../db", () => ({
  db: {},
  pool: {},
}));

vi.mock("../storage", async (importOriginal) => {
  const original = await importOriginal<typeof import("../storage")>();
  return {
    ...original,
    get storage() {
      if (!testStorageRef.current) {
        testStorageRef.current = new original.MemStorage();
      }
      return testStorageRef.current;
    },
  };
});

import { MemStorage } from "../storage";
import { storage } from "../storage";
import { ensureDraftTimeEntryForSession } from "./timeEntryDraftService";

const USER_ID = "test-user-1";

async function seedCase(matterKind?: "client" | "internal") {
  return storage.createCase(
    {
      title: "Test Matter",
      clientName: "Test Client",
      sourceType: "audio",
      ...(matterKind ? { matterKind } : {}),
    } as any,
    USER_ID,
  );
}

async function seedSession(caseId: string, durationSeconds = 60) {
  return storage.createMeetingSession({
    caseId,
    createdBy: USER_ID,
    durationSeconds,
  } as any);
}

describe("ensureDraftTimeEntryForSession", () => {
  beforeEach(() => {
    testStorageRef.current = new MemStorage();
  });

  it("does not create a draft time entry for an internal (non-client) meeting", async () => {
    const caseRecord = await seedCase("internal");
    const session = await seedSession(caseRecord.id);
    const createTimeEntrySpy = vi.spyOn(storage, "createTimeEntry");

    const result = await ensureDraftTimeEntryForSession({
      caseId: caseRecord.id,
      userId: USER_ID,
      sessionId: session.id,
      durationSeconds: 60,
    });

    expect(result).toBeNull();
    expect(createTimeEntrySpy).not.toHaveBeenCalled();
  });

  it("uses the recording's length when the session has no duration", async () => {
    const caseRecord = await seedCase("client");
    const session = await seedSession(caseRecord.id);
    vi.spyOn(storage, "getMeetingSession").mockResolvedValue({ ...session, durationSeconds: null } as any);
    vi.spyOn(storage, "getAudioRecordingBySession").mockResolvedValue({ duration: 13800 } as any);
    vi.spyOn(storage, "createAuditLog").mockResolvedValue({} as any);
    const createTimeEntrySpy = vi.spyOn(storage, "createTimeEntry").mockImplementation(async (e: any) => e);

    await ensureDraftTimeEntryForSession({ caseId: caseRecord.id, userId: USER_ID, sessionId: session.id });

    expect(createTimeEntrySpy.mock.calls[0][0]).toMatchObject({ durationMinutes: 230 });
  });

  it("creates no draft rather than inventing a duration", async () => {
    const caseRecord = await seedCase("client");
    const session = await seedSession(caseRecord.id);
    vi.spyOn(storage, "getMeetingSession").mockResolvedValue({ ...session, durationSeconds: null } as any);
    vi.spyOn(storage, "getAudioRecordingBySession").mockResolvedValue(undefined);
    const createTimeEntrySpy = vi.spyOn(storage, "createTimeEntry");

    const result = await ensureDraftTimeEntryForSession({ caseId: caseRecord.id, userId: USER_ID, sessionId: session.id });

    expect(result).toBeNull();
    expect(createTimeEntrySpy).not.toHaveBeenCalled();
  });

  it("records confirmed time for a client matter", async () => {
    const caseRecord = await seedCase("client");
    const session = await seedSession(caseRecord.id);

    const fakeEntry = {
      id: "entry-1",
      caseId: caseRecord.id,
      userId: USER_ID,
      meetingSessionId: session.id,
      durationMinutes: 1,
      description: "Meeting time (auto-drafted from session)",
      hourlyRate: "0.00",
      status: "draft",
    };
    vi.spyOn(storage, "createTimeEntry").mockResolvedValue(fakeEntry as any);
    vi.spyOn(storage, "createAuditLog").mockResolvedValue({} as any);

    const result = await ensureDraftTimeEntryForSession({
      caseId: caseRecord.id,
      userId: USER_ID,
      sessionId: session.id,
      durationSeconds: 60,
    });

    expect(result).toEqual(fakeEntry);
    expect(storage.createTimeEntry).toHaveBeenCalledWith(
      expect.objectContaining({ caseId: caseRecord.id, durationMinutes: 1, status: "confirmed" }),
    );
  });

  it("grows the entry when LegalNote is sent back in and the meeting gets longer", async () => {
    const caseRecord = await seedCase("client");
    const session = await seedSession(caseRecord.id, 600);
    const entry = {
      id: "entry-1",
      caseId: caseRecord.id,
      userId: USER_ID,
      meetingSessionId: session.id,
      durationMinutes: 4,
      description: "Meeting time (recorded by LegalNote)",
      hourlyRate: "0.00",
      status: "confirmed",
      clioTimeEntryId: null,
    };
    vi.spyOn(storage, "getTimeEntriesByCase").mockResolvedValue([entry] as any);
    const update = vi.spyOn(storage, "updateTimeEntry").mockResolvedValue({ ...entry, durationMinutes: 10 } as any);
    vi.spyOn(storage, "createAuditLog").mockResolvedValue({} as any);
    const create = vi.spyOn(storage, "createTimeEntry");

    const result = await ensureDraftTimeEntryForSession({
      caseId: caseRecord.id,
      userId: USER_ID,
      sessionId: session.id,
      durationSeconds: 600,
    });

    expect(create).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledWith("entry-1", { durationMinutes: 10 });
    expect(result?.durationMinutes).toBe(10);
  });

  it("leaves time the fee earner has changed", async () => {
    const caseRecord = await seedCase("client");
    const session = await seedSession(caseRecord.id, 600);
    const entry = {
      id: "entry-1",
      caseId: caseRecord.id,
      userId: USER_ID,
      meetingSessionId: session.id,
      durationMinutes: 4,
      description: "Advice on next steps",
      hourlyRate: "0.00",
      status: "confirmed",
      clioTimeEntryId: null,
    };
    vi.spyOn(storage, "getTimeEntriesByCase").mockResolvedValue([entry] as any);
    const update = vi.spyOn(storage, "updateTimeEntry");

    const result = await ensureDraftTimeEntryForSession({
      caseId: caseRecord.id,
      userId: USER_ID,
      sessionId: session.id,
      durationSeconds: 600,
    });

    expect(update).not.toHaveBeenCalled();
    expect(result).toEqual(entry);
  });

  it("defaults to treating a case as a client matter when matterKind predates the column", async () => {
    const caseRecord = await seedCase(undefined);
    const session = await seedSession(caseRecord.id);

    vi.spyOn(storage, "createTimeEntry").mockResolvedValue({ id: "entry-2" } as any);
    vi.spyOn(storage, "createAuditLog").mockResolvedValue({} as any);

    const result = await ensureDraftTimeEntryForSession({
      caseId: caseRecord.id,
      userId: USER_ID,
      sessionId: session.id,
      durationSeconds: 60,
    });

    expect(result).not.toBeNull();
  });

  it("returns null when the session does not belong to the case", async () => {
    const caseRecord = await seedCase("client");
    const otherCase = await seedCase("client");
    const session = await seedSession(otherCase.id);

    const result = await ensureDraftTimeEntryForSession({
      caseId: caseRecord.id,
      userId: USER_ID,
      sessionId: session.id,
      durationSeconds: 60,
    });

    expect(result).toBeNull();
  });
});
