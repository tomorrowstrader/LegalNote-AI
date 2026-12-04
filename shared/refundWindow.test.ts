import { describe, expect, it } from "vitest";
import { formatRefundLastDay, refundEligibility, REFUND_WINDOW_DAYS } from "./refundWindow";

describe("first-month refund window (30 London calendar days from the first payment)", () => {
  const paid = new Date("2027-01-10T15:00:00.000Z"); // 10 Jan, London = UTC in winter

  it("is open on the day of payment", () => {
    expect(refundEligibility({ firstPaidAt: paid }, new Date("2027-01-10T16:00:00.000Z"))).toEqual({
      eligible: true,
      lastDay: "2027-02-09",
    });
  });

  it("is open all of day 30 and closed on day 31", () => {
    expect(REFUND_WINDOW_DAYS).toBe(30);
    expect(refundEligibility({ firstPaidAt: paid }, new Date("2027-02-09T23:59:00.000Z")).eligible).toBe(true);
    const after = refundEligibility({ firstPaidAt: paid }, new Date("2027-02-10T00:01:00.000Z"));
    expect(after).toEqual({ eligible: false, reason: "window_closed", lastDay: "2027-02-09" });
  });

  it("counts London days across the clock change", () => {
    // BST starts 28 Mar 2027. 29 Mar 23:30 UTC is 00:30 on 30 Mar in London, so day 0 is 30 Mar.
    const bstPaid = new Date("2027-03-29T23:30:00.000Z");
    const r = refundEligibility({ firstPaidAt: bstPaid }, new Date("2027-03-30T09:00:00.000Z"));
    expect(r).toEqual({ eligible: true, lastDay: "2027-04-29" });
    // A payment late on 27 Mar (GMT) whose window runs across the change still ends on a London day.
    const gmtPaid = new Date("2027-03-27T23:30:00.000Z");
    expect(refundEligibility({ firstPaidAt: gmtPaid }, new Date("2027-04-26T22:59:00.000Z")).eligible).toBe(true);
    expect(refundEligibility({ firstPaidAt: gmtPaid }, new Date("2027-04-26T23:01:00.000Z")).eligible).toBe(false);
  });

  it("is refused once refunded, and before any payment", () => {
    expect(refundEligibility({ firstPaidAt: paid, refundedAt: new Date() })).toEqual({
      eligible: false,
      reason: "already_refunded",
    });
    expect(refundEligibility({ firstPaidAt: null })).toEqual({ eligible: false, reason: "not_paid" });
  });

  it("formats the last day for people", () => {
    expect(formatRefundLastDay("2027-02-09")).toBe("9 February 2027");
  });
});
