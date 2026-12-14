import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MeetingImport } from "@shared/schema";

const { storageMock, files, joinMock, trimMock } = vi.hoisted(() => ({
  storageMock: {
    createAuditLog: vi.fn(),
    updateMeetingImport: vi.fn(),
    getMeetingImport: vi.fn(),
    getMeetingImportContinuations: vi.fn(),
    getScheduledMeeting: vi.fn(),
    getCase: vi.fn(),
  },
  files: new Map<string, Buffer>(),
  joinMock: vi.fn(),
  trimMock: vi.fn(),
}));

vi.mock("../storage", () => ({ storage: storageMock }));
vi.mock("../objectStorage", () => ({
  ObjectStorageService: class {
    async getFile(path: string) {
      const f = files.get(path);
      if (!f) throw new Error(`missing ${path}`);
      return f;
    }
    async uploadFile(path: string, buffer: Buffer) {
      files.set(path, buffer);
    }
  },
}));
vi.mock("./audioCutting", () => ({ joinMp3s: joinMock, trimMp3Start: trimMock }));
vi.mock("./litigationHoldObjectLockService", () => ({ applyObjectLegalHoldForNewRecording: vi.fn() }));
vi.mock("./consentSegmentService", () => ({ preserveConsentSegmentFromFullAudio: vi.fn() }));

import { matterFromMeetingCard, prepareMeetingAudio, rawPartLengthSeconds, rejoinGate } from "./recallProcessing";

const t0 = new Date("2026-12-13T10:00:00Z");
const sec = (s: number) => new Date(t0.getTime() + s * 1000);

function part(overrides: Partial<MeetingImport>): MeetingImport {
  return {
    id: "p1",
    userId: "u1",
    caseId: "c1",
    recallBotId: "bot-1",
    status: "completed",
    botStatus: "done",
    scheduledMeetingId: "m1",
    continuesImportId: null,
    errorMessage: null,
    markedMoments: [],
    ...overrides,
  } as MeetingImport;
}

beforeEach(() => {
  vi.clearAllMocks();
  files.clear();
  process.env.RECALL_API_KEY = "test-key";
  joinMock.mockImplementation(async (buffers: Buffer[]) => ({ buffer: Buffer.concat(buffers), method: "frames" }));
  trimMock.mockImplementation(async (buffer: Buffer) => buffer);
});

describe("when LegalNote leaves a call, the note is made straight away", () => {
  it("makes the note for a meeting-card recording, whatever the reason it left", async () => {
    storageMock.getMeetingImportContinuations.mockResolvedValue([]);
    // Left before the scheduled end, for a reason that used to hold the note until end + 15.
    await expect(rejoinGate(part({ status: "live", holdForRejoinUntil: null } as Partial<MeetingImport>))).resolves.toBe("go");
    expect(storageMock.getScheduledMeeting).not.toHaveBeenCalled();
    expect(storageMock.updateMeetingImport).not.toHaveBeenCalled();
  });

  it("no longer waits for a hold set before this change", async () => {
    storageMock.getMeetingImportContinuations.mockResolvedValue([]);
    const held = part({ status: "live", holdForRejoinUntil: new Date(Date.now() + 60 * 60 * 1000) } as Partial<MeetingImport>);
    await expect(rejoinGate(held)).resolves.toBe("go");
  });

  it("leaves the note to a later part already sent back in", async () => {
    storageMock.getMeetingImportContinuations.mockResolvedValue([part({ id: "p2", status: "live" })]);
    await expect(rejoinGate(part({ status: "live" }))).resolves.toBe("wait");
  });

  it("makes nothing when the client declined as LegalNote went back in", async () => {
    storageMock.getMeetingImportContinuations.mockResolvedValue([
      part({ id: "p2", status: "failed", botStatus: "left_consent_declined" }),
    ]);
    await expect(rejoinGate(part({ status: "live" }))).resolves.toBe("declined");
  });
});

describe("rawPartLengthSeconds", () => {
  it("reads a processed part's own length from the last entry of its audio clock", () => {
    expect(
      rawPartLengthSeconds({
        audioClock: { trimmedSeconds: 30, parts: [{ recordingStartedAt: null, offsetSeconds: 0, lengthSeconds: 1200 }] },
      } as Pick<MeetingImport, "audioClock">),
    ).toBe(1200);
  });
  it("is null on older records without part lengths", () => {
    expect(
      rawPartLengthSeconds({
        audioClock: { trimmedSeconds: 0, parts: [{ recordingStartedAt: null, offsetSeconds: 0 }] },
      } as Pick<MeetingImport, "audioClock">),
    ).toBeNull();
  });
});

