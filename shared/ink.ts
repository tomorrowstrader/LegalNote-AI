/**
 * Handwritten notes ("ink"). One record for every way handwriting reaches LegalNote:
 * a stylus on a screen, a NeoLAB pen (live or synced later) and a photographed page.
 *
 * Rules this module carries:
 * - The strokes (or the photo) are the record. Recognised text is an index to them, never a replacement.
 * - Stroke times from a pen's own clock are supporting evidence only, unless the pen clock was
 *   checked against LegalNote's server time at sync (see evaluateClockCheck).
 * - Handwriting is the fee earner's own words. It informs the attendance note with attribution,
 *   never as something said in the meeting, never as advice, and never in a client letter by default.
 */

export const INK_SOURCES = ["stylus", "photo", "neolab_live", "neolab_offline"] as const;
export type InkSource = (typeof INK_SOURCES)[number];

export function isInkSource(value: unknown): value is InkSource {
  return typeof value === "string" && (INK_SOURCES as readonly string[]).includes(value);
}

/** One stroke. `p` holds [x, y, pressure 0-1, ms since the stroke's first dot]. */
export type InkStroke = {
  /** Server time (ms) of the first dot, as LegalNote placed it. */
  s: number;
  /** Device time (ms) of the first dot, from the writing device's own clock. */
  d: number;
  p: Array<[number, number, number, number]>;
  /** Ink colour chosen for this stroke (absent: the default dark ink). */
  c?: InkColourId;
  /** Line thickness chosen for this stroke (absent: medium). */
  w?: InkWidthId;
};

/** Ink colours and thicknesses a stroke can be written in. Chosen per stroke, kept with it. */
export const INK_COLOURS = [
  { id: "ink", label: "Dark brown", hex: "#2E221B" },
  { id: "black", label: "Black", hex: "#111111" },
  { id: "blue", label: "Blue", hex: "#1F3F8F" },
  { id: "red", label: "Red", hex: "#A8322D" },
  { id: "green", label: "Green", hex: "#2F6B43" },
] as const;
export const INK_WIDTHS = [
  { id: "fine", label: "Fine", scale: 0.6 },
  { id: "medium", label: "Medium", scale: 1 },
] as const;
export type InkColourId = (typeof INK_COLOURS)[number]["id"];
export type InkWidthId = (typeof INK_WIDTHS)[number]["id"];
export const isInkColour = (v: unknown): v is InkColourId => INK_COLOURS.some((c) => c.id === v);
export const isInkWidth = (v: unknown): v is InkWidthId => INK_WIDTHS.some((w) => w.id === v);
/** Colour of a stroke, or the given default when it has none of its own. */
export const strokeHex = (c: unknown, fallback: string) => INK_COLOURS.find((x) => x.id === c)?.hex ?? fallback;
export const strokeWidthScale = (w: unknown) => INK_WIDTHS.find((x) => x.id === w)?.scale ?? 1;

export const MAX_STROKES_PER_PAGE = 5000;
export const MAX_DOTS_PER_STROKE = 4000;
export const MAX_STROKES_PER_BATCH = 400;
/** A pen clock further than this from server time is flagged. */
export const CLOCK_TOLERANCE_MS = 5000;

export type ClockCheck = {
  /** Pen clock as read on connect, before any reset (ms). */
  penClockMs: number;
  /** LegalNote server time at the reading (ms). */
  serverMs: number;
  offsetMs: number;
  withinTolerance: boolean;
  checkedAt: string;
  /** Read on connect before anything reset the pen clock, so the offset is the clock the pages were written by. */
  measuredBeforeReset?: boolean;
  /** Agrees with this pen's last checked setting (null: first check of this pen). false means the clock moved. */
  consistentWithHistory?: boolean | null;
};

/** A pen clock reading kept on the pen's register entry. */
export type PenClockReading = {
  id: string;
  label: "on_connect" | "after_reset" | "reread";
  penClockMs: number;
  serverMs: number;
  offsetMs: number;
  at: string;
};

/** Allowed drift since the pen's last check, on top of CLOCK_TOLERANCE_MS. Generous: crystal clocks drift seconds a day. */
const DRIFT_ALLOWANCE_MS_PER_DAY = 5000;

