/**
 * Homepage dynamic sections. Every section loads independently
 * (isolated try/catch) and returns null/[] when the data to back it
 * honestly doesn't exist — the page renders only what's real. Nothing
 * here fabricates popularity, activity, or collector counts; "featured"
 * picks rotate deterministically by day so returning visitors see
 * something new without any randomness server/client mismatch.
 */

import { and, desc, eq, gte, isNotNull, ne, sql } from "drizzle-orm";

import { getDb, type Db } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { posterArtistSlug } from "@/lib/utils";

export interface HomePoster {
  id: string;
  title: string;
  imageUrl: string;
  designer: string;
  artistName?: string;
  year: number;
}

export interface FeaturedPosterArtist {
  name: string;
  slug: string;
  posterCount: number;
  thumbs: Array<{ id: string; imageUrl: string }>;
}

export interface FeaturedCollector {
  id: string;
  name: string;
  posterCount: number;
  thumbs: Array<{ id: string; imageUrl: string }>;
}

export interface HomeShow {
  id: string;
  label: string;
  venueName: string;
  venueCity: string;
  date: string;
}

export interface WantedDesign {
  id: string;
  title: string;
  imageUrl?: string;
  wantCount: number;
}

export interface HomeData {
  recentPosters: HomePoster[];
  featuredPosterArtist: FeaturedPosterArtist | null;
  featuredCollector: FeaturedCollector | null;
  popularPerformers: Array<{ id: string; name: string; posterCount: number }>;
  recentShows: HomeShow[];
  mostWanted: WantedDesign[];
  /** Real 7-day contribution counts (0018 timestamps) — null pre-migration. */
  contributions: { posters: number; shows: number; contributors: number } | null;
  onThisDay: Array<HomeShow & { yearsAgo: number }>;
}

const EMPTY: HomeData = {
  recentPosters: [],
  featuredPosterArtist: null,
  featuredCollector: null,
  popularPerformers: [],
  recentShows: [],
  mostWanted: [],
  contributions: null,
  onThisDay: [],
};

/** Deterministic daily index — same pick for everyone all day, a new
 * pick tomorrow. */
function dailyIndex(length: number, salt = 0): number {
  const day = Math.floor(Date.now() / 86_400_000);
  return length > 0 ? (day + salt) % length : 0;
}

export async function getHomeData(): Promise<HomeData> {
  const db = getDb();
  if (!db) return EMPTY;
  const d = db as Db;

  const [
    recentPosters,
    featuredPosterArtist,
    featuredCollector,
    popularPerformers,
    recentShows,
    mostWanted,
    contributions,
    onThisDay,
  ] = await Promise.all([
    loadRecentPosters(d),
    loadFeaturedPosterArtist(d),
    loadFeaturedCollector(d),
    loadPopularPerformers(d),
    loadRecentShows(d),
    loadMostWanted(d),
    loadContributions(d),
    loadOnThisDay(d),
  ]);

  return {
    recentPosters,
    featuredPosterArtist,
    featuredCollector,
    popularPerformers,
    recentShows,
    mostWanted,
    contributions,
    onThisDay,
  };
}

/** Newest posters with artwork — real created_at order (0018). Hidden
 * (empty) until the migration lands rather than faking recency. */
async function loadRecentPosters(db: Db): Promise<HomePoster[]> {
  try {
    const rows = await db
      .select({
        id: t.posters.id,
        title: t.posters.title,
        imageUrl: t.posters.imageUrl,
        designer: t.posters.designer,
        year: t.posters.year,
        artistName: t.artists.name,
      })
      .from(t.posters)
      .leftJoin(t.shows, eq(t.posters.showId, t.shows.id))
      .leftJoin(t.artists, eq(t.shows.artistId, t.artists.id))
      .where(isNotNull(t.posters.imageUrl))
      .orderBy(sql`${t.posters.createdAt} DESC NULLS LAST`)
      .limit(14);
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      imageUrl: r.imageUrl as string,
      designer: r.designer,
      year: r.year,
      artistName: r.artistName ?? undefined,
    }));
  } catch {
    return []; // created_at not migrated yet (0018)
  }
}

