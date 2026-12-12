// Where in a meeting an obligation was said, so "Hear it" can play that moment.
// The model names a numbered line and quotes a few words from it; the line only
// counts if the quote is really there. A guessed moment is worse than none.

export type SourceUtterance = { text: string; start: number };

/** The transcript as numbered lines, for the obligation extraction prompt. */
export function formatNumberedTranscript(
  utterances: Array<{ speaker: string; text: string }>,
): string {
  return utterances.map((u, i) => `[#${i}] [Speaker ${u.speaker}]: ${u.text}`).join("\n\n");
}

function normalise(text: string): string {
  return text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^a-z0-9' ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** How far either side of the named line a quote may be found (models miscount by a line or two). */
const NEARBY_LINES = 2;

/**
 * The line an obligation came from, or null when it cannot be confirmed.
 * The quote must appear in the named line or one close to it, nearest first.
 */
export function resolveObligationSource(
  utterances: SourceUtterance[],
  index: unknown,
  quote: unknown,
): number | null {
  if (typeof index !== "number" || !Number.isInteger(index)) return null;
  if (index < 0 || index >= utterances.length) return null;
  if (typeof quote !== "string") return null;
  const wanted = normalise(quote);
  // Three words or more, so a stray "yes" or "okay" cannot pass for a source.
  if (wanted.split(" ").filter(Boolean).length < 3) return null;
  for (let distance = 0; distance <= NEARBY_LINES; distance++) {
    for (const candidate of distance === 0 ? [index] : [index - distance, index + distance]) {
      const line = utterances[candidate];
      if (line && normalise(line.text).includes(wanted)) return candidate;
    }
  }
  return null;
}

/** Start of the source line in milliseconds, when the obligation has a confirmed one. */
export function sourceStartMs(
  utterances: SourceUtterance[] | null | undefined,
  index: number | null | undefined,
): number | null {
  if (!utterances || index == null || index < 0 || index >= utterances.length) return null;
  const start = utterances[index]?.start;
  return typeof start === "number" && Number.isFinite(start) && start >= 0 ? start : null;
}
