/**
 * Which notifications are still worth showing in the bell.
 *
 * A notification is only useful while the solicitor can still act on it. A
 * "Meeting in 10 minutes" reminder is noise once the meeting is over, and read
 * updates from last week just push today's items down. Records are kept on the
 * server; this only decides what the panel shows.
 */

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** Reminders about something about to happen: useless soon after. */
const SHORT_LIVED = new Set(["meeting_reminder"]);
const SHORT_LIVED_MS = 2 * HOUR;

/** Read notifications drop off after this. */
const READ_MS = 3 * DAY;
/** Unread notifications drop off after this, so the bell never fills with old news. */
const UNREAD_MS = 14 * DAY;

export function isNotificationStillUseful(
  n: { type: string; createdAt: string | Date; readAt?: string | Date | null },
  now: Date = new Date(),
): boolean {
  const created = new Date(n.createdAt).getTime();
  if (!Number.isFinite(created)) return true;
  const age = now.getTime() - created;
  if (SHORT_LIVED.has(n.type)) return age <= SHORT_LIVED_MS;
  return age <= (n.readAt ? READ_MS : UNREAD_MS);
}
