// Creates the Boutique product and the agreed per-seat prices in Stripe (agreed 28 Nov 2026).
// Safe to re-run: prices are matched by lookup key and only created if missing.
// Run with: npx tsx server/seed-stripe-products.ts
// Use a test-mode key first. In live mode these prices already exist (created 29 Nov 2026).
import { getUncachableStripeClient } from "./stripeClient";

const PRICES = [
  { lookupKey: "boutique_founding_monthly", nickname: "Boutique founding monthly per seat", amount: 9900, interval: "month", tier: "founding", env: "STRIPE_PRICE_FOUNDING_MONTHLY" },
  { lookupKey: "boutique_founding_yearly", nickname: "Boutique founding yearly per seat", amount: 99000, interval: "year", tier: "founding", env: "STRIPE_PRICE_FOUNDING_YEARLY" },
  { lookupKey: "boutique_list_monthly", nickname: "Boutique list monthly per seat", amount: 14900, interval: "month", tier: "list", env: "STRIPE_PRICE_LIST_MONTHLY" },
  { lookupKey: "boutique_list_yearly", nickname: "Boutique list yearly per seat", amount: 149000, interval: "year", tier: "list", env: "STRIPE_PRICE_LIST_YEARLY" },
] as const;

async function main() {
  const stripe = await getUncachableStripeClient();

  const found = await stripe.products.search({ query: "name:'Boutique' AND active:'true'" });
  const product =
    found.data[0] ??
    (await stripe.products.create({
      name: "Boutique",
      description: "LegalNote Boutique — per fee-earner seat.",
      metadata: { app: "legalnote-ai", plan: "boutique" },
    }));
  console.log(`Product: ${product.id}`);

  const existing = await stripe.prices.list({ lookup_keys: PRICES.map((p) => p.lookupKey), limit: 10 });
  for (const p of PRICES) {
    let price = existing.data.find((x) => x.lookup_key === p.lookupKey);
    if (!price) {
      price = await stripe.prices.create({
        product: product.id,
        currency: "gbp",
        unit_amount: p.amount,
        recurring: { interval: p.interval },
        nickname: p.nickname,
        lookup_key: p.lookupKey,
        metadata: { plan: "boutique", tier: p.tier, per_seat: "true" },
      });
      console.log(`Created ${p.lookupKey}`);
    }
    console.log(`${p.env}=${price.id}`);
  }
  console.log("Set the variables above in Railway (see docs/billing-prices.md).");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
