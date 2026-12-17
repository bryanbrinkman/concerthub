-- 0021: AI-assisted cataloging (ROADMAP AI phase).
-- Idempotent and additive — safe to re-run.
--
-- poster.image_hash: 64-bit perceptual dHash (16 hex chars) of the
--   cover artwork, computed in the browser at upload time. Powers
--   duplicate detection alongside metadata matching. Older posters
--   have no hash until their image is re-saved; dup detection falls
--   back to metadata for them.
-- ai_usage: per-call token + estimated-cost log for the AI analyze
--   endpoint. Backs the per-user daily rate limit and the admin
--   usage/cost readout. Estimates only, never billing truth.

ALTER TABLE "poster" ADD COLUMN IF NOT EXISTS "image_hash" text;
CREATE INDEX IF NOT EXISTS "poster_image_hash_idx" ON "poster" ("image_hash");

CREATE TABLE IF NOT EXISTS "ai_usage" (
  "id" text PRIMARY KEY,
  "user_id" text REFERENCES "user"("id") ON DELETE SET NULL,
  "kind" text NOT NULL DEFAULT 'poster_analyze',
  "model" text NOT NULL,
  "input_tokens" integer NOT NULL DEFAULT 0,
  "output_tokens" integer NOT NULL DEFAULT 0,
  "estimated_cost_cents" real NOT NULL DEFAULT 0,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "ai_usage_user_idx" ON "ai_usage" ("user_id", "created_at");
