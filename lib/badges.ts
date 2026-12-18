/**
 * Contributor achievements. Two classes:
 *  - AUTO badges: earned from real collection/contribution milestones,
 *    synced idempotently (insert-only, never revoked — a collection
 *    that shrinks keeps its history). Awards measure accepted,
 *    meaningful contributions (fill-only edits, communal records,
 *    documented collections) — never raw submission volume.
 *  - REVIEWED badges: founding_collector (administrator-assigned) and
 *    verified_poster_artist (identity review via artist claims). These
 *    are NEVER auto-awarded.
 */

import { eq, sql } from "drizzle-orm";

import type { Db } from "@/lib/db";
import * as t from "@/lib/db/schema";

export interface BadgeSpec {
  key: string;
  label: string;
  description: string;
  /** Pin accent. */
  tone: "amber" | "emerald" | "sky" | "rose" | "violet";
  /** Single glyph stamped on the pin (keeps the enamel look). */
  glyph: string;
  reviewed?: boolean;
}

export const BADGES: BadgeSpec[] = [
  { key: "founding_collector", label: "Founding Collector", description: "One of the first archives on Concert Collect — administrator-awarded.", tone: "amber", glyph: "★", reviewed: true },
  { key: "verified_poster_artist", label: "Verified Poster Artist", description: "Identity-reviewed poster artist managing their own posterography.", tone: "emerald", glyph: "✓", reviewed: true },
  { key: "first_show", label: "First Show", description: "Documented a first concert.", tone: "sky", glyph: "I" },
  { key: "first_poster", label: "First Poster", description: "Cataloged a first print.", tone: "sky", glyph: "1" },
  { key: "posters_10", label: "10 Posters", description: "Ten prints cataloged.", tone: "amber", glyph: "10" },
  { key: "posters_25", label: "25 Posters", description: "Twenty-five prints cataloged.", tone: "amber", glyph: "25" },
  { key: "posters_50", label: "50 Posters", description: "Fifty prints cataloged.", tone: "amber", glyph: "50" },
  { key: "concerts_100", label: "100 Concerts", description: "One hundred shows attended.", tone: "rose", glyph: "C" },
  { key: "concerts_250", label: "250 Concerts", description: "Two hundred fifty shows attended.", tone: "rose", glyph: "CCL" },
  { key: "archivist", label: "Archivist", description: "Ten communal show records contributed to the archive.", tone: "violet", glyph: "A" },
  { key: "artist_historian", label: "Artist Historian", description: "Ten or more prints documented for a single performer.", tone: "violet", glyph: "H" },
  { key: "venue_historian", label: "Venue Historian", description: "Ten or more nights documented at a single room.", tone: "violet", glyph: "V" },
  { key: "metadata_detective", label: "Metadata Detective", description: "Ten accepted fill-only edits completing communal records.", tone: "emerald", glyph: "?" },
  { key: "variant_collector", label: "Variant Collector", description: "Five or more variant prints of documented designs.", tone: "sky", glyph: "×" },
];

export const badgeByKey = new Map(BADGES.map((badge) => [badge.key, badge]));

/** Keys that only humans may assign. */
const REVIEWED = new Set(["founding_collector", "verified_poster_artist"]);

/**
 * Compute + persist the AUTO badges a collector has earned. Idempotent
 * (insert … on conflict do nothing) and guarded — a lagging schema
 * skips the sources it can't read. Returns all persisted badge keys.
 */
