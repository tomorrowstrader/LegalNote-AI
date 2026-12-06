import { beforeEach, describe, expect, it, vi } from "vitest";

const { storageMock, stripeMock, acceptanceMock } = vi.hoisted(() => ({
  storageMock: {
    getUser: vi.fn(),
    getFirm: vi.fn(),
    updateFirm: vi.fn(async (_id: string, u: unknown) => u),
    getFirmByStripeCustomerId: vi.fn(async () => undefined),
    createAuditLog: vi.fn(async () => ({ id: "audit-1" })),
    findRefundedFirmBySraNumber: vi.fn(async () => undefined),
  },
  stripeMock: {
    subscriptions: { retrieve: vi.fn(), list: vi.fn(), cancel: vi.fn(async () => ({})), update: vi.fn() },
    invoices: { retrieve: vi.fn() },
    refunds: { create: vi.fn(async () => ({ id: "re_1", amount: 39600, currency: "gbp" })) },
    prices: { retrieve: vi.fn() },
  },
  acceptanceMock: { getSubscriptionAcceptanceForFirm: vi.fn() },
}));

vi.mock("./storage", () => ({ storage: storageMock }));
vi.mock("./stripeClient", () => ({
  getUncachableStripeClient: async () => stripeMock,
  getStripeSync: async () => ({ processWebhook: vi.fn() }),
}));
vi.mock("./services/legalAcceptanceService", () => ({
  getSubscriptionAcceptanceForFirm: acceptanceMock.getSubscriptionAcceptanceForFirm,
  acceptSubscriptionInApp: vi.fn(),
}));

import { handleFirmBillingEvent } from "./webhookHandlers";
import { cancelAndRefundFirstPayment, RefundError } from "./services/firmBillingService";
import { assertSelfServeCheckoutAllowed, confirmCheckoutSession, SignupError } from "./services/selfServeSignupService";
import { firmHasPaidAccess } from "@shared/evaluationAccess";
import { selfServeFirmHasAccess } from "@shared/selfServeSignup";

const firmRow = (over: Record<string, unknown> = {}) => ({
  id: "f1",
  name: "Smith & Co",
  sraNumber: "123456",
  selfServeSignupAt: new Date("2027-01-01"),
  stripeCustomerId: "cus_1",
  stripeSubscriptionId: "sub_1",
  subscriptionStatus: "active",
  firstPaidAt: new Date("2027-01-10T15:00:00Z"),
  firstInvoiceId: "in_1",
  refundedAt: null,
  convertedAt: null,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  storageMock.updateFirm.mockImplementation(async (_id: string, u: unknown) => u);
});

describe("webhook activation", () => {
  it("checkout.session.completed activates the firm", async () => {
    storageMock.getFirm.mockResolvedValue(firmRow({ subscriptionStatus: null, stripeSubscriptionId: null }));
    stripeMock.subscriptions.retrieve.mockResolvedValue({ id: "sub_1", status: "active", items: { data: [{ quantity: 3 }] }, metadata: {} });

    await handleFirmBillingEvent("checkout.session.completed", {
      mode: "subscription",
      metadata: { firmId: "f1", plan: "boutique" },
      subscription: "sub_1",
      customer: "cus_1",
    });

    const updates = storageMock.updateFirm.mock.calls[0][1] as Record<string, unknown>;
    expect(updates).toMatchObject({ subscriptionStatus: "active", stripeSubscriptionId: "sub_1", seatLimit: 3 });
    expect(firmHasPaidAccess(updates as { subscriptionStatus: string })).toBe(true);
  });

  it("invoice.paid for the first invoice opens the refund window, once", async () => {
    storageMock.getFirm.mockResolvedValue(firmRow({ firstPaidAt: null, firstInvoiceId: null }));
    const invoice = {
      id: "in_1",
      billing_reason: "subscription_create",
      status_transitions: { paid_at: Date.parse("2027-01-10T15:00:00Z") / 1000 },
      parent: { subscription_details: { subscription: "sub_1", metadata: { firmId: "f1" } } },
    };
    await handleFirmBillingEvent("invoice.paid", invoice);
    expect(storageMock.updateFirm).toHaveBeenCalledWith("f1", {
      firstPaidAt: new Date("2027-01-10T15:00:00Z"),
      firstInvoiceId: "in_1",
    });

    // Renewals never move the window.
    storageMock.updateFirm.mockClear();
    await handleFirmBillingEvent("invoice.paid", { ...invoice, id: "in_2", billing_reason: "subscription_cycle" });
    expect(storageMock.updateFirm).not.toHaveBeenCalled();

    // Nor does a replayed first invoice once recorded.
    storageMock.getFirm.mockResolvedValue(firmRow());
    await handleFirmBillingEvent("invoice.paid", invoice);
    expect(storageMock.updateFirm).not.toHaveBeenCalled();
  });

  it("customer.subscription.deleted ends access", async () => {
    storageMock.getFirm.mockResolvedValue(firmRow());
    await handleFirmBillingEvent("customer.subscription.deleted", {
      id: "sub_1",
      status: "active",
      metadata: { firmId: "f1" },
      customer: "cus_1",
      items: { data: [{ quantity: 3 }] },
    });
    const updates = storageMock.updateFirm.mock.calls[0][1] as { subscriptionStatus: string };
    expect(updates.subscriptionStatus).toBe("canceled");
    expect(selfServeFirmHasAccess(updates.subscriptionStatus)).toBe(false);
  });
});

