import { sql } from "drizzle-orm";
import { db } from "./db";

/**
 * Ensure meeting booking proposal tables exist when drizzle-kit push has not yet been run.
 * Safe to re-run.
 */
export async function ensureMeetingBookingTables(): Promise<void> {
  try {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS meeting_booking_proposals (
        id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id varchar NOT NULL REFERENCES users(id),
        case_id varchar REFERENCES cases(id),
        token text NOT NULL UNIQUE,
        title text NOT NULL,
        description text,
        client_email text,
        client_name text,
        duration_minutes integer NOT NULL DEFAULT 30,
        calendar_provider text NOT NULL DEFAULT 'google',
        status text NOT NULL DEFAULT 'pending',
        selected_slot_id varchar,
        scheduled_meeting_id varchar REFERENCES scheduled_meetings(id),
        decline_note text,
        email_sent_at timestamp,
        email_status text NOT NULL DEFAULT 'pending',
        responded_at timestamp,
        expires_at timestamp NOT NULL,
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now()
      )
    `);

    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS meeting_booking_slots (
        id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        proposal_id varchar NOT NULL REFERENCES meeting_booking_proposals(id) ON DELETE CASCADE,
        starts_at timestamp NOT NULL,
        ends_at timestamp NOT NULL,
        status text NOT NULL DEFAULT 'available',
        created_at timestamp NOT NULL DEFAULT now()
      )
    `);

    await db.execute(sql`
      CREATE INDEX IF NOT EXISTS meeting_booking_proposals_user_status_idx
      ON meeting_booking_proposals (user_id, status)
    `);

    await db.execute(sql`
      CREATE INDEX IF NOT EXISTS meeting_booking_slots_proposal_idx
      ON meeting_booking_slots (proposal_id)
    `);

    await db.execute(sql`
      ALTER TABLE meeting_booking_proposals
      ALTER COLUMN client_email DROP NOT NULL
    `);

    await db.execute(sql`
      ALTER TABLE scheduled_meetings
      ADD COLUMN IF NOT EXISTS guest_claim_token text
    `);

    await db.execute(sql`
      CREATE UNIQUE INDEX IF NOT EXISTS scheduled_meetings_guest_claim_token_unique
      ON scheduled_meetings (guest_claim_token)
    `);

    // Discovery calls booked on legalnote.ai/talk reuse this table.
    await db.execute(sql`
      ALTER TABLE meeting_booking_proposals
      ADD COLUMN IF NOT EXISTS booking_kind text NOT NULL DEFAULT 'proposal',
      ADD COLUMN IF NOT EXISTS booked_starts_at timestamp,
      ADD COLUMN IF NOT EXISTS guest_firm text,
      ADD COLUMN IF NOT EXISTS intake_answer text,
      ADD COLUMN IF NOT EXISTS source text,
      ADD COLUMN IF NOT EXISTS calendar_event_id text,
      ADD COLUMN IF NOT EXISTS record_call boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS extra_guests jsonb,
      ADD COLUMN IF NOT EXISTS offered_windows jsonb,
      ADD COLUMN IF NOT EXISTS email_send_at timestamp
    `);

    // One discovery call per organiser per start time, so two visitors can't take the same slot.
    await db.execute(sql`
      CREATE UNIQUE INDEX IF NOT EXISTS meeting_booking_proposals_discovery_slot_unique
      ON meeting_booking_proposals (user_id, booked_starts_at)
      WHERE booking_kind = 'discovery' AND status = 'booked'
    `);

    console.log("[MEETING_BOOKING] Tables ready");
  } catch (error) {
    console.error("[MEETING_BOOKING] Failed to ensure tables:", error);
  }
}
