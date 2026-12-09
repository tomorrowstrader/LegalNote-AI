import { describe, expect, it, vi } from "vitest";
import { moveMeetingSession } from "./moveMeetingSession";

const USER = "colleague-1";
const OWNER = "owner-1";
const AREAS = ["clinical_negligence", "family"] as const;

function setup(options: {
  sourceHold?: boolean;
  targetHold?: boolean;
  targetArchived?: boolean;
  targetPracticeArea?: string | null;
  targetKind?: string;
  sessionStatus?: string;
  sessionless?: number;
  sessions?: number;
  consent?: "given" | "withdrawn" | "none";
  recordConsentFails?: boolean;
  noTarget?: boolean;
  moveRace?: boolean;
} = {}) {
  const cases = new Map<string, any>([
    ["src", { id: "src", title: "Wrong matter", createdBy: OWNER, status: "completed", matterKind: "client", practiceArea: "family", litigationHold: !!options.sourceHold, litigationHoldReason: options.sourceHold ? "Claim expected" : null, archived: false }],
  ]);
  if (!options.noTarget) {
    cases.set("dst", { id: "dst", title: "Right matter", createdBy: OWNER, status: "completed", matterKind: options.targetKind ?? "client", practiceArea: options.targetPracticeArea === undefined ? "clinical_negligence" : options.targetPracticeArea, litigationHold: !!options.targetHold, archived: !!options.targetArchived });
  }
  const session = { id: "sess-1", caseId: "src", recordingType: "full_meeting", status: options.sessionStatus ?? "completed", startedAt: new Date("2026-12-01T10:00:00Z") };
  const sessions = [session, ...Array.from({ length: (options.sessions ?? 2) - 1 }, (_, i) => ({ id: `other-${i}`, caseId: "src" }))];
  const consentLogs = options.consent === "none" ? [] : [{
    id: "consent-1",
    caseId: "src",
    audioRecordingId: "aud-1",
    solicitorId: OWNER,
    consentGiven: true,
    consentWithdrawn: options.consent === "withdrawn",
    consentTimestamp: new Date("2026-12-01T10:00:30Z"),
    disclaimerScriptVersion: "v3",
    disclaimerWordingText: "wording",
    consentModality: "verbal_recorded",
    lawfulBasis: "consent",
    recordingPurpose: "attendance note",
    ipAddress: null,
    sealingStatus: "sealed",
  }];
  const audit: any[] = [];

  const storage = {
    getCase: vi.fn(async (id: string) => cases.get(id)),
    updateCase: vi.fn(async (id: string, updates: any) => {
      cases.set(id, { ...cases.get(id), ...updates });
      return cases.get(id);
    }),
    getMeetingSession: vi.fn(async (id: string) => (id === "sess-1" ? session : undefined)),
    getMeetingSessionsByCase: vi.fn(async () => sessions),
    getDocumentsByCase: vi.fn(async (_c: string, uid: string) => (uid === OWNER ? [
      { id: "doc-1", meetingSessionId: "sess-1", status: "approved" },
      { id: "doc-2", meetingSessionId: "sess-1", status: "draft" },
      { id: "doc-3", meetingSessionId: "other-0", status: "approved" },
    ] : [])),
    getConsentLogsByCase: vi.fn(async (_c: string, uid: string) => (uid === OWNER ? consentLogs : [])),
    getAudioRecordingsByCaseId: vi.fn(async () => [{ id: "aud-1", meetingSessionId: "sess-1" }, { id: "aud-2", meetingSessionId: "other-0" }]),
    countSessionlessRecords: vi.fn(async () => options.sessionless ?? 0),
    moveMeetingSessionRecords: vi.fn(async () => (options.moveRace ? undefined : {
      audioRecordingIds: ["aud-1"],
      transcriptIds: ["tr-1"],
      documentIds: ["doc-1", "doc-2"],
      counts: { recordings: 1, transcripts: 1, documents: 2 },
    })),
    createAuditLog: vi.fn(async (entry: any) => {
      audit.push(entry);
      return entry;
    }),
  };
  const recordConsent = vi.fn(async () => {
    if (options.recordConsentFails) throw new Error("seal failed");
    return {};
  });
  const deps = {
    storage: storage as any,
    recordConsent,
    syncObjectHolds: vi.fn(async () => undefined),
    clearGraceWindow: vi.fn(async () => undefined),
    now: () => new Date("2026-12-08T12:00:00Z"),
  };
  const run = (input: Partial<Parameters<typeof moveMeetingSession>[1]> = {}) =>
    moveMeetingSession(deps, { sessionId: "sess-1", targetCaseId: "dst", reason: "Filed on the wrong matter", userId: USER, practiceAreas: AREAS, ...input });
  return { run, storage, deps, audit, recordConsent, cases };
}

