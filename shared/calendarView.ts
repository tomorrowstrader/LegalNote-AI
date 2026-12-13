/**
 * The in-app calendar: one shape for events read live from a connected Google
 * or Outlook calendar, plus the pure helpers the server and the page share.
 *
 * Nothing here is stored. Events are read from the provider when the page asks
 * and passed straight to the signed-in user.
 */
import { zonedTimeToUtc } from "./discoveryBooking";
import { cleanMeetingLink, extractMeetingLink, type MeetingPlatform } from "./meetingLinks";

export const CALENDAR_VIEW_TIMEZONE = "Europe/London";
/** Longest window one request may read: six weeks covers a month grid. */
export const CALENDAR_VIEW_MAX_DAYS = 42;

export type CalendarViewProvider = "google" | "outlook";

export interface CalendarViewLegalNote {
  scheduledMeetingId: string;
  caseId: string | null;
  matterTitle: string | null;
  autoRecordEnabled: boolean;
  consentStatus: string;
  botStatus: string | null;
}

export interface CalendarViewEvent {
  /** Unique across providers: `${provider}:${eventId}`. */
  id: string;
  provider: CalendarViewProvider;
  eventId: string;
  title: string;
  /** ISO instant. For all-day events, London midnight of the first day. */
  start: string;
  /** ISO instant. For all-day events, London midnight after the last day. */
  end: string;
  allDay: boolean;
  /** All-day events only: first day and the day after the last (YYYY-MM-DD). */
  startDate?: string;
  endDate?: string;
  location?: string;
  meetingUrl?: string;
  platform?: MeetingPlatform;
  /** Opens the event in Google Calendar or Outlook. */
  webLink?: string;
  tentative: boolean;
  /** Marked free / transparent in the provider. */
  free: boolean;
  attendeeCount: number;
  legalnote?: CalendarViewLegalNote;
}

export interface CalendarViewResponse {
  events: CalendarViewEvent[];
  /** Providers that were read this time. */
  providers: CalendarViewProvider[];
  /** Connected providers that could not be read. */
  failed: Array<{ provider: CalendarViewProvider; needsReconnect: boolean }>;
  connected: { google: boolean; outlook: boolean };
}

/** A Google Calendar API event, only the fields read here. */
export interface GoogleViewEvent {
  id?: string | null;
  status?: string | null;
  summary?: string | null;
  description?: string | null;
  location?: string | null;
  htmlLink?: string | null;
  hangoutLink?: string | null;
  transparency?: string | null;
  start?: { dateTime?: string | null; date?: string | null } | null;
  end?: { dateTime?: string | null; date?: string | null } | null;
  attendees?: Array<{ self?: boolean | null; responseStatus?: string | null }> | null;
  conferenceData?: { entryPoints?: Array<{ entryPointType?: string | null; uri?: string | null }> | null } | null;
}

/** A Microsoft Graph event, read with Prefer: outlook.timezone="Europe/London". */
export interface OutlookViewEvent {
  id?: string;
  subject?: string | null;
  isAllDay?: boolean;
  isCancelled?: boolean;
  showAs?: string;
  webLink?: string;
  bodyPreview?: string;
  location?: { displayName?: string | null } | null;
  start?: { dateTime?: string };
  end?: { dateTime?: string };
  attendees?: unknown[] | null;
  responseStatus?: { response?: string } | null;
  onlineMeeting?: { joinUrl?: string | null } | null;
  onlineMeetingUrl?: string | null;
}

const UNTITLED = "Busy";

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function londonMidnight(date: string): string {
  return zonedTimeToUtc(date, "00:00", CALENDAR_VIEW_TIMEZONE).toISOString();
}

/** "2026-12-14T09:30:00.0000000" in London time to an ISO instant. */
function fromLondonLocal(local: string): Date | null {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::(\d{2}))?/.exec(local);
  if (!m) return null;
  const at = zonedTimeToUtc(m[1], m[2], CALENDAR_VIEW_TIMEZONE);
  if (m[3]) at.setUTCSeconds(Number(m[3]));
  return Number.isNaN(at.getTime()) ? null : at;
}

function googleMeeting(event: GoogleViewEvent): { url?: string; platform?: MeetingPlatform } {
  for (const entry of event.conferenceData?.entryPoints ?? []) {
    if (entry.entryPointType !== "video" || !entry.uri) continue;
    const link = cleanMeetingLink(entry.uri);
    if (link) return link;
  }
  if (event.hangoutLink) return { url: event.hangoutLink, platform: "meet" };
  return extractMeetingLink(`${event.description || ""} ${event.location || ""}`);
}