/**
 * Does this offset agree with what the pen's register says it should be? The last reading taken
 * after a reset (or any reading, failing that) sets the expectation, widened by time-based drift.
 * A large disagreement means the clock was changed or lost between checks.
 */
export function clockConsistentWithHistory(offsetMs: number, history: PenClockReading[], nowMs: number): boolean | null {
  const prior = [...history].reverse().find((r) => r.label === "after_reset") ?? history[history.length - 1];
  if (!prior) return null;
  const days = Math.max(0, (nowMs - prior.serverMs) / 86_400_000);
  return Math.abs(offsetMs - prior.offsetMs) <= CLOCK_TOLERANCE_MS + days * DRIFT_ALLOWANCE_MS_PER_DAY;
}

/**
 * Ncode paper to LegalNote page units. One Ncode unit is about 2.371 mm, so an A4 width (210 mm)
 * is about 88.58 units; pages are stored 1000 units wide, keeping the paper's real proportions.
 */
export const NCODE_UNITS_A4_WIDTH = 88.58;
export function ncodeToPage(x: number, y: number): [number, number] {
  const k = 1000 / NCODE_UNITS_A4_WIDTH;
  return [x * k, y * k];
}

/** Identity of a pen stroke across syncs: the pen's own time of its first dot and where it starts. */
export function penStrokeKey(stroke: { d: number; p: Array<[number, number, number, number]> }): string {
  const [x, y] = stroke.p[0] ?? [0, 0];
  return `${Math.round(stroke.d)}:${Math.round(x)}:${Math.round(y)}`;
}

export function evaluateClockCheck(penClockMs: number, serverMs: number, tolerance = CLOCK_TOLERANCE_MS): ClockCheck {
  const offsetMs = Math.round(penClockMs - serverMs);
  return {
    penClockMs,
    serverMs,
    offsetMs,
    withinTolerance: Math.abs(offsetMs) <= tolerance,
    checkedAt: new Date(serverMs).toISOString(),
  };
}

export type InkEvidence = "received_live" | "pen_clock_checked" | "pen_clock_unverified" | "untimed";

/** How far the page's times can be relied on. Never "proof". */
export function evidenceFor(source: InkSource, clock: ClockCheck | null | undefined): InkEvidence {
  if (source === "photo") return "untimed";
  if (source === "stylus" || source === "neolab_live") return "received_live";
  if (!clock) return "pen_clock_unverified";
  // Checked: either the clock was right, or its error was measured before any reset and agrees
  // with the pen's history, so the times can be corrected by that measured amount.
  if (clock.withinTolerance) return "pen_clock_checked";
  return clock.measuredBeforeReset && clock.consistentWithHistory !== false ? "pen_clock_checked" : "pen_clock_unverified";
}

export const INK_EVIDENCE_LABELS: Record<InkEvidence, string> = {
  received_live: "Received by LegalNote as it was written",
  pen_clock_checked: "Written away from LegalNote. Pen clock checked against LegalNote time at sync. Supporting evidence of when it was written.",
  pen_clock_unverified: "Written away from LegalNote. Pen clock not verified. Times are supporting evidence only.",
  untimed: "Photographed page. No writing times.",
};

/** The short line shown on a page in lists and panels. The full wording above is the hover text. */
export const INK_EVIDENCE_SHORT: Record<InkEvidence, string> = {
  received_live: "Received by LegalNote as it was written",
  pen_clock_checked: "Written away from LegalNote",
  pen_clock_unverified: "Written away from LegalNote. Pen time not checked",
  untimed: "Photographed page",
};

export const INK_SOURCE_LABELS: Record<InkSource, string> = {
  stylus: "Stylus",
  photo: "Photographed page",
  neolab_live: "Smart pen",
  neolab_offline: "Smart pen, synced later",
};

/**
 * Turn a client batch into stored strokes. The client sends device times and the moment it
 * sent the batch; the server knows when it arrived. The difference places device time on
 * server time. Bad input is dropped, never repaired.
 */
