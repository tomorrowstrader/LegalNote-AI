/**
 * Which Boutique per-seat price a new subscription gets.
 * - list: £149 per fee earner a month (£1,490 a year). One price for every firm (Jazz, 6 Dec 2026).
 *   The £99 founding offer for the first 50 firms (28 Nov to 6 Dec 2026) is withdrawn: no firm took it.
 *
 * Price ids come from env. Until they are set, the legacy Boutique price is used, which self-serve
 * checkout refuses, so nothing is sold online at the old price.
 */

export type BoutiqueTier = "list" | "legacy";
export type BillingInterval = "month" | "year";

export type TierEnv = {
  STRIPE_PRICE_LIST_MONTHLY?: string;
  STRIPE_PRICE_LIST_YEARLY?: string;
};

export type TierChoice = { tier: BoutiqueTier; priceId: string | null; interval: BillingInterval };

const clean = (v: string | undefined) => (v ?? "").trim() || null;

/**
 * Picks the tier and price id for a new checkout. A yearly request with no yearly price configured
 * falls back to monthly.
 */
export function chooseBoutiqueTier(env: TierEnv, interval: BillingInterval = "month"): TierChoice {
  if (interval === "year" && clean(env.STRIPE_PRICE_LIST_YEARLY)) {
    return { tier: "list", priceId: clean(env.STRIPE_PRICE_LIST_YEARLY), interval: "year" };
  }
  if (clean(env.STRIPE_PRICE_LIST_MONTHLY)) {
    return { tier: "list", priceId: clean(env.STRIPE_PRICE_LIST_MONTHLY), interval: "month" };
  }
  return { tier: "legacy", priceId: null, interval: "month" };
}

/** Every price id a checkout may use: the configured list prices plus the legacy Boutique price. */
export function allowedBoutiquePriceIds(env: TierEnv, legacyPriceId: string): string[] {
  return [env.STRIPE_PRICE_LIST_MONTHLY, env.STRIPE_PRICE_LIST_YEARLY, legacyPriceId]
    .map(clean)
    .filter((v): v is string => !!v);
}