/** A poster artist with a real body of work (3+ credited prints with
 * images), rotating daily. */
async function loadFeaturedPosterArtist(
  db: Db,
): Promise<FeaturedPosterArtist | null> {
  try {
    const rows = await db
      .select({ designer: t.posters.designer, n: sql<number>`count(*)` })
      .from(t.posters)
      .where(and(ne(t.posters.designer, "Unknown"), isNotNull(t.posters.imageUrl)))
      .groupBy(t.posters.designer)
      .having(sql`count(*) >= 3`)
      .orderBy(desc(sql`count(*)`))
      .limit(24);
    if (rows.length === 0) return null;
    const pick = rows[dailyIndex(rows.length)];
    const thumbs = await db
      .select({ id: t.posters.id, imageUrl: t.posters.imageUrl })
      .from(t.posters)
      .where(
        and(eq(t.posters.designer, pick.designer), isNotNull(t.posters.imageUrl)),
      )
      .limit(4);
    return {
      name: pick.designer,
      slug: posterArtistSlug(pick.designer),
      posterCount: Number(pick.n),
      thumbs: thumbs.map((th) => ({ id: th.id, imageUrl: th.imageUrl as string })),
    };
  } catch {
    return null;
  }
}

/** A collector with a real collection (5+ owned prints, 3+ with images),
 * rotating daily. Counts are actual rows — nothing invented. */
async function loadFeaturedCollector(db: Db): Promise<FeaturedCollector | null> {
  try {
    const rows = await db
      .select({
        userId: t.posters.userId,
        name: t.users.name,
        n: sql<number>`count(*)`,
        withImages: sql<number>`count(*) filter (where ${t.posters.imageUrl} is not null)`,
      })
      .from(t.posters)
      .innerJoin(t.users, eq(t.posters.userId, t.users.id))
      .where(eq(t.posters.owned, true))
      .groupBy(t.posters.userId, t.users.name)
      .having(sql`count(*) >= 5`)
      .limit(24);
    const eligible = rows.filter((r) => Number(r.withImages) >= 3 && r.name);
    if (eligible.length === 0) return null;
    const pick = eligible[dailyIndex(eligible.length, 7)];
    const thumbs = await db
      .select({ id: t.posters.id, imageUrl: t.posters.imageUrl })
      .from(t.posters)
      .where(
        and(
          eq(t.posters.userId, pick.userId),
          eq(t.posters.owned, true),
          isNotNull(t.posters.imageUrl),
        ),
      )
      .limit(4);
    return {
      id: pick.userId,
      name: pick.name as string,
      posterCount: Number(pick.n),
      thumbs: thumbs.map((th) => ({ id: th.id, imageUrl: th.imageUrl as string })),
    };
  } catch {
    return null;
  }
}

/** Performers ranked by documented posters — real counts, labeled as
 * "most documented" (not invented popularity). */
async function loadPopularPerformers(
  db: Db,
): Promise<Array<{ id: string; name: string; posterCount: number }>> {
  try {
    const rows = await db
      .select({
        id: t.artists.id,
        name: t.artists.name,
        n: sql<number>`count(*)`,
      })
      .from(t.posters)
      .innerJoin(t.shows, eq(t.posters.showId, t.shows.id))
      .innerJoin(t.artists, eq(t.shows.artistId, t.artists.id))
      .groupBy(t.artists.id, t.artists.name)
      .having(sql`count(*) >= 2`)
      .orderBy(desc(sql`count(*)`))
      .limit(8);
    return rows.map((r) => ({ id: r.id, name: r.name, posterCount: Number(r.n) }));
  } catch {
    return [];
  }
}