export function normaliseStrokeBatch(
  raw: unknown,
  sentAtDeviceMs: number,
  receivedAtServerMs: number,
): InkStroke[] {
  if (!Array.isArray(raw)) return [];
  const shift = Number.isFinite(sentAtDeviceMs) ? receivedAtServerMs - sentAtDeviceMs : 0;
  const out: InkStroke[] = [];
  for (const s of raw.slice(0, MAX_STROKES_PER_BATCH)) {
    if (!s || typeof s !== "object") continue;
    const d = Number((s as any).d);
    const pts = (s as any).p;
    if (!Number.isFinite(d) || !Array.isArray(pts) || pts.length === 0) continue;
    const p: InkStroke["p"] = [];
    for (const pt of pts.slice(0, MAX_DOTS_PER_STROKE)) {
      if (!Array.isArray(pt) || pt.length < 4) continue;
      const [x, y, f, t] = pt.map(Number);
      if (![x, y, f, t].every(Number.isFinite)) continue;
      p.push([round2(x), round2(y), Math.max(0, Math.min(1, round2(f))), Math.max(0, Math.round(t))]);
    }
    if (p.length === 0) continue;
    const stroke: InkStroke = { s: Math.round(d + shift), d: Math.round(d), p };
    if (isInkColour((s as any).c) && (s as any).c !== "ink") stroke.c = (s as any).c;
    if (isInkWidth((s as any).w) && (s as any).w !== "medium") stroke.w = (s as any).w;
    out.push(stroke);
  }
  return out;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Stable text form of the strokes, for the content hash. Key order and number format fixed. */
export function canonicalStrokes(strokes: InkStroke[]): string {
  // A stroke's colour and thickness are part of what was written, so they are hashed with it.
  // Strokes without them hash exactly as before.
  return JSON.stringify(strokes.map((s) => (s.c || s.w ? [s.s, s.d, s.p, s.c ?? null, s.w ?? null] : [s.s, s.d, s.p])));
}

export type InkBounds = { x0: number; y0: number; x1: number; y1: number };

export function strokeBounds(strokes: InkStroke[]): InkBounds | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of strokes) for (const [x, y] of s.p) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return Number.isFinite(x0) ? { x0, y0, x1, y1 } : null;
}

