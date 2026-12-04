/**
 * The first-month promise: "If LegalNote isn't right for your firm in the first month, we'll refund that month."
 * Admin-only. The refund window runs for 30 days from the firm's first paid invoice.
 */
export const FIRST_MONTH_REFUND_WINDOW_DAYS = 30;

export type FirstMonthRefundInput = {
  firstPaidAt: Date | null;
  amountPaid: number; // pence
  amountRefunded: number; // pence already refunded on that payment
  now: Date;
};

export type FirstMonthRefundStatus =
  | { eligible: true; refundable: number; windowEndsAt: Date; daysLeft: number }
  | { eligible: false; reason: "no_paid_invoice" | "already_refunded" | "window_closed" | "nothing_paid"; windowEndsAt: Date | null };

export function firstMonthRefundStatus(input: FirstMonthRefundInput): FirstMonthRefundStatus {
  if (!input.firstPaidAt) return { eligible: false, reason: "no_paid_invoice", windowEndsAt: null };
  const windowEndsAt = new Date(input.firstPaidAt.getTime() + FIRST_MONTH_REFUND_WINDOW_DAYS * 86_400_000);
  if (input.amountPaid <= 0) return { eligible: false, reason: "nothing_paid", windowEndsAt };
  const refundable = input.amountPaid - input.amountRefunded;
  if (refundable <= 0) return { eligible: false, reason: "already_refunded", windowEndsAt };
  if (input.now.getTime() > windowEndsAt.getTime()) return { eligible: false, reason: "window_closed", windowEndsAt };
  const daysLeft = Math.max(0, Math.ceil((windowEndsAt.getTime() - input.now.getTime()) / 86_400_000));
  return { eligible: true, refundable, windowEndsAt, daysLeft };
}
