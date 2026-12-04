# Boutique prices (agreed 28 Nov 2026)

- List: £149 per fee earner a month (£1,490 a year).
- Founding: £99 per fee earner a month (£990 a year), held for 24 months, for the first 50 firms (agreed 30 Nov 2026). Firms are counted from Stripe: every customer with a subscription on a founding price, whatever its status, except ones that never started. The count is cached for five minutes.
- No trials at checkout. Evaluations are granted by Jazz, not chosen by the browser.
- First-month promise: if LegalNote isn't right in the first month, that month is refunded (refund from the Stripe dashboard until an admin button exists).

## Settings (Railway)

| Variable | Value |
| --- | --- |
| `STRIPE_PRICE_FOUNDING_MONTHLY` | Stripe price id for £99 / month, per seat |
| `STRIPE_PRICE_FOUNDING_YEARLY` | Stripe price id for £990 / year, per seat |
| `STRIPE_PRICE_LIST_MONTHLY` | Stripe price id for £149 / month, per seat |
| `STRIPE_PRICE_LIST_YEARLY` | Stripe price id for £1,490 / year, per seat |
| `STRIPE_FOUNDING_OPEN_UNTIL` | Optional last day to join at the founding price, `YYYY-MM-DD` (empty = no date limit) |
| `STRIPE_FOUNDING_CAP` | Optional; how many firms get the founding price (default 50) |

Until these are set, checkout uses the original Boutique price (`STRIPE_BOUTIQUE_MONTHLY_PRICE_ID`) exactly as before. If a configured price can't be found or is inactive, checkout falls back to that price rather than failing. Logic: `shared/boutiqueTier.ts` (tested), `getBoutiquePrice()` in `server/services/firmBillingService.ts`. The tier is recorded in the checkout and subscription metadata.

## Public pricing page

The old `/pricing` page (Solo £79, Boutique £199, Firm £45 a user, bundled hours and overage) was retired on 29 Nov 2026 because none of it matched the agreed model. `/pricing` now redirects to `/talk`. Prices are shared after a conversation; the subscribe page shows the price to a signed-in firm admin.

## Seed script

`server/seed-stripe-products.ts` creates the Boutique product and the four prices by lookup key (`boutique_founding_monthly`, `boutique_founding_yearly`, `boutique_list_monthly`, `boutique_list_yearly`), skipping any that exist, and prints the variables to set. In live mode they already exist.

## Bookings into HQ

When someone books on `/talk`, or leaves an email on a demo tour, the product sends a signed event to HQ (`server/services/hqWebhook.ts`). Settings in this Railway project:

| Variable | Value |
| --- | --- |
| `HQ_WEBHOOK_URL` | `https://legalnote-hq-production.up.railway.app/api/hooks/product` |
| `HQ_WEBHOOK_SECRET` | 32+ random characters, the same as `PRODUCT_WEBHOOK_SECRET` in the HQ project |

Off until both are set. A failed send is retried twice and never blocks the booking. Only name, email, firm, the booking time, the channel tag and the visitor's own intake answer are sent; never client or matter data.
