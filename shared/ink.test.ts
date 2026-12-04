import { describe, expect, it } from "vitest";
import {
  canonicalStrokes,
  evaluateClockCheck,
  evidenceFor,
  formatHandwrittenNotesForNote,
  handwrittenSourceText,
  lineWithMarks,
  normaliseStrokeBatch,
  parseInkLines,
  strokesToSvg,
  timeLinesFromStrokes,
  type InkStroke,
} from "./ink";

describe("normaliseStrokeBatch", () => {
  it("places device time on server time using the send/arrive gap", () => {
    const out = normaliseStrokeBatch([{ d: 1000, p: [[1, 2, 0.5, 0], [3, 4, 0.6, 10]] }], 2000, 5000);
    expect(out).toEqual([{ s: 4000, d: 1000, p: [[1, 2, 0.5, 0], [3, 4, 0.6, 10]] }]);
  });

  it("drops malformed strokes and points rather than repairing them", () => {
    const out = normaliseStrokeBatch(
      [null, { d: "x", p: [[1, 2, 3, 4]] }, { d: 5, p: [] }, { d: 5, p: [[1, 2], [1, NaN, 0, 0], [1, 2, 9, -3]] }],
      0,
      0,
    );
    expect(out).toEqual([{ s: 5, d: 5, p: [[1, 2, 1, 0]] }]);
  });

  it("returns nothing for non-array input", () => {
    expect(normaliseStrokeBatch({}, 0, 0)).toEqual([]);
  });
});

describe("clock check and evidence", () => {
  it("flags a pen clock outside tolerance", () => {
    expect(evaluateClockCheck(10_000, 10_000 + 4_000).withinTolerance).toBe(true);
    const far = evaluateClockCheck(0, 3_600_000);
    expect(far.withinTolerance).toBe(false);
    expect(far.offsetMs).toBe(-3_600_000);
  });

  it("never treats an unchecked offline pen as checked", () => {
    expect(evidenceFor("neolab_offline", null)).toBe("pen_clock_unverified");
    expect(evidenceFor("neolab_offline", evaluateClockCheck(0, 999_999))).toBe("pen_clock_unverified");
    expect(evidenceFor("neolab_offline", evaluateClockCheck(5, 6))).toBe("pen_clock_checked");
    expect(evidenceFor("stylus", null)).toBe("received_live");
    expect(evidenceFor("photo", null)).toBe("untimed");
  });
});

const strokes: InkStroke[] = [
  { s: 300, d: 300, p: [[0, 0, 0.5, 0], [10, 2, 0.5, 5]] }, // top line, later
  { s: 100, d: 100, p: [[0, 1, 0.5, 0], [8, 1, 0.5, 5]] }, // top line, earlier
  { s: 900, d: 900, p: [[0, 100, 0.5, 0], [9, 100, 0.5, 5]] }, // bottom line
];

describe("lines", () => {
  it("times each line from its earliest stroke", () => {
    const lines = timeLinesFromStrokes(
      [
        { text: "first", uncertain: [], y: 0.02 },
        { text: "second", uncertain: [], y: 0.98 },
        { text: "empty", uncertain: [], y: 0.5 },
      ],
      strokes,
    );
    expect(lines.map((l) => l.at)).toEqual([100, 900, null]);
  });

  it("marks uncertain words", () => {
    expect(lineWithMarks({ text: "Call Mrs H re exchange", uncertain: ["H"], y: 0 })).toBe("Call Mrs H [?] re exchange");
  });

  it("parses model output defensively", () => {
    expect(parseInkLines([{ text: "  a  b ", y: 2, uncertain: ["b", 3] }, { text: "" }, "x"])).toEqual([
      { text: "a b", uncertain: ["b"], y: 1 },
    ]);
  });
});

describe("note inputs", () => {
  const pages = [{ source: "stylus" as const, lines: [{ text: "Undertaking re deposit", uncertain: ["deposit"], y: 0, audioSecond: 75 }] }];

  it("attributes handwriting to the fee earner and forbids advice", () => {
    const block = formatHandwrittenNotesForNote(pages);
    expect(block).toContain("fee earner's own words");
    expect(block).toContain("The fee earner noted");
    expect(block).toContain("do not turn a note into advice");
    expect(block).toContain("- Undertaking re deposit [?] (written about 1:15 into the meeting)");
  });

  it("is empty when there is nothing to add", () => {
    expect(formatHandwrittenNotesForNote([{ source: "photo", lines: [] }])).toBe("");
  });

  it("labels every line in a handwriting-only source", () => {
    expect(handwrittenSourceText(pages)).toBe("[Fee earner (handwritten note)]: Undertaking re deposit [?]");
  });
});

describe("rendering and hashing", () => {
  it("draws the strokes and hashes deterministically", () => {
    const svg = strokesToSvg(strokes, { width: 200 });
    expect(svg.startsWith("<svg")).toBe(true);
    expect((svg.match(/<polyline/g) || []).length).toBe(3);
    expect(canonicalStrokes(strokes)).toBe(canonicalStrokes(JSON.parse(JSON.stringify(strokes))));
  });
});

describe("audio placement", () => {
  const clock = {
    trimmedSeconds: 30,
    parts: [
      { recordingStartedAt: "2026-12-04T10:00:00.000Z", offsetSeconds: 0 },
      { recordingStartedAt: "2026-12-04T10:20:00.000Z", offsetSeconds: 600 },
    ],
  };
  it("places a time in the right part, after the trim", async () => {
    const { audioSecondFor } = await import("./ink");
    expect(audioSecondFor(Date.parse("2026-12-04T10:01:00Z"), clock)).toBe(30);
    expect(audioSecondFor(Date.parse("2026-12-04T10:21:00Z"), clock)).toBe(630);
  });
  it("returns null before the kept audio or with no clock", async () => {
    const { audioSecondFor } = await import("./ink");
    expect(audioSecondFor(Date.parse("2026-12-04T10:00:10Z"), clock)).toBeNull();
    expect(audioSecondFor(Date.parse("2026-12-04T09:00:00Z"), clock)).toBeNull();
    expect(audioSecondFor(1, null)).toBeNull();
  });
});
