-- 0020: collecting as the core loop (ROADMAP collecting phase).
-- Idempotent and additive — safe to re-run.
--
-- poster.acquired_from: where the copy came from (owner-private, like
--   price/notes).
-- poster.want_priority / wanted_variant: wantlist grail flag + the
--   specific variant sought (these two render on an opt-in public
--   wantlist, so they are not private fields).
-- user_pref: per-user settings in their own table (never alter "user" -
--   the auth adapter full-selects it, and a lagging schema would break
--   sign-in). wantlist_public defaults false: private by default.
-- user_block: collector-to-collector blocks for the Trading Post
--   (hides listings/interest both ways).

ALTER TABLE "poster" ADD COLUMN IF NOT EXISTS "acquired_from" text;
ALTER TABLE "poster" ADD COLUMN IF NOT EXISTS "want_priority" boolean DEFAULT false;
ALTER TABLE "poster" ADD COLUMN IF NOT EXISTS "wanted_variant" text;

CREATE TABLE IF NOT EXISTS "user_pref" (
  "user_id" text PRIMARY KEY REFERENCES "user"("id") ON DELETE CASCADE,
  "wantlist_public" boolean NOT NULL DEFAULT false,
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "user_block" (
  "blocker_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "blocked_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("blocker_id", "blocked_id")
);
