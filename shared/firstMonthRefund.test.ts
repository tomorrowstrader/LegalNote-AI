import { describe, it, expect } from "vitest";
import { firstMonthRefundStatus } from "./firstMonthRefund";

const paid = new Date("2026-12-01T10:00:00Z");
describe("first-month refund", () => {
  it("is eligible within 30 days of the first payment", () => {
    const s = firstMonthRefundStatus({ firstPaidAt: paid, amountPaid: 29700, amountRefunded: 0, now: new Date("2026-12-20T10:00:00Z") });
    expect(s.eligible).toBe(true);
    if (s.eligible) { expect(s.refundable).toBe(29700); expect(s.daysLeft).toBe(11); }
  });
  it("closes after 30 days", () => {
    const s = firstMonthRefundStatus({ firstPaidAt: paid, amountPaid: 29700, amountRefunded: 0, now: new Date("2026-12-31T10:00:01Z") });
    expect(s).toMatchObject({ eligible: false, reason: "window_closed" });
  });
  it("refunds only what hasn't been refunded", () => {
    const part = firstMonthRefundStatus({ firstPaidAt: paid, amountPaid: 29700, amountRefunded: 9900, now: paid });
    expect(part.eligible && part.refundable).toBe(19800);
    const all = firstMonthRefundStatus({ firstPaidAt: paid, amountPaid: 29700, amountRefunded: 29700, now: paid });
    expect(all).toMatchObject({ eligible: false, reason: "already_refunded" });
  });
  it("needs a paid invoice", () => {
    expect(firstMonthRefundStatus({ firstPaidAt: null, amountPaid: 0, amountRefunded: 0, now: paid })).toMatchObject({ eligible: false, reason: "no_paid_invoice" });
    expect(firstMonthRefundStatus({ firstPaidAt: paid, amountPaid: 0, amountRefunded: 0, now: paid })).toMatchObject({ eligible: false, reason: "nothing_paid" });
  });
});
