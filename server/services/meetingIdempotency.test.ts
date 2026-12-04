import { describe, it, expect } from "vitest";
import {
  googleEventIdForScheduleRequest,
  isGoogleEventAlreadyExistsError,
  SCHEDULE_IDEMPOTENCY_KEY_PATTERN,
} from "./meetingIdempotency";

describe("googleEventIdForScheduleRequest", () => {
  it("is stable for the same user and key", () => {
    expect(googleEventIdForScheduleRequest("u1", "k".repeat(20))).toBe(
      googleEventIdForScheduleRequest("u1", "k".repeat(20)),
    );
  });
  it("differs between users with the same key", () => {
    expect(googleEventIdForScheduleRequest("u1", "k".repeat(20))).not.toBe(
      googleEventIdForScheduleRequest("u2", "k".repeat(20)),
    );
  });
  it("only uses characters Google Calendar accepts in an event id", () => {
    expect(googleEventIdForScheduleRequest("user", "abc-123-def-456-ghi")).toMatch(/^[a-v0-9]{5,1024}$/);
  });
});

describe("isGoogleEventAlreadyExistsError", () => {
  it("recognises Google's 409 shapes", () => {
    expect(isGoogleEventAlreadyExistsError({ code: 409 })).toBe(true);
    expect(isGoogleEventAlreadyExistsError({ response: { status: 409 } })).toBe(true);
    expect(isGoogleEventAlreadyExistsError({ code: 400 })).toBe(false);
    expect(isGoogleEventAlreadyExistsError(null)).toBe(false);
  });
});

describe("SCHEDULE_IDEMPOTENCY_KEY_PATTERN", () => {
  it("accepts a UUID plus fingerprint and rejects junk", () => {
    expect(SCHEDULE_IDEMPOTENCY_KEY_PATTERN.test("3f2b9c1e-6a7d-4b8e-9f00-123456789abc-0123456789abcdef")).toBe(true);
    expect(SCHEDULE_IDEMPOTENCY_KEY_PATTERN.test("short")).toBe(false);
    expect(SCHEDULE_IDEMPOTENCY_KEY_PATTERN.test("x".repeat(20) + "; drop")).toBe(false);
  });
});