export async function syncEarnedBadges(
  db: Db,
  userId: string,
): Promise<string[]> {
  const earned = new Set<string>();

  try {
    const [shows] = await db
      .select({ n: sql<number>`count(*)` })
      .from(t.userShows)
      .where(eq(t.userShows.userId, userId));
    const attended = Number(shows?.n ?? 0);
    if (attended >= 1) earned.add("first_show");
    if (attended >= 100) earned.add("concerts_100");
    if (attended >= 250) earned.add("concerts_250");
  } catch {
    /* ignore */
  }

  try {
    const posters = await db
      .select({
        state: t.posters.state,
        owned: t.posters.owned,
        variantOf: t.posters.variantOf,
        showId: t.posters.showId,
      })
      .from(t.posters)
      .where(eq(t.posters.userId, userId));
    const ownedCount = posters.filter(
      (p) => (p.state ?? (p.owned ? "own" : "want")) !== "want",
    ).length;
    if (ownedCount >= 1) earned.add("first_poster");
    if (ownedCount >= 10) earned.add("posters_10");
    if (ownedCount >= 25) earned.add("posters_25");
    if (ownedCount >= 50) earned.add("posters_50");
    if (posters.filter((p) => p.variantOf).length >= 5) {
      earned.add("variant_collector");
    }
    // Artist historian: ≥10 documented prints tied to one performer.
    const showIds = [
      ...new Set(posters.map((p) => p.showId).filter((x): x is string => !!x)),
    ];
    if (showIds.length > 0) {
      const rows = await db
        .select({ id: t.shows.id, artistId: t.shows.artistId })
        .from(t.shows)
        .where(sql`${t.shows.id} IN (${sql.join(showIds.map((id) => sql`${id}`), sql`, `)})`);
      const artistOfShow = new Map(rows.map((row) => [row.id, row.artistId]));
      const perArtist = new Map<string, number>();
      for (const poster of posters) {
        const artistId = poster.showId
          ? artistOfShow.get(poster.showId)
          : undefined;
        if (artistId) perArtist.set(artistId, (perArtist.get(artistId) ?? 0) + 1);
      }
      if ([...perArtist.values()].some((count) => count >= 10)) {
        earned.add("artist_historian");
      }
    }
  } catch {
    /* ignore */
  }

  try {
    // Venue historian: ≥10 attended nights at one room.
    const rows = await db
      .select({ venueId: t.shows.venueId, n: sql<number>`count(*)` })
      .from(t.userShows)
      .innerJoin(t.shows, eq(t.userShows.showId, t.shows.id))
      .where(eq(t.userShows.userId, userId))
      .groupBy(t.shows.venueId);
    if (rows.some((row) => Number(row.n) >= 10)) earned.add("venue_historian");
  } catch {
    /* ignore */
  }

  try {
    const [created] = await db
      .select({ n: sql<number>`count(*)` })
      .from(t.shows)
      .where(eq(t.shows.createdBy, userId));
    if (Number(created?.n ?? 0) >= 10) earned.add("archivist");
  } catch {
    /* created_by not migrated (0018) */
  }

  try {
    const [edits] = await db
      .select({ n: sql<number>`count(*)` })
      .from(t.recordRevisions)
      .where(eq(t.recordRevisions.editorId, userId));
    if (Number(edits?.n ?? 0) >= 10) earned.add("metadata_detective");
  } catch {
    /* record_revision not migrated (0018) */
  }

  // Persist (auto badges only — reviewed ones never auto-award).
  try {
    for (const key of earned) {
      if (REVIEWED.has(key)) continue;
      await db
        .insert(t.userBadges)
        .values({ userId, badge: key })
        .onConflictDoNothing();
    }
    const rows = await db
      .select({ badge: t.userBadges.badge })
      .from(t.userBadges)
      .where(eq(t.userBadges.userId, userId));
    return rows.map((row) => row.badge);
  } catch {
    return [...earned].filter((key) => !REVIEWED.has(key));
  }
}

/** Read persisted badges without syncing (public profiles). */
export async function badgesOf(db: Db, userId: string): Promise<string[]> {
  try {
    const rows = await db
      .select({ badge: t.userBadges.badge })
      .from(t.userBadges)
      .where(eq(t.userBadges.userId, userId));
    return rows.map((row) => row.badge);
  } catch {
    return [];
  }
}
