/**
 * Firm billing helpers - Boutique per-seat conversion from governed evaluation.
 */

import { firmHasPaidAccess } from "@shared/evaluationAccess";
import { chooseBoutiqueTier, type BillingInterval, type BoutiqueTier } from "@shared/boutiqueTier";
import { getUncachableStripeClient } from "../stripeClient";
import { storage } from "../storage";
import { refundEligibility } from "@shared/refundWindow";

/** Live Boutique monthly price created in Stripe (£199 / seat). Override via env if rotated. */
export const BOUTIQUE_MONTHLY_PRICE_ID =
  process.env.STRIPE_BOUTIQUE_MONTHLY_PRICE_ID || "price_1UBe82BRvCfGGlxLHRGgyg2Y";

export const BOUTIQUE_PRODUCT_ID =
  process.env.STRIPE_BOUTIQUE_PRODUCT_ID || "prod_VC2CWCvGOtRQ9g";

export const BOUTIQUE_UNIT_AMOUNT_PENCE = 19900;

export type BoutiquePriceInfo = {
  productId: string;
  priceId: string;
  unitAmount: number;
  currency: string;
  interval: string;
  plan: "boutique";
  /** founding (£99, held 24 months), list (£149), or legacy (the original Boutique price, until the new prices are configured). */
  tier: BoutiqueTier;
};

/** Look up Boutique monthly price (env id first, then Stripe metadata). */
export async function getBoutiqueMonthlyPrice(): Promise<BoutiquePriceInfo> {
  const stripe = await getUncachableStripeClient();
  const priceId = BOUTIQUE_MONTHLY_PRICE_ID;
  try {
    const price = await stripe.prices.retrieve(priceId);
    if (!price.active) throw new Error("Boutique price is inactive");
    return {
      productId: typeof price.product === "string" ? price.product : price.product.id,
      priceId: price.id,
      unitAmount: price.unit_amount ?? BOUTIQUE_UNIT_AMOUNT_PENCE,
      currency: price.currency,
      interval: price.recurring?.interval || "month",
      plan: "boutique",
      tier: "legacy",
    };
  } catch (err) {
    console.warn("[BILLING] Env Boutique price lookup failed, searching by metadata:", err);
    const products = await stripe.products.search({
      query: "metadata['plan']:'boutique' AND active:'true'",
      limit: 1,
    });
    const product = products.data[0];
    if (!product) throw new Error("Boutique product not found in Stripe");
    const prices = await stripe.prices.list({ product: product.id, active: true, limit: 20 });
    const monthly = prices.data.find(
      (p) => p.recurring?.interval === "month" && (p.recurring?.interval_count ?? 1) === 1,
    );
    if (!monthly) throw new Error("Boutique monthly price not found in Stripe");
    return {
      productId: product.id,
      priceId: monthly.id,
      unitAmount: monthly.unit_amount ?? BOUTIQUE_UNIT_AMOUNT_PENCE,
      currency: monthly.currency,
      interval: "month",
      plan: "boutique",
      tier: "legacy",
    };
  }
}

const londonToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());

/**
 * The price a new Boutique subscription gets under the agreed model: founding while the offer is open,
 * otherwise list. Until the new price ids are set in env, this returns the legacy Boutique price unchanged.
 */
let foundingCountCache: { at: number; count: number } | null = null;

/**
 * How many firms hold a founding-price subscription (any status except never-started), counted from
 * Stripe by price, cached for five minutes. If Stripe can't be reached, the last count is used; with
 * no count at all the offer is treated as open, so a checkout never fails over it.
 */
export async function countFoundingFirms(): Promise<number> {
  if (foundingCountCache && Date.now() - foundingCountCache.at < 5 * 60_000) return foundingCountCache.count;
  const ids = [process.env.STRIPE_PRICE_FOUNDING_MONTHLY, process.env.STRIPE_PRICE_FOUNDING_YEARLY].map((v) => v?.trim()).filter((v): v is string => !!v);
  if (!ids.length) return 0;
  try {
    const stripe = await getUncachableStripeClient();
    const customers = new Set<string>();
    for (const price of ids) {
      for await (const sub of stripe.subscriptions.list({ price, status: "all", limit: 100 })) {
        if (sub.status === "incomplete" || sub.status === "incomplete_expired") continue;
        customers.add(typeof sub.customer === "string" ? sub.customer : sub.customer.id);
      }
    }
    foundingCountCache = { at: Date.now(), count: customers.size };
    return customers.size;
  } catch (err) {
    console.warn("[BILLING] Couldn't count founding firms:", err);
    return foundingCountCache?.count ?? 0;
  }
}

