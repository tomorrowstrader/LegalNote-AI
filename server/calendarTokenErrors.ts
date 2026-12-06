/**
 * True when a calendar provider refused the saved sign-in: the refresh token was
 * revoked, expired, or the user changed their password. The only fix is for the
 * user to reconnect the calendar in Settings, so the API must say so plainly.
 */
export function isCalendarTokenExpiredError(error: string | null | undefined): boolean {
  if (!error) return false;
  return (
    error.includes("invalid_grant") ||
    error.includes("Token has been expired") ||
    error.includes("Token has been revoked") ||
    // Microsoft: refresh token expired or revoked
    // Microsoft: refresh token expired or revoked, consent withdrawn, or MFA now required
    /AADSTS(700082|70008|50173|50076|50078|65001)\b/.test(error)
  );
}

/**
 * True when Microsoft has switched Outlook off for the connected account: the
 * Microsoft 365 subscription ended, or the organisation disabled Exchange or the app.
 * Reconnecting won't help until that account has Outlook again.
 */
export function isOutlookUnavailableError(error: string | null | undefined): boolean {
  if (!error) return false;
  return (
    /AADSTS(500014|7000112|50020|53003)\b/.test(error) ||
    error.includes("MailboxNotEnabledForRESTAPI") ||
    error.includes("MailboxNotSupportedForRESTAPI")
  );
}

/** A plain-English reason a calendar couldn't be read, for the solicitor. */
export function calendarSyncFailureMessage(provider: "google" | "outlook", error: string): string {
  const name = provider === "google" ? "Google" : "Outlook";
  if (provider === "outlook" && isOutlookUnavailableError(error)) {
    return "Outlook isn't available on the Microsoft account you connected. Its Microsoft 365 subscription may have ended, or your IT team has turned it off. Disconnect Outlook in Settings, or ask IT to restore it.";
  }
  if (isCalendarTokenExpiredError(error)) {
    return `Your ${name} Calendar connection has expired. Reconnect it in Settings.`;
  }
  return `LegalNote couldn't read your ${name} Calendar just now. Please try again shortly.`;
}

/**
 * Why a calendar connection stopped working for good, as stored on the connection.
 * - "expired": the saved sign-in was revoked or expired. Reconnecting fixes it.
 * - "outlook_unavailable": Microsoft switched Outlook off for that account (subscription
 *   lapsed, or the organisation's admin disabled the app). Reconnecting won't help until
 *   IT restores it.
 */
export type CalendarAuthFailureReason = "expired" | "outlook_unavailable";

/**
 * Sorts a calendar sign-in error into a permanent failure (the user has to act) or
 * null (timeouts, rate limits, outages and anything unknown, which keep retrying).
 */
export function classifyCalendarAuthFailure(
  provider: "google" | "outlook",
  error: string | null | undefined,
): CalendarAuthFailureReason | null {
  if (!error) return null;
  if (provider === "outlook" && isOutlookUnavailableError(error)) return "outlook_unavailable";
  if (isCalendarTokenExpiredError(error)) return "expired";
  return null;
}
