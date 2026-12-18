/**
 * Public collector-profile data: statistics, concert timeline, favorite
 * performers, contributions. Every number is computed from real rows —
 * nothing estimated, nothing fabricated — and anything that depends on
 * a newer migration degrades to absent rather than erroring. Only
 * opt-in public memories are included (memory.public).
 */

import { and, desc, eq, inArray, sql } from "drizzle-orm";

import type { Db } from "@/lib/db";
import * as t from "@/lib/db/schema";

export interface ProfileStats {
  /** Unique concert EVENTS attended (a festival day is one event; a
   * co-headline bill is one event). */
  concerts: number;
  /** Individual artist PERFORMANCES witnessed — one per act on the bill
   * of each attended event (bill-aware; headliner-only shows count 1). */
  performances: number;
  /** Festival days attended (festival_day events, plus multi-day
   * festival records counted once — attendance is recorded per event). */
  festivalDays: number;
  uniquePerformers: number;
  uniqueVenues: number;
  uniqueCities: number;
  posters: number;
  posterArtists: number;
  firstShow?: { date: string; label: string; id: string };
  mostSeenPerformer?: { id: string; name: string; count: number };
  mostVisitedVenue?: { id: string; name: string; count: number };
  /** First and last attended years — the attendance span. */
  span?: { first: number; last: number };
  /** Year-by-year attendance, continuous from first to last year. */
  yearly: Array<{ year: number; count: number }>;
}

export interface TimelineEntry {
  showId: string;
  date: string;
  label: string;
  venueName: string;
  venueCity: string;
  favorite: boolean;
  posterId?: string;
  posterImage?: string;
  /** Public (opted-in) memory excerpt only. */
  memory?: string;
  setlistUrl?: string;
}

export interface ProfileData {
  stats: ProfileStats;
  timeline: TimelineEntry[];
  favoritePerformers: Array<{
    id: string;
    name: string;
    count: number;
    starred: boolean;
  }>;
  contributions: {
    showsDocumented: number;
    editsLogged: number;
    memoriesShared: number;
  } | null;
}

