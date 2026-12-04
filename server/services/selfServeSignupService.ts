/**
 * Self-serve signup (Jazz, 3 Dec 2026): Google sign-in -> firm -> terms -> Stripe Checkout.
 * Converts the personal firm shell the signed-in user already has; never creates a second firm.
 */

import type { Request } from "express";
import type { Firm, User } from "@shared/schema";
import {
  isSelfServeLive,
  nextSignupStep,
  type SelfServeFirmInput,
  type SignupStep,
} from "@shared/selfServeSignup";
import { storage } from "../storage";
import { loadLegalDocument } from "./legalDocumentLoader";
import {
  acceptSubscriptionInApp,
  getSubscriptionAcceptanceForFirm,
} from "./legalAcceptanceService";

export class SignupError extends Error {
  constructor(public readonly statusCode: number, public readonly code: string, message: string) {
    super(message);
    this.name = "SignupError";
  }
}

/** On only when SELF_SERVE_SIGNUP_ENABLED=true and the Subscription Agreement is not the placeholder. */
export function isSelfServeSignupEnabled(): boolean {
  let text: string | null = null;
  try {
    text = loadLegalDocument("subscription").text;
  } catch {
    text = null;
  }
  return isSelfServeLive(process.env.SELF_SERVE_SIGNUP_ENABLED, text);
}

export type SignupState = {
  enabled: boolean;
  step: SignupStep;
  firm: {
    id: string;
    name: string;
    sraNumber: string | null;
    seats: number | null;
  } | null;
  acceptanceId: string | null;
};

async function loadUserAndFirm(userId: string): Promise<{ user: User; firm: Firm }> {
  const firm = await storage.ensureUserHasFirm(userId);
  const user = await storage.getUser(userId);
  if (!user) throw new SignupError(401, "NOT_AUTHENTICATED", "Please sign in again.");
  return { user, firm };
}

export async function getSignupState(userId: string): Promise<SignupState> {
  const enabled = isSelfServeSignupEnabled();
  if (!enabled) {
    // Signup closed: don't create a firm shell just because someone looked at the page.
    const existing = await storage.getUser(userId);
    if (!existing?.firmId) return { enabled, step: "not_eligible", firm: null, acceptanceId: null };
  }
  const { firm } = await loadUserAndFirm(userId);
  const members = await storage.getFirmMembers(firm.id);
  const acceptance = firm.selfServeSignupAt ? await getSubscriptionAcceptanceForFirm(firm.id) : undefined;
  const step = nextSignupStep({
    firm,
    memberCount: members.length,
    hasSubscriptionAcceptance: Boolean(acceptance),
  });
  return {
    enabled,
    step,
    firm: firm.selfServeSignupAt
      ? { id: firm.id, name: firm.name, sraNumber: firm.sraNumber ?? null, seats: firm.seatLimit ?? null }
      : null,
    acceptanceId: acceptance?.id ?? null,
  };
}

function requireEnabled(): void {
  if (!isSelfServeSignupEnabled()) {
    throw new SignupError(403, "SIGNUP_CLOSED", "Online signup isn't open yet. Please talk to us.");
  }
}

/** Step 3: name the firm. Allowed again until the terms are accepted (to correct a typo). */
export async function saveSelfServeFirm(userId: string, input: SelfServeFirmInput): Promise<Firm> {
  requireEnabled();
  const { user, firm } = await loadUserAndFirm(userId);
  const members = await storage.getFirmMembers(firm.id);
  const acceptance = firm.selfServeSignupAt ? await getSubscriptionAcceptanceForFirm(firm.id) : undefined;
  const step = nextSignupStep({ firm, memberCount: members.length, hasSubscriptionAcceptance: Boolean(acceptance) });
  if (step !== "firm" && step !== "terms") {
    throw new SignupError(409, "SIGNUP_STEP", step === "done"
      ? "Your firm is already set up."
      : "This account already belongs to a firm. Please talk to us.");
  }
  if (!(user.regulatoryDesignations ?? []).includes("is_firm_admin")) {
    throw new SignupError(403, "NOT_FIRM_ADMIN", "Only the person setting up the firm can do this.");
  }

  const updated = await storage.updateFirm(firm.id, {
    name: input.firmName,
    sraNumber: input.sraNumber,
    seatLimit: input.seats,
    selfServeSignupAt: firm.selfServeSignupAt ?? new Date(),
  });
  await storage.updateUserFirmRole(userId, { primaryRole: input.role });
  if (!updated) throw new SignupError(500, "FIRM_UPDATE_FAILED", "Couldn't save your firm. Please try again.");
  return updated;
}

export function signupTermsDocuments() {
  const subscription = loadLegalDocument("subscription");
  const dpa = loadLegalDocument("dpa");
  return {
    subscription: { text: subscription.text, contentHash: subscription.contentHash },
    dpa: { text: dpa.text, contentHash: dpa.contentHash },
  };
}

/** Step 4: accept the Subscription Agreement and the DPA on the firm's behalf. */
export async function acceptSelfServeTerms(params: {
  userId: string;
  signerTitle: string;
  req?: Request;
}) {
  requireEnabled();
  const { user, firm } = await loadUserAndFirm(params.userId);
  const members = await storage.getFirmMembers(firm.id);
  const existing = firm.selfServeSignupAt ? await getSubscriptionAcceptanceForFirm(firm.id) : undefined;
  const step = nextSignupStep({ firm, memberCount: members.length, hasSubscriptionAcceptance: Boolean(existing) });
  if (step === "checkout" && existing) return existing;
  if (step !== "terms") {
    throw new SignupError(409, "SIGNUP_STEP", "Please enter your firm's details first.");
  }
  if (!user.email) throw new SignupError(400, "EMAIL_REQUIRED", "Your sign-in has no email address.");
  if (!(user.regulatoryDesignations ?? []).includes("is_firm_admin")) {
    throw new SignupError(403, "NOT_FIRM_ADMIN", "Only the person setting up the firm can do this.");
  }

  const signerName = [user.firstName, user.lastName].filter(Boolean).join(" ").trim() || user.email;
  return acceptSubscriptionInApp({
    firmId: firm.id,
    firmName: firm.name,
    sraNumber: firm.sraNumber ?? null,
    signerName,
    signerTitle: params.signerTitle,
    email: user.email,
    userId: user.id,
    feeEarnerCount: firm.seatLimit ?? 1,
    subscriptionAccepted: true,
    dpaAccepted: true,
    req: params.req,
  });
}

/**
 * Checkout gate for self-serve firms: the terms must be accepted first. Returns whether the firm
 * must be held to list price because its SRA number already took a first-month refund.
 */
export async function assertSelfServeCheckoutAllowed(firm: Firm): Promise<{ excludeFounding: boolean }> {
  if (!firm.selfServeSignupAt) return { excludeFounding: false };
  requireEnabled();
  const acceptance = await getSubscriptionAcceptanceForFirm(firm.id);
  if (!acceptance) {
    throw new SignupError(409, "TERMS_REQUIRED", "Please accept the Subscription Agreement and the DPA first.");
  }
  const refunded = firm.sraNumber
    ? await storage.findRefundedFirmBySraNumber(firm.sraNumber, firm.id)
    : undefined;
  return { excludeFounding: Boolean(refunded) || Boolean(firm.refundedAt) };
}
