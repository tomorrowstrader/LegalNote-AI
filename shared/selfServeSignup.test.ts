import { describe, expect, it } from "vitest";
import {
  isSelfServeLive,
  placeholderAllowedForLocalTesting,
  isValidSraNumber,
  LEGAL_PLACEHOLDER_MARKER,
  nextSignupStep,
  selfServeFirmHasAccess,
  selfServeFirmSchema,
} from "./selfServeSignup";

describe("self-serve firm form", () => {
  const good = { firmName: "Smith & Co", sraNumber: "123 456", role: "managing_partner", seats: "4" };

  it("accepts a normal firm and tidies the SRA number", () => {
    const parsed = selfServeFirmSchema.parse(good);
    expect(parsed).toEqual({ firmName: "Smith & Co", sraNumber: "123456", role: "managing_partner", seats: 4 });
  });

  it("rejects bad SRA numbers, unknown roles and out-of-range seats", () => {
    expect(isValidSraNumber("SRA123")).toBe(false);
    expect(selfServeFirmSchema.safeParse({ ...good, sraNumber: "12" }).success).toBe(false);
    expect(selfServeFirmSchema.safeParse({ ...good, role: "custom" }).success).toBe(false);
    expect(selfServeFirmSchema.safeParse({ ...good, seats: 0 }).success).toBe(false);
    expect(selfServeFirmSchema.safeParse({ ...good, seats: 51 }).success).toBe(false);
    expect(selfServeFirmSchema.safeParse({ ...good, seats: 50 }).success).toBe(true);
  });
});

describe("signup steps", () => {
  const shell = { isEvaluation: false, provisionedLeadEmail: null, subscriptionStatus: null, selfServeSignupAt: null };

  it("walks firm -> terms -> checkout -> done", () => {
    expect(nextSignupStep({ firm: shell, memberCount: 1, hasSubscriptionAcceptance: false })).toBe("firm");
    const named = { ...shell, selfServeSignupAt: new Date() };
    expect(nextSignupStep({ firm: named, memberCount: 1, hasSubscriptionAcceptance: false })).toBe("terms");
    expect(nextSignupStep({ firm: named, memberCount: 1, hasSubscriptionAcceptance: true })).toBe("checkout");
    expect(
      nextSignupStep({ firm: { ...named, subscriptionStatus: "active" }, memberCount: 1, hasSubscriptionAcceptance: true }),
    ).toBe("done");
  });

  it("never converts an evaluation firm or a firm that already has colleagues", () => {
    expect(nextSignupStep({ firm: { ...shell, isEvaluation: true }, memberCount: 1, hasSubscriptionAcceptance: false })).toBe("not_eligible");
    expect(nextSignupStep({ firm: { ...shell, provisionedLeadEmail: "a@b.co" }, memberCount: 1, hasSubscriptionAcceptance: false })).toBe("not_eligible");
    expect(nextSignupStep({ firm: shell, memberCount: 3, hasSubscriptionAcceptance: false })).toBe("not_eligible");
  });

  it("lets a refunded firm buy again (it goes back to checkout)", () => {
    const refunded = { ...shell, selfServeSignupAt: new Date(), subscriptionStatus: "canceled" };
    expect(nextSignupStep({ firm: refunded, memberCount: 1, hasSubscriptionAcceptance: true })).toBe("checkout");
  });
});

describe("self-serve access follows the live subscription", () => {
  it("allows active, trialing and past_due only", () => {
    expect(selfServeFirmHasAccess("active")).toBe(true);
    expect(selfServeFirmHasAccess("trialing")).toBe(true);
    expect(selfServeFirmHasAccess("past_due")).toBe(true);
    for (const s of ["canceled", "unpaid", "incomplete", "incomplete_expired", null, undefined, ""]) {
      expect(selfServeFirmHasAccess(s)).toBe(false);
    }
  });
});

describe("self-serve switch", () => {
  it("stays off unless switched on and the agreement is real text", () => {
    expect(isSelfServeLive(undefined, "Real agreement")).toBe(false);
    expect(isSelfServeLive("true", `# SUBSCRIPTION AGREEMENT\n\n${LEGAL_PLACEHOLDER_MARKER}\n`)).toBe(false);
    expect(isSelfServeLive("true", null)).toBe(false);
    expect(isSelfServeLive("TRUE", "Real agreement")).toBe(true);
  });
});

describe("local testing override", () => {
  it("allows the placeholder only under npm run dev with the override on", () => {
    expect(placeholderAllowedForLocalTesting({ NODE_ENV: "development", SELF_SERVE_ALLOW_PLACEHOLDER: "true" })).toBe(true);
    expect(placeholderAllowedForLocalTesting({ NODE_ENV: "production", SELF_SERVE_ALLOW_PLACEHOLDER: "true" })).toBe(false);
    expect(placeholderAllowedForLocalTesting({ NODE_ENV: undefined, SELF_SERVE_ALLOW_PLACEHOLDER: "true" })).toBe(false);
    expect(placeholderAllowedForLocalTesting({ NODE_ENV: "development" })).toBe(false);
  });

  it("still needs the main switch on", () => {
    const placeholder = `${LEGAL_PLACEHOLDER_MARKER}\n`;
    expect(isSelfServeLive("true", placeholder, true)).toBe(true);
    expect(isSelfServeLive(undefined, placeholder, true)).toBe(false);
  });
});
