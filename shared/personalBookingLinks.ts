/** Personal booking links: one person, one link, booked in the /talk style. */

export type PersonalLinkMode = "open" | "choose" | "fixed";

export const PERSONAL_LINK_DURATIONS = [15, 20, 30, 45, 60] as const;

/** An unused link stops working after this many days. */
export const PERSONAL_LINK_EXPIRY_DAYS = 14;

/** Offered times that don't overlap anything already in the diary. */
export function freeOfBusy<T extends { startsAt: Date; endsAt: Date }>(
  slots: T[],
  busy: Array<{ start: Date; end: Date }>,
): T[] {
  return slots.filter((s) => !busy.some((b) => b.start < s.endsAt && b.end > s.startsAt));
}

/** A scheduled invite email can go out at most this many days ahead. */
export const PERSONAL_LINK_MAX_SCHEDULE_DAYS = 30;

/** Most extra people (besides the main guest) one call can invite. */
export const PERSONAL_LINK_MAX_EXTRA_GUESTS = 8;

export type ExtraGuest = { name: string; email: string };

/**
 * Clean the extra people list: trimmed, emails lower-cased, blanks dropped, and
 * nobody listed twice or already invited as the main guest or the owner.
 */
export function normaliseExtraGuests(
  guests: Array<{ name?: string | null; email?: string | null }> | null | undefined,
  exclude: Array<string | null | undefined> = [],
): ExtraGuest[] {
  const seen = new Set(exclude.filter(Boolean).map((e) => e!.trim().toLowerCase()));
  const out: ExtraGuest[] = [];
  for (const g of guests ?? []) {
    const email = (g.email ?? "").trim().toLowerCase();
    if (!email || seen.has(email)) continue;
    seen.add(email);
    out.push({ name: (g.name ?? "").trim() || email, email });
  }
  return out;
}

/** "Pick from my times": a window's start times move in steps of this many minutes. */
export const PERSONAL_LINK_WINDOW_STEP_MINUTES = 30;
/** A time can't be booked once it is less than this many minutes away: it drops off the link. */
export const PERSONAL_LINK_MIN_NOTICE_MINUTES = 60;

/** The earliest start a guest may still book. */
export function earliestBookableStart(now: Date, noticeMinutes = PERSONAL_LINK_MIN_NOTICE_MINUTES): Date {
  return new Date(now.getTime() + noticeMinutes * 60_000);
}
/** Most rows (single times or windows) the owner can offer on one link. */
export const PERSONAL_LINK_MAX_WINDOWS = 10;
/** Most start times one link can offer once windows are expanded. */
export const PERSONAL_LINK_MAX_TIMES = 200;

/**
 * Turn what the owner offered into start times. A row with no end is a single
 * time; a row with an end is a window, and every start that lets the whole call
 * finish by the end is offered, `stepMinutes` apart. Past times are dropped,
 * duplicates removed, and the result is sorted.
 */
export function expandOfferedTimes(
  windows: Array<{ start: Date; end?: Date | null }>,
  durationMinutes: number,
  now: Date,
  stepMinutes = PERSONAL_LINK_WINDOW_STEP_MINUTES,
): Date[] {
  const seen = new Set<number>();
  const durationMs = durationMinutes * 60_000;
  const stepMs = stepMinutes * 60_000;
  for (const w of windows) {
    const start = w.start.getTime();
    if (Number.isNaN(start)) continue;
    const end = w.end ? w.end.getTime() : null;
    if (end === null || Number.isNaN(end)) {
      seen.add(start);
      continue;
    }
    for (let t = start; t + durationMs <= end && seen.size <= PERSONAL_LINK_MAX_TIMES; t += stepMs) seen.add(t);
  }
  return Array.from(seen)
    .filter((t) => t > now.getTime())
    .sort((a, b) => a - b)
    .map((t) => new Date(t));
}
