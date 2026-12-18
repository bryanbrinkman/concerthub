-- 0025 — search: performer aliases (alternate spellings, merged names).
-- Mirrors venue_alias (0018). Populated by admin merges and future
-- imports; read by the search engine so old names keep resolving.
-- Idempotent and additive.

CREATE TABLE IF NOT EXISTS "artist_alias" (
  "artist_id" text NOT NULL REFERENCES "artist"("id") ON DELETE CASCADE,
  "alias" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now(),
  CONSTRAINT "artist_alias_pk" PRIMARY KEY ("artist_id", "alias")
);

CREATE INDEX IF NOT EXISTS "artist_alias_alias_idx" ON "artist_alias" ("alias");
