/**
 * Contribution dashboard data: where the archive genuinely needs work,
 * derived live from real rows. Every count is honest (no invented
 * "completeness" scores) and every query is guarded so a lagging
 * migration drops a section instead of the page.
 */

import { desc, eq, isNull, or, sql } from "drizzle-orm";

import type { Db } from "@/lib/db";
import * as t from "@/lib/db/schema";
import type { FollowSets } from "@/lib/follows";

export interface MyFixCounts {
  missingCredit: number;
  missingEdition: number;
  missingImage: number;
}

export interface CommunityGapCounts {
  posters: number;
  missingCredit: number;
  missingEdition: number;
  unverified: number;
}

export interface UnknownShowRow {
  id: string;
  name: string | null;
  date: string;
  artistId: string;
  artistName: string | null;
  venueId: string;
  venueName: string | null;
  posterStatus: string | null;
}

/** The viewer's own posters they could complete right now. */
export async function myFixCounts(
  db: Db,
  userId: string,
): Promise<MyFixCounts> {
  const counts: MyFixCounts = {
    missingCredit: 0,
    missingEdition: 0,
    missingImage: 0,
  };
  try {
    const rows = await db
      .select({
        designer: t.posters.designer,
        editions: t.posters.editions,
        imageUrl: t.posters.imageUrl,
        imageUrls: t.posters.imageUrls,
      })
      .from(t.posters)
      .where(eq(t.posters.userId, userId));
    for (const row of rows) {
      if (!row.designer || row.designer === "Unknown") counts.missingCredit++;
      if (!row.editions?.[0]?.runSize) counts.missingEdition++;
      if (!row.imageUrl && !(row.imageUrls?.length)) counts.missingImage++;
    }
  } catch {
    /* ignore */
  }
  return counts;
}

/** Archive-wide gaps — context for how complete the records are. */
export async function communityGapCounts(db: Db): Promise<CommunityGapCounts> {
  const counts: CommunityGapCounts = {
    posters: 0,
    missingCredit: 0,
    missingEdition: 0,
    unverified: 0,
  };
  try {
    const rows = await db
      .select({
        designer: t.posters.designer,
        editions: t.posters.editions,
      })
      .from(t.posters);
    counts.posters = rows.length;
    for (const row of rows) {
      if (!row.designer || row.designer === "Unknown") counts.missingCredit++;
      if (!row.editions?.[0]?.runSize) counts.missingEdition++;
    }
  } catch {
    /* ignore */
  }
  try {
    const [row] = await db
      .select({ n: sql<number>`count(*)` })
      .from(t.posters)
      .where(
        or(isNull(t.posters.verification), eq(t.posters.verification, "unverified")),
      );
    counts.unverified = Number(row?.n ?? 0);
  } catch {
    /* verification not migrated yet (0018) */
  }
  return counts;
}

/**
 * Shows with NO cataloged poster and no definitive availability record —
 * the core "was there a poster?" research queue. Follows-aware: pass
 * FollowSets to narrow to the collector's performers and venues.
 */
export async function unknownPosterShows(
  db: Db,
  opts: { follows?: FollowSets; limit?: number } = {},
): Promise<UnknownShowRow[]> {
  const limit = opts.limit ?? 24;
  const noPoster = sql`not exists (select 1 from "poster" p where p."show_id" = ${t.shows.id})`;
  const base = {
    id: t.shows.id,
    name: t.shows.name,
    date: t.shows.date,
    artistId: t.shows.artistId,
    artistName: t.artists.name,
    venueId: t.shows.venueId,
    venueName: t.venues.name,
  };
  let rows: Array<Omit<UnknownShowRow, "posterStatus"> & { posterStatus?: string | null }>;
  try {
    rows = await db
      .select({ ...base, posterStatus: t.shows.posterStatus })
      .from(t.shows)
      .leftJoin(t.artists, eq(t.shows.artistId, t.artists.id))
      .leftJoin(t.venues, eq(t.shows.venueId, t.venues.id))
      .where(
        sql`${noPoster} and (${t.shows.posterStatus} is null or ${t.shows.posterStatus} = 'unknown')`,
      )
      .orderBy(desc(t.shows.date))
      .limit(500);
  } catch {
    try {
      // poster_status not migrated yet (0024) — every poster-less show
      // is "unknown".
      rows = await db
        .select(base)
        .from(t.shows)
        .leftJoin(t.artists, eq(t.shows.artistId, t.artists.id))
        .leftJoin(t.venues, eq(t.shows.venueId, t.venues.id))
        .where(noPoster)
        .orderBy(desc(t.shows.date))
        .limit(500);
    } catch {
      return [];
    }
  }
  let out = rows.map((row) => ({
    ...row,
    posterStatus: row.posterStatus ?? null,
  }));
  const follows = opts.follows;
  if (follows && follows.total > 0) {
    out = out.filter(
      (row) =>
        follows.artists.has(row.artistId) || follows.venues.has(row.venueId),
    );
  }
  return out.slice(0, limit);
}

/** Open community reports (records someone said need review). */
export async function openFlagCount(db: Db): Promise<number | null> {
  try {
    const [row] = await db
      .select({ n: sql<number>`count(*)` })
      .from(t.recordFlags)
      .where(eq(t.recordFlags.status, "open"));
    return Number(row?.n ?? 0);
  } catch {
    return null; // record_flag not migrated yet (0018)
  }
}
