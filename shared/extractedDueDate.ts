/**
 * Deadlines pulled out of a meeting by the AI are only kept when they make sense for
 * that meeting: a real YYYY-MM-DD date, not before the meeting, and not absurdly far
 * after it. Anything else becomes "no date" rather than a wrong date, because a wrong
 * date shows as hundreds of days overdue (or quietly far in the future).
 */

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Furthest a spoken deadline can sensibly be from the meeting. */
export const MAX_DEADLINE_YEARS_AFTER_MEETING = 3;

function parseIsoDay(value: string): { y: number; m: number; d: number } | null {
  const match = ISO_DATE.exec(value.trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  return { y, m, d };
}

/**
 * Returns the deadline as YYYY-MM-DD when it is believable for a meeting held on
 * `meetingIso` (YYYY-MM-DD), otherwise null.
 */
export function believableDeadline(raw: string | null | undefined, meetingIso: string): string | null {
  if (!raw) return null;
  const due = parseIsoDay(raw);
  const meeting = parseIsoDay(meetingIso);
  if (!due || !meeting) return null;
  const dueKey = due.y * 10000 + due.m * 100 + due.d;
  const meetingKey = meeting.y * 10000 + meeting.m * 100 + meeting.d;
  if (dueKey < meetingKey) return null;
  const latestKey = (meeting.y + MAX_DEADLINE_YEARS_AFTER_MEETING) * 10000 + meeting.m * 100 + meeting.d;
  if (dueKey > latestKey) return null;
  return raw.trim();
}

/** The line every deadline-extraction prompt carries, so relative dates resolve from the meeting. */
export function deadlinePromptLine(meetingIso: string): string {
  return `MEETING DATE: ${meetingIso}. Work out every deadline from this date: "by Friday", "within 14 days" or "end of the month" mean from the meeting. A date said without a year is the next one on or after the meeting date. Never give a date before the meeting date. If the deadline is unclear, use null.`;
}
