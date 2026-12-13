-- 0017: market-value fields on poster — powers collection valuation.
-- value_cents: estimated value in US cents (integer math, no float drift).
-- value_source: where the number came from ("Expresso Beans" | "manual").
-- valued_at: when it was pulled/entered, so stale values are visible.
-- Owner-only on every read surface, like acquired_price.
-- Idempotent — safe to re-run.

ALTER TABLE "poster" ADD COLUMN IF NOT EXISTS "value_cents" integer;
ALTER TABLE "poster" ADD COLUMN IF NOT EXISTS "value_source" text;
ALTER TABLE "poster" ADD COLUMN IF NOT EXISTS "valued_at" timestamptz;