/** SVG of the page: what the fee earner wrote, drawn as written. */
export function strokesToSvg(strokes: InkStroke[], opts: { width?: number; pad?: number; color?: string } = {}): string {
  const width = opts.width ?? 800;
  const pad = opts.pad ?? 24;
  const color = opts.color ?? "#1F2A44";
  const b = strokeBounds(strokes);
  if (!b) return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${Math.round(width * 1.3)}"></svg>`;
  const w = Math.max(b.x1 - b.x0, 1);
  const h = Math.max(b.y1 - b.y0, 1);
  const k = (width - pad * 2) / w;
  const height = Math.round(h * k + pad * 2);
  const paths = strokes
    .map((s) => {
      const pts = s.p.map(([x, y]) => `${((x - b.x0) * k + pad).toFixed(1)},${((y - b.y0) * k + pad).toFixed(1)}`);
      const avg = s.p.reduce((n, pt) => n + pt[2], 0) / s.p.length;
      const sw = ((1.2 + avg * 2.4) * strokeWidthScale(s.w)).toFixed(2);
      const col = strokeHex(s.c, color);
      if (pts.length === 1) return `<circle cx="${pts[0].split(",")[0]}" cy="${pts[0].split(",")[1]}" r="${sw}" fill="${col}"/>`;
      return `<polyline points="${pts.join(" ")}" fill="none" stroke="${col}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#fff"/>${paths}</svg>`;
}

/** Logical page width; strokes are stored in these units so any screen size draws the same page. */
export const PAGE_UNITS_W = 1000;
export const PAGE_UNITS_H = 1414; // A4 portrait

/**
 * The area to show for a page: the A4 sheet, grown to take in any writing outside it. Some pen
 * papers report positions beyond the sheet LegalNote assumes; cropping to A4 would hide them.
 */
export function pageBox(strokes: Array<{ p: Array<[number, number, number, number]> }>) {
  let x0 = 0;
  let y0 = 0;
  let x1 = PAGE_UNITS_W;
  let y1 = PAGE_UNITS_H;
  for (const s of strokes) {
    for (const [x, y] of s.p) {
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
    }
  }
  if (x0 >= 0 && y0 >= 0 && x1 <= PAGE_UNITS_W && y1 <= PAGE_UNITS_H) return { x0: 0, y0: 0, w: PAGE_UNITS_W, h: PAGE_UNITS_H };
  // Writing outside the sheet: frame the writing itself, at A4 proportions, so it stays readable.
  let wx0 = Infinity;
  let wy0 = Infinity;
  let wx1 = -Infinity;
  let wy1 = -Infinity;
  for (const s of strokes) {
    for (const [x, y] of s.p) {
      wx0 = Math.min(wx0, x);
      wy0 = Math.min(wy0, y);
      wx1 = Math.max(wx1, x);
      wy1 = Math.max(wy1, y);
    }
  }
  const pad = 40;
  const w = Math.max(wx1 - wx0 + pad * 2, ((wy1 - wy0 + pad * 2) * PAGE_UNITS_W) / PAGE_UNITS_H, 300);
  const h = Math.max(wy1 - wy0 + pad * 2, (w * PAGE_UNITS_H) / PAGE_UNITS_W);
  return { x0: wx0 - pad, y0: wy0 - pad, w, h };
}

/** Room left above the first line when a note is shown from the top of its page. */
const PUBLISHED_TOP_MARGIN = 70;

/**
 * The picture of a finished note, as SVG. A note often starts partway down the paper, under an
 * earlier one; shown where it sat, it reads as if something above it is missing. So the writing
 * is moved up to a normal top margin. Spacing, line order and left indent stay as written, and
 * the strokes themselves (the sealed record) keep their true place on the paper.
 */
export function publishedPageSvg(strokes: InkStroke[]): string {
  const box = pageBox(strokes);
  const b = strokeBounds(strokes);
  const y0 = b ? Math.max(box.y0, b.y0 - PUBLISHED_TOP_MARGIN) : box.y0;
  const n = (v: number) => String(Math.round(v * 10) / 10);
  const width = 1240;
  const height = Math.round((width * box.h) / box.w);
  // Never thinner than one pixel of the picture, as on screen.
  const min = box.w / width;
  const parts: string[] = [];
  for (const s of strokes) {
    const col = strokeHex(s.c, "#000000");
    const scale = strokeWidthScale(s.w) * 1.4;
    if (s.p.length === 1) {
      const [x, y, f] = s.p[0];
      parts.push(`<circle cx="${n(x)}" cy="${n(y)}" r="${n((1 + f * 1.6) * scale)}" fill="${col}"/>`);
      continue;
    }
    // Pressure changes the thickness along a stroke: one path per run of the same thickness.
    let run = "";
    let runWidth = -1;
    const flush = () => {
      if (run) parts.push(`<path d="${run}" stroke="${col}" stroke-width="${n(runWidth)}"/>`);
    };
    for (let i = 1; i < s.p.length; i++) {
      const [px, py] = s.p[i - 1];
      const [x, y, f] = s.p[i];
      const w = Math.max(min, Math.round((1.4 + f * 2.6) * scale));
      if (w !== runWidth) {
        flush();
        runWidth = w;
        run = `M${n(px)} ${n(py)}`;
      }
      run += `L${n(x)} ${n(y)}`;
    }
    flush();
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(box.x0)} ${n(y0)} ${n(box.w)} ${n(box.h)}" width="${width}" height="${height}">` +
    `<rect x="${n(box.x0)}" y="${n(y0)}" width="${n(box.w)}" height="${n(box.h)}" fill="#fff"/>` +
    `<g fill="none" stroke-linecap="round" stroke-linejoin="round">${parts.join("")}</g></svg>`
  );
}

/** A recognised line. `y` is the line's centre as a fraction of the page height (0 top, 1 bottom). */
export type InkLine = {
  text: string;
  /** Words that could not be read with confidence, as they appear in `text`. */
  uncertain: string[];
  y: number;
  /** Server time (ms) of the line's first stroke, once matched to strokes. */
  at?: number | null;
  /** Seconds into the kept audio, when the meeting was recorded. */
  audioSecond?: number | null;
};

export function parseInkLines(value: unknown): InkLine[] {
  if (!Array.isArray(value)) return [];
  const out: InkLine[] = [];
  for (const v of value) {
    if (!v || typeof v !== "object") continue;
    const text = typeof (v as any).text === "string" ? (v as any).text.replace(/\s+/g, " ").trim().slice(0, 1000) : "";
    if (!text) continue;
    const y = Number((v as any).y);
    const uncertain = Array.isArray((v as any).uncertain)
      ? (v as any).uncertain.filter((w: unknown): w is string => typeof w === "string" && !!w.trim()).slice(0, 50)
      : [];
    const line: InkLine = { text, uncertain, y: Number.isFinite(y) ? Math.max(0, Math.min(1, y)) : 0 };
    if (typeof (v as any).at === "number") line.at = (v as any).at;
    if (typeof (v as any).audioSecond === "number" || (v as any).audioSecond === null) line.audioSecond = (v as any).audioSecond;
    out.push(line);
  }
  return out;
}

/** How far the reader's idea of where the lines sit may be out, as a fraction of the page. */
const MAX_LINE_SHIFT = 0.04;

/**
 * Give each recognised line the time of the earliest stroke written on it. Each stroke goes to
 * the line whose centre is nearest its own vertical centre. Lines with no strokes keep `at` null.
 *
 * A line's `y` is a fraction of the page picture it was read from (pageBox), so strokes are placed
 * in that same frame, not against the edges of the writing. The reader can place every line
 * slightly too high or low; the small shared shift that best fits the strokes is taken out first.
 */
export function timeLinesFromStrokes(lines: InkLine[], strokes: InkStroke[]): InkLine[] {
  if (strokes.length === 0 || lines.length === 0) return lines.map((l) => ({ ...l, at: null }));
  const box = pageBox(strokes);
  const centres = strokes.map((s) => (s.p.reduce((n, pt) => n + pt[1], 0) / s.p.length - box.y0) / box.h);
  const nearest = (cy: number) => {
    let best = 0;
    for (let i = 1; i < lines.length; i++) if (Math.abs(lines[i].y - cy) < Math.abs(lines[best].y - cy)) best = i;
    return best;
  };
  let shift = 0;
  let bestCost = Infinity;
  const STEPS = 20;
  for (let k = 0; k <= STEPS * 2; k++) {
    // 0, then outwards either way, so the smallest shift wins a tie.
    const d = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (MAX_LINE_SHIFT / STEPS);
    const cost = centres.reduce((n, cy) => n + (lines[nearest(cy + d)].y - cy - d) ** 2, 0);
    if (cost < bestCost - 1e-12) {
      bestCost = cost;
      shift = d;
    }
  }
  const earliest: Array<number | null> = lines.map(() => null);
  strokes.forEach((s, i) => {
    const line = nearest(centres[i] + shift);
    if (earliest[line] === null || s.s < (earliest[line] as number)) earliest[line] = s.s;
  });
  return lines.map((l, i) => ({ ...l, at: earliest[i] }));
}

/**
 * The lines to show, with their times worked out from the strokes now rather than read back from
 * when the page was first read: pages read before the timing was corrected stored wrong ones. The
 * stored reading is not changed. If the fee earner added or removed lines, a line can no longer be
 * matched to its place on the page, so no time is given rather than a wrong one.
 */
export function retimeLines(lines: InkLine[], recognisedCount: number, strokes: InkStroke[]): InkLine[] {
  if (strokes.length === 0 || lines.length !== recognisedCount) return lines.map((l) => ({ ...l, at: null }));
  return timeLinesFromStrokes(lines, strokes);
}

/** Text with uncertain words marked [?], for the note prompt and for plain display. */
export function lineWithMarks(line: InkLine): string {
  let text = line.text;
  for (const w of line.uncertain) {
    const i = text.indexOf(w);
    if (i >= 0) text = `${text.slice(0, i + w.length)} [?]${text.slice(i + w.length)}`;
  }
  return text.replace(STRUCK_RE, (_m, w: string) => `[crossed out: ${w.trim()}]`);
}

/**
 * Crossed-out writing is kept, never dropped: recognition wraps it in ~~ ~~ where it sits on the
 * line. It stays in the record and on screen; the note is told it was crossed out.
 */
export const STRUCK_RE = /~~(.+?)~~/g;

/** A line split into plain and crossed-out parts, in order. */
export function struckParts(text: string): Array<{ text: string; struck: boolean }> {
  const parts: Array<{ text: string; struck: boolean }> = [];
  let last = 0;
  for (const m of Array.from(text.matchAll(STRUCK_RE))) {
    const i = m.index ?? 0;
    if (i > last) parts.push({ text: text.slice(last, i), struck: false });
    parts.push({ text: m[1], struck: true });
    last = i + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), struck: false });
  return parts;
}

