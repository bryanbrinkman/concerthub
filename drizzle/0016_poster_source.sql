-- 0016: provenance credit on poster records.
-- Imported / prefilled records carry a visible "catalog data via …" credit
-- (source name + link), so bulk fills always credit where facts came from.
-- Idempotent — safe to re-run.

ALTER TABLE "poster" ADD COLUMN IF NOT EXISTS "source_name" text;
ALTER TABLE "poster" ADD COLUMN IF NOT EXISTS "source_url" text;
