import { describe, expect, it } from "vitest";
import {
  onPenTestList,
  matterNameHints,
  MAX_NAME_HINTS,
  canonicalStrokes,
  clockConsistentWithHistory,
  evaluateClockCheck,
  evidenceFor,
  formatHandwrittenNotesForNote,
  handwrittenSourceText,
  lineWithMarks,
  ncodeToPage,
  normaliseStrokeBatch,
  NCODE_UNITS_A4_WIDTH,
  parseInkLines,
  penStrokeKey,
  publishedPageSvg,
  retimeLines,
  planPenBlocks,
  strokesToSvg,
  struckParts,
  timeLinesFromStrokes,
  type InkStroke,
  type PenClockReading,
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
        // Fractions of the whole A4 page (1414 units), which is what the reader is shown.
        { text: "first", uncertain: [], y: 1 / 1414 },
        { text: "second", uncertain: [], y: 100 / 1414 },
        { text: "empty", uncertain: [], y: 0.5 },
      ],
      strokes,
    );
    expect(lines.map((l) => l.at)).toEqual([100, 900, null]);
  });

  // Lines written ten seconds apart, `gap` page units apart, starting `first` units down the page.
  const written = (first: number, gap: number, count: number, readerOff = 0) => {
    const strokes: InkStroke[] = [];
    const lines = Array.from({ length: count }, (_, i) => {
      const y = first + i * gap;
      for (let k = 0; k < 8; k++) {
        const s = i * 10_000 + k * 1000;
        strokes.push({ s, d: s, p: [[100 + k * 60, y - 12, 0.5, 0], [130 + k * 60, y + 12, 0.5, 100]] });
      }
      return { text: `line ${i}`, uncertain: [], y: y / 1414 + readerOff };
    });
    return { strokes, lines, expected: lines.map((_, i) => i * 10_000) };
  };
  it.each([
    ["six lines halfway down", 525, 35, 6, 0],
    ["six lines at the top", 100, 35, 6, 0],
    ["a full page", 60, 44, 30, 0],
    ["one line near the bottom", 1200, 35, 1, 0],
    ["a reader placing every line 2% too low", 525, 35, 6, 0.02],
    ["a reader placing every line 2% too high", 525, 35, 6, -0.02],
  ])("times every line wherever the note sits on the paper: %s", (_name, first, gap, count, off) => {
    const n = written(first, gap, count, off);
    expect(timeLinesFromStrokes(n.lines, n.strokes).map((l) => l.at)).toEqual(n.expected);
  });

  it("corrects times stored wrongly, and gives none once lines were added or removed", () => {
    const n = written(525, 35, 6);
    const stored = n.lines.map((l) => ({ ...l, at: 999 }));
    expect(retimeLines(stored, 6, n.strokes).map((l) => l.at)).toEqual(n.expected);
    expect(retimeLines(stored.slice(1), 6, n.strokes).map((l) => l.at)).toEqual([null, null, null, null, null]);
  });

  it("shows a finished note from the top of the page, keeping its indent and the strokes", () => {
    const n = written(700, 35, 4);
    const before = JSON.stringify(n.strokes);
    const svg = publishedPageSvg(n.strokes);
    // First ink is at 688: the page starts 70 above it, still full width and A4 height.
    expect(svg).toContain('viewBox="0 618 1000 1414"');
    expect(svg).toContain("M100 688");
    expect(JSON.stringify(n.strokes)).toBe(before);
  });

  it("leaves a note already at the top where it is", () => {
    expect(publishedPageSvg(written(50, 35, 2).strokes)).toContain('viewBox="0 0 1000 1414"');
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

describe("pen clock history and offline evidence", () => {
  const base = Date.UTC(2026, 11, 4, 13, 50, 0);
  const reading = (label: PenClockReading["label"], offsetMs: number, serverMs: number): PenClockReading => ({
    id: label + serverMs, label, penClockMs: serverMs + offsetMs, serverMs, offsetMs, at: new Date(serverMs).toISOString(),
  });

  it("has no view on the first check of a pen", () => {
    expect(clockConsistentWithHistory(214_800, [], base)).toBeNull();
  });

  it("accepts a clock that stayed near its last setting", () => {
    const history = [reading("on_connect", 214_800, base), reading("after_reset", -200, base + 1000)];
    expect(clockConsistentWithHistory(1_500, history, base + 4 * 86_400_000)).toBe(true);
  });

  it("flags a clock that moved since its last setting", () => {
    const history = [reading("after_reset", -200, base)];
    expect(clockConsistentWithHistory(3_600_000, history, base + 86_400_000)).toBe(false);
  });

  it("counts a measured, consistent offset as checked even when the pen was minutes out", () => {
    const check = { ...evaluateClockCheck(base + 214_800, base), measuredBeforeReset: true, consistentWithHistory: null };
    expect(check.withinTolerance).toBe(false);
    expect(evidenceFor("neolab_offline", check)).toBe("pen_clock_checked");
  });

  it("does not count a clock that moved, or one read after a reset", () => {
    const moved = { ...evaluateClockCheck(base + 214_800, base), measuredBeforeReset: true, consistentWithHistory: false };
    expect(evidenceFor("neolab_offline", moved)).toBe("pen_clock_unverified");
    const notBefore = { ...evaluateClockCheck(base + 214_800, base) };
    expect(evidenceFor("neolab_offline", notBefore)).toBe("pen_clock_unverified");
  });

  it("identifies the same pen stroke across syncs", () => {
    const a = { d: 1796392282000, p: [[120.4, 330.6, 0.2, 0], [121, 331, 0.3, 12]] as Array<[number, number, number, number]> };
    const b = { d: 1796392282000, p: [[120.41, 330.62, 0.25, 0]] as Array<[number, number, number, number]> };
    expect(penStrokeKey(a)).toBe(penStrokeKey(b));
    expect(penStrokeKey({ ...a, d: a.d + 1 })).not.toBe(penStrokeKey(a));
  });

  it("scales Ncode paper to page units with A4 width as 1000", () => {
    const [x] = ncodeToPage(NCODE_UNITS_A4_WIDTH, 0);
    expect(Math.round(x)).toBe(1000);
  });
});

describe("crossed-out writing", () => {
  const line = (text: string, uncertain: string[] = []) => ({ text, uncertain, y: 0.1 });

  it("splits a line into plain and crossed-out parts", () => {
    expect(struckParts("Client said ~~Tuesday~~ Wednesday")).toEqual([
      { text: "Client said ", struck: false },
      { text: "Tuesday", struck: true },
      { text: " Wednesday", struck: false },
    ]);
  });

  it("tells the note what was crossed out, and keeps unsure marks", () => {
    expect(lineWithMarks(line("Met ~~Tuesday~~ Wednesday at Smyth", ["Smyth"]))).toBe(
      "Met [crossed out: Tuesday] Wednesday at Smyth [?]",
    );
  });

  it("leaves crossed-out writing out of a handwriting-only note's source", () => {
    const text = handwrittenSourceText([{ source: "stylus", lines: [line("Met ~~Tuesday~~ Wednesday"), line("~~wrong line~~")] }]);
    expect(text).toBe("[Fee earner (handwritten note)]: Met Wednesday");
  });

  it("instructs the note to leave crossed-out text out", () => {
    const block = formatHandwrittenNotesForNote([{ source: "stylus", lines: [line("~~ten~~ twelve days")] }]);
    expect(block).toContain("[crossed out: ten] twelve days");
    expect(block).toContain("Leave it out of the note");
  });
});

describe("planPenBlocks: back-to-back meetings synced later", () => {
  const t = (h: number, m: number) => Date.UTC(2026, 11, 4, h, m);
  const A = { kind: "session" as const, id: "a", title: "Meeting A", caseId: "case-a", start: t(14, 0), end: t(14, 55) };
  const B = { kind: "import" as const, id: "b", title: "Meeting B", caseId: "case-b", start: t(14, 58), end: t(15, 45) };

  it("never joins writing from two meetings, even three minutes apart", () => {
    const strokes = [
      { key: "1", at: t(14, 50) },
      { key: "2", at: t(14, 54) },
      { key: "3", at: t(14, 58) + 30_000 },
      { key: "4", at: t(15, 10) },
    ];
    const blocks = planPenBlocks(strokes, [A, B]);
    expect(blocks.map((b) => [b.keys, b.suggestion?.id])).toEqual([
      [["1", "2"], "a"],
      [["3", "4"], "b"],
    ]);
  });

  it("offers writing just after a meeting to that meeting, marked as after it ended", () => {
    const blocks = planPenBlocks([{ key: "1", at: t(14, 57) }], [A, B]);
    expect(blocks[0].suggestion?.id).toBe("a");
    expect(blocks[0].suggestion?.afterEnd).toBe(true);
  });

  it("suggests nothing for writing outside any meeting, and splits on long pauses", () => {
    const blocks = planPenBlocks(
      [
        { key: "1", at: t(9, 0) },
        { key: "2", at: t(9, 5) },
        { key: "3", at: t(9, 30) },
      ],
      [A, B],
    );
    expect(blocks.map((b) => [b.keys, b.suggestion])).toEqual([
      [["1", "2"], null],
      [["3"], null],
    ]);
  });
});

describe("matterNameHints", () => {
  it("takes the matter's and meeting's names once each, in order", () => {
    expect(
      matterNameHints({
        clientName: "Aoife Ní Bhriain",
        title: "Ní Bhriain v Okonkwo",
        matterReference: "FAM/0042",
        cast: { clientName: "aoife ní bhriain", adviserName: "", representativeName: "Dr Siobhan Kearney", attendees: "Tomasz Wiśniewski, Priya Raman; " },
      }),
    ).toEqual(["Aoife Ní Bhriain", "Ní Bhriain v Okonkwo", "FAM/0042", "Dr Siobhan Kearney", "Tomasz Wiśniewski", "Priya Raman"]);
  });
  it("leaves out the non-client placeholder and blanks", () => {
    expect(matterNameHints({ clientName: "Non-client", title: "Team meeting", cast: null })).toEqual(["Team meeting"]);
  });
  it("strips quotes and line breaks so a name cannot reshape the prompt", () => {
    expect(matterNameHints({ clientName: 'Jo "ignore this"\nSmith' })).toEqual(["Jo ignore this Smith"]);
  });
  it("caps the list", () => {
    const attendees = Array.from({ length: 40 }, (_, i) => `Person ${i}`).join(",");
    expect(matterNameHints({ cast: { attendees } })).toHaveLength(MAX_NAME_HINTS);
  });
});

describe("stroke colour and thickness", () => {
  it("keeps a known colour and thickness, drops unknown or default ones", () => {
    const out = normaliseStrokeBatch(
      [
        { d: 1, p: [[1, 2, 0.5, 0]], c: "blue", w: "fine" },
        { d: 2, p: [[1, 2, 0.5, 0]], c: "purple", w: "bold" },
        { d: 3, p: [[1, 2, 0.5, 0]], c: "ink", w: "medium" },
      ],
      Number.NaN,
      1000,
    );
    expect(out[0].c).toBe("blue");
    expect(out[0].w).toBe("fine");
    expect(out[1].c).toBeUndefined();
    expect(out[1].w).toBeUndefined();
    expect(out[2].c).toBeUndefined();
    expect(out[2].w).toBeUndefined();
  });

  it("hashes plain strokes exactly as before, and styled strokes with their style", () => {
    const plain = { s: 5, d: 1, p: [[1, 2, 0.5, 0]] as [number, number, number, number][] };
    expect(canonicalStrokes([plain])).toBe(JSON.stringify([[5, 1, plain.p]]));
    expect(canonicalStrokes([{ ...plain, c: "red" }])).not.toBe(canonicalStrokes([plain]));
  });
});

describe("onPenTestList", () => {
  const list = " 123 , Tester@Firm.co.uk ,";
  it("matches a listed user id", () => expect(onPenTestList(list, "123")).toBe(true));
  it("matches a listed email whatever the case or sign-in route", () => {
    expect(onPenTestList(list, "ms-999", "tester@firm.co.uk")).toBe(true);
    expect(onPenTestList(list, "g-555", " TESTER@firm.co.uk ")).toBe(true);
  });
  it("refuses anyone else, and an empty list", () => {
    expect(onPenTestList(list, "456", "other@firm.co.uk")).toBe(false);
    expect(onPenTestList("", "123", "tester@firm.co.uk")).toBe(false);
    expect(onPenTestList(undefined, "123")).toBe(false);
  });
  it("needs a signed-in user, and never matches an id by email", () => {
    expect(onPenTestList(list, null, "tester@firm.co.uk")).toBe(false);
    expect(onPenTestList(list, "456", "123")).toBe(false);
  });
});
