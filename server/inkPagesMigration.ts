import { sql } from "drizzle-orm";
import { db } from "./db";

/** Handwritten pages (shared/ink.ts). Safe to re-run. */
export async function ensureInkPagesTable(): Promise<void> {
  try {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS ink_pages (
        id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id varchar NOT NULL REFERENCES users(id),
        case_id varchar REFERENCES cases(id),
        meeting_session_id varchar REFERENCES meeting_sessions(id),
        meeting_import_id varchar,
        source text NOT NULL,
        page_ref text,
        page_number integer NOT NULL DEFAULT 1,
        status text NOT NULL DEFAULT 'open',
        strokes jsonb NOT NULL DEFAULT '[]'::jsonb,
        stroke_count integer NOT NULL DEFAULT 0,
        dot_count integer NOT NULL DEFAULT 0,
        first_written_at timestamp,
        last_written_at timestamp,
        closed_at timestamp,
        content_hash text,
        image_key text,
        image_mime text,
        clock_check jsonb,
        evidence text,
        recognition_status text NOT NULL DEFAULT 'not_run',
        recognised_lines jsonb,
        corrected_lines jsonb,
        verified_at timestamp,
        include_in_note boolean NOT NULL DEFAULT true,
        device_label text,
        created_at timestamp NOT NULL DEFAULT now()
      )
    `);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS ink_pages_session_idx ON ink_pages (meeting_session_id)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS ink_pages_unfiled_idx ON ink_pages (user_id) WHERE case_id IS NULL`);
    await db.execute(sql`ALTER TABLE ink_pages ADD COLUMN IF NOT EXISTS meeting_import_id varchar`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS ink_pages_import_idx ON ink_pages (meeting_import_id)`);
    await db.execute(sql`ALTER TABLE meeting_imports ADD COLUMN IF NOT EXISTS audio_clock jsonb`);
    await db.execute(sql`ALTER TABLE meeting_sessions ADD COLUMN IF NOT EXISTS audio_clock jsonb`);
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS pens (
        id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id varchar NOT NULL REFERENCES users(id),
        mac_address text NOT NULL UNIQUE,
        device_name text,
        sub_name text,
        firmware text,
        protocol text,
        label text,
        password_set boolean NOT NULL DEFAULT false,
        status text NOT NULL DEFAULT 'active',
        clock_readings jsonb NOT NULL DEFAULT '[]'::jsonb,
        registered_at timestamp NOT NULL DEFAULT now(),
        last_seen_at timestamp
      )
    `);
    await db.execute(sql`ALTER TABLE pens ADD COLUMN IF NOT EXISTS connection_id varchar`);
    await db.execute(sql`ALTER TABLE pens ADD COLUMN IF NOT EXISTS connection_proof text`);
    await db.execute(sql`ALTER TABLE pens ADD COLUMN IF NOT EXISTS connected_at timestamp`);
    await db.execute(sql`ALTER TABLE ink_pages ADD COLUMN IF NOT EXISTS suggested_target jsonb`);
    await db.execute(sql`ALTER TABLE ink_pages ADD COLUMN IF NOT EXISTS scheduled_meeting_id varchar`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS ink_pages_scheduled_idx ON ink_pages (user_id, scheduled_meeting_id) WHERE scheduled_meeting_id IS NOT NULL`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS ink_pages_page_ref_idx ON ink_pages (user_id, page_ref) WHERE page_ref IS NOT NULL`);
    console.log("[INK_PAGES] Table ready");
  } catch (error) {
    console.error("[INK_PAGES] Failed to ensure table:", error);
  }
}