describe("self-serve checkout gate", () => {
  const ORIGINAL = process.env.SELF_SERVE_SIGNUP_ENABLED;
  beforeEach(() => {
    process.env.SELF_SERVE_SIGNUP_ENABLED = ORIGINAL;
  });

  it("is closed while the Subscription Agreement is the placeholder, even when switched on", async () => {
    process.env.SELF_SERVE_SIGNUP_ENABLED = "true";
    await expect(assertSelfServeCheckoutAllowed(firmRow() as any)).rejects.toMatchObject({ code: "SIGNUP_CLOSED" });
  });

  it("does not apply to firms that didn't sign up online", async () => {
    await expect(assertSelfServeCheckoutAllowed(firmRow({ selfServeSignupAt: null }) as any)).resolves.toBeUndefined();
  });
});

describe("first-month cancel and refund", () => {
  const paidInvoice = {
    id: "in_1",
    customer: "cus_1",
    created: Date.parse("2027-01-10T15:00:00Z") / 1000,
    status_transitions: { paid_at: Date.parse("2027-01-10T15:00:00Z") / 1000 },
    amount_paid: 39600,
    currency: "gbp",
    payments: { data: [{ status: "paid", payment: { type: "payment_intent", payment_intent: "pi_1" } }] },
  };

  it("refunds the first invoice, cancels now and writes an audit entry", async () => {
    storageMock.getFirm.mockResolvedValue(firmRow());
    stripeMock.invoices.retrieve.mockResolvedValue(paidInvoice);

    const result = await cancelAndRefundFirstPayment({
      firmId: "f1",
      userId: "u1",
      now: new Date("2027-02-01T10:00:00Z"),
      stripe: stripeMock,
    });

    expect(result).toEqual({ refundId: "re_1", amount: 39600, currency: "gbp" });
    expect(stripeMock.refunds.create).toHaveBeenCalledWith(
      expect.objectContaining({ payment_intent: "pi_1", reason: "requested_by_customer" }),
      { idempotencyKey: "first-month-refund-f1-in_1" },
    );
    expect(stripeMock.subscriptions.cancel).toHaveBeenCalledWith("sub_1", { prorate: false, invoice_now: false });
    expect(storageMock.updateFirm).toHaveBeenCalledWith("f1", expect.objectContaining({ subscriptionStatus: "canceled" }));
    expect(storageMock.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "subscription_cancelled_with_refund",
        userId: "u1",
        metadata: expect.objectContaining({ firmId: "f1", refundId: "re_1", amount: 39600 }),
      }),
    );
  });

  it("is refused after day 30, and touches nothing in Stripe", async () => {
    storageMock.getFirm.mockResolvedValue(firmRow());
    await expect(
      cancelAndRefundFirstPayment({ firmId: "f1", userId: "u1", now: new Date("2027-02-10T12:00:00Z"), stripe: stripeMock }),
    ).rejects.toMatchObject({ code: "REFUND_WINDOW_CLOSED" });
    expect(stripeMock.refunds.create).not.toHaveBeenCalled();
    expect(stripeMock.subscriptions.cancel).not.toHaveBeenCalled();
  });

  it("is refused a second time", async () => {
    storageMock.getFirm.mockResolvedValue(firmRow({ refundedAt: new Date("2027-01-20") }));
    await expect(
      cancelAndRefundFirstPayment({ firmId: "f1", userId: "u1", now: new Date("2027-01-25T12:00:00Z"), stripe: stripeMock }),
    ).rejects.toBeInstanceOf(RefundError);
    expect(stripeMock.refunds.create).not.toHaveBeenCalled();
  });

  it("is refused when another firm with the same SRA number already took the refund", async () => {
    storageMock.getFirm.mockResolvedValue(firmRow());
    storageMock.findRefundedFirmBySraNumber.mockResolvedValueOnce({ id: "f0" } as any);
    await expect(
      cancelAndRefundFirstPayment({ firmId: "f1", userId: "u1", now: new Date("2027-01-25T12:00:00Z"), stripe: stripeMock }),
    ).rejects.toMatchObject({ code: "REFUND_ALREADY_REFUNDED" });
    expect(storageMock.findRefundedFirmBySraNumber).toHaveBeenCalledWith("123456", "f1");
    expect(stripeMock.refunds.create).not.toHaveBeenCalled();
  });

  it("trusts Stripe's own payment date over ours", async () => {
    // Our column says 20 Jan, but Stripe says the invoice was paid on 1 Dec.
    storageMock.getFirm.mockResolvedValue(firmRow({ firstPaidAt: new Date("2027-01-20T10:00:00Z") }));
    stripeMock.invoices.retrieve.mockResolvedValue({
      ...paidInvoice,
      status_transitions: { paid_at: Date.parse("2026-12-01T10:00:00Z") / 1000 },
    });
    await expect(
      cancelAndRefundFirstPayment({ firmId: "f1", userId: "u1", now: new Date("2027-01-25T12:00:00Z"), stripe: stripeMock }),
    ).rejects.toMatchObject({ code: "REFUND_WINDOW_CLOSED" });
    expect(stripeMock.refunds.create).not.toHaveBeenCalled();
  });

  it("refuses an invoice that belongs to another customer", async () => {
    storageMock.getFirm.mockResolvedValue(firmRow());
    stripeMock.invoices.retrieve.mockResolvedValue({ ...paidInvoice, customer: "cus_other" });
    await expect(
      cancelAndRefundFirstPayment({ firmId: "f1", userId: "u1", now: new Date("2027-01-25T12:00:00Z"), stripe: stripeMock }),
    ).rejects.toMatchObject({ code: "REFUND_INVOICE_MISMATCH" });
  });
});

