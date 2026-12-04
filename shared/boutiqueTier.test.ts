import { describe, expect, it } from "vitest";
import { allowedBoutiquePriceIds, chooseBoutiqueTier, foundingCap, foundingOfferOpen } from "./boutiqueTier";
const open50 = foundingOfferOpen;
const choose50 = chooseBoutiqueTier;

const all = {
  STRIPE_PRICE_FOUNDING_MONTHLY: "price_f_m",
  STRIPE_PRICE_FOUNDING_YEARLY: "price_f_y",
  STRIPE_PRICE_LIST_MONTHLY: "price_l_m",
  STRIPE_PRICE_LIST_YEARLY: "price_l_y",
};

describe("choosing the Boutique price", () => {
  it("changes nothing until the new prices are configured", () => {
    expect(chooseBoutiqueTier({}, "2026-12-01")).toEqual({ tier: "legacy", priceId: null, interval: "month" });
  });

  it("gives the founding price while the offer is open, and list after it closes", () => {
    const env = { ...all, STRIPE_FOUNDING_OPEN_UNTIL: "2027-06-30" };
    expect(chooseBoutiqueTier(env, "2027-06-30")).toMatchObject({ tier: "founding", priceId: "price_f_m" });
    expect(chooseBoutiqueTier(env, "2027-07-01")).toMatchObject({ tier: "list", priceId: "price_l_m" });
  });

  it("uses the yearly price when asked, and falls back to monthly at the same tier if none is set", () => {
    expect(chooseBoutiqueTier(all, "2026-12-01", "year")).toMatchObject({ tier: "founding", priceId: "price_f_y", interval: "year" });
    const noYearly = { STRIPE_PRICE_FOUNDING_MONTHLY: "price_f_m" };
    expect(chooseBoutiqueTier(noYearly, "2026-12-01", "year")).toMatchObject({ tier: "founding", priceId: "price_f_m", interval: "month" });
  });

  it("closes the founding offer on a malformed date rather than guessing", () => {
    expect(foundingOfferOpen({ STRIPE_FOUNDING_OPEN_UNTIL: "30/06/2027" }, "2026-12-01")).toBe(false);
    expect(chooseBoutiqueTier({ ...all, STRIPE_FOUNDING_OPEN_UNTIL: "soon" }, "2026-12-01")).toMatchObject({ tier: "list" });
  });

  it("only allows configured prices and the legacy price at checkout", () => {
    expect(allowedBoutiquePriceIds({ STRIPE_PRICE_LIST_MONTHLY: " price_l_m " }, "price_legacy")).toEqual(["price_l_m", "price_legacy"]);
  });
});

describe("founding cap", () => {
  const env = { STRIPE_PRICE_FOUNDING_MONTHLY: "pf", STRIPE_PRICE_LIST_MONTHLY: "pl" };
  it("defaults to 50 firms", () => {
    expect(foundingCap({})).toBe(50);
    expect(foundingCap({ STRIPE_FOUNDING_CAP: "20" })).toBe(20);
    expect(foundingCap({ STRIPE_FOUNDING_CAP: "nonsense" })).toBe(50);
  });
  it("closes the founding price once 50 firms have it", () => {
    expect(open50(env, "2026-12-01", 49)).toBe(true);
    expect(open50(env, "2026-12-01", 50)).toBe(false);
    expect(choose50(env, "2026-12-01", "month", 49).tier).toBe("founding");
    expect(choose50(env, "2026-12-01", "month", 50).tier).toBe("list");
  });
});