function clock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

export type HandwrittenPageForNote = {
  lines: InkLine[];
  source: InkSource;
};

/**
 * The block given to attendance-note generation when the meeting also has a recording.
 * Attendance notes only: client letters never receive it.
 */
export function formatHandwrittenNotesForNote(pages: HandwrittenPageForNote[]): string {
  const lines: string[] = [];
  for (const page of pages) {
    for (const l of page.lines) {
      const when = typeof l.audioSecond === "number" ? ` (written about ${clock(l.audioSecond)} into the meeting)` : "";
      lines.push(`- ${lineWithMarks(l)}${when}`);
    }
  }
  if (lines.length === 0) return "";
  return [
    "THE FEE EARNER'S OWN HANDWRITTEN NOTES",
    "The fee earner wrote the notes below by hand during the meeting. They are the fee earner's own words, not words said in the meeting.",
    "- Use them to make sure what was said is recorded accurately and completely.",
    "- Where a handwritten point is not in the recording, include it only as the fee earner's own note, introduced with \"The fee earner noted\". Never present it as something said.",
    "- Record the fee earner's observations as their observations. Do not add analysis, opinion or advice of your own, and do not turn a note into advice.",
    "- Words followed by [?] could not be read with confidence. Do not rely on them.",
    "- Text shown as [crossed out: ...] was crossed out by the fee earner. Leave it out of the note.",
    "- Never mention handwriting recognition or that notes were scanned.",
    "",
    lines.join("\n"),
  ].join("\n");
}

