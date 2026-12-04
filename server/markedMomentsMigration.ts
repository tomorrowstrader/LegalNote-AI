import { sql } from "drizzle-orm";
import { db } from "./db";

/** Flagged points from the meeting strip, on the recording and on its session. */
export async function ensureMarkedMomentsColumns(): Promise<void> {
  try {
    await db.execute(sql`
      ALTER TABLE meeting_imports
      ADD COLUMN IF NOT EXISTS marked_moments jsonb DEFAULT '[]'::jsonb
    `);
    await db.execute(sql`
      ALTER TABLE meeting_sessions
      ADD COLUMN IF NOT EXISTS marked_moments jsonb DEFAULT '[]'::jsonb
    `);
    console.log("[MARKED_MOMENTS] Columns ready");
  } catch (error) {
    console.error("[MARKED_MOMENTS] Failed to ensure columns:", error);
  }
}
