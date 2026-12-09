/**
 * Type-to-file matching: every word typed must start a word in the client name, matter title
 * or reference (references also match anywhere). Client matches rank first, then title,
 * then the most recently opened. No matter is ever suggested without the fee earner typing.
 */
export interface SearchableMatter {
  title: string;
  clientName?: string | null;
  matterReference?: string | null;
  createdAt?: Date | string | null;
  /** Other names the client goes by: the client record's name and company, which can differ from the matter's. */
  alsoKnownAs?: Array<string | null | undefined> | null;
}

const words = (text: string | null | undefined) =>
  (text ?? "").toLowerCase().split(/[^a-z0-9]+/i).filter(Boolean);

function wordHit(fieldWords: string[], term: string): boolean {
  return fieldWords.some((w) => w.startsWith(term));
}

export function matchMatters<T extends SearchableMatter>(matters: T[], query: string): T[] {
  const terms = words(query);
  if (terms.length === 0) return [];
  const scored: Array<{ m: T; score: number; opened: number }> = [];
  for (const m of matters) {
    const client = [...words(m.clientName), ...(m.alsoKnownAs ?? []).flatMap((n) => words(n))];
    const title = words(m.title);
    const refWords = words(m.matterReference);
    const ref = (m.matterReference ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
    let score = 0;
    let all = true;
    for (const term of terms) {
      if (wordHit(client, term)) score += 3;
      else if (wordHit(title, term)) score += 2;
      else if (wordHit(refWords, term) || (term.length >= 2 && ref.includes(term))) score += 2;
      else {
        all = false;
        break;
      }
    }
    if (!all) continue;
    const opened = m.createdAt ? new Date(m.createdAt).getTime() : 0;
    scored.push({ m, score, opened: Number.isFinite(opened) ? opened : 0 });
  }
  return scored.sort((a, b) => b.score - a.score || b.opened - a.opened).map((s) => s.m);
}