/** Speaker label used when a meeting has handwriting and no recording. */
export const HANDWRITTEN_SPEAKER = "Fee earner (handwritten note)";

/**
 * For a meeting with no recording (consent declined, court, police station), the handwriting
 * becomes the source text, labelled so the note attributes every line to the fee earner.
 */
export function handwrittenSourceText(pages: HandwrittenPageForNote[]): string {
  return pages
    .flatMap((p) => p.lines)
    // Crossed-out writing stays on the page and in the Handwritten tab, but is not a source for the note.
    .map((l) => lineWithMarks({ ...l, text: l.text.replace(STRUCK_RE, " ").replace(/\s+/g, " ").trim() }))
    .filter((text) => text.length > 0)
    .map((text) => `[${HANDWRITTEN_SPEAKER}]: ${text}`)
    .join("\n\n");
}

/** How server time maps onto a meeting's kept audio (recorded at processing). */
export type AudioClock = {
  trimmedSeconds: number;
  parts: Array<{
    recordingStartedAt: string | null;
    offsetSeconds: number | null;
    /** The part's own length before joining and trimming. Absent on older records. */
    lengthSeconds?: number | null;
  }>;
};

/**
 * Seconds into the kept audio for a server time, or null when it falls before the kept audio,
 * outside any part, or in a part whose timing is unknown.
 */
export function audioSecondFor(atMs: number, clock: AudioClock | null | undefined): number | null {
  if (!clock || !Number.isFinite(atMs)) return null;
  let chosen: { start: number; offsetSeconds: number | null } | null = null;
  for (const part of clock.parts) {
    const start = part.recordingStartedAt ? new Date(part.recordingStartedAt).getTime() : NaN;
    if (!Number.isFinite(start) || start > atMs) continue;
    if (!chosen || start >= chosen.start) chosen = { start, offsetSeconds: part.offsetSeconds };
  }
  if (!chosen || typeof chosen.offsetSeconds !== "number") return null;
  const second = chosen.offsetSeconds + (atMs - chosen.start) / 1000 - (clock.trimmedSeconds || 0);
  return second >= 0 ? Math.round(second) : null;
}

export function placeLinesOnAudio(lines: InkLine[], clock: AudioClock | null | undefined): InkLine[] {
  return lines.map((l) => ({ ...l, audioSecond: typeof l.at === "number" ? audioSecondFor(l.at, clock) : null }));
}

/** A meeting the fee earner had, as a time window, for placing pen writing synced later. */
export type MeetingWindow = {
  kind: "import" | "session" | "scheduled";
  id: string;
  title: string;
  caseId: string | null;
  start: number;
  end: number;
};

