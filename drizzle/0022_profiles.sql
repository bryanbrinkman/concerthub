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