export function normaliseGoogleEvent(event: GoogleViewEvent): CalendarViewEvent | null {
  if (!event.id || event.status === "cancelled") return null;
  const self = event.attendees?.find((a) => a.self);
  if (self?.responseStatus === "declined") return null;

  let start: string;
  let end: string;
  let allDay = false;
  let startDate: string | undefined;
  let endDate: string | undefined;
  if (event.start?.dateTime) {
    const s = new Date(event.start.dateTime);
    if (Number.isNaN(s.getTime())) return null;
    const e = event.end?.dateTime ? new Date(event.end.dateTime) : new Date(s.getTime() + 30 * 60_000);
    start = s.toISOString();
    end = (Number.isNaN(e.getTime()) || e <= s ? new Date(s.getTime() + 30 * 60_000) : e).toISOString();
  } else if (event.start?.date) {
    allDay = true;
    startDate = event.start.date;
    endDate = event.end?.date && event.end.date > startDate ? event.end.date : addDays(startDate, 1);
    start = londonMidnight(startDate);
    end = londonMidnight(endDate);
  } else {
    return null;
  }

  const meeting = googleMeeting(event);
  return {
    id: `google:${event.id}`,
    provider: "google",
    eventId: event.id,
    title: event.summary?.trim() || UNTITLED,
    start,
    end,
    allDay,
    startDate,
    endDate,
    location: event.location?.trim() || undefined,
    meetingUrl: meeting.url,
    platform: meeting.platform,
    webLink: event.htmlLink || undefined,
    tentative: self?.responseStatus === "tentative" || event.status === "tentative",
    free: event.transparency === "transparent",
    attendeeCount: event.attendees?.length ?? 0,
  };
}

export function normaliseOutlookEvent(event: OutlookViewEvent): CalendarViewEvent | null {
  if (!event.id || event.isCancelled) return null;
  if (event.responseStatus?.response === "declined") return null;
  if (!event.start?.dateTime || !event.end?.dateTime) return null;

  let start: string;
  let end: string;
  let startDate: string | undefined;
  let endDate: string | undefined;
  const allDay = !!event.isAllDay;
  if (allDay) {
    startDate = event.start.dateTime.slice(0, 10);
    endDate = event.end.dateTime.slice(0, 10);
    if (!(endDate > startDate)) endDate = addDays(startDate, 1);
    start = londonMidnight(startDate);
    end = londonMidnight(endDate);
  } else {
    const s = fromLondonLocal(event.start.dateTime);
    const e = fromLondonLocal(event.end.dateTime);
    if (!s) return null;
    start = s.toISOString();
    end = (e && e > s ? e : new Date(s.getTime() + 30 * 60_000)).toISOString();
  }

  const joinUrl = event.onlineMeeting?.joinUrl || event.onlineMeetingUrl;
  const joined = joinUrl ? cleanMeetingLink(joinUrl) : null;
  const meeting = joined
    ?? (joinUrl ? { url: joinUrl, platform: "teams" as MeetingPlatform } : null)
    ?? extractMeetingLink(`${event.bodyPreview || ""} ${event.location?.displayName || ""}`);

  return {
    id: `outlook:${event.id}`,
    provider: "outlook",
    eventId: event.id,
    title: event.subject?.trim() || UNTITLED,
    start,
    end,
    allDay,
    startDate,
    endDate,
    location: event.location?.displayName?.trim() || undefined,
    meetingUrl: meeting.url,
    platform: meeting.platform,
    webLink: event.webLink || undefined,
    tentative: event.showAs === "tentative" || event.responseStatus?.response === "tentativelyAccepted",
    free: event.showAs === "free",
    attendeeCount: Array.isArray(event.attendees) ? event.attendees.length : 0,
  };
}

/** All-day events first, then by start, then longer first. */
export function sortCalendarEvents(events: CalendarViewEvent[]): CalendarViewEvent[] {
  return [...events].sort((a, b) => {
    if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
    if (a.start !== b.start) return a.start < b.start ? -1 : 1;
    return b.end.localeCompare(a.end);
  });
}

export interface PositionedEvent<T> {
  event: T;
  /** Column within its overlap group, from 0. */
  column: number;
  /** Columns in its overlap group. */
  columns: number;
}

/**
 * Side-by-side placement for timed events in one day column: events that
 * overlap share the width, each in the first column free at its start.
 */
export function layoutDayEvents<T extends { start: string; end: string }>(events: T[]): PositionedEvent<T>[] {
  const sorted = [...events].sort((a, b) =>
    a.start === b.start ? b.end.localeCompare(a.end) : a.start.localeCompare(b.start),
  );
  const out: PositionedEvent<T>[] = [];
  let group: PositionedEvent<T>[] = [];
  let columnEnds: string[] = [];
  let groupEnd = "";

  const close = () => {
    for (const p of group) p.columns = columnEnds.length;
    out.push(...group);
    group = [];
    columnEnds = [];
  };

  for (const event of sorted) {
    if (group.length > 0 && event.start >= groupEnd) close();
    let column = columnEnds.findIndex((end) => end <= event.start);
    if (column === -1) {
      column = columnEnds.length;
      columnEnds.push(event.end);
    } else {
      columnEnds[column] = event.end;
    }
    group.push({ event, column, columns: 1 });
    if (group.length === 1 || event.end > groupEnd) groupEnd = event.end;
  }
  if (group.length > 0) close();
  return out;
}
