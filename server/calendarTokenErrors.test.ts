import { describe, it, expect } from "vitest";
import { classifyCalendarAuthFailure, isCalendarTokenExpiredError } from "./calendarTokenErrors";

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

describe("classifyCalendarAuthFailure", () => {
  // As logged by the meeting scheduler in production on 4 Dec 2026.
  const GOOGLE_REVOKED = 'invalid_grant {"error":"invalid_grant","error_description":"Token has been expired or revoked."}';
  const OUTLOOK_TENANT_DISABLED =
    "Microsoft token refresh failed: AADSTS500014: The service principal for resource 'https://outlook.office365.com/' is disabled. This indicate that a subscription within the tenant has lapsed, or that the administrator for this tenant has disabled the application, preventing tokens from being issued for it.";

  it("treats a revoked or expired Google sign-in as permanent", () => {
    expect(classifyCalendarAuthFailure("google", GOOGLE_REVOKED)).toBe("expired");
    expect(classifyCalendarAuthFailure("google", "invalid_grant")).toBe("expired");
  });

  it("treats a disabled Microsoft tenant as Outlook switched off, not an expired sign-in", () => {
    expect(classifyCalendarAuthFailure("outlook", OUTLOOK_TENANT_DISABLED)).toBe("outlook_unavailable");
    expect(classifyCalendarAuthFailure("outlook", "MailboxNotEnabledForRESTAPI")).toBe("outlook_unavailable");
  });

  it("treats expired or withdrawn Microsoft sign-ins as needing a reconnect", () => {
    expect(classifyCalendarAuthFailure("outlook", "Microsoft token refresh failed: AADSTS700082: The refresh token has expired")).toBe("expired");
    expect(classifyCalendarAuthFailure("outlook", "Microsoft token refresh failed: AADSTS65001: The user or administrator has not consented")).toBe("expired");
    expect(classifyCalendarAuthFailure("outlook", "invalid_grant")).toBe("expired");
  });

  it("keeps retrying transient and unknown errors", () => {
    for (const transient of [
      "socket hang up",
      "ETIMEDOUT",
      "Request failed with status code 503",
      "Rate Limit Exceeded",
      "Microsoft token refresh failed: AADSTS90033: A transient error has occurred.",
      "Microsoft token refresh failed: AADSTS50001: some other config problem",
    ]) {
      expect(classifyCalendarAuthFailure("google", transient)).toBeNull();
      expect(classifyCalendarAuthFailure("outlook", transient)).toBeNull();
    }
    expect(classifyCalendarAuthFailure("google", undefined)).toBeNull();
    expect(classifyCalendarAuthFailure("google", "")).toBeNull();
  });

  it("does not match a longer AADSTS code that only starts the same way", () => {
    expect(classifyCalendarAuthFailure("outlook", "AADSTS5000140: something else")).toBeNull();
  });
});
