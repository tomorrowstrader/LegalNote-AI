/**
 * Self-serve signup (Jazz, 3 Dec 2026): website -> Google sign-in -> firm -> terms -> Stripe -> paid.
 * Pure rules only, so they are unit-tested without a database.
 */

import { z } from "zod";
import { PRIMARY_ROLES } from "./schema";

/** Largest firm that can buy online. Bigger firms are pointed at /talk. */
export const SELF_SERVE_MAX_SEATS = 50;

/**
 * PLACEHOLDER WORDING, awaiting Jazz (4 Dec 2026): the VAT line and the refund sentence are not
 * final (HQ 4a269778 for VAT, 96afda5a for the refund clause). Change them here only; the signup
 * page and the Stripe Checkout small print both read these constants.
 */
export const PLACEHOLDER_VAT_WORDING = "plus VAT";
export const PLACEHOLDER_REFUND_SMALL_PRINT =
  "By subscribing you accept the LegalNote Subscription Agreement and Data Processing Agreement. If LegalNote isn't right for your firm, cancel within 30 days of your first payment for a full refund.";

/** Text that marks a legal master as a placeholder nobody may accept. */
export const LEGAL_PLACEHOLDER_MARKER = "PLACEHOLDER: not for acceptance";

/** SRA firm numbers are digits only (usually six). Spaces are tolerated and removed. */
export function normaliseSraNumber(raw: string): string {
  return raw.replace(/\s+/g, "");
}

export function isValidSraNumber(raw: string): boolean {
  return /^\d{5,7}$/.test(normaliseSraNumber(raw));
}

/** Roles a self-serve buyer can choose for themself. */
export const SIGNUP_ROLES = PRIMARY_ROLES.filter((r) => r !== "custom");

export const selfServeFirmSchema = z.object({
  firmName: z.string().trim().min(2, "Enter your firm's name").max(200),
  sraNumber: z
    .string()
    .trim()
    .refine(isValidSraNumber, "Enter your firm's SRA number (digits only)")
    .transform(normaliseSraNumber),
  role: z.enum(SIGNUP_ROLES as unknown as [string, ...string[]], {
    errorMap: () => ({ message: "Choose your role" }),
  }),
  seats: z.coerce
    .number()
    .int("Enter a whole number")
    .min(1, "At least one fee earner")
    .max(SELF_SERVE_MAX_SEATS, `For more than ${SELF_SERVE_MAX_SEATS} fee earners, talk to us`),
});

export type SelfServeFirmInput = z.infer<typeof selfServeFirmSchema>;

export const selfServeTermsSchema = z.object({
  subscriptionAccepted: z.literal(true),
  dpaAccepted: z.literal(true),
});

export type SignupStep = "firm" | "terms" | "checkout" | "done" | "not_eligible";

export type SignupFirmState = {
  isEvaluation?: boolean | null;
  provisionedLeadEmail?: string | null;
  subscriptionStatus?: string | null;
  selfServeSignupAt?: Date | string | null;
};

/**
 * Where a signed-in person is in the signup. A firm that is already paid is done. A firm that came
 * from the evaluation path, or that has colleagues on it already, is not a self-serve candidate.
 */
export function nextSignupStep(input: {
  firm: SignupFirmState | null;
  memberCount: number;
  hasSubscriptionAcceptance: boolean;
}): SignupStep {
  const { firm } = input;
  if (selfServeFirmHasAccess(firm?.subscriptionStatus)) return "done";
  if (firm?.isEvaluation || firm?.provisionedLeadEmail) return "not_eligible";
  if (!firm?.selfServeSignupAt) {
    return input.memberCount > 1 ? "not_eligible" : "firm";
  }
  if (!input.hasSubscriptionAcceptance) return "terms";
  return "checkout";
}

/**
 * Local testing only: SELF_SERVE_ALLOW_PLACEHOLDER=true lets the signup run with the placeholder
 * agreement, and only when NODE_ENV is "development" (npm run dev). Never honoured in production.
 */
export function placeholderAllowedForLocalTesting(env: { NODE_ENV?: string; SELF_SERVE_ALLOW_PLACEHOLDER?: string }): boolean {
  return env.NODE_ENV === "development" && String(env.SELF_SERVE_ALLOW_PLACEHOLDER || "").trim().toLowerCase() === "true";
}

/** Self-serve is live only when switched on and the agreement is real text, not the placeholder. */
export function isSelfServeLive(
  flag: string | undefined,
  subscriptionAgreementText: string | null,
  allowPlaceholderForLocalTesting = false,
): boolean {
  if (String(flag || "").trim().toLowerCase() !== "true") return false;
  if (!subscriptionAgreementText) return false;
  if (allowPlaceholderForLocalTesting) return true;
  return !subscriptionAgreementText.includes(LEGAL_PLACEHOLDER_MARKER);
}

/**
 * A self-serve firm has product access only while its subscription is live. past_due keeps access
 * while Stripe retries a failed card; canceled, unpaid and incomplete do not. Unlike evaluation
 * conversions, a past payment (convertedAt) or a colleague invite never grants access on its own.
 */
export function selfServeFirmHasAccess(subscriptionStatus: string | null | undefined): boolean {
  const status = String(subscriptionStatus || "").toLowerCase();
  return status === "active" || status === "trialing" || status === "past_due";
}