/** Forget the cached founding count, so the next checkout counts again (called when a firm activates). */
export function clearFoundingCountCache(): void {
  foundingCountCache = null;
}

export async function getBoutiquePrice(
  interval: BillingInterval = "month",
  opts: { excludeFounding?: boolean } = {},
): Promise<BoutiquePriceInfo> {
  // excludeFounding: a firm whose SRA number already took the first-month refund buys at list price.
  const taken = opts.excludeFounding ? Number.POSITIVE_INFINITY : await countFoundingFirms();
  const choice = chooseBoutiqueTier(process.env, londonToday(), interval, taken);
  if (!choice.priceId) return getBoutiqueMonthlyPrice();
  const stripe = await getUncachableStripeClient();
  try {
    const price = await stripe.prices.retrieve(choice.priceId);
    if (!price.active) throw new Error(`${choice.tier} price is inactive`);
    return {
      productId: typeof price.product === "string" ? price.product : price.product.id,
      priceId: price.id,
      unitAmount: price.unit_amount ?? BOUTIQUE_UNIT_AMOUNT_PENCE,
      currency: price.currency,
      interval: price.recurring?.interval || choice.interval,
      plan: "boutique",
      tier: choice.tier,
    };
  } catch (err) {
    // Never fail a checkout over a misconfigured new price: fall back to the price that works today.
    console.warn(`[BILLING] ${choice.tier} price lookup failed, using the legacy Boutique price:`, err);
    return getBoutiqueMonthlyPrice();
  }
}

/**
 * Resolve a customer-facing promotion/coupon code to a Stripe promotion_code id.
 * Returns null if the code is missing or inactive - callers should surface a clear error.
 */
export async function resolvePromotionCodeId(
  code: string,
): Promise<{ promotionCodeId: string; code: string } | null> {
  const trimmed = code.trim();
  if (!trimmed) return null;
  const stripe = await getUncachableStripeClient();
  const list = await stripe.promotionCodes.list({
    code: trimmed,
    active: true,
    limit: 1,
  });
  const promo = list.data[0];
  if (!promo) return null;
  return { promotionCodeId: promo.id, code: promo.code };
}

export async function ensureFirmStripeCustomer(params: {
  firmId: string;
  email: string;
  name?: string;
  userId: string;
}): Promise<string> {
  const firm = await storage.getFirm(params.firmId);
  if (!firm) throw new Error("Firm not found");
  if (firm.stripeCustomerId) return firm.stripeCustomerId;

  const stripe = await getUncachableStripeClient();
  const customer = await stripe.customers.create({
    email: params.email,
    name: params.name || firm.name,
    metadata: {
      firmId: params.firmId,
      userId: params.userId,
      plan: "boutique",
    },
  });
  await storage.updateFirm(params.firmId, { stripeCustomerId: customer.id });
  return customer.id;
}

export function isPaidSubscriptionStatus(status: string | null | undefined): boolean {
  return firmHasPaidAccess({ subscriptionStatus: status });
}

/** Activate or refresh firm paid access from a Stripe subscription. */
export async function applyFirmSubscriptionFromStripe(params: {
  firmId: string;
  customerId?: string | null;
  subscriptionId: string;
  status: string;
  seatQuantity?: number | null;
  plan?: string | null;
}): Promise<void> {
  const firm = await storage.getFirm(params.firmId);
  if (!firm) {
    console.error("[BILLING] applyFirmSubscriptionFromStripe: firm not found", params.firmId);
    return;
  }

  const paid = isPaidSubscriptionStatus(params.status);
  const updates: Record<string, unknown> = {
    stripeSubscriptionId: params.subscriptionId,
    subscriptionStatus: params.status,
    subscriptionPlan: params.plan || firm.subscriptionPlan || "boutique",
  };
  if (params.customerId) updates.stripeCustomerId = params.customerId;
  if (params.seatQuantity != null && params.seatQuantity > 0) {
    updates.subscriptionSeatQuantity = params.seatQuantity;
    updates.seatLimit = params.seatQuantity;
  }
  if (paid) {
    updates.isEvaluation = false;
    if (!firm.convertedAt) updates.convertedAt = new Date();
  }

  await storage.updateFirm(params.firmId, updates as any);
  console.log(
    `[BILLING] Firm ${params.firmId} subscription ${params.subscriptionId} → ${params.status} (paid=${paid})`,
  );
}

