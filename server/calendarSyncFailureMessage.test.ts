import { describe, expect, it } from "vitest";
import { calendarSyncFailureMessage, isOutlookUnavailableError } from "./calendarTokenErrors";

const TENANT_DISABLED =
  "AADSTS500014: The service principal for resource 'https://outlook.office365.com/' is disabled.";

describe("calendar sync failure messages", () => {
  it("explains a Microsoft account that no longer has Outlook", () => {
    expect(isOutlookUnavailableError(TENANT_DISABLED)).toBe(true);
    const msg = calendarSyncFailureMessage("outlook", TENANT_DISABLED);
    expect(msg).toMatch(/Outlook isn't available on the Microsoft account/);
    expect(msg).not.toMatch(/AADSTS|Trace ID/);
  });

  it("asks for a reconnect when the sign-in expired", () => {
    expect(calendarSyncFailureMessage("google", "invalid_grant")).toBe(
      "Your Google Calendar connection has expired. Reconnect it in Settings.",
    );
  });

  it("never shows raw provider text for anything else", () => {
    expect(calendarSyncFailureMessage("google", "socket hang up")).toBe(
      "LegalNote couldn't read your Google Calendar just now. Please try again shortly.",
    );
  });
});
