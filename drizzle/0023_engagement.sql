-- 0023: between-concerts engagement (ROADMAP engagement phase).
-- Idempotent and additive — safe to re-run.
--
-- follow: collectors following performers, poster artists (by slug),
--   venues, and other collectors. entity: artist | poster_artist |
--   venue | user.
-- user_pref.show_attendance: OPT-IN "other people who were there"
--   discovery on show pages (default false — attendance stays a
--   count-only aggregate until the collector opts in).
-- user_pref.digest: email digest cadence (off | daily | weekly),
--   default off. In-app activity needs no subscription.
-- collection.created_at: lets the activity feed surface new public
--   collections honestly (backfills to migration time).

CREATE TABLE IF NOT EXISTS "follow" (
  "follower_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "entity" text NOT NULL,
  "entity_id" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("follower_id", "entity", "entity_id")
);
CREATE INDEX IF NOT EXISTS "follow_entity_idx" ON "follow" ("entity", "entity_id");

ALTER TABLE "user_pref" ADD COLUMN IF NOT EXISTS "show_attendance" boolean NOT NULL DEFAULT false;
ALTER TABLE "user_pref" ADD COLUMN IF NOT EXISTS "digest" text NOT NULL DEFAULT 'off';

ALTER TABLE "collection" ADD COLUMN IF NOT EXISTS "created_at" timestamptz DEFAULT now();