/** Find firmId from Stripe object metadata or customer metadata. */
export async function resolveFirmIdFromStripeObject(obj: {
  metadata?: Record<string, string> | null;
  customer?: string | { id?: string } | null;
}): Promise<string | null> {
  const fromMeta = obj.metadata?.firmId;
  if (fromMeta) return fromMeta;

  const customerId =
    typeof obj.customer === "string" ? obj.customer : obj.customer?.id || null;
  if (!customerId) return null;

  // Prefer firm row with this customer id
  const firm = await storage.getFirmByStripeCustomerId(customerId);
  if (firm?.id) return firm.id;

  const stripe = await getUncachableStripeClient();
  const customer = await stripe.customers.retrieve(customerId);
  if (customer.deleted) return null;
  return (customer.metadata?.firmId as string) || null;
}

/**
 * Record the first paid subscription invoice. Only the first one counts: it starts the 30-day
 * first-month refund window and is the invoice that window refunds.
 */
export async function recordFirstPayment(params: {
  firmId: string;
  invoiceId: string;
  paidAt: Date;
}): Promise<void> {
  const firm = await storage.getFirm(params.firmId);
  if (!firm || firm.firstPaidAt) return;
  await storage.updateFirm(params.firmId, {
    firstPaidAt: params.paidAt,
    firstInvoiceId: params.invoiceId,
  });
}

export class RefundError extends Error {
  constructor(public readonly statusCode: number, public readonly code: string, message: string) {
    super(message);
    this.name = "RefundError";
  }
}

/** Minimal Stripe surface used by the refund, so it can be tested without Stripe. */
export type RefundStripe = {
  invoices: { retrieve(id: string, params?: any): Promise<any> };
  refunds: { create(params: any, opts?: any): Promise<any> };
  subscriptions: { cancel(id: string, params?: any): Promise<any> };
};

/**
 * First-month cancel and refund, taken by the firm's admin in Settings. Re-checks the window
 * against Stripe's own invoice date, refunds that first invoice in full, cancels the subscription
 * now, and writes an audit trail entry. Recordings, notes and records are not deleted.
 */
export async function cancelAndRefundFirstPayment(params: {
  firmId: string;
  userId: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  now?: Date;
  stripe?: RefundStripe;
}): Promise<{ refundId: string; amount: number; currency: string }> {
  const now = params.now ?? new Date();
  const firm = await storage.getFirm(params.firmId);
  if (!firm) throw new RefundError(404, "FIRM_NOT_FOUND", "Firm not found.");

  const local = refundEligibility(firm, now);
  if (!local.eligible) {
    throw new RefundError(400, `REFUND_${local.reason.toUpperCase()}`, refundMessage(local.reason));
  }
  if (!firm.firstInvoiceId || !firm.stripeSubscriptionId) {
    throw new RefundError(400, "REFUND_NOT_PAID", refundMessage("not_paid"));
  }

  const stripe = params.stripe ?? ((await getUncachableStripeClient()) as unknown as RefundStripe);
  const invoice = await stripe.invoices.retrieve(firm.firstInvoiceId, { expand: ["payments"] });
  const customerId = typeof invoice.customer === "string" ? invoice.customer : invoice.customer?.id;
  if (firm.stripeCustomerId && customerId && customerId !== firm.stripeCustomerId) {
    throw new RefundError(400, "REFUND_INVOICE_MISMATCH", "That payment doesn't belong to this firm.");
  }
  const paidAtUnix = invoice.status_transitions?.paid_at ?? invoice.created;
  const stripeCheck = refundEligibility({ firstPaidAt: new Date(paidAtUnix * 1000) }, now);
  if (!stripeCheck.eligible) {
    throw new RefundError(400, "REFUND_WINDOW_CLOSED", refundMessage("window_closed"));
  }

  const { paymentIntent, charge } = invoicePaymentRefs(invoice);
  if (!paymentIntent && !charge) {
    throw new RefundError(400, "REFUND_NOTHING_PAID", "There is no payment on the first invoice to refund.");
  }

  const refund = await stripe.refunds.create(
    {
      ...(paymentIntent ? { payment_intent: paymentIntent } : { charge }),
      reason: "requested_by_customer",
      metadata: { firmId: firm.id, kind: "first_month_refund", requestedByUserId: params.userId },
    },
    { idempotencyKey: `first-month-refund-${firm.id}-${firm.firstInvoiceId}` },
  );

  await stripe.subscriptions.cancel(firm.stripeSubscriptionId, { prorate: false, invoice_now: false });

  await storage.updateFirm(firm.id, { refundedAt: now, subscriptionStatus: "canceled" });

  const amount = typeof refund.amount === "number" ? refund.amount : invoice.amount_paid;
  const currency = refund.currency || invoice.currency || "gbp";
  try {
    await storage.createAuditLog({
      eventType: "subscription_cancelled_with_refund",
      userId: params.userId,
      severity: "info",
      ipAddress: params.ipAddress ?? undefined,
      userAgent: params.userAgent ?? undefined,
      metadata: {
        firmId: firm.id,
        subscriptionId: firm.stripeSubscriptionId,
        invoiceId: firm.firstInvoiceId,
        refundId: refund.id,
        amount,
        currency,
        firstPaidAt: new Date(paidAtUnix * 1000).toISOString(),
        refundedAt: now.toISOString(),
      },
    });
  } catch (auditErr) {
    console.error(
      `[AUDIT-FAILURE-CRITICAL] subscription_cancelled_with_refund audit write failed - firmId=${firm.id} refundId=${refund.id}`,
      auditErr,
    );
  }

  console.log(`[BILLING] Firm ${firm.id} cancelled with first-month refund ${refund.id}`);
  return { refundId: refund.id, amount, currency };
}

