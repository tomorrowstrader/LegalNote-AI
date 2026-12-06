import { beforeEach, describe, expect, it, vi } from "vitest";

const { storageMock, listMock } = vi.hoisted(() => ({
  storageMock: {
    getCalendarIntegration: vi.fn(async (_u: string, provider: string) =>
      provider === "google" ? { accessToken: "test-token", expiresAt: new Date(Date.now() + 3_600_000) } : undefined,
    ),
    createScheduledMeeting: vi.fn(async (m: { calendarEventId: string; startTime: Date }) => ({ id: m.calendarEventId, ...m })),
  },
  listMock: vi.fn(),
}));

vi.mock("../storage", () => ({ storage: storageMock }));
vi.mock("./recallService", () => ({ recallService: {} }));
vi.mock("../email", () => ({
  sendPreConsentEmail: vi.fn(),
  sendMeetingReminderEmail: vi.fn(),
  sendClientMeetingReminderEmail: vi.fn(),
  publicFacingDisplayName: vi.fn(),
}));
vi.mock("googleapis", () => ({
  google: {
    auth: { OAuth2: class { setCredentials() {} } },
    calendar: () => ({ events: { list: listMock } }),
  },
}));

import { CALENDAR_LOOKBACK_HOURS, meetingSchedulerService, mergeCalendarWindows } from "./meetingSchedulerService";

const event = (id: string, start: Date) => ({
  id,
  summary: `Meeting ${id}`,
  start: { dateTime: start.toISOString() },
  end: { dateTime: new Date(start.getTime() + 30 * 60_000).toISOString() },
});

describe("mergeCalendarWindows", () => {
  it("keeps the event that spans now once", () => {
    expect(mergeCalendarWindows([{ id: "a" }, { id: "b" }], [{ id: "b" }, { id: "c" }]).map((e) => e.id)).toEqual(["a", "b", "c"]);
  });
});

describe("calendar look-back", () => {
  beforeEach(() => {
    listMock.mockReset();
    storageMock.createScheduledMeeting.mockClear();
  });

  it("reads meetings that already happened in their own request, leaving all 50 upcoming slots", async () => {
    const now = Date.now();
    listMock.mockImplementation(async (q: { timeMin: string; timeMax: string; maxResults: number }) => {
      const past = new Date(q.timeMax).getTime() <= now + 5_000;
      return { data: { items: past ? [event("in-person-this-morning", new Date(now - 4 * 3_600_000))] : [event("tomorrow", new Date(now + 86_400_000))] } };
    });

    const meetings = await meetingSchedulerService.pollCalendarMeetings("user-1");

    expect(meetings.map((m) => m.id).sort()).toEqual(["in-person-this-morning", "tomorrow"]);
    const ahead = listMock.mock.calls.find(([q]) => new Date(q.timeMax).getTime() > now + 5_000)![0];
    const past = listMock.mock.calls.find(([q]) => new Date(q.timeMax).getTime() <= now + 5_000)![0];
    expect(ahead.maxResults).toBe(50);
    expect(now - new Date(past.timeMin).getTime()).toBeGreaterThanOrEqual(CALENDAR_LOOKBACK_HOURS * 3_600_000 - 5_000);
    // Stored like any synced meeting: no bot, consent pending.
    const stored = storageMock.createScheduledMeeting.mock.calls.map(([m]) => m).find((m: any) => m.calendarEventId === "in-person-this-morning") as any;
    expect(stored.autoRecordEnabled).toBe(false);
  });

  it("still syncs upcoming meetings when the look-back fails", async () => {
    const now = Date.now();
    listMock.mockImplementation(async (q: { timeMax: string }) => {
      if (new Date(q.timeMax).getTime() <= now + 5_000) throw new Error("rate limited");
      return { data: { items: [event("tomorrow", new Date(now + 86_400_000))] } };
    });
    const meetings = await meetingSchedulerService.pollCalendarMeetings("user-1");
    expect(meetings.map((m) => m.id)).toEqual(["tomorrow"]);
  });
});
