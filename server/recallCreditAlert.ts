/**
 * Recall answers 402 when the LegalNote account has run out of credit: no bot can join
 * any meeting until it is topped up. Email support once an hour while it lasts, so the
 * team hears about it before solicitors do.
 */
const ALERT_EVERY_MS = 60 * 60 * 1000;
let lastAlertAt = Number.NEGATIVE_INFINITY;

export function isRecallOutOfCredit(error: unknown): boolean {
  const status = (error as { status?: number } | null)?.status;
  const msg = error instanceof Error ? error.message : String(error ?? "");
  return status === 402 || /insufficient credit/i.test(msg);
}

export async function alertRecallOutOfCredit(now: number = Date.now()): Promise<boolean> {
  if (now - lastAlertAt < ALERT_EVERY_MS) return false;
  lastAlertAt = now;
  console.error("[Recall.ai] OUT OF CREDIT: bots cannot join meetings until the Recall account is topped up.");
  try {
    const { sendRecallOutOfCreditAlertEmail } = await import("./email");
    const result = await sendRecallOutOfCreditAlertEmail();
    if (!result.success) console.warn("[Recall.ai] Out-of-credit alert email failed:", result.error);
  } catch (err) {
    console.warn("[Recall.ai] Out-of-credit alert email failed:", err instanceof Error ? err.message : err);
  }
  return true;
}

/** For tests. */
export function resetRecallCreditAlert(): void {
  lastAlertAt = Number.NEGATIVE_INFINITY;
}