function refundMessage(reason: "not_paid" | "already_refunded" | "window_closed"): string {
  switch (reason) {
    case "already_refunded":
      return "This firm has already had its first payment refunded.";
    case "window_closed":
      return "The 30 days for a first-month refund have passed. You can still cancel at the end of the billing period.";
    default:
      return "There is no first payment to refund yet.";
  }
}

const idOf = (v: unknown): string | undefined =>
  typeof v === "string" ? v : (v as { id?: string } | null | undefined)?.id || undefined;

/**
 * The payment behind an invoice. From API 2025-03-31 (basil) it is under invoice.payments;
 * older versions put payment_intent / charge on the invoice itself.
 */
export function invoicePaymentRefs(invoice: any): { paymentIntent?: string; charge?: string } {
  const payments: any[] = invoice?.payments?.data ?? [];
  const paid = payments.find((p) => p?.status === "paid") ?? payments[0];
  const fromPayments = {
    paymentIntent: idOf(paid?.payment?.payment_intent),
    charge: idOf(paid?.payment?.charge),
  };
  if (fromPayments.paymentIntent || fromPayments.charge) return fromPayments;
  return { paymentIntent: idOf(invoice?.payment_intent), charge: idOf(invoice?.charge) };
}

/** Subscription id on an invoice (basil: parent.subscription_details; older: invoice.subscription). */
export function invoiceSubscriptionId(invoice: any): string | undefined {
  return idOf(invoice?.parent?.subscription_details?.subscription) ?? idOf(invoice?.subscription);
}

/**
 * Ordinary cancellation after the refund window: the subscription stays live until the end of the
 * period already paid for, then Stripe ends it (the webhook then closes access). Audited.
 */
export async function cancelAtPeriodEnd(params: {
  firmId: string;
  userId: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  stripe?: { subscriptions: { update(id: string, params: any): Promise<any> } };
}): Promise<{ endsAt: string | null }> {
  const firm = await storage.getFirm(params.firmId);
  if (!firm?.stripeSubscriptionId) throw new RefundError(400, "NO_SUBSCRIPTION", "There is no subscription to cancel.");
  const stripe = params.stripe ?? (await getUncachableStripeClient());
  const sub = await stripe.subscriptions.update(firm.stripeSubscriptionId, { cancel_at_period_end: true });
  // API 2025-03-31 (basil) moved current_period_end onto the subscription item.
  const endUnix: number | undefined =
    sub.cancel_at ?? sub.items?.data?.[0]?.current_period_end ?? sub.current_period_end;
  const endsAt = endUnix ? new Date(endUnix * 1000).toISOString() : null;
  try {
    await storage.createAuditLog({
      eventType: "subscription_cancel_requested",
      userId: params.userId,
      severity: "info",
      ipAddress: params.ipAddress ?? undefined,
      userAgent: params.userAgent ?? undefined,
      metadata: { firmId: firm.id, subscriptionId: firm.stripeSubscriptionId, endsAt },
    });
  } catch (auditErr) {
    console.error(`[AUDIT-FAILURE-CRITICAL] subscription_cancel_requested audit write failed - firmId=${firm.id}`, auditErr);
  }
  return { endsAt };
}
