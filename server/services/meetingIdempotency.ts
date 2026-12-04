import crypto from "crypto";

/**
 * One "Schedule" click in the New meeting dialog carries an idempotency key. If the
 * browser never hears back (proxy 502/504, a deploy, a dropped connection) and the
 * solicitor clicks again, the retry carries the same key, so it lands on the same
 * Google Calendar event and the same LegalNote meeting instead of making a second one.
 */
export const SCHEDULE_IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9-]{16,80}$/;

/**
 * Google Calendar lets the caller choose the event id: lowercase a-v and 0-9,
 * 5 to 1024 characters. A hex digest only uses 0-9 and a-f, so it always fits.
 * The user id is mixed in so two users can never collide on one id.
 */
export function googleEventIdForScheduleRequest(userId: string, idempotencyKey: string): string {
  const digest = crypto
    .createHash("sha256")
    .update(`legalnote-schedule:${userId}:${idempotencyKey}`)
    .digest("hex");
  return `ln${digest.slice(0, 40)}`;
}

/** Google answers 409 when an event with the chosen id already exists. */
export function isGoogleEventAlreadyExistsError(error: unknown): boolean {
  const e = error as {
    code?: number | string;
    status?: number;
    response?: { status?: number };
  } | null;
  if (!e) return false;
  return e.code === 409 || e.code === "409" || e.status === 409 || e.response?.status === 409;
}