export async function getProfileData(
  db: Db,
  userId: string,
): Promise<ProfileData> {
  const attended = await db
    .select({
      id: t.shows.id,
      date: t.shows.date,
      name: t.shows.name,
      artistId: t.shows.artistId,
      artistName: t.artists.name,
      venueId: t.shows.venueId,
      venueName: t.venues.name,
      venueCity: t.venues.city,
      favorite: t.userShows.favorite,
      setlistFmUrl: t.shows.setlistFmUrl,
      eventType: t.shows.eventType,
    })
    .from(t.userShows)
    .innerJoin(t.shows, eq(t.userShows.showId, t.shows.id))
    .innerJoin(t.artists, eq(t.shows.artistId, t.artists.id))
    .innerJoin(t.venues, eq(t.shows.venueId, t.venues.id))
    .where(eq(t.userShows.userId, userId))
    .orderBy(desc(t.shows.date));

  const showIds = attended.map((show) => show.id);

  // Full bills, so support acts count toward "performers seen".
  let billRows: Array<{ showId: string; artistId: string; name: string }> = [];
  if (showIds.length > 0) {
    try {
      billRows = await db
        .select({
          showId: t.showPerformers.showId,
          artistId: t.showPerformers.artistId,
          name: t.artists.name,
        })
        .from(t.showPerformers)
        .innerJoin(t.artists, eq(t.showPerformers.artistId, t.artists.id))
        .where(inArray(t.showPerformers.showId, showIds));
    } catch {
      /* lineups unavailable — primary acts still count below */
    }
  }

  const posters = await db
    .select({
      id: t.posters.id,
      designer: t.posters.designer,
      imageUrl: t.posters.imageUrl,
      showId: t.posters.showId,
      state: t.posters.state,
      owned: t.posters.owned,
    })
    .from(t.posters)
    .where(eq(t.posters.userId, userId));

  // Opt-in public memories only.
  const memoryByShow = new Map<string, string>();
  try {
    const memories = await db
      .select({ showId: t.memories.showId, text: t.memories.text })
      .from(t.memories)
      .where(and(eq(t.memories.userId, userId), eq(t.memories.public, true)));
    for (const memory of memories) memoryByShow.set(memory.showId, memory.text);
  } catch {
    // memory.public not migrated yet (0019) — memories stay private
  }

  /* ---- stats ---- */
  const performerCount = new Map<string, { name: string; count: number }>();
  const addPerformance = (artistId: string, name: string) => {
    const entry = performerCount.get(artistId) ?? { name, count: 0 };
    entry.count++;
    performerCount.set(artistId, entry);
  };
  const billedShows = new Set(billRows.map((row) => row.showId));
  for (const row of billRows) addPerformance(row.artistId, row.name);
  for (const show of attended) {
    // Shows without lineup rows still credit the primary act.
    if (!billedShows.has(show.id)) addPerformance(show.artistId, show.artistName);
  }
  // Performances witnessed: one per act per attended event — distinct
  // from events (one per night) and from unique performers (deduped).
  const performances =
    billRows.length + attended.filter((s) => !billedShows.has(s.id)).length;
  const festivalDays = attended.filter(
    (s) => s.eventType === "festival_day" || s.eventType === "festival",
  ).length;

  const venueCount = new Map<string, { name: string; count: number }>();
  const cities = new Set<string>();
  for (const show of attended) {
    const venue = venueCount.get(show.venueId) ?? { name: show.venueName, count: 0 };
    venue.count++;
    venueCount.set(show.venueId, venue);
    if (show.venueCity) cities.add(show.venueCity.toLowerCase());
  }

  const yearsSeen = attended.map((show) => Number(show.date.slice(0, 4)));
  const firstYear = yearsSeen.length ? Math.min(...yearsSeen) : undefined;
  const lastYear = yearsSeen.length ? Math.max(...yearsSeen) : undefined;
  const yearly: Array<{ year: number; count: number }> = [];
  if (firstYear !== undefined && lastYear !== undefined) {
    const perYear = new Map<number, number>();
    for (const year of yearsSeen) perYear.set(year, (perYear.get(year) ?? 0) + 1);
    for (let year = firstYear; year <= lastYear; year++) {
      yearly.push({ year, count: perYear.get(year) ?? 0 });
    }
  }

  const oldest = attended[attended.length - 1];
  const topPerformer = [...performerCount.entries()].sort(
    (a, b) => b[1].count - a[1].count,
  )[0];
  const topVenue = [...venueCount.entries()].sort(
    (a, b) => b[1].count - a[1].count,
  )[0];
  const ownedPosters = posters.filter(
    (p) => (p.state ?? (p.owned ? "own" : "want")) !== "want",
  );

  const stats: ProfileStats = {
    concerts: attended.length,
    performances,
    festivalDays,
    uniquePerformers: performerCount.size,
    uniqueVenues: venueCount.size,
    uniqueCities: cities.size,
    posters: ownedPosters.length,
    posterArtists: new Set(
      ownedPosters
        .map((p) => p.designer)
        .filter((designer) => designer && designer !== "Unknown"),
    ).size,
    firstShow: oldest
      ? {
          date: oldest.date,
          label: oldest.name ?? oldest.artistName,
          id: oldest.id,
        }
      : undefined,
    mostSeenPerformer: topPerformer
      ? { id: topPerformer[0], name: topPerformer[1].name, count: topPerformer[1].count }
      : undefined,
    mostVisitedVenue: topVenue
      ? { id: topVenue[0], name: topVenue[1].name, count: topVenue[1].count }
      : undefined,
    span:
      firstYear !== undefined && lastYear !== undefined
        ? { first: firstYear, last: lastYear }
        : undefined,
    yearly,
  };

  /* ---- timeline ---- */
  const posterByShow = new Map<string, { id: string; imageUrl: string }>();
  for (const poster of posters) {
    if (poster.showId && poster.imageUrl && !posterByShow.has(poster.showId)) {
      posterByShow.set(poster.showId, {
        id: poster.id,
        imageUrl: poster.imageUrl,
      });
    }
  }
  const timeline: TimelineEntry[] = attended.map((show) => ({
    showId: show.id,
    date: show.date,
    label: show.name ?? show.artistName,
    venueName: show.venueName,
    venueCity: show.venueCity,
    favorite: show.favorite,
    posterId: posterByShow.get(show.id)?.id,
    posterImage: posterByShow.get(show.id)?.imageUrl,
    memory: memoryByShow.get(show.id),
    setlistUrl: show.setlistFmUrl ?? undefined,
  }));

  /* ---- favorite performers (most seen; ★ = headlined a favorite) ---- */
  const starredArtists = new Set(
    attended.filter((show) => show.favorite).map((show) => show.artistId),
  );
  const favoritePerformers = [...performerCount.entries()]
    .map(([id, entry]) => ({
      id,
      name: entry.name,
      count: entry.count,
      starred: starredArtists.has(id),
    }))
    .sort((a, b) => Number(b.starred) - Number(a.starred) || b.count - a.count)
    .slice(0, 10);

  /* ---- contributions (0018 provenance; guarded) ---- */
  let contributions: ProfileData["contributions"] = null;
  try {
    const [showsDocumented] = await db
      .select({ n: sql<number>`count(*)` })
      .from(t.shows)
      .where(eq(t.shows.createdBy, userId));
    const [edits] = await db
      .select({ n: sql<number>`count(*)` })
      .from(t.recordRevisions)
      .where(eq(t.recordRevisions.editorId, userId));
    contributions = {
      showsDocumented: Number(showsDocumented?.n ?? 0),
      editsLogged: Number(edits?.n ?? 0),
      memoriesShared: memoryByShow.size,
    };
  } catch {
    // provenance tables not migrated yet (0018)
  }

  return { stats, timeline, favoritePerformers, contributions };
}