describe("a rejoin after the note was made joins the whole meeting again", () => {
  it("joins the first part's raw audio, not its trimmed note recording, and cuts once", async () => {
    const t2 = sec(1500);
    // The first part was already made into a note: its stored recording is joined and
    // trimmed, and its length is the trimmed total. Its raw audio and length are kept.
    const first = part({
      id: "p1",
      status: "completed",
      audioStoragePath: ".private/imports/p1/recording.mp3",
      durationSeconds: 1170,
      recordingStartedAt: t0,
      consentScriptStartedAt: sec(30),
      consentConfirmedAt: sec(60),
      consentElapsedSeconds: 33,
      markedMoments: [{ id: "m1", kind: "key_fact", at: sec(300).toISOString(), audioSecond: 273 }],
      audioClock: {
        trimmedSeconds: 27,
        parts: [{ recordingStartedAt: t0.toISOString(), offsetSeconds: 0, lengthSeconds: 1200 }],
      },
    } as Partial<MeetingImport>);
    const second = part({
      id: "p2",
      recallBotId: "bot-2",
      status: "pending",
      continuesImportId: "p1",
      markedMoments: [{ id: "m2", kind: "action", at: new Date(t2.getTime() + 60_000).toISOString() }],
    } as Partial<MeetingImport>);
    files.set(".private/imports/p1/part.mp3", Buffer.from("P1RAW"));
    files.set(".private/imports/p1/recording.mp3", Buffer.from("P1TRIMMED"));
    storageMock.getMeetingImport.mockImplementation(async (id: string) => (id === "p1" ? first : second));

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/recording/?bot_id=bot-2")) {
          return new Response(
            JSON.stringify({
              results: [
                {
                  id: "rec-2",
                  duration: 600,
                  started_at: t2.toISOString(),
                  media_shortcuts: { audio_only: { data: { download_url: "https://media.example/p2" } } },
                },
              ],
            }),
            { status: 200 },
          );
        }
        if (url === "https://media.example/p2") return new Response(Buffer.from("P2"), { status: 200 });
        return new Response(null, { status: 204 });
      }),
    );

    const prepared = await prepareMeetingAudio(second);

    expect(joinMock).toHaveBeenCalledWith([Buffer.from("P1RAW"), Buffer.from("P2")]);
    // Cut once, 3 seconds before the consent script, on the raw first part.
    expect(trimMock).toHaveBeenCalledWith(expect.any(Buffer), 27);
    expect(prepared?.durationSeconds).toBe(1200 + 600 - 27);
    expect(prepared?.consentClipSeconds).toBe(60 + 3 - 27);
    expect(prepared?.partIds).toEqual(["p1", "p2"]);
    expect(prepared?.markedMoments.map((m) => [m.id, m.audioSecond])).toEqual([
      ["m1", 300 - 27],
      ["m2", 1200 + 60 - 27],
    ]);
    expect(storageMock.updateMeetingImport).toHaveBeenCalledWith("p2", {
      audioClock: {
        trimmedSeconds: 27,
        parts: [
          { recordingStartedAt: t0.toISOString(), offsetSeconds: 0, lengthSeconds: 1200 },
          { recordingStartedAt: t2.toISOString(), offsetSeconds: 1200, lengthSeconds: 600 },
        ],
      },
    });
  });
});

describe("matterFromMeetingCard", () => {
  const part = { id: "imp-1", userId: "u1", scheduledMeetingId: "m1", caseId: null } as any;

  it("uses the matter linked to the meeting card after LegalNote joined", async () => {
    storageMock.getScheduledMeeting.mockResolvedValue({ id: "m1", userId: "u1", caseId: "case-1" });
    storageMock.getCase.mockResolvedValue({ id: "case-1" });
    expect(await matterFromMeetingCard(part)).toBe("case-1");
    expect(storageMock.getCase).toHaveBeenCalledWith("case-1", "u1");
  });

  it("ignores another user's card, a card with no matter, and a matter the user cannot open", async () => {
    storageMock.getScheduledMeeting.mockResolvedValue({ id: "m1", userId: "someone-else", caseId: "case-1" });
    expect(await matterFromMeetingCard(part)).toBeNull();
    storageMock.getScheduledMeeting.mockResolvedValue({ id: "m1", userId: "u1", caseId: null });
    expect(await matterFromMeetingCard(part)).toBeNull();
    storageMock.getScheduledMeeting.mockResolvedValue({ id: "m1", userId: "u1", caseId: "case-1" });
    storageMock.getCase.mockResolvedValue(undefined);
    expect(await matterFromMeetingCard(part)).toBeNull();
    expect(await matterFromMeetingCard({ ...part, scheduledMeetingId: null })).toBeNull();
  });
});
