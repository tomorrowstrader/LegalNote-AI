import { describe, it, expect } from "vitest";
import { isCalendarTokenExpiredError } from "./calendarTokenErrors";

describe("isCalendarTokenExpiredError", () => {
  it("spots a revoked or expired Google sign-in", () => {
    expect(isCalendarTokenExpiredError("invalid_grant")).toBe(true);
    expect(isCalendarTokenExpiredError("Token has been expired or revoked.")).toBe(true);
  });
  it("spots an expired Microsoft refresh token", () => {
    expect(isCalendarTokenExpiredError("AADSTS700082: The refresh token has expired")).toBe(true);
  });
  it("leaves other calendar errors alone", () => {
    expect(isCalendarTokenExpiredError("Google Calendar timed out while creating a Meet link.")).toBe(false);
    expect(isCalendarTokenExpiredError("AADSTS500014: service principal disabled")).toBe(false);
    expect(isCalendarTokenExpiredError(undefined)).toBe(false);
  });
});
