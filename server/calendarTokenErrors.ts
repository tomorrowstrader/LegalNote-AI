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
    /AADSTS(700082|70008|50173|50076|50078)\b/.test(error)
  );
}