// Keep the SignupError import used (type guard in routes relies on it being exported).
it("exports SignupError for routes", () => {
  expect(new SignupError(400, "X", "y")).toBeInstanceOf(Error);
});

describe("confirming the checkout when Stripe sends the buyer back", () => {
  const confirmStripe = (session: Record<string, unknown>) => ({
    checkout: { sessions: { retrieve: vi.fn(async () => session) } },
    subscriptions: {
      retrieve: vi.fn(async () => ({
        id: "sub_1",
        status: "active",
        items: { data: [{ quantity: 2 }] },
        latest_invoice: "in_1",
      })),
    },
    invoices: {
      retrieve: vi.fn(async () => ({
        id: "in_1",
        status: "paid",
        billing_reason: "subscription_create",
        status_transitions: { paid_at: Date.parse("2027-01-10T15:00:00Z") / 1000 },
      })),
    },
  });

  it("activates the firm and opens the refund window without waiting for the webhook", async () => {
    storageMock.getUser.mockResolvedValue({ id: "u1", firmId: "f1" });
    storageMock.getFirm.mockResolvedValue(firmRow({ subscriptionStatus: null, firstPaidAt: null, firstInvoiceId: null }));
    const stripe = confirmStripe({
      mode: "subscription",
      status: "complete",
      customer: "cus_1",
      subscription: "sub_1",
      metadata: { firmId: "f1", plan: "boutique" },
    });
    await expect(confirmCheckoutSession({ userId: "u1", sessionId: "cs_test_1", stripe })).resolves.toEqual({ active: true });
    expect(storageMock.updateFirm).toHaveBeenCalledWith("f1", expect.objectContaining({ subscriptionStatus: "active", seatLimit: 2 }));
    expect(storageMock.updateFirm).toHaveBeenCalledWith("f1", { firstPaidAt: new Date("2027-01-10T15:00:00Z"), firstInvoiceId: "in_1" });
  });

  it("refuses another firm's checkout session", async () => {
    storageMock.getUser.mockResolvedValue({ id: "u1", firmId: "f1" });
    storageMock.getFirm.mockResolvedValue(firmRow());
    const stripe = confirmStripe({ mode: "subscription", status: "complete", customer: "cus_other", metadata: { firmId: "f2" } });
    await expect(confirmCheckoutSession({ userId: "u1", sessionId: "cs_test_2", stripe })).rejects.toMatchObject({ code: "SESSION_MISMATCH" });
    expect(storageMock.updateFirm).not.toHaveBeenCalled();
  });

  it("does nothing while the checkout isn't complete", async () => {
    storageMock.getUser.mockResolvedValue({ id: "u1", firmId: "f1" });
    storageMock.getFirm.mockResolvedValue(firmRow({ subscriptionStatus: null }));
    const stripe = confirmStripe({ mode: "subscription", status: "open", customer: "cus_1", metadata: { firmId: "f1" } });
    await expect(confirmCheckoutSession({ userId: "u1", sessionId: "cs_test_3", stripe })).resolves.toEqual({ active: false });
    expect(storageMock.updateFirm).not.toHaveBeenCalled();
  });
});
