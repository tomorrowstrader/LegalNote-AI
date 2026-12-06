/**
 * Quick filters for matter lists: "my practice areas" and "due this week".
 * Kept small on purpose: the two questions a fee earner asks most when scanning.
 */

export interface MatterFilterState {
  /** Empty means every practice area. */
  practiceAreas: string[];
  dueThisWeek: boolean;
}

export const EMPTY_MATTER_FILTERS: MatterFilterState = { practiceAreas: [], dueThisWeek: false };

interface MatterLike {
  practiceArea?: string | null;
  deadline?: Date | string | null;
}

/** Overdue deadlines count as due this week: they still need doing. */
export function isDueWithinDays(deadline: Date | string | null | undefined, days: number, now: Date = new Date()): boolean {
  if (!deadline) return false;
  const t = new Date(deadline).getTime();
  if (!Number.isFinite(t)) return false;
  return t <= now.getTime() + days * 24 * 60 * 60 * 1000;
}

export function filterMatters<T extends MatterLike>(matters: T[], filters: MatterFilterState, now: Date = new Date()): T[] {
  const areas = new Set(filters.practiceAreas);
  return matters.filter((m) => {
    if (areas.size > 0 && !(m.practiceArea && areas.has(m.practiceArea))) return false;
    if (filters.dueThisWeek && !isDueWithinDays(m.deadline, 7, now)) return false;
    return true;
  });
}

/** Practice areas that appear in the list, most used first. */
export function practiceAreasPresent(matters: MatterLike[]): Array<{ area: string; count: number }> {
  const counts = new Map<string, number>();
  for (const m of matters) {
    if (m.practiceArea) counts.set(m.practiceArea, (counts.get(m.practiceArea) ?? 0) + 1);
  }
  return Array.from(counts, ([area, count]) => ({ area, count })).sort((a, b) => b.count - a.count || a.area.localeCompare(b.area));
}
