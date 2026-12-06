import { describe, expect, it } from "vitest";
import { isNotificationStillUseful } from "./notificationFreshness";

const now = new Date("2026-12-06T21:00:00Z");
const ago = (h: number) => new Date(now.getTime() - h * 3600_000).toISOString();

describe("isNotificationStillUseful", () => {
  it("drops a meeting reminder once the meeting has passed", () => {
    expect(isNotificationStillUseful({ type: "meeting_reminder", createdAt: ago(1) }, now)).toBe(true);
    expect(isNotificationStillUseful({ type: "meeting_reminder", createdAt: ago(11) }, now)).toBe(false);
  });

  it("drops read notifications after three days", () => {
    expect(isNotificationStillUseful({ type: "document_generated", createdAt: ago(48), readAt: ago(40) }, now)).toBe(true);
    expect(isNotificationStillUseful({ type: "document_generated", createdAt: ago(24 * 6), readAt: ago(24 * 5) }, now)).toBe(false);
  });

  it("keeps unread notifications for two weeks", () => {
    expect(isNotificationStillUseful({ type: "meeting_recording_failed", createdAt: ago(24 * 6) }, now)).toBe(true);
    expect(isNotificationStillUseful({ type: "meeting_recording_failed", createdAt: ago(24 * 15) }, now)).toBe(false);
  });

  it("keeps anything with an unreadable date", () => {
    expect(isNotificationStillUseful({ type: "x", createdAt: "not a date" }, now)).toBe(true);
  });
});
