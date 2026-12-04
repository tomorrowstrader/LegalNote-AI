import { sql } from "drizzle-orm";
import { db } from "./db";

/**
 * Self-serve signup columns (4 Dec 2026). Idempotent; runs at boot like the other migrations so
 * production never depends on drizzle-kit push (which can drop the seal triggers).
 */
export async function ensureSelfServeSignupColumns(): Promise<void> {
  try {
    await db.execute(sql`
      ALTER TABLE firms
      ADD COLUMN IF NOT EXISTS self_serve_signup_at timestamp,
      ADD COLUMN IF NOT EXISTS first_paid_at timestamp,
      ADD COLUMN IF NOT EXISTS first_invoice_id varchar,
      ADD COLUMN IF NOT EXISTS refunded_at timestamp
    `);
    await db.execute(sql`
      ALTER TABLE legal_agreement_acceptances
      ADD COLUMN IF NOT EXISTS agreement_kind text NOT NULL DEFAULT 'evaluation',
      ADD COLUMN IF NOT EXISTS firm_id varchar
    `);
    await db.execute(sql`
      CREATE INDEX IF NOT EXISTS legal_agreement_acceptances_firm_kind_idx
      ON legal_agreement_acceptances (firm_id, agreement_kind)
    `);
    console.log("[SELF_SERVE] Columns ready");
  } catch (error) {
    console.error("[SELF_SERVE] Failed to ensure columns:", error);
    throw error;
  }
}
