/**
 * When a returning sign-in reports a new email for a linked account, decide
 * whether that account's stored email can change to it.
 *
 * users.email is unique. If a different user already holds the new email
 * (for example a Microsoft 365 user whose address moved to a custom domain
 * that a separate Google-created account already uses), changing it would
 * fail the whole sign-in. Keep the stored email instead.
 */
export function linkedUserEmailUpdate(params: {
  userId: string;
  canonicalEmail: string | null;
  emailOwnerId: string | null;
}): { email: string | undefined; clash: boolean } {
  const { userId, canonicalEmail, emailOwnerId } = params;
  if (!canonicalEmail) return { email: undefined, clash: false };
  if (emailOwnerId && emailOwnerId !== userId) return { email: undefined, clash: true };
  return { email: canonicalEmail, clash: false };
}

/**
 * Safe summary of a sign-in failure for the logs: the database's reason
 * (Postgres code and constraint) without query parameters or personal data.
 */
export function describeAuthFailure(err: unknown): Record<string, string | undefined> {
  if (!(err instanceof Error)) return { name: typeof err };
  const cause = (err as { cause?: unknown }).cause as
    | { code?: unknown; constraint?: unknown; message?: unknown; name?: unknown }
    | undefined;
  const summary: Record<string, string | undefined> = {
    name: err.name,
    // Drizzle's "Failed query: ..." message carries parameters; keep only its start.
    message: err.message.startsWith("Failed query:") ? "Failed query" : err.message.slice(0, 300),
  };
  if (cause && typeof cause === "object") {
    if (typeof cause.code === "string") summary.dbCode = cause.code;
    if (typeof cause.constraint === "string") summary.dbConstraint = cause.constraint;
    if (typeof cause.name === "string") summary.causeName = cause.name;
    if (typeof cause.message === "string" && typeof cause.code !== "string") {
      summary.causeMessage = cause.message.slice(0, 300);
    }
  }
  return summary;
}
