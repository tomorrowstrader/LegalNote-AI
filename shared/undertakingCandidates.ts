/**
 * Undertakings LegalNote spotted in a meeting, waiting for the fee earner to confirm or dismiss.
 * A matter can have several meetings: each meeting's suggestions are kept, never replaced by a
 * later meeting's. Re-running the same meeting replaces only that meeting's suggestions.
 */
export type UndertakingCandidate = {
  wording: string;
  speaker: string | null;
  sourceQuote: string;
  deadline: string | null;
  meetingSessionId?: string;
};

export function mergeUndertakingCandidates(
  existing: unknown,
  incoming: UndertakingCandidate[],
  sessionId: string | null | undefined,
): UndertakingCandidate[] {
  const kept = (Array.isArray(existing) ? (existing as UndertakingCandidate[]) : []).filter(
    (c) => c && typeof c.sourceQuote === "string" && (!sessionId || c.meetingSessionId !== sessionId),
  );
  const seen = new Set(kept.map((c) => c.sourceQuote));
  const out = [...kept];
  for (const c of incoming) {
    if (seen.has(c.sourceQuote)) continue;
    seen.add(c.sourceQuote);
    out.push(c);
  }
  return out;
}

/** Suggestions still waiting: not dismissed and not already in the undertakings register. */
export function undertakingsToConfirm(
  candidates: unknown,
  dismissedQuotes: unknown,
  registeredQuotes: Iterable<string | null | undefined>,
): UndertakingCandidate[] {
  const dismissed = new Set(Array.isArray(dismissedQuotes) ? (dismissedQuotes as string[]) : []);
  const registered = new Set(Array.from(registeredQuotes).filter(Boolean) as string[]);
  return (Array.isArray(candidates) ? (candidates as UndertakingCandidate[]) : []).filter(
    (c) => c && typeof c.sourceQuote === "string" && !dismissed.has(c.sourceQuote) && !registered.has(c.sourceQuote),
  );
}
