-- 0024: community contribution system (ROADMAP contribution phase).
-- Idempotent and additive — safe to re-run.
--
-- show.poster_status: communal poster-availability record —
--   unknown (default) | confirmed (derived from actual posters) |
--   none_known (nobody has found one) | confirmed_none (definitive
--   claim: no official poster existed — REQUIRES evidence).
-- artist_claim: poster artists claiming their own page (identity
--   review by the admin before verified_poster_artist is granted).
-- poster_artist.claimed_by: the verified owner account, set only on
--   claim approval.

ALTER TABLE "show" ADD COLUMN IF NOT EXISTS "poster_status" text DEFAULT 'unknown';
ALTER TABLE "show" ADD COLUMN IF NOT EXISTS "poster_status_evidence" text;
ALTER TABLE "show" ADD COLUMN IF NOT EXISTS "poster_status_by" text;

CREATE TABLE IF NOT EXISTS "artist_claim" (
  "id" text PRIMARY KEY,
  "slug" text NOT NULL,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "evidence" text NOT NULL,
  "status" text NOT NULL DEFAULT 'open',
  "resolution" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "resolved_at" timestamptz
);
CREATE INDEX IF NOT EXISTS "artist_claim_status_idx" ON "artist_claim" ("status");

ALTER TABLE "poster_artist" ADD COLUMN IF NOT EXISTS "claimed_by" text;
