-- 0026 — growth: privacy-conscious product analytics + performance
-- indexes. Idempotent and additive.

-- Product events: WHAT happened and WHO crossed a milestone — never
-- where from. No IP, no user agent, no referrer, no device data, no
-- free-form payload. Rows cascade away with the account.
CREATE TABLE IF NOT EXISTS "product_event" (
  "id" text PRIMARY KEY,
  "user_id" text REFERENCES "user"("id") ON DELETE CASCADE,
  "event" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now()
);

-- Milestone events record only the FIRST occurrence per user.
CREATE UNIQUE INDEX IF NOT EXISTS "product_event_milestone_idx"
  ON "product_event" ("user_id", "event")
  WHERE "event" IN (
    'account_created', 'first_concert', 'first_poster',
    'first_wantlist', 'first_contribution'
  );
CREATE INDEX IF NOT EXISTS "product_event_event_idx"
  ON "product_event" ("event", "created_at");

-- Last-seen marker for 7/30-day return detection (user_pref, never the
-- auth user table).
ALTER TABLE "user_pref" ADD COLUMN IF NOT EXISTS "last_seen_at" timestamp with time zone;

-- Performance: indexes for the archive's hottest joins and filters.
CREATE INDEX IF NOT EXISTS "poster_show_idx" ON "poster" ("show_id");
CREATE INDEX IF NOT EXISTS "poster_user_idx" ON "poster" ("user_id");
CREATE INDEX IF NOT EXISTS "poster_designer_idx" ON "poster" ("designer");
CREATE INDEX IF NOT EXISTS "show_artist_idx" ON "show" ("artist_id");
CREATE INDEX IF NOT EXISTS "show_venue_idx" ON "show" ("venue_id");
CREATE INDEX IF NOT EXISTS "show_date_idx" ON "show" ("date");
CREATE INDEX IF NOT EXISTS "user_show_show_idx" ON "user_show" ("show_id");
CREATE INDEX IF NOT EXISTS "record_revision_entity_idx" ON "record_revision" ("entity", "entity_id");
CREATE INDEX IF NOT EXISTS "memory_show_idx" ON "memory" ("show_id");
CREATE INDEX IF NOT EXISTS "follow_entity_idx" ON "follow" ("entity", "entity_id");
