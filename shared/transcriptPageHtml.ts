/**
 * The transcript as a plain office document (A4 page view): each turn as the speaker's name,
 * the time when there is audio, then what was said. Redactions stay redacted: a whole turn
 * redacted shows [REDACTED], and redacted words inside a turn show [REDACTED] in their place.
 */
export type PageUtterance = { speaker: string; text: string; start: number; end: number };
export type PageRedaction = { start: number; end: number; textStart?: number; textEnd?: number };

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** What was said in one turn, with any redacted words replaced. */
export function redactedTurnText(u: PageUtterance, redactions: PageRedaction[]): string {
  const mine = redactions.filter((r) => r.start === u.start && r.end === u.end);
  if (mine.some((r) => r.textStart === undefined && r.textEnd === undefined)) return "[REDACTED]";
  const parts = mine
    .filter((r) => r.textStart !== undefined && r.textEnd !== undefined)
    .sort((a, b) => (a.textStart ?? 0) - (b.textStart ?? 0));
  let out = "";
  let at = 0;
  for (const r of parts) {
    const from = Math.max(at, r.textStart ?? 0);
    const to = Math.max(from, r.textEnd ?? 0);
    out += u.text.slice(at, from) + "[REDACTED]";
    at = to;
  }
  return out + u.text.slice(at);
}

export function transcriptPageHtml(
  utterances: PageUtterance[],
  redactions: PageRedaction[],
  options: { showTimes: boolean; speakerLabel?: (speaker: string) => string },
): string {
  const label = options.speakerLabel ?? ((s: string) => `Speaker ${s}`);
  return utterances
    .map((u) => {
      const head = `<strong>${escapeHtml(label(u.speaker))}</strong>${options.showTimes ? `&nbsp;&nbsp;${clock(u.start)}` : ""}`;
      return `<p>${head}</p><p>${escapeHtml(redactedTurnText(u, redactions))}</p>`;
    })
    .join("");
}
