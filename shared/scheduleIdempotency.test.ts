import { describe, it, expect } from "vitest";
import { isNoReplyFromServer, scheduleIdempotencyKey } from "./scheduleIdempotency";
import { SCHEDULE_IDEMPOTENCY_KEY_PATTERN } from "../server/services/meetingIdempotency";

const nonce = "3f2b9c1e-6a7d-4b8e-9f00-123456789abc";
const payload = { title: "Call", startTime: "2026-12-04T08:30:00.000Z", attendees: [{ name: "A" }], clientEmail: undefined };

describe("scheduleIdempotencyKey", () => {
  it("repeats for a retry of the same details, whatever the key order", () => {
    const reordered = { attendees: [{ name: "A" }], startTime: payload.startTime, title: "Call" };
    expect(scheduleIdempotencyKey(nonce, payload)).toBe(scheduleIdempotencyKey(nonce, reordered));
  });
  it("changes when the time changes, so an edit is not swallowed by the earlier attempt", () => {
    expect(scheduleIdempotencyKey(nonce, payload)).not.toBe(
      scheduleIdempotencyKey(nonce, { ...payload, startTime: "2026-12-04T09:00:00.000Z" }),
    );
  });
  it("changes when the dialog is opened again", () => {
    expect(scheduleIdempotencyKey(nonce, payload)).not.toBe(
      scheduleIdempotencyKey("a1b2c3d4-0000-4000-8000-000000000000", payload),
    );
  });
  it("is accepted by the server", () => {
    expect(SCHEDULE_IDEMPOTENCY_KEY_PATTERN.test(scheduleIdempotencyKey(nonce, payload))).toBe(true);
  });
});

describe("isNoReplyFromServer", () => {
  it("is true for a proxy page or a dropped connection", () => {
    expect(isNoReplyFromServer("502: <!DOCTYPE html><title>Bad gateway</title>")).toBe(true);
    expect(isNoReplyFromServer("524: error code: 524")).toBe(true);
    expect(isNoReplyFromServer("Failed to fetch")).toBe(true);
  });
  it("is false when LegalNote answered with its own error", () => {
    expect(isNoReplyFromServer('502: {"message":"Failed to create Google calendar event: x"}')).toBe(false);
    expect(isNoReplyFromServer('400: {"message":"Google Calendar timed out"}')).toBe(false);
    expect(isNoReplyFromServer(undefined)).toBe(false);
  });
});
