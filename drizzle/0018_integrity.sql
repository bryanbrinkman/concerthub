-- 0018: data-integrity foundations (ROADMAP integrity phase).
-- Idempotent and additive — safe to re-run, nothing destructive.
--
-- venue_alias: historical / alternate venue names. Aliases are stored
--   NORMALIZED (lib/normalize.ts normalizeVenueName) and consulted by
--   upsertVenue, so a merged venue's old spelling keeps resolving to
--   the canonical row instead of recreating a duplicate.
-- record_flag: community reports + moderation queue for disputed info.
-- poster/show provenance columns: who contributed, when added/changed,
--   verification status. created_at on existing rows backfills to the
--   migration time (true creation times weren't recorded before this).
-- record_revision: append-only edit log for communal + catalog records.

CREATE TABLE IF NOT EXISTS "venue_alias" (
  "venue_id" text NOT NULL REFERENCES "venue"("id") ON DELETE CASCADE,
  "alias" text NOT NULL,
  "city" text NOT NULL DEFAULT '',
  "created_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("venue_id", "alias")
);
CREATE INDEX IF NOT EXISTS "venue_alias_alias_idx" ON "venue_alias" ("alias");

CREATE TABLE IF NOT EXISTS "record_flag" (
  "id" text PRIMARY KEY,
  "entity" text NOT NULL,
  "entity_id" text NOT NULL,
  "reason" text NOT NULL,
  "detail" text,
  "reporter_id" text REFERENCES "user"("id") ON DELETE SET NULL,
  "status" text NOT NULL DEFAULT 'open',
  "resolution" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "resolved_at" timestamptz
);
CREATE INDEX IF NOT EXISTS "record_flag_status_idx" ON "record_flag" ("status");

CREATE TABLE IF NOT EXISTS "record_revision" (
  "id" text PRIMARY KEY,
  "entity" text NOT NULL,
  "entity_id" text NOT NULL,
  "editor_id" text,
  "change" jsonb NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "record_revision_entity_idx"
  ON "record_revision" ("entity", "entity_id");

ALTER TABLE "poster" ADD COLUMN IF NOT EXISTS "created_at" timestamptz DEFAULT now();
ALTER TABLE "poster" ADD COLUMN IF NOT EXISTS "updated_at" timestamptz;
ALTER TABLE "poster" ADD COLUMN IF NOT EXISTS "verification" text DEFAULT 'unverified';

ALTER TABLE "show" ADD COLUMN IF NOT EXISTS "created_by" text;
ALTER TABLE "show" ADD COLUMN IF NOT EXISTS "created_at" timestamptz DEFAULT now();
ALTER TABLE "show" ADD COLUMN IF NOT EXISTS "updated_at" timestamptz;
