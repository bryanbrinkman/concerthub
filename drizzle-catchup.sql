-- Concert Collect — FULL catch-up: all migrations 0000–0027 in order.
-- Every statement is idempotent: existing tables/columns are skipped,
-- missing ones are created. Safe to run on any state of the database,
-- safe to re-run. Paste the whole file into the Neon SQL editor and Run.


-- ============ drizzle/0000_init.sql ============
-- Concert Collect — initial schema.
-- Matches lib/db/schema.ts. Two ways to apply:
--   a) npm run db:push          (drizzle-kit, uses DATABASE_URL), or
--   b) paste this whole file into the Neon console SQL Editor and run it.
-- Idempotent: every statement is IF NOT EXISTS.

-- ---------------------------------------------------------------
-- Auth.js tables
-- ---------------------------------------------------------------

CREATE TABLE IF NOT EXISTS "user" (
  "id" text PRIMARY KEY,
  "name" text,
  "email" text UNIQUE,
  "emailVerified" timestamp,
  "image" text
);

CREATE TABLE IF NOT EXISTS "account" (
  "userId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "type" text NOT NULL,
  "provider" text NOT NULL,
  "providerAccountId" text NOT NULL,
  "refresh_token" text,
  "access_token" text,
  "expires_at" integer,
  "token_type" text,
  "scope" text,
  "id_token" text,
  "session_state" text,
  PRIMARY KEY ("provider", "providerAccountId")
);

CREATE TABLE IF NOT EXISTS "session" (
  "sessionToken" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "expires" timestamp NOT NULL
);

CREATE TABLE IF NOT EXISTS "verificationToken" (
  "identifier" text NOT NULL,
  "token" text NOT NULL,
  "expires" timestamp NOT NULL,
  PRIMARY KEY ("identifier", "token")
);

-- ---------------------------------------------------------------
-- Canonical music data (shared across users)
-- ---------------------------------------------------------------

CREATE TABLE IF NOT EXISTS "artist" (
  "id" text PRIMARY KEY,
  "name" text NOT NULL,
  "genres" text[],
  "hometown" text,
  "gradient" text NOT NULL DEFAULT 'midnight',
  "setlist_fm_mbid" text
);
CREATE UNIQUE INDEX IF NOT EXISTS "artist_name_idx" ON "artist" ("name");

CREATE TABLE IF NOT EXISTS "venue" (
  "id" text PRIMARY KEY,
  "name" text NOT NULL,
  "city" text NOT NULL DEFAULT '',
  "region" text,
  "country" text,
  "capacity" integer,
  "gradient" text NOT NULL DEFAULT 'midnight'
);
CREATE UNIQUE INDEX IF NOT EXISTS "venue_name_city_idx" ON "venue" ("name", "city");

