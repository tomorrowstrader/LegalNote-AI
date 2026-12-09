import { sql } from "drizzle-orm";
import { db } from "./db";

/**
 * Obligations pulled out by the AI before it was given the meeting date could carry a
 * deadline in the wrong year (for example July 2025 for a December 2026 meeting), which
 * then showed as hundreds of days overdue. A deadline set in a meeting cannot fall long
 * before the obligation was even created, so those dates are cleared to "no date".
 * Only AI-extracted items are touched; anything a fee earner typed is left alone.
 * Safe to run on every start: once cleared, nothing matches again.
 */
export async function clearMisreadObligationDeadlines(): Promise<void> {
  try {
    const result = await db.execute(sql`
      UPDATE action_items
      SET due_date = NULL
      WHERE is_manual = false
        AND due_date IS NOT NULL
        AND due_date < created_at - interval '60 days'
      RETURNING id
    `);
    const count = (result as unknown as { rows?: unknown[] }).rows?.length ?? 0;
    if (count > 0) console.log(`[MISREAD_DEADLINES] Cleared ${count} misread obligation deadline(s)`);
  } catch (error) {
    console.error("[MISREAD_DEADLINES] Failed to clear misread deadlines:", error);
  }
}
