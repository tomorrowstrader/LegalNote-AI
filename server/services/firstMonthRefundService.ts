import { getUncachableStripeClient } from "../stripeClient";
import { firstMonthRefundStatus, type FirstMonthRefundStatus } from "@shared/firstMonthRefund";

export type FirstPayment = {
  invoiceId: string;
  paymentIntentId: string | null;
  paidAt: Date;
  amountPaid: number;
  amountRefunded: number;
  currency: string;
};

/** The subscription's earliest paid invoice and how much of its payment has been refunded. */
export async function getFirstPayment(subscriptionId: string): Promise<FirstPayment | null> {
  const stripe = await getUncachableStripeClient();
  const invoices = await stripe.invoices.list({ subscription: subscriptionId, status: "paid", limit: 100 });
  const paidInvoices = invoices.data.filter((i) => (i.amount_paid ?? 0) > 0);
  if (!paidInvoices.length) return null;
  const first = paidInvoices.reduce((a, b) => (a.created <= b.created ? a : b));

  let paymentIntentId: string | null = null;
  const payments = await stripe.invoicePayments.list({ invoice: first.id!, limit: 10 });
  for (const p of payments.data) {
    const pi = p.payment?.payment_intent;
    if (p.status === "paid" && pi) { paymentIntentId = typeof pi === "string" ? pi : pi.id; break; }
  }

  let amountRefunded = 0;
  if (paymentIntentId) {
    const refunds = await stripe.refunds.list({ payment_intent: paymentIntentId, limit: 100 });
    amountRefunded = refunds.data
      .filter((r) => r.status === "succeeded" || r.status === "pending")
      .reduce((sum, r) => sum + (r.amount ?? 0), 0);
  }

  const paidAtSeconds = first.status_transitions?.paid_at ?? first.created;
  return {
    invoiceId: first.id!,
    paymentIntentId,
    paidAt: new Date(paidAtSeconds * 1000),
    amountPaid: first.amount_paid ?? 0,
    amountRefunded,
    currency: first.currency,
  };
}

export async function getFirstMonthRefundStatus(subscriptionId: string, now = new Date()): Promise<{ payment: FirstPayment | null; status: FirstMonthRefundStatus }> {
  const payment = await getFirstPayment(subscriptionId);
  const status = firstMonthRefundStatus({
    firstPaidAt: payment?.paidAt ?? null,
    amountPaid: payment?.amountPaid ?? 0,
    amountRefunded: payment?.amountRefunded ?? 0,
    now,
  });
  return { payment, status };
}

/** Refunds the rest of the first payment and, if asked, cancels the subscription straight away. */
export async function refundFirstMonth(opts: { subscriptionId: string; firmId: string; adminUserId: string; reason: string; cancelSubscription: boolean }) {
  const { payment, status } = await getFirstMonthRefundStatus(opts.subscriptionId);
  if (!status.eligible || !payment) {
    const reason = status.eligible ? "no_paid_invoice" : status.reason;
    return { ok: false as const, reason };
  }
  if (!payment.paymentIntentId) return { ok: false as const, reason: "no_payment_found" };

  const stripe = await getUncachableStripeClient();
  const refund = await stripe.refunds.create(
    {
      payment_intent: payment.paymentIntentId,
      amount: status.refundable,
      reason: "requested_by_customer",
      metadata: { kind: "first_month_promise", firmId: opts.firmId, adminUserId: opts.adminUserId, note: opts.reason.slice(0, 450) },
    },
    { idempotencyKey: `first-month-refund:${payment.invoiceId}` },
  );

  let canceled = false;
  if (opts.cancelSubscription) {
    await stripe.subscriptions.cancel(opts.subscriptionId, { prorate: false });
    canceled = true;
  }
  return { ok: true as const, refundId: refund.id, amount: status.refundable, currency: payment.currency, invoiceId: payment.invoiceId, canceled };
}
