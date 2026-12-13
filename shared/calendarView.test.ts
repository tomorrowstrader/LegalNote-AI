import { describe, expect, it } from "vitest";
import {
  layoutDayEvents,
  normaliseGoogleEvent,
  normaliseOutlookEvent,
  sortCalendarEvents,
  type CalendarViewEvent,
} from "./calendarView";

describe("normaliseGoogleEvent", () => {
  it("reads a timed event with a Meet link", () => {
    const e = normaliseGoogleEvent({
      id: "g1",
      summary: " Client call ",
      start: { dateTime: "2026-12-14T10:00:00Z" },
      end: { dateTime: "2026-12-14T11:00:00Z" },
      hangoutLink: "https://meet.google.com/abc-defg-hij",
      htmlLink: "https://www.google.com/calendar/event?eid=x",
    });
    expect(e).toMatchObject({
      id: "google:g1",
      title: "Client call",
      allDay: false,
      start: "2026-12-14T10:00:00.000Z",
      end: "2026-12-14T11:00:00.000Z",
      meetingUrl: "https://meet.google.com/abc-defg-hij",
      platform: "meet",
    });
  });

  it("reads an all-day event with an exclusive end date", () => {
    const e = normaliseGoogleEvent({ id: "g2", summary: "Leave", start: { date: "2026-12-24" }, end: { date: "2026-12-27" } });
    expect(e).toMatchObject({ allDay: true, startDate: "2026-12-24", endDate: "2026-12-27", start: "2026-12-24T00:00:00.000Z" });
  });

  it("uses London midnight for all-day events in summer time", () => {
    const e = normaliseGoogleEvent({ id: "g3", start: { date: "2026-07-01" }, end: { date: "2026-07-02" } });
    expect(e?.start).toBe("2026-06-30T23:00:00.000Z");
    expect(e?.title).toBe("Busy");
  });

  it("drops cancelled and declined events", () => {
    expect(normaliseGoogleEvent({ id: "g4", status: "cancelled", start: { dateTime: "2026-12-14T10:00:00Z" } })).toBeNull();
    expect(
      normaliseGoogleEvent({
        id: "g5",
        start: { dateTime: "2026-12-14T10:00:00Z" },
        attendees: [{ self: true, responseStatus: "declined" }],
      }),
    ).toBeNull();
  });

  it("gives an event with no end half an hour", () => {
    const e = normaliseGoogleEvent({ id: "g6", start: { dateTime: "2026-12-14T10:00:00Z" } });
    expect(e?.end).toBe("2026-12-14T10:30:00.000Z");
  });
});

describe("normaliseOutlookEvent", () => {
  it("reads London local times in winter and summer", () => {
    const winter = normaliseOutlookEvent({
      id: "o1",
      subject: "Completion",
      start: { dateTime: "2026-12-14T09:30:00.0000000" },
      end: { dateTime: "2026-12-14T10:00:00.0000000" },
    });
    expect(winter?.start).toBe("2026-12-14T09:30:00.000Z");
    const summer = normaliseOutlookEvent({
      id: "o2",
      subject: "Hearing",
      start: { dateTime: "2026-07-14T09:30:00.0000000" },
      end: { dateTime: "2026-07-14T10:00:00.0000000" },
    });
    expect(summer?.start).toBe("2026-07-14T08:30:00.000Z");
  });

  it("takes the Teams join link", () => {
    const e = normaliseOutlookEvent({
      id: "o3",
      subject: "Teams",
      start: { dateTime: "2026-12-14T09:00:00" },
      end: { dateTime: "2026-12-14T10:00:00" },
      onlineMeeting: { joinUrl: "https://teams.microsoft.com/l/meetup-join/abc" },
    });
    expect(e?.platform).toBe("teams");
    expect(e?.meetingUrl).toBe("https://teams.microsoft.com/l/meetup-join/abc");
  });

  it("reads all-day, free and tentative", () => {
    const e = normaliseOutlookEvent({
      id: "o4",
      subject: "Bank holiday",
      isAllDay: true,
      showAs: "free",
      start: { dateTime: "2026-12-25T00:00:00.0000000" },
      end: { dateTime: "2026-12-26T00:00:00.0000000" },
    });
    expect(e).toMatchObject({ allDay: true, startDate: "2026-12-25", endDate: "2026-12-26", free: true });
    const t = normaliseOutlookEvent({
      id: "o5",
      showAs: "tentative",
      start: { dateTime: "2026-12-14T09:00:00" },
      end: { dateTime: "2026-12-14T10:00:00" },
    });
    expect(t?.tentative).toBe(true);
  });

  it("drops cancelled and declined events", () => {
    const base = { start: { dateTime: "2026-12-14T09:00:00" }, end: { dateTime: "2026-12-14T10:00:00" } };
    expect(normaliseOutlookEvent({ id: "o6", isCancelled: true, ...base })).toBeNull();
    expect(normaliseOutlookEvent({ id: "o7", responseStatus: { response: "declined" }, ...base })).toBeNull();
  });
});

describe("sortCalendarEvents", () => {
  it("puts all-day events first, then by start", () => {
    const ev = (id: string, start: string, allDay = false) =>
      ({ id, start, end: start, allDay }) as CalendarViewEvent;
    const sorted = sortCalendarEvents([ev("b", "2026-12-14T11:00:00Z"), ev("a", "2026-12-14T09:00:00Z"), ev("d", "2026-12-14T00:00:00Z", true)]);
    expect(sorted.map((e) => e.id)).toEqual(["d", "a", "b"]);
  });
});

describe("layoutDayEvents", () => {
  const ev = (id: string, s: string, e: string) => ({ id, start: `2026-12-14T${s}:00Z`, end: `2026-12-14T${e}:00Z` });

  it("keeps separate events full width", () => {
    const out = layoutDayEvents([ev("a", "09:00", "10:00"), ev("b", "10:00", "11:00")]);
    expect(out.map((p) => [p.event.id, p.column, p.columns])).toEqual([["a", 0, 1], ["b", 0, 1]]);
  });

  it("shares the width between overlapping events and reuses free columns", () => {
    const out = layoutDayEvents([
      ev("a", "09:00", "11:00"),
      ev("b", "09:30", "10:00"),
      ev("c", "10:00", "10:30"),
      ev("d", "12:00", "13:00"),
    ]);
    const byId = Object.fromEntries(out.map((p) => [p.event.id, [p.column, p.columns]]));
    expect(byId).toEqual({ a: [0, 2], b: [1, 2], c: [1, 2], d: [0, 1] });
  });
});
