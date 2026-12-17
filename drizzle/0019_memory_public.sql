-- 0019: per-memory sharing (ROADMAP Phase 2 — the memory loop).
-- Memories stay PRIVATE by default; a collector opts each one into
-- public display (poster pages' "the night this is from", collector
-- profiles). Structural privacy: public surfaces only ever query
-- "public" = true. Idempotent — safe to re-run.

ALTER TABLE "memory" ADD COLUMN IF NOT EXISTS "public" boolean NOT NULL DEFAULT false;
