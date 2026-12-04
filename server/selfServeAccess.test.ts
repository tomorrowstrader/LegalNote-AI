import { beforeEach, describe, expect, it, vi } from "vitest";

const { storageMock } = vi.hoisted(() => ({
  storageMock: {
    getUser: vi.fn(),
    getFirm: vi.fn(),
    getWaitlistEntryByEmail: vi.fn(async () => undefined),
  },
}));

vi.mock("./storage", () => ({
  storage: storageMock,
  AuthEmailCollisionError: class extends Error {},
  AuthEmailRequiredError: class extends Error {},
}));

import { isAllowlistExemptPath, isIntentionalFirmAccess, resolveUserAccessAllowed } from "./replitAuth";

describe("pre-payment routes for self-serve signup", () => {
  it("lets a signed-in, not-yet-paying person reach signup and checkout only", () => {
    expect(isAllowlistExemptPath("GET", "/api/signup/state")).toBe(true);
    expect(isAllowlistExemptPath("POST", "/api/signup/firm")).toBe(true);
    expect(isAllowlistExemptPath("POST", "/api/signup/terms")).toBe(true);
    expect(isAllowlistExemptPath("POST", "/api/billing/checkout")).toBe(true);
  });

  it("keeps everything else behind the allowlist", () => {
    for (const [m, p] of [
      ["GET", "/api/cases"],
      ["POST", "/api/recordings"],
      ["GET", "/api/clients"],
      ["GET", "/api/firm"],
      ["GET", "/api/billing/checkout"],
      ["POST", "/api/billing/cancel-and-refund"],
      ["GET", "/api/signupx"],
    ]) {
      expect(isAllowlistExemptPath(m, p)).toBe(false);
    }
  });
});

describe("self-serve firm access", () => {
  const selfServe = { selfServeSignupAt: new Date("2027-01-01") };

  it("opens when the subscription is live and closes when it ends", () => {
    expect(isIntentionalFirmAccess({ ...selfServe, subscriptionStatus: "active" }, {})).toBe(true);
    expect(isIntentionalFirmAccess({ ...selfServe, subscriptionStatus: "canceled", convertedAt: new Date() }, {})).toBe(false);
  });

  it("does not let invited colleagues in once the firm has cancelled", () => {
    expect(isIntentionalFirmAccess({ ...selfServe, subscriptionStatus: "canceled" }, { invitedBy: "admin-1" })).toBe(false);
    expect(isIntentionalFirmAccess({ ...selfServe, subscriptionStatus: "active" }, { invitedBy: "admin-1" })).toBe(true);
  });

  it("leaves evaluation and converted firms as they were", () => {
    expect(isIntentionalFirmAccess({ isEvaluation: true }, {})).toBe(true);
    expect(isIntentionalFirmAccess({ convertedAt: new Date(), subscriptionStatus: "canceled" }, {})).toBe(true);
    expect(isIntentionalFirmAccess({ subscriptionStatus: null }, { invitedBy: "admin-1" })).toBe(true);
    expect(isIntentionalFirmAccess({ subscriptionStatus: null }, {})).toBe(false);
  });
});

describe("resolveUserAccessAllowed with the allowlist enforced", () => {
  beforeEach(() => {
    process.env.ACCESS_ALLOWLIST_ENFORCE = "true";
    process.env.ACCESS_ALLOWLIST = "";
    process.env.ADMIN_USER_ID = "admin-x";
    vi.clearAllMocks();
  });

  it("refuses a new signup before payment and allows it once paid", async () => {
    storageMock.getUser.mockResolvedValue({ id: "u1", firmId: "f1", email: "new@firm.co.uk" });
    storageMock.getFirm.mockResolvedValue({ id: "f1", selfServeSignupAt: new Date(), subscriptionStatus: null });
    expect(await resolveUserAccessAllowed("u1", "new@firm.co.uk")).toBe(false);

    storageMock.getFirm.mockResolvedValue({ id: "f1", selfServeSignupAt: new Date(), subscriptionStatus: "active" });
    expect(await resolveUserAccessAllowed("u1", "new@firm.co.uk")).toBe(true);

    storageMock.getFirm.mockResolvedValue({ id: "f1", selfServeSignupAt: new Date(), subscriptionStatus: "canceled", convertedAt: new Date() });
    expect(await resolveUserAccessAllowed("u1", "new@firm.co.uk")).toBe(false);
  });
});
