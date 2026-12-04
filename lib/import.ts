/**
 * Core import logic shared by the chunked import API route. Upserts one
 * page of a setlist.fm attendance history into the user's archive.
 * The show-upsert/dedupe core lives in lib/show-import.ts (shared with
 * the bulk seeder script).
 */

import type { Db } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { upsertImportedShow } from "@/lib/show-import";
import { fetchAttendedShows } from "@/lib/setlistfm";

export interface ImportPageResult {
  ok: boolean;
  error?: string;
  imported: number;
  failed: number;
  total: number;
  itemsPerPage: number;
}

/** Import one page of a user's attended history. */
export async function importPageForUser(
  db: Db,
  userId: string,
  username: string,
  page: number,
): Promise<ImportPageResult> {
  const result = await fetchAttendedShows(username, page);
  if (!result.ok) {
    return { ok: false, error: result.error, imported: 0, failed: 0, total: 0, itemsPerPage: 20 };
  }

  let imported = 0;
  let failed = 0;
  for (const item of result.shows) {
    try {
      const showId = await upsertImportedShow(db, item);
      await db
        .insert(t.userShows)
        .values({ userId, showId, attended: true })
        .onConflictDoNothing();
      imported++;
    } catch (error) {
      console.warn(`[import] failed for ${item.setlistFmId}:`, error);
      failed++;
    }
  }

  return {
    ok: true,
    imported,
    failed,
    total: result.total,
    itemsPerPage: result.itemsPerPage,
  };
}
