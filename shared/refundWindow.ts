/**
 * First-month refund (Jazz, 3 Dec 2026): a firm may cancel and have its first payment refunded
 * within 30 days of that payment. Days are London calendar days, and the 30th day is included.
 */

import { DateTime } from "luxon";

export const REFUND_WINDOW_DAYS = 30;
const ZONE = "Europe/London";

/** Last London calendar day on which the refund can be taken. */
export function refundWindowLastDay(firstPaidAt: Date | string): DateTime {
  const paid = firstPaidAt instanceof Date ? firstPaidAt : new Date(firstPaidAt);
  return DateTime.fromJSDate(paid, { zone: ZONE }).startOf("day").plus({ days: REFUND_WINDOW_DAYS });
}

export type RefundEligibility =
  | { eligible: true; lastDay: string }
  | { eligible: false; reason: "not_paid" | "already_refunded" | "window_closed"; lastDay?: string };

export function refundEligibility(
  firm: { firstPaidAt?: Date | string | null; refundedAt?: Date | string | null },
  now: Date = new Date(),
): RefundEligibility {
  if (firm.refundedAt) return { eligible: false, reason: "already_refunded" };
  if (!firm.firstPaidAt) return { eligible: false, reason: "not_paid" };
  const paid = firm.firstPaidAt instanceof Date ? firm.firstPaidAt : new Date(firm.firstPaidAt);
  if (Number.isNaN(paid.getTime())) return { eligible: false, reason: "not_paid" };
  const last = refundWindowLastDay(paid);
  const lastDay = last.toISODate()!;
  const today = DateTime.fromJSDate(now, { zone: ZONE }).startOf("day");
  if (today > last) return { eligible: false, reason: "window_closed", lastDay };
  return { eligible: true, lastDay };
}

/** "3 January 2027" for display. */
export function formatRefundLastDay(lastDay: string): string {
  return DateTime.fromISO(lastDay, { zone: ZONE }).toFormat("d MMMM yyyy");
}
