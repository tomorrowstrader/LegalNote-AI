/**
 * Moments the solicitor flags during a live meeting from the meeting strip
 * ("Undertaking given", "Instructions received", ...). Each is stamped with the
 * server time of the press. When the recording is processed the time is placed
 * on the kept audio, and the attendance note is told what was said around it so
 * the point is recorded accurately. A flag is a pointer, never content: the note
 * still records only what was said.
 */

export const MARKED_MOMENT_KINDS = ["undertaking", "instructions", "action", "key_fact", "note"] as const;
export type MarkedMomentKind = (typeof MARKED_MOMENT_KINDS)[number];

export const MARKED_MOMENT_LABELS: Record<MarkedMomentKind, string> = {
  undertaking: "Undertaking given",
  instructions: "Instructions received",
  action: "Action for me",
  key_fact: "Key fact",
  note: "Note",
};

export const MAX_MARKED_MOMENT_TEXT = 500;
export const MAX_MARKED_MOMENTS = 200;

export type MarkedMoment = {
  id: string;
  kind: MarkedMomentKind;
  /** Server time of the press, ISO. */
  at: string;
  /** Optional words the solicitor typed with it. */
  text?: string;
  /** Seconds into the kept audio, once the recording is processed. Null when it can't be placed. */
  audioSecond?: number | null;
};

export function isMarkedMomentKind(value: unknown): value is MarkedMomentKind {
  return typeof value === "string" && (MARKED_MOMENT_KINDS as readonly string[]).includes(value);
}

export function parseMarkedMoments(value: unknown): MarkedMoment[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (m): m is MarkedMoment =>
      !!m && typeof m === "object" && typeof m.id === "string" && isMarkedMomentKind(m.kind) && typeof m.at === "string",
  );
}

/** Clean typed text: trimmed, single-spaced, capped. Empty becomes undefined. */
export function cleanMomentText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.replace(/\s+/g, " ").trim().slice(0, MAX_MARKED_MOMENT_TEXT);
  return text || undefined;
}

/**
 * Place each part's moments on the joined, trimmed audio. `offsetSeconds` is
 * where the part starts in the joined audio; `trimmedSeconds` is the small talk
 * removed from the start. A moment before the kept audio, or in a part whose
 * timing is unknown, gets null.
 */
export function placeMomentsOnAudio(
  parts: Array<{
    moments: MarkedMoment[];
    recordingStartedAt: Date | string | null | undefined;
    offsetSeconds: number | null | undefined;
  }>,
  trimmedSeconds: number,
): MarkedMoment[] {
  const placed: MarkedMoment[] = [];
  for (const part of parts) {
    const start = part.recordingStartedAt ? new Date(part.recordingStartedAt).getTime() : NaN;
    for (const m of part.moments) {
      let audioSecond: number | null = null;
      const at = new Date(m.at).getTime();
      if (Number.isFinite(start) && typeof part.offsetSeconds === "number" && Number.isFinite(at)) {
        const second = part.offsetSeconds + (at - start) / 1000 - trimmedSeconds;
        audioSecond = second >= 0 ? Math.round(second) : null;
      }
      placed.push({ ...m, audioSecond });
    }
  }
  return placed.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
}

type Utterance = { speaker?: string | null; text: string; start: number; end: number };

/** People press after hearing the point, so look further back than forward. */
const LOOK_BACK_MS = 45_000;
const LOOK_AHEAD_MS = 15_000;

function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`
    : `${m}:${String(sec).padStart(2, "0")}`;
}

/**
 * The block added to what the note is written from. Only moments placed on the
 * audio, with words said around them, are included. Empty when there are none.
 */
export function formatMarkedMomentsForNote(moments: MarkedMoment[], utterances: Utterance[]): string {
  const items: string[] = [];
  for (const m of moments) {
    if (m.audioSecond == null) continue;
    const ms = m.audioSecond * 1000;
    const said = utterances
      .filter((u) => u.end >= ms - LOOK_BACK_MS && u.start <= ms + LOOK_AHEAD_MS)
      .map((u) => `[${u.speaker ? `Speaker ${u.speaker}` : "Speaker"}]: ${u.text}`);
    if (said.length === 0) continue;
    const label = MARKED_MOMENT_LABELS[m.kind];
    const typed = m.text ? `\nThe fee earner's own words when marking it (to locate the point only, not to be recorded unless said): "${m.text}"` : "";
    items.push(`${items.length + 1}. ${label} (about ${clock(m.audioSecond)} into the meeting)${typed}\nWhat was said around that moment:\n${said.join("\n")}`);
  }
  if (items.length === 0) return "";
  return [
    "POINTS THE FEE EARNER MARKED DURING THE MEETING",
    "During the meeting you marked the points below as important. Each is followed by what was said around that moment. Make sure each one is recorded accurately in the right place in the note:",
    "- An undertaking: record its exact terms, who gave it, to whom, and any time limit, exactly as said.",
    "- Instructions received: record them as the client's instructions.",
    "- Action for me: record it under next steps, with who will do what.",
    "- Key fact: make sure the fact is recorded as stated.",
    "Record only what was said. A mark is not evidence: if what was said does not support the point, do not record it. Do not add analysis. Never mention that points were marked.",
    "",
    items.join("\n\n"),
  ].join("\n");
}
