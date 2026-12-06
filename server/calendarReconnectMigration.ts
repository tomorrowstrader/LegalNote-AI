import { sql } from "drizzle-orm";
import { db } from "./db";

/** Columns that record a calendar connection Google/Microsoft has stopped accepting. */
export async function ensureCalendarReconnectColumns(): Promise<void> {
  await db.execute(sql`
    ALTER TABLE calendar_integrations
    ADD COLUMN IF NOT EXISTS needs_reconnect_since timestamp,
    ADD COLUMN IF NOT EXISTS reconnect_email_sent_at timestamp,
    ADD COLUMN IF NOT EXISTS needs_reconnect_reason text
  `);
  console.log("[MIGRATION] calendar_integrations reconnect columns ensured");
}
