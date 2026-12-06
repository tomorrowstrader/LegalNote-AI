import { describe, expect, it } from "vitest";
import { allowedBoutiquePriceIds, chooseBoutiqueTier } from "./boutiqueTier";

const all = {
  STRIPE_PRICE_LIST_MONTHLY: "price_l_m",
  STRIPE_PRICE_LIST_YEARLY: "price_l_y",
};

describe("choosing the Boutique price", () => {
  it("changes nothing until the list prices are configured", () => {
    expect(chooseBoutiqueTier({})).toEqual({ tier: "legacy", priceId: null, interval: "month" });
  });

  it("gives every firm the £149 list price", () => {
    expect(chooseBoutiqueTier(all)).toEqual({ tier: "list", priceId: "price_l_m", interval: "month" });
  });

  it("ignores old founding price ids left in env", () => {
    const env = { ...all, STRIPE_PRICE_FOUNDING_MONTHLY: "price_f_m" } as any;
    expect(chooseBoutiqueTier(env)).toMatchObject({ tier: "list", priceId: "price_l_m" });
    expect(allowedBoutiquePriceIds(env, "price_legacy")).not.toContain("price_f_m");
  });

  it("uses the yearly price when asked, and falls back to monthly if none is set", () => {
    expect(chooseBoutiqueTier(all, "year")).toEqual({ tier: "list", priceId: "price_l_y", interval: "year" });
    expect(chooseBoutiqueTier({ STRIPE_PRICE_LIST_MONTHLY: "price_l_m" }, "year")).toEqual({ tier: "list", priceId: "price_l_m", interval: "month" });
  });

  it("only allows configured prices and the legacy price at checkout", () => {
    expect(allowedBoutiquePriceIds({ STRIPE_PRICE_LIST_MONTHLY: " price_l_m " }, "price_legacy")).toEqual(["price_l_m", "price_legacy"]);
  });
});