/** How long after a meeting ends writing is still offered as probably belonging to it. */
export const AFTER_MEETING_GRACE_MS = 5 * 60_000;
/** Outside any meeting, a pause this long starts a separate block. */
export const PEN_BLOCK_GAP_MS = 10 * 60_000;

export type PenBlock = {
  keys: string[];
  from: number;
  to: number;
  /** The meeting the writing falls in (or just after). Only a suggestion: the fee earner confirms. */
  suggestion: (MeetingWindow & { afterEnd: boolean }) | null;
};

function windowFor(at: number, windows: MeetingWindow[]): (MeetingWindow & { afterEnd: boolean }) | null {
  const rank = { import: 0, session: 1, scheduled: 2 } as const;
  const pick = (list: MeetingWindow[]) =>
    [...list].sort((a, b) => b.start - a.start || rank[a.kind] - rank[b.kind])[0] ?? null;
  const inside = pick(windows.filter((w) => at >= w.start && at <= w.end));
  if (inside) return { ...inside, afterEnd: false };
  const after = pick(windows.filter((w) => at > w.end && at <= w.end + AFTER_MEETING_GRACE_MS));
  return after ? { ...after, afterEnd: true } : null;
}

/**
 * Split pen writing synced from the pen's memory into blocks that each belong to at most one
 * meeting: a new block starts whenever the meeting changes (back-to-back meetings included) or
 * after a long pause. Writing is never joined across two meetings, so one client's notes cannot
 * be filed with another's. Times must already be corrected to server time.
 */
export function planPenBlocks(strokes: Array<{ key: string; at: number }>, windows: MeetingWindow[]): PenBlock[] {
  const sorted = [...strokes].filter((s) => Number.isFinite(s.at)).sort((a, b) => a.at - b.at);
  const blocks: PenBlock[] = [];
  let cur: PenBlock | null = null;
  let curId: string | null = null;
  for (const s of sorted) {
    const w = windowFor(s.at, windows);
    const id = w ? `${w.kind}:${w.id}` : null;
    // Within one meeting a pause keeps the same block; outside any meeting a long pause splits.
    if (!cur || id !== curId || (id === null && s.at - cur.to >= PEN_BLOCK_GAP_MS)) {
      cur = { keys: [], from: s.at, to: s.at, suggestion: w };
      curId = id;
      blocks.push(cur);
    }
    cur.keys.push(s.key);
    cur.to = s.at;
  }
  return blocks;
}

/** At most this many names go to the reader; the matter's own come first. */
export const MAX_NAME_HINTS = 25;

/**
 * Names from ONE matter (and its meeting) to help read handwriting: the same fields transcription
 * is given (client, matter title, reference), plus who the meeting cast names. Only spelling help:
 * the reader is told never to add a name that is not written.
 */
export function matterNameHints(m: {
  clientName?: string | null;
  title?: string | null;
  matterReference?: string | null;
  cast?: { clientName?: string; adviserName?: string; representativeName?: string; attendees?: string } | null;
}): string[] {
  const raw = [
    m.clientName,
    m.title,
    m.matterReference,
    m.cast?.clientName,
    m.cast?.adviserName,
    m.cast?.representativeName,
    ...(m.cast?.attendees ?? "").split(/[,;\n]/),
  ];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of raw) {
    // eslint-disable-next-line no-control-regex
    const name = (r ?? "").replace(/[\u0000-\u001f"`]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
    if (name.length < 2 || /^non-client$/i.test(name)) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
    if (out.length >= MAX_NAME_HINTS) break;
  }
  return out;
}

/**
 * Whether an account is on the pen test list (PEN_TEST_USER_IDS): comma-separated LegalNote user
 * ids or sign-in emails. Emails match either sign-in route, because Google and Microsoft give the
 * same person different user ids.
 */
export function onPenTestList(list: string | undefined | null, userId: string | undefined | null, email?: string | null): boolean {
  if (!userId) return false;
  const entries = (list ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (entries.includes(userId)) return true;
  const mail = email?.trim().toLowerCase();
  return !!mail && mail.includes("@") && entries.some((e) => e.toLowerCase() === mail);
}