CREATE TABLE IF NOT EXISTS "tour" (
  "id" text PRIMARY KEY,
  "artist_id" text NOT NULL REFERENCES "artist"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "years" text NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS "tour_artist_name_idx" ON "tour" ("artist_id", "name");

CREATE TABLE IF NOT EXISTS "show" (
  "id" text PRIMARY KEY,
  "artist_id" text NOT NULL REFERENCES "artist"("id") ON DELETE CASCADE,
  "venue_id" text NOT NULL REFERENCES "venue"("id") ON DELETE CASCADE,
  "tour_id" text REFERENCES "tour"("id") ON DELETE SET NULL,
  "date" date NOT NULL,
  "show_time" text,
  "gradient" text NOT NULL DEFAULT 'midnight',
  "setlist_fm_id" text,
  "setlist_fm_url" text
);
CREATE UNIQUE INDEX IF NOT EXISTS "show_setlist_fm_idx" ON "show" ("setlist_fm_id");

-- ---------------------------------------------------------------
-- User-owned archive rows
-- ---------------------------------------------------------------

CREATE TABLE IF NOT EXISTS "user_show" (
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "show_id" text NOT NULL REFERENCES "show"("id") ON DELETE CASCADE,
  "attended" boolean NOT NULL DEFAULT true,
  "favorite" boolean NOT NULL DEFAULT false,
  "created_at" timestamp NOT NULL DEFAULT now(),
  PRIMARY KEY ("user_id", "show_id")
);

CREATE TABLE IF NOT EXISTS "memory" (
  "id" text PRIMARY KEY,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "show_id" text NOT NULL REFERENCES "show"("id") ON DELETE CASCADE,
  "text" text NOT NULL,
  "attended_with" text[],
  "created_at" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "ephemera_item" (
  "id" text PRIMARY KEY,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "show_id" text NOT NULL REFERENCES "show"("id") ON DELETE CASCADE,
  "kind" text NOT NULL DEFAULT 'other',
  "title" text NOT NULL,
  "detail" text,
  "gradient" text NOT NULL DEFAULT 'midnight',
  "image_url" text
);

CREATE TABLE IF NOT EXISTS "poster" (
  "id" text PRIMARY KEY,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "show_id" text REFERENCES "show"("id") ON DELETE SET NULL,
  "tour_id" text REFERENCES "tour"("id") ON DELETE SET NULL,
  "title" text NOT NULL,
  "designer" text NOT NULL DEFAULT 'Unknown',
  "year" integer NOT NULL,
  "notes" text,
  "gradient" text NOT NULL DEFAULT 'midnight',
  "owned" boolean NOT NULL DEFAULT true,
  "image_url" text,
  "expresso_beans_id" integer,
  "editions" jsonb
);

CREATE TABLE IF NOT EXISTS "media_link" (
  "id" text PRIMARY KEY,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "show_id" text NOT NULL REFERENCES "show"("id") ON DELETE CASCADE,
  "kind" text NOT NULL DEFAULT 'video',
  "label" text NOT NULL,
  "sublabel" text,
  "duration" text,
  "url" text NOT NULL
);

CREATE TABLE IF NOT EXISTS "show_photo" (
  "id" text PRIMARY KEY,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "show_id" text NOT NULL REFERENCES "show"("id") ON DELETE CASCADE,
  "caption" text NOT NULL DEFAULT '',
  "gradient" text NOT NULL DEFAULT 'midnight',
  "image_url" text
);

CREATE TABLE IF NOT EXISTS "collection" (
  "id" text PRIMARY KEY,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "description" text NOT NULL DEFAULT '',
  "item_count" integer NOT NULL DEFAULT 0,
  "gradient" text NOT NULL DEFAULT 'midnight'
);

-- ============ drizzle/0001_poster_interest.sql ============
-- Trading Post: collectors expressing interest in each other's prints.
-- Apply the same way as 0000_init.sql: `npm run db:push`, or paste into
-- the Neon console SQL Editor and run. Idempotent.

CREATE TABLE IF NOT EXISTS "poster_interest" (
  "id" text PRIMARY KEY,
  "poster_id" text NOT NULL REFERENCES "poster"("id") ON DELETE CASCADE,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "note" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "poster_interest_unique_idx"
  ON "poster_interest" ("poster_id", "user_id");

-- ============ drizzle/0002_poster_images.sql ============
-- Multiple images per poster: image_url stays the cover, image_urls holds
-- additional detail shots (numbering, signature, foil, condition).
-- Apply like the others: `npm run db:push`, or paste into the Neon
-- console SQL Editor and run. Idempotent.

ALTER TABLE "poster" ADD COLUMN IF NOT EXISTS "image_urls" text[];

-- ============ drizzle/0003_poster_state.sql ============
-- Collection states for posters: own / want / trade / sell.
-- Apply like the others: `npm run db:push`, or paste into the Neon
-- console SQL Editor and run. Idempotent.

ALTER TABLE "poster" ADD COLUMN IF NOT EXISTS "state" text NOT NULL DEFAULT 'own';

-- ============ drizzle/0004_show_openers.sql ============
-- Openers / support acts on a show's bill.
-- Run in the Neon SQL Editor. Idempotent — safe to run more than once.

CREATE TABLE IF NOT EXISTS "show_opener" (
  "show_id" text NOT NULL REFERENCES "show"("id") ON DELETE CASCADE,
  "artist_id" text NOT NULL REFERENCES "artist"("id") ON DELETE CASCADE,
  "position" integer NOT NULL DEFAULT 0,
  PRIMARY KEY ("show_id", "artist_id")
);

-- ============ drizzle/0005_credentials.sql ============
-- Username/password login columns on the Auth.js user table.
-- Run in the Neon SQL Editor. Idempotent — safe to run more than once.

ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "username" text;
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "password_hash" text;
CREATE UNIQUE INDEX IF NOT EXISTS "user_username_unique" ON "user" ("username");

-- ============ drizzle/0006_show_performers.sql ============
-- Multi-performer shows: event fields on "show" + the show_performer
-- lineup table, with data migrated from the legacy single-artist column
-- and the old show_opener table.
-- Run in the Neon SQL Editor. Idempotent — safe to run more than once.

ALTER TABLE "show" ADD COLUMN IF NOT EXISTS "name" text;
ALTER TABLE "show" ADD COLUMN IF NOT EXISTS "end_date" date;
ALTER TABLE "show" ADD COLUMN IF NOT EXISTS "event_type" text NOT NULL DEFAULT 'concert';
ALTER TABLE "show" ADD COLUMN IF NOT EXISTS "stage" text;
ALTER TABLE "show" ADD COLUMN IF NOT EXISTS "festival_id" text REFERENCES "show"("id") ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS "show_performer" (
  "show_id" text NOT NULL REFERENCES "show"("id") ON DELETE CASCADE,
  "artist_id" text NOT NULL REFERENCES "artist"("id") ON DELETE CASCADE,
  "billing_role" text NOT NULL DEFAULT 'headliner',
  "billing_order" integer NOT NULL DEFAULT 1,
  "stage" text,
  "set_time" text,
  "setlist_fm_id" text,
  "setlist_fm_url" text,
  "source" text NOT NULL DEFAULT 'user',
  "confidence" text NOT NULL DEFAULT 'confirmed',
  PRIMARY KEY ("show_id", "artist_id")
);

-- Every existing show's artist becomes its headliner (billing order 1),
-- carrying the show-level setlist.fm link as their set.
INSERT INTO "show_performer"
  ("show_id", "artist_id", "billing_role", "billing_order",
   "setlist_fm_id", "setlist_fm_url", "source")
SELECT s."id", s."artist_id", 'headliner', 1,
       s."setlist_fm_id", s."setlist_fm_url", 'migration'
FROM "show" s
ON CONFLICT DO NOTHING;

-- Openers recorded via the 0004 table join the bill after the headliner.
INSERT INTO "show_performer"
  ("show_id", "artist_id", "billing_role", "billing_order", "source")
SELECT o."show_id", o."artist_id", 'opener', o."position" + 2, 'migration'
FROM "show_opener" o
ON CONFLICT DO NOTHING;

-- The legacy show_opener table is now unused (kept for safety; drop it
-- later with: DROP TABLE IF EXISTS "show_opener";)

-- ============ drizzle/0007_enrichment.sql ============
-- Show enrichment engine: jobs, data candidates (with provenance), and
-- the provider response cache.
-- Run in the Neon SQL Editor. Idempotent — safe to run more than once.

CREATE TABLE IF NOT EXISTS "enrichment_job" (
  "id" text PRIMARY KEY,
  "show_id" text NOT NULL REFERENCES "show"("id") ON DELETE CASCADE,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "provider" text NOT NULL,
  "status" text NOT NULL DEFAULT 'running',
  "detail" text,
  "candidate_count" integer NOT NULL DEFAULT 0,
  "created_at" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "data_candidate" (
  "id" text PRIMARY KEY,
  "show_id" text NOT NULL REFERENCES "show"("id") ON DELETE CASCADE,
  "kind" text NOT NULL,
  "candidate_type" text,
  "value_key" text NOT NULL,
  "value" jsonb NOT NULL,
  "provider" text NOT NULL,
  "source_url" text,
  "confidence" integer NOT NULL DEFAULT 20,
  "reasons" text[],
  "status" text NOT NULL DEFAULT 'pending',
  "fetched_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "candidate_unique_idx"
  ON "data_candidate" ("show_id", "kind", "value_key");

CREATE TABLE IF NOT EXISTS "provider_cache" (
  "id" text PRIMARY KEY,
  "provider" text NOT NULL,
  "query_key" text NOT NULL,
  "response" jsonb,
  "fetched_at" timestamp NOT NULL DEFAULT now(),
  "expires_at" timestamp NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "provider_cache_key_idx"
  ON "provider_cache" ("provider", "query_key");

-- ============ drizzle/0008_gallery.sql ============
-- Gallery walls: one hand-arranged poster layout per user.
-- Run in the Neon SQL Editor. Idempotent — safe to run more than once.

CREATE TABLE IF NOT EXISTS "gallery_wall" (
  "user_id" text PRIMARY KEY REFERENCES "user"("id") ON DELETE CASCADE,
  "layout" jsonb NOT NULL,
  "updated_at" timestamp NOT NULL DEFAULT now()
);

-- ============ drizzle/0009_edition_inches.sql ============
-- Structured edition dimensions: split the free-text "18" x 24"" string
-- into numeric widthIn / heightIn (inches) inside the editions jsonb.
-- Unparseable strings keep their legacy "dimensions" text as a fallback.
-- Run in the Neon SQL Editor. Idempotent — safe to run more than once.

UPDATE "poster"
SET "editions" = (
  SELECT jsonb_agg(
    CASE
      -- already migrated, or nothing to parse → unchanged
      WHEN ed ? 'widthIn' OR ed->>'dimensions' IS NULL THEN ed
      -- "W x H" (with optional quotes/units) → structured inches
      WHEN ed->>'dimensions' ~* '\d+(\.\d+)?[^x×0-9]{0,6}[x×]\s*\d' THEN
        (ed - 'dimensions') || jsonb_build_object(
          'widthIn',
          ((regexp_match(ed->>'dimensions', '(\d+\.?\d*)'))[1])::numeric,
          'heightIn',
          ((regexp_match(ed->>'dimensions', '[x×]\s*(\d+\.?\d*)'))[1])::numeric
        )
      -- unparseable free text → keep the legacy string as-is
      ELSE ed
    END
  )
  FROM jsonb_array_elements("editions") AS ed
)
WHERE "editions" IS NOT NULL
  AND jsonb_array_length("editions") > 0;

-- ============ drizzle/0010_collection_posters.sql ============
-- Custom collections become functional: a join table linking posters to
-- a user's collection (binder / wishlist / tour run).
-- Run in the Neon SQL Editor. Idempotent — safe to run more than once.

CREATE TABLE IF NOT EXISTS "collection_poster" (
  "collection_id" text NOT NULL REFERENCES "collection"("id") ON DELETE CASCADE,
  "poster_id" text NOT NULL REFERENCES "poster"("id") ON DELETE CASCADE,
  "added_at" timestamp NOT NULL DEFAULT now(),
  PRIMARY KEY ("collection_id", "poster_id")
);

-- ============ drizzle/0011_poster_type.sql ============
-- Distinguish show posters (a specific date/venue) from tour posters
-- (multiple dates, tied to a tour). Existing posters default to 'show'.
-- Run in the Neon SQL Editor. Idempotent — safe to run more than once.

ALTER TABLE "poster"
  ADD COLUMN IF NOT EXISTS "poster_type" text NOT NULL DEFAULT 'show';

-- ============ drizzle/0012_poster_artists.sql ============
-- Poster artists (print designers) as a light shared entity, keyed by the
-- URL slug. Lets us record a designer's website once and show it across
-- their posterography. Populated from the add-poster form.
-- Run in the Neon SQL Editor. Idempotent — safe to run more than once.

CREATE TABLE IF NOT EXISTS "poster_artist" (
  "slug" text PRIMARY KEY,
  "name" text NOT NULL,
  "website" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);

-- ============ drizzle/0013_poster_variants.sql ============
-- Variant → parent-design link for posters: foils, color ways, APs, and
-- other variants group beneath one parent print instead of fragmenting
-- the catalog. NULL = this poster IS the parent design (or standalone).
-- Run in the Neon SQL Editor. Idempotent — safe to run more than once.

ALTER TABLE "poster"
  ADD COLUMN IF NOT EXISTS "variant_of" text REFERENCES "poster"("id") ON DELETE SET NULL;

-- ============ drizzle/0014_collector_copy.sql ============
-- Copy-level collector fields + permanent badges.
-- Acquisition price and private notes are owner-only by design — the app
-- never renders them publicly. Run in the Neon SQL Editor. Idempotent.

CREATE TABLE IF NOT EXISTS "user_badge" (
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "badge" text NOT NULL,
  "awarded_at" timestamp NOT NULL DEFAULT now(),
  PRIMARY KEY ("user_id", "badge")
);

ALTER TABLE "poster"
  ADD COLUMN IF NOT EXISTS "condition" text,
  ADD COLUMN IF NOT EXISTS "framed" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "acquired_on" date,
  ADD COLUMN IF NOT EXISTS "acquired_price" text,
  ADD COLUMN IF NOT EXISTS "private_notes" text;

-- ============ drizzle/0015_poster_designs.sql ============
-- Canonical poster designs: the Discogs split. poster_design is the shared
-- catalog record; each poster row is one collector's copy pointing at it
-- via design_id. Backfill groups existing copies by show + title + designer
-- with a deterministic md5 id, so re-running is a no-op and app writes
-- (which compute the same id) agree with the backfill.
-- PREREQUISITE: 0011 (poster_type). Run in the Neon SQL Editor. Idempotent.

CREATE TABLE IF NOT EXISTS "poster_design" (
  "id" text PRIMARY KEY,
  "title" text NOT NULL,
  "designer" text NOT NULL DEFAULT 'Unknown',
  "year" integer,
  "show_id" text REFERENCES "show"("id") ON DELETE SET NULL,
  "tour_id" text REFERENCES "tour"("id") ON DELETE SET NULL,
  "poster_type" text NOT NULL DEFAULT 'show',
  "image_url" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);

ALTER TABLE "poster"
  ADD COLUMN IF NOT EXISTS "design_id" text REFERENCES "poster_design"("id") ON DELETE SET NULL;

-- One design per distinct (show, title, designer) group.
INSERT INTO "poster_design" ("id", "title", "designer", "year", "show_id", "tour_id", "poster_type", "image_url")
SELECT DISTINCT ON (md5(coalesce(p."show_id", '') || '|' || lower(btrim(p."title")) || '|' || lower(btrim(p."designer"))))
  md5(coalesce(p."show_id", '') || '|' || lower(btrim(p."title")) || '|' || lower(btrim(p."designer"))),
  p."title", p."designer", p."year", p."show_id", p."tour_id",
  coalesce(p."poster_type", 'show'), p."image_url"
FROM "poster" p
ON CONFLICT ("id") DO NOTHING;

-- Link every unlinked copy to its design.
UPDATE "poster" p
SET "design_id" = md5(coalesce(p."show_id", '') || '|' || lower(btrim(p."title")) || '|' || lower(btrim(p."designer")))
WHERE p."design_id" IS NULL;

-- ============ drizzle/0016_poster_source.sql ============
-- 0016: provenance credit on poster records.
-- Imported / prefilled records carry a visible "catalog data via …" credit
-- (source name + link), so bulk fills always credit where facts came from.
-- Idempotent — safe to re-run.

ALTER TABLE "poster" ADD COLUMN IF NOT EXISTS "source_name" text;
ALTER TABLE "poster" ADD COLUMN IF NOT EXISTS "source_url" text;

-- ============ drizzle/0017_poster_value.sql ============
-- 0017: market-value fields on poster — powers collection valuation.
-- value_cents: estimated value in US cents (integer math, no float drift).
-- value_source: where the number came from ("Expresso Beans" | "manual").
-- valued_at: when it was pulled/entered, so stale values are visible.
-- Owner-only on every read surface, like acquired_price.
-- Idempotent — safe to re-run.

ALTER TABLE "poster" ADD COLUMN IF NOT EXISTS "value_cents" integer;
ALTER TABLE "poster" ADD COLUMN IF NOT EXISTS "value_source" text;
ALTER TABLE "poster" ADD COLUMN IF NOT EXISTS "valued_at" timestamptz;

-- ============ drizzle/0018_integrity.sql ============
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

-- ============ drizzle/0019_memory_public.sql ============
-- 0019: per-memory sharing (ROADMAP Phase 2 — the memory loop).
-- Memories stay PRIVATE by default; a collector opts each one into
-- public display (poster pages' "the night this is from", collector
-- profiles). Structural privacy: public surfaces only ever query
-- "public" = true. Idempotent — safe to re-run.

ALTER TABLE "memory" ADD COLUMN IF NOT EXISTS "public" boolean NOT NULL DEFAULT false;

-- ============ drizzle/0020_collecting.sql ============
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

-- ============ drizzle/0021_ai_cataloging.sql ============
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

-- ============ drizzle/0022_profiles.sql ============
-- 0022: collector profiles + virtual poster walls (ROADMAP profile phase).
-- Idempotent and additive — safe to re-run.
--
-- gallery_wall.settings: wall style (background, texture, frame style,
--   spacing) for the default wall.
-- wall_arrangement: additional named wall arrangements per collector,
--   each individually shareable at /walls/<id>.
-- user_pref.profile_sections: per-section profile visibility (jsonb;
--   null = all sections visible, matching pre-0022 behavior). Wantlist
--   visibility stays governed by the existing wantlist_public opt-in,
--   and per-memory sharing by memory.public — both unchanged.

ALTER TABLE "gallery_wall" ADD COLUMN IF NOT EXISTS "settings" jsonb;

CREATE TABLE IF NOT EXISTS "wall_arrangement" (
  "id" text PRIMARY KEY,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "name" text NOT NULL DEFAULT 'My wall',
  "layout" jsonb NOT NULL,
  "settings" jsonb,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "wall_arrangement_user_idx"
  ON "wall_arrangement" ("user_id");

ALTER TABLE "user_pref" ADD COLUMN IF NOT EXISTS "profile_sections" jsonb;

-- ============ drizzle/0023_engagement.sql ============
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

-- ============ drizzle/0024_contribution.sql ============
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

-- ============ drizzle/0025_search.sql ============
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

-- ============ drizzle/0026_growth.sql ============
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

-- ============ drizzle/0027_reconcile.sql ============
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
