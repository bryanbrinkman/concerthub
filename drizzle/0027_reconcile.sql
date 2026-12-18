-- 0027 — reconciliation: permanent redirects for merged records +
-- collection count realignment. Idempotent and additive.

-- When an admin merges duplicate shows/venues/performers, the retired
-- record's URL must keep working. Merges write a row here and the
-- detail pages 308-redirect old ids to the canonical record.
CREATE TABLE IF NOT EXISTS "record_redirect" (
  "entity" text NOT NULL,
  "old_id" text NOT NULL,
  "new_id" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now(),
  PRIMARY KEY ("entity", "old_id")
);
CREATE INDEX IF NOT EXISTS "record_redirect_new_idx"
  ON "record_redirect" ("entity", "new_id");

-- collection.item_count drifted (seeded values; add/remove never
-- maintained it) and the activity feed used to trust it. The code now
-- derives counts live from collection_poster; this realigns the stored
-- column once so nothing stale lingers. Non-destructive.
UPDATE "collection" SET "item_count" = (
  SELECT count(*) FROM "collection_poster" cp
  WHERE cp."collection_id" = "collection"."id"
);

-- Clear FABRICATED created_at stamps. "ADD COLUMN created_at DEFAULT
-- now()" (0018/0023) backfilled every pre-existing row with the single
-- migration-run timestamp, which makes the whole archive read as
-- "added this week" on the homepage and floods the activity feed.
-- Only a backfill (or a bulk batch insert — which also must not read
-- as organic activity) produces >5 rows sharing one identical
-- microsecond timestamp; organic single-row inserts never collide. NULL
-- means "creation time unknown", which is the truth for those rows,
-- and the activity/weekly queries already skip NULLs. Idempotent.
UPDATE "show" SET "created_at" = NULL WHERE "created_at" IN (
  SELECT "created_at" FROM "show" WHERE "created_at" IS NOT NULL
  GROUP BY "created_at" HAVING count(*) > 5
);
UPDATE "poster" SET "created_at" = NULL WHERE "created_at" IN (
  SELECT "created_at" FROM "poster" WHERE "created_at" IS NOT NULL
  GROUP BY "created_at" HAVING count(*) > 5
);
UPDATE "collection" SET "created_at" = NULL WHERE "created_at" IN (
  SELECT "created_at" FROM "collection" WHERE "created_at" IS NOT NULL
  GROUP BY "created_at" HAVING count(*) > 5
);
