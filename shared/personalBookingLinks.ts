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
