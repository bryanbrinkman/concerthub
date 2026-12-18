/**
 * Merged-record redirects. Admin merges retire a duplicate's id; a row
 * here keeps every URL ever shared working with a permanent redirect to
 * the canonical record. Chains are collapsed at write time (A→B then
 * B→C rewrites A→C), so a lookup is always a single hop.
 */

import { and, eq } from "drizzle-orm";

import type { Db } from "@/lib/db";
import * as t from "@/lib/db/schema";

export type RedirectEntity = "show" | "venue" | "artist";

/** The canonical id a retired id now points at, or null. Guarded — a
 * pending 0027 migration simply means no redirects exist yet. */
export async function findRedirect(
  db: Db,
  entity: RedirectEntity,
  oldId: string,
): Promise<string | null> {
  try {
    const [row] = await db
      .select({ newId: t.recordRedirects.newId })
      .from(t.recordRedirects)
      .where(
        and(
          eq(t.recordRedirects.entity, entity),
          eq(t.recordRedirects.oldId, oldId),
        ),
      );
    return row?.newId ?? null;
  } catch {
    return null;
  }
}

/** Record a merge: dropId now redirects to keepId. Called by the merge
 * machinery AFTER children are re-pointed, right before the duplicate
 * row is deleted. Collapses existing chains and never leaves a redirect
 * pointing at a retired id. Best-effort (guarded for pending 0027). */
export async function recordMergeRedirect(
  db: Db,
  entity: RedirectEntity,
  keepId: string,
  dropId: string,
): Promise<void> {
  try {
    // Anything that pointed at the record being retired now points at
    // the survivor (chain collapse).
    await db
      .update(t.recordRedirects)
      .set({ newId: keepId })
      .where(
        and(
          eq(t.recordRedirects.entity, entity),
          eq(t.recordRedirects.newId, dropId),
        ),
      );
    // A stale rule FROM the survivor (from an old merge direction)
    // would loop — remove it before writing the new rule.
    await db
      .delete(t.recordRedirects)
      .where(
        and(
          eq(t.recordRedirects.entity, entity),
          eq(t.recordRedirects.oldId, keepId),
        ),
      );
    await db
      .insert(t.recordRedirects)
      .values({ entity, oldId: dropId, newId: keepId })
      .onConflictDoUpdate({
        target: [t.recordRedirects.entity, t.recordRedirects.oldId],
        set: { newId: keepId },
      });
  } catch {
    /* record_redirect not migrated yet (0027) — merge still succeeds */
  }
}
