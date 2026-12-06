# Boutique price (6 Dec 2026)

- £149 per fee earner a month (£1,490 a year), the same for every firm (Jazz, 6 Dec 2026).
- The £99 founding offer for the first 50 firms (28 Nov to 6 Dec 2026) is withdrawn. No firm took it. The code no longer has a founding tier, and any `STRIPE_PRICE_FOUNDING_*` or `STRIPE_FOUNDING_*` variables are ignored (remove them from Railway). The £99 prices are archived in Stripe.
- Founding member programme (Jazz, 6 Dec 2026): a Stripe coupon, not a price. Coupon "Founding member £99 for 6 months" = 33.56% off the Boutique product for 6 months (£149 becomes £99.00 a seat; a multi-seat invoice can differ by a penny or two). Promotion code `FOUNDING`, 50 uses, first-time orders only. The firm types it in the promotion code box at Stripe Checkout. It is given to a firm once it has agreed its route (filmed case study, or named quote and reference calls). The lasting discount from month seven (Route A £111.75, 25% off; Route B £134.10, 10% off) is not automated: apply a separate coupon to that firm's subscription when month six ends. Programme page: https://claude.ai/artifact/D7UAqwkv52DfkPNmJ54jek.
- `PARTNER20` (created 3 Sept 2026, metadata `eval_conversion_discounts`): 20% off for 3 months, for converting evaluation firms. Not used by the code. A checkout takes one code, so it can't stack with `FOUNDING`.
- No trials at checkout. Evaluations are granted by Jazz, not chosen by the browser.
- First-month promise (wording still a placeholder, awaiting Jazz): cancel within 30 days of the first payment for a full refund of that payment. Firms do this themselves in Settings (see below).

## Settings (Railway)

| Variable | Value |
| --- | --- |
| `STRIPE_PRICE_LIST_MONTHLY` | Stripe price id for £149 / month, per seat |
| `STRIPE_PRICE_LIST_YEARLY` | Stripe price id for £1,490 / year, per seat |

Until these are set, checkout uses the original Boutique price (`STRIPE_BOUTIQUE_MONTHLY_PRICE_ID`) exactly as before. If a configured price can't be found or is inactive, checkout falls back to that price rather than failing. Logic: `shared/boutiqueTier.ts` (tested), `getBoutiquePrice()` in `server/services/firmBillingService.ts`. The tier is recorded in the checkout and subscription metadata.

## Self-serve signup (4 Dec 2026)

- `/get-started` takes a firm from sign-in to paying with no LegalNote person involved. `/pricing` goes there while it's on, and to `/talk` while it's off.
- It's off until both of these are true: `SELF_SERVE_SIGNUP_ENABLED=true`, and `docs/legal/masters/SUBSCRIPTION_AGREEMENT.md` holds the real, adviser-checked text, not the placeholder (replacing the file means updating its hash in `legalDocumentLoader.ts`).
- Online checkout refuses the legacy £199 price. If the two `STRIPE_PRICE_LIST_*` ids aren't set, it shows "isn't available right now" instead of selling at £199.
- Prices include VAT (Jazz, 6 Dec 2026). Pages show the price with no VAT line; Terms 9.2 says prices include VAT where applicable. The refund small print in `shared/selfServeSignup.ts` is still a placeholder until Jazz confirms the wording.
- When Stripe sends the buyer back to `/welcome`, the app confirms the payment with Stripe directly (`POST /api/signup/confirm-checkout`), so the firm opens straight away; the webhook still arrives and does the same thing.
- Local testing only: with `npm run dev`, `SELF_SERVE_ALLOW_PLACEHOLDER=true` lets the signup run on the placeholder agreement. It is ignored anywhere `NODE_ENV` isn't `development`, including live.
- First-month refund: Settings > Firm > "Cancel and refund", for 30 London calendar days after the first payment (Stripe's own paid date is checked). It refunds the first invoice in full, cancels at once, and writes `subscription_cancelled_with_refund` to the audit trail. One per firm, and a firm is its SRA number: if another firm with the same SRA number already took the refund, a later signup can still buy but gets no second refund. The refund is mentioned only in the checkout small print and the agreement.
- The app's managed Stripe webhook already sends every event type, including `invoice.paid` (which records the first payment date).

## Public pricing page

The old `/pricing` page (Solo £79, Boutique £199, Firm £45 a user, bundled hours and overage) was retired on 29 Nov 2026 because none of it matched the agreed model. `/pricing` now redirects to `/talk`. Prices were shared after a conversation. While self-serve is on, `/pricing` goes to `/get-started` instead.

## Seed script

`server/seed-stripe-products.ts` creates the Boutique product and the two £149 list prices by lookup key (`boutique_list_monthly`, `boutique_list_yearly`), skipping any that exist, and prints the variables to set. In live mode they already exist.

## Bookings into HQ

When someone books on `/talk`, or leaves an email on a demo tour, the product sends a signed event to HQ (`server/services/hqWebhook.ts`). Settings in this Railway project:

| Variable | Value |
| --- | --- |
| `HQ_WEBHOOK_URL` | `https://legalnote-hq-production.up.railway.app/api/hooks/product` |
| `HQ_WEBHOOK_SECRET` | 32+ random characters, the same as `PRODUCT_WEBHOOK_SECRET` in the HQ project |

Off until both are set. A failed send is retried twice and never blocks the booking. Only name, email, firm, the booking time, the channel tag and the visitor's own intake answer are sent; never client or matter data.
