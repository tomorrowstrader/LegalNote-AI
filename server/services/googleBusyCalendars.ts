/**
 * Which Google calendars count as busy time for LegalNote's own booking pages
 * (/talk and personal booking links).
 *
 * Every calendar the owner has ticked in Google Calendar counts: their own,
 * other calendars they made, and calendars shared with them (a partner's or a
 * family calendar). Google's built-in holiday and birthday calendars don't
 * count: bank holidays are already closed by the booking rules, and a
 * birthday shouldn't block a whole day.
 */

export type GoogleCalendarListEntry = {
  id?: string | null;
  selected?: boolean | null;
  hidden?: boolean | null;
  deleted?: boolean | null;
  primary?: boolean | null;
};

const IGNORED_SUFFIXES = [
  '#holiday@group.v.calendar.google.com',
  '#contacts@group.v.calendar.google.com',
];

export function googleCalendarsToRead(entries: GoogleCalendarListEntry[]): string[] {
  const ids = new Set<string>(['primary']);
  for (const entry of entries) {
    const id = entry.id?.trim();
    if (!id || entry.primary) continue;
    if (entry.deleted || entry.hidden || entry.selected === false) continue;
    if (IGNORED_SUFFIXES.some((suffix) => id.endsWith(suffix))) continue;
    ids.add(id);
  }
  return Array.from(ids);
}
