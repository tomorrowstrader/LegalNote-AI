import { describe, it, expect, vi, beforeEach } from "vitest";

const insert = vi.fn();
const get = vi.fn();
const patch = vi.fn();
const del = vi.fn();

vi.mock("googleapis", () => ({
  google: {
    auth: { OAuth2: class { setCredentials() {} } },
    calendar: () => ({ events: { insert, get, patch, delete: del } }),
  },
}));
vi.mock("./oauth", () => ({ ensureFreshOutlookToken: vi.fn() }));

const { createMeetingCalendarEvent } = await import("./calendar");

const storage = {
  getCalendarIntegration: vi.fn(async () => ({
    userId: "u1",
    accessToken: "token",
    refreshToken: null,
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  })),
} as any;

const meetEvent = (id: string, status = "confirmed") => ({
  data: { id, status, hangoutLink: "https://meet.google.com/abc-defg-hij" },
});

const baseData = {
  title: "Call",
  startTime: new Date("2026-12-04T08:30:00Z"),
  endTime: new Date("2026-12-04T09:00:00Z"),
  createConference: true,
  attendees: [],
};

beforeEach(() => {
  insert.mockReset();
  get.mockReset();
  patch.mockReset().mockResolvedValue({ data: {} });
  del.mockReset();
});

describe("createMeetingCalendarEvent with a retry of the same click", () => {
  it("sends our chosen event id to Google", async () => {
    insert.mockResolvedValue(meetEvent("lnabc123"));
    const result = await createMeetingCalendarEvent("u1", { ...baseData, googleEventId: "lnabc123" }, storage);
    expect(result).toMatchObject({ success: true, eventId: "lnabc123", meetingPlatform: "meet" });
    expect(insert.mock.calls[0][0].requestBody.id).toBe("lnabc123");
  });

  it("reuses the event an earlier attempt made instead of creating a second one", async () => {
    insert.mockRejectedValue(Object.assign(new Error("The requested identifier already exists."), { code: 409 }));
    get.mockResolvedValue(meetEvent("lnabc123"));
    const result = await createMeetingCalendarEvent("u1", { ...baseData, googleEventId: "lnabc123" }, storage);
    expect(result).toMatchObject({
      success: true,
      eventId: "lnabc123",
      meetingUrl: "https://meet.google.com/abc-defg-hij",
    });
    expect(insert).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith(expect.objectContaining({ eventId: "lnabc123" }));
  });

  it("starts fresh when the earlier event was cancelled", async () => {
    insert
      .mockRejectedValueOnce(Object.assign(new Error("exists"), { code: 409 }))
      .mockResolvedValueOnce(meetEvent("googlechosen"));
    get.mockResolvedValue(meetEvent("lnabc123", "cancelled"));
    const result = await createMeetingCalendarEvent("u1", { ...baseData, googleEventId: "lnabc123" }, storage);
    expect(result).toMatchObject({ success: true, eventId: "googlechosen" });
    expect(insert.mock.calls[1][0].requestBody.id).toBeUndefined();
  });

  it("does not treat a 409 as reusable when no id was chosen", async () => {
    insert.mockRejectedValue(Object.assign(new Error("conflict"), { code: 409 }));
    const result = await createMeetingCalendarEvent("u1", baseData, storage);
    expect(result.success).toBe(false);
    expect(get).not.toHaveBeenCalled();
  });
});