/** Newest documented shows — real created_at order (0018). */
async function loadRecentShows(db: Db): Promise<HomeShow[]> {
  try {
    const rows = await db
      .select({
        id: t.shows.id,
        date: t.shows.date,
        name: t.shows.name,
        artistName: t.artists.name,
        venueName: t.venues.name,
        venueCity: t.venues.city,
      })
      .from(t.shows)
      .innerJoin(t.artists, eq(t.shows.artistId, t.artists.id))
      .innerJoin(t.venues, eq(t.shows.venueId, t.venues.id))
      .orderBy(sql`${t.shows.createdAt} DESC NULLS LAST`)
      .limit(6);
    return rows.map((r) => ({
      id: r.id,
      label: r.name ?? r.artistName,
      venueName: r.venueName,
      venueCity: r.venueCity,
      date: r.date,
    }));
  } catch {
    return []; // created_at not migrated yet (0018)
  }
}

/** Designs at least two collectors genuinely want. */
async function loadMostWanted(db: Db): Promise<WantedDesign[]> {
  try {
    const rows = await db
      .select({
        designId: t.posters.designId,
        n: sql<number>`count(distinct ${t.posters.userId})`,
      })
      .from(t.posters)
      .where(and(eq(t.posters.state, "want"), isNotNull(t.posters.designId)))
      .groupBy(t.posters.designId)
      .having(sql`count(distinct ${t.posters.userId}) >= 2`)
      .orderBy(desc(sql`count(distinct ${t.posters.userId})`))
      .limit(6);
    if (rows.length === 0) return [];
    const result: WantedDesign[] = [];
    for (const row of rows) {
      if (!row.designId) continue;
      const [design] = await db
        .select({
          id: t.posterDesigns.id,
          title: t.posterDesigns.title,
          imageUrl: t.posterDesigns.imageUrl,
        })
        .from(t.posterDesigns)
        .where(eq(t.posterDesigns.id, row.designId));
      if (design) {
        result.push({
          id: design.id,
          title: design.title,
          imageUrl: design.imageUrl ?? undefined,
          wantCount: Number(row.n),
        });
      }
    }
    return result;
  } catch {
    return [];
  }
}

/** Real 7-day activity (0018 timestamps) — null until migrated. */
async function loadContributions(
  db: Db,
): Promise<{ posters: number; shows: number; contributors: number } | null> {
  try {
    const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();
    const [posters] = await db
      .select({
        n: sql<number>`count(*)`,
        users: sql<number>`count(distinct ${t.posters.userId})`,
      })
      .from(t.posters)
      .where(gte(t.posters.createdAt, weekAgo));
    const [shows] = await db
      .select({ n: sql<number>`count(*)` })
      .from(t.shows)
      .where(gte(t.shows.createdAt, weekAgo));
    const data = {
      posters: Number(posters?.n ?? 0),
      shows: Number(shows?.n ?? 0),
      contributors: Number(posters?.users ?? 0),
    };
    return data.posters + data.shows > 0 ? data : null;
  } catch {
    return null; // created_at not migrated yet (0018)
  }
}

/** Shows that happened on today's month-day in past years. */
async function loadOnThisDay(db: Db): Promise<Array<HomeShow & { yearsAgo: number }>> {
  try {
    const now = new Date();
    const monthDay = `${String(now.getUTCMonth() + 1).padStart(2, "0")}-${String(now.getUTCDate()).padStart(2, "0")}`;
    const rows = await db
      .select({
        id: t.shows.id,
        date: t.shows.date,
        name: t.shows.name,
        artistName: t.artists.name,
        venueName: t.venues.name,
        venueCity: t.venues.city,
      })
      .from(t.shows)
      .innerJoin(t.artists, eq(t.shows.artistId, t.artists.id))
      .innerJoin(t.venues, eq(t.shows.venueId, t.venues.id))
      .where(sql`to_char(${t.shows.date}::date, 'MM-DD') = ${monthDay}`)
      .orderBy(t.shows.date)
      .limit(4);
    const year = now.getUTCFullYear();
    return rows
      .map((r) => ({
        id: r.id,
        label: r.name ?? r.artistName,
        venueName: r.venueName,
        venueCity: r.venueCity,
        date: r.date,
        yearsAgo: year - Number(r.date.slice(0, 4)),
      }))
      .filter((r) => r.yearsAgo > 0);
  } catch {
    return [];
  }
}
