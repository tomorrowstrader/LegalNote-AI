import { describe, expect, it } from "vitest";
import {
  cleanMomentText,
  formatMarkedMomentsForNote,
  parseMarkedMoments,
  placeMomentsOnAudio,
  type MarkedMoment,
} from "./markedMoments";

const moment = (over: Partial<MarkedMoment>): MarkedMoment => ({
  id: "m1",
  kind: "undertaking",
  at: "2026-12-04T10:10:00.000Z",
  ...over,
});

describe("placeMomentsOnAudio", () => {
  it("places a press on the kept audio, after the small talk was cut", () => {
    const placed = placeMomentsOnAudio(
      [{ moments: [moment({})], recordingStartedAt: "2026-12-04T10:00:00.000Z", offsetSeconds: 0 }],
      120,
    );
    // 600s into the recording, minus 120s of small talk removed.
    expect(placed[0].audioSecond).toBe(480);
  });

  it("adds the earlier part's length for a moment after a rejoin", () => {
    const placed = placeMomentsOnAudio(
      [
        { moments: [], recordingStartedAt: "2026-12-04T10:00:00.000Z", offsetSeconds: 0 },
        {
          moments: [moment({ at: "2026-12-04T10:31:00.000Z" })],
          recordingStartedAt: "2026-12-04T10:30:00.000Z",
          offsetSeconds: 900,
        },
      ],
      0,
    );
    expect(placed[0].audioSecond).toBe(960);
  });

  it("can't place a moment before the kept audio or with unknown timing", () => {
    const placed = placeMomentsOnAudio(
      [
        { moments: [moment({ id: "early" })], recordingStartedAt: "2026-12-04T10:09:00.000Z", offsetSeconds: 0 },
        { moments: [moment({ id: "unknown" })], recordingStartedAt: null, offsetSeconds: 0 },
      ],
      120,
    );
    expect(placed.map((m) => m.audioSecond)).toEqual([null, null]);
  });
});

describe("formatMarkedMomentsForNote", () => {
  const utterances = [
    { speaker: "A", text: "Small talk about the weather.", start: 0, end: 5_000 },
    { speaker: "B", text: "We undertake to send the completion statement by Friday.", start: 470_000, end: 476_000 },
    { speaker: "A", text: "Thank you.", start: 477_000, end: 478_000 },
  ];

  it("gives the note what was said around each marked point", () => {
    const block = formatMarkedMomentsForNote([moment({ audioSecond: 480, text: "completion stmt" })], utterances);
    expect(block).toContain("POINTS THE FEE EARNER MARKED DURING THE MEETING");
    expect(block).toContain("Undertaking given (about 8:00 into the meeting)");
    expect(block).toContain("[Speaker B]: We undertake to send the completion statement by Friday.");
    expect(block).toContain('"completion stmt"');
    expect(block).not.toContain("weather");
    expect(block).toMatch(/Never mention that points were marked/);
  });

  it("is empty when nothing could be placed or nothing was said near it", () => {
    expect(formatMarkedMomentsForNote([moment({ audioSecond: null })], utterances)).toBe("");
    expect(formatMarkedMomentsForNote([moment({ audioSecond: 3000 })], utterances)).toBe("");
  });
});

describe("parsing and cleaning", () => {
  it("keeps only well-formed moments", () => {
    expect(parseMarkedMoments([moment({}), { id: 1 }, { id: "x", kind: "bogus", at: "t" }, null])).toHaveLength(1);
    expect(parseMarkedMoments("nope")).toEqual([]);
  });

  it("tidies typed text", () => {
    expect(cleanMomentText("  by   Friday \n")).toBe("by Friday");
    expect(cleanMomentText("   ")).toBeUndefined();
    expect(cleanMomentText("x".repeat(900))).toHaveLength(500);
  });
});