describe("moveMeetingSession", () => {
  it("moves the session, records it on both audit trails and carries sealed consent", async () => {
    const t = setup();
    const result = await t.run();
    expect(result).toMatchObject({ ok: true, fromCaseId: "src", toCaseId: "dst", consentCarried: 1, consentError: null });
    expect(t.storage.moveMeetingSessionRecords).toHaveBeenCalledWith("sess-1", "src", "dst");
    const moves = t.audit.filter((a) => a.eventType === "meeting_session_moved");
    expect(moves.map((a) => [a.caseId, a.metadata.direction])).toEqual([["dst", "in"], ["src", "out"]]);
    expect(moves[0].metadata).toMatchObject({ reason: "Filed on the wrong matter", movedBy: USER, adoptedDocumentIds: ["doc-1"], sealedConsentLogIds: ["consent-1"] });
    expect(t.recordConsent).toHaveBeenCalledWith(expect.objectContaining({
      caseId: "dst",
      audioRecordingId: "aud-1",
      solicitorId: OWNER,
      consentTimestamp: new Date("2026-12-01T10:00:30Z"),
      disclaimerWordingText: "wording",
      source: "meeting_session_move",
      matterAccessCheckedForUserId: USER,
      auditMetadataExtras: expect.objectContaining({ carriedFromConsentLogId: "consent-1", movedFromCaseId: "src" }),
    }));
  });

  it("refuses without a reason, and moves nothing", async () => {
    const t = setup();
    const result = await t.run({ reason: " " });
    expect(result).toMatchObject({ ok: false, status: 400 });
    expect(t.storage.moveMeetingSessionRecords).not.toHaveBeenCalled();
  });

  it("refuses a matter the user cannot open, the same matter and an archived one", async () => {
    expect(await setup({ noTarget: true }).run()).toMatchObject({ ok: false, status: 404 });
    expect(await setup().run({ targetCaseId: "src" })).toMatchObject({ ok: false, status: 400 });
    expect(await setup({ targetArchived: true }).run()).toMatchObject({ ok: false, status: 400 });
  });

  it("refuses while processing, with withdrawn consent, or when older sessionless records could belong to it", async () => {
    expect(await setup({ sessionStatus: "processing" }).run()).toMatchObject({ ok: false, status: 409 });
    expect(await setup({ consent: "withdrawn" }).run()).toMatchObject({ ok: false, status: 409 });
    expect(await setup({ sessionless: 2, sessions: 1 }).run()).toMatchObject({ ok: false, status: 409 });
    expect(await setup({ sessionless: 2, sessions: 3 }).run()).toMatchObject({ ok: true });
  });

  it("needs a practice area for a client matter without one, and sets it", async () => {
    const t = setup({ targetPracticeArea: null });
    expect(await t.run()).toMatchObject({ ok: false, status: 400 });
    const result = await t.run({ practiceArea: "family" });
    expect(result.ok).toBe(true);
    expect(t.cases.get("dst").practiceArea).toBe("family");
  });

  it("carries a litigation hold before the audio moves", async () => {
    const t = setup({ sourceHold: true });
    const result = await t.run();
    expect(result).toMatchObject({ ok: true, holdCarried: true });
    expect(t.cases.get("dst").litigationHold).toBe(true);
    const holdOrder = t.storage.updateCase.mock.invocationCallOrder[0];
    const moveOrder = t.storage.moveMeetingSessionRecords.mock.invocationCallOrder[0];
    expect(holdOrder).toBeLessThan(moveOrder);
    expect(t.deps.syncObjectHolds).toHaveBeenCalledWith("dst", USER, undefined);
  });

  it("says so when consent could not be carried, and when nothing moved", async () => {
    expect(await setup({ recordConsentFails: true }).run()).toMatchObject({ ok: true, consentCarried: 0, consentError: expect.stringContaining("Record consent") });
    expect(await setup({ moveRace: true }).run()).toMatchObject({ ok: false, status: 409 });
  });

  it("does not carry consent when there is none on the recording", async () => {
    const t = setup({ consent: "none" });
    expect(await t.run()).toMatchObject({ ok: true, consentCarried: 0, consentError: null });
    expect(t.recordConsent).not.toHaveBeenCalled();
  });
});
