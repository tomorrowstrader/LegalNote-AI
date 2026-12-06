import type { IStorage } from "./storage";
import { classifyCalendarAuthFailure, type CalendarAuthFailureReason } from "./calendarTokenErrors";

type Provider = "google" | "outlook";

interface Deps {
  sendReconnectEmail?: (params: {
    to: string;
    firstName: string | null;
    providerName: "Google" | "Outlook";
    reason: CalendarAuthFailureReason;
  }) => Promise<{ success: boolean; error?: string }>;
}

function errorText(error: unknown): string {
  if (error instanceof Error) {
    const data = (error as { response?: { data?: unknown } }).response?.data;
    const extra = data && typeof data === "object" ? JSON.stringify(data) : "";
    return `${error.message} ${extra}`;
  }
  return String(error);
}

/**
 * Call when refreshing a calendar sign-in fails. If the provider refused the saved
 * access (revoked, expired, password changed), mark the connection as needing a
 * reconnect so the dashboard can say so, and email the solicitor once.
 * Never throws: the caller keeps its own error handling.
 */
export async function reportCalendarTokenFailure(
  storage: IStorage,
  userId: string,
  provider: Provider,
  error: unknown,
  deps: Deps = {},
): Promise<boolean> {
  const text = errorText(error);
  const reason = classifyCalendarAuthFailure(provider, text);
  if (!reason) return false;
  try {
    const { shouldEmail } = await storage.markCalendarIntegrationNeedsReconnect(userId, provider, reason);
    console.warn(`[CALENDAR] ${provider} connection needs reconnecting (${reason}). The scheduler will only retry it once a day until it is reconnected.`);
    if (shouldEmail) {
      const user = await storage.getUser(userId);
      if (user?.email) {
        const send = deps.sendReconnectEmail ?? (await import("./email")).sendCalendarReconnectEmail;
        const result = await send({
          to: user.email,
          firstName: user.firstName ?? null,
          providerName: provider === "google" ? "Google" : "Outlook",
          reason,
        });
        if (!result.success) {
          console.warn("[CALENDAR] Reconnect email could not be sent:", result.error);
        }
      }
    }
  } catch (markErr) {
    console.warn(
      "[CALENDAR] Could not record calendar reconnect state:",
      markErr instanceof Error ? markErr.message : markErr,
    );
  }
  return true;
}
