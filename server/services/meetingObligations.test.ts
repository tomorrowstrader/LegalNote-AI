import { describe, expect, it } from "vitest";
import { meetingHasObligations, withObligationSources } from "./meetingObligations";

const transcripts: Record<string, any> = {
  t1: { id: "t1", caseId: "c1", meetingSessionId: "s1", utterances: [{ text: "a", start: 0 }, { text: "b", start: 7000 }] },
  t1b: { id: "t1b", caseId: "c1", meetingSessionId: "s1", utterances: [] },
  t2: { id: "t2", caseId: "c1", meetingSessionId: "s2", utterances: [] },
  tOther: { id: "tOther", caseId: "c2", meetingSessionId: "s9", utterances: [{ text: "x", start: 5 }] },
  tLegacy: { id: "tLegacy", caseId: "c1", meetingSessionId: null, utterances: [] },
};
const storage = { getTranscript: async (id: string) => transcripts[id] };

describe("meetingHasObligations", () => {
  it("lets a second meeting be extracted when only the first has obligations", async () => {
    expect(await meetingHasObligations(storage, [{ transcriptId: "t1" }], transcripts.t2)).toBe(false);
  });

  it("stops a meeting being extracted twice", async () => {
    expect(await meetingHasObligations(storage, [{ transcriptId: "t2" }], transcripts.t2)).toBe(true);
  });

  it("counts a meeting's earlier transcript after it is processed again", async () => {
    expect(await meetingHasObligations(storage, [{ transcriptId: "t1" }], transcripts.t1b)).toBe(true);
  });

  it("ignores manual obligations", async () => {
    expect(await meetingHasObligations(storage, [{ transcriptId: null }], transcripts.t2)).toBe(false);
  });

  it("handles a transcript with no meeting", async () => {
    expect(await meetingHasObligations(storage, [{ transcriptId: "tLegacy" }], transcripts.tLegacy)).toBe(true);
    expect(await meetingHasObligations(storage, [{ transcriptId: "t1" }], transcripts.tLegacy)).toBe(false);
  });
});

describe("withObligationSources", () => {
  const item = (over: any) => ({ id: "i", caseId: "c1", transcriptId: null, sourceUtteranceIndex: null, ...over });

  it("adds the meeting and the moment it was said", async () => {
    const [r] = await withObligationSources(storage, "c1", [item({ transcriptId: "t1", sourceUtteranceIndex: 1 })] as any);
    expect(r.meetingSessionId).toBe("s1");
    expect(r.sourceStartMs).toBe(7000);
  });

  it("gives no moment without a confirmed line, and nothing for manual items", async () => {
    const [a, b] = await withObligationSources(storage, "c1", [item({ transcriptId: "t1" }), item({})] as any);
    expect(a.sourceStartMs).toBeNull();
    expect(b.meetingSessionId).toBeNull();
  });

  it("never reads another matter's transcript", async () => {
    const [r] = await withObligationSources(storage, "c1", [item({ transcriptId: "tOther", sourceUtteranceIndex: 0 })] as any);
    expect(r.meetingSessionId).toBeNull();
    expect(r.sourceStartMs).toBeNull();
  });
});
