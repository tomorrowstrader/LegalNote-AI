/**
 * Which Boutique per-seat price a new subscription gets (agreed 28 Nov 2026):
 * - list: £149 per fee earner a month (£1,490 a year)
 * - founding: £99 per fee earner a month (£990 a year), fixed for now (no step-up; Jazz, 4 Dec 2026), for the first 50 firms
   (STRIPE_FOUNDING_CAP) and, if a date is set, until STRIPE_FOUNDING_OPEN_UNTIL
 *
 * Price ids come from env. Until they are set, the legacy Boutique price is used, so nothing changes
 * in production before the new prices exist in Stripe.
 */

export type BoutiqueTier = "founding" | "list" | "legacy";
export type BillingInterval = "month" | "year";

export type TierEnv = {
  STRIPE_PRICE_FOUNDING_MONTHLY?: string;
  STRIPE_PRICE_FOUNDING_YEARLY?: string;
  STRIPE_PRICE_LIST_MONTHLY?: string;
  STRIPE_PRICE_LIST_YEARLY?: string;
  /** Last day (YYYY-MM-DD, London) a new firm can join at the founding price. Empty means no date limit. */
  STRIPE_FOUNDING_OPEN_UNTIL?: string;
  /** How many firms can take the founding price. Default 50 (Jazz, 30 Nov 2026). */
  STRIPE_FOUNDING_CAP?: string;
};

export const DEFAULT_FOUNDING_CAP = 50;
export function foundingCap(env: TierEnv): number {
  const n = Number(clean(env.STRIPE_FOUNDING_CAP) ?? DEFAULT_FOUNDING_CAP);
  return Number.isInteger(n) && n >= 0 ? n : DEFAULT_FOUNDING_CAP;
}

export type TierChoice = { tier: BoutiqueTier; priceId: string | null; interval: BillingInterval };

const clean = (v: string | undefined) => (v ?? "").trim() || null;

/** Open while fewer than the cap have taken it and, if a closing date is set, on or before that date. */
export function foundingOfferOpen(env: TierEnv, today: string, foundingTaken = 0): boolean {
  if (foundingTaken >= foundingCap(env)) return false;
  const until = clean(env.STRIPE_FOUNDING_OPEN_UNTIL);
  if (!until) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(until)) return false; // a malformed date closes the offer rather than guessing
  return today <= until;
}

/**
 * Picks the tier and price id for a new checkout. `today` is the London date (YYYY-MM-DD).
 * A yearly request with no yearly price configured falls back to monthly at the same tier.
 */
export function chooseBoutiqueTier(env: TierEnv, today: string, interval: BillingInterval = "month", foundingTaken = 0): TierChoice {
  const pick = (monthly: string | undefined, yearly: string | undefined) => {
    if (interval === "year" && clean(yearly)) return { priceId: clean(yearly), interval: "year" as const };
    return clean(monthly) ? { priceId: clean(monthly), interval: "month" as const } : null;
  };
  if (foundingOfferOpen(env, today, foundingTaken)) {
    const f = pick(env.STRIPE_PRICE_FOUNDING_MONTHLY, env.STRIPE_PRICE_FOUNDING_YEARLY);
    if (f) return { tier: "founding", ...f };
  }
  const l = pick(env.STRIPE_PRICE_LIST_MONTHLY, env.STRIPE_PRICE_LIST_YEARLY);
  if (l) return { tier: "list", ...l };
  return { tier: "legacy", priceId: null, interval: "month" };
}

/** Every price id a checkout may use: the configured tier prices plus the legacy Boutique price. */
export function allowedBoutiquePriceIds(env: TierEnv, legacyPriceId: string): string[] {
  return [
    env.STRIPE_PRICE_FOUNDING_MONTHLY, env.STRIPE_PRICE_FOUNDING_YEARLY,
    env.STRIPE_PRICE_LIST_MONTHLY, env.STRIPE_PRICE_LIST_YEARLY, legacyPriceId,
  ].map(clean).filter((v): v is string => !!v);
}
