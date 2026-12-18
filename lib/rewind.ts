/**
 * Rewind: a collector's year in live music, computed entirely from
 * their real records — attended shows, the posters they cataloged, the
 * rooms and performers behind them. Nothing is invented and nothing
 * private leaks: every field here is derived from data the profile
 * already shows (no prices, no private notes, no seat info).
 */

import { and, eq, like } from "drizzle-orm";

import type { Db } from "@/lib/db";
import * as t from "@/lib/db/schema";

export interface RewindShow {
  id: string;
  label: string;
  name: string | null;
  artistName: string | null;
  venueName: string | null;
  venueCity: string | null;
  date: string;
}

export interface RewindPoster {
  id: string;
  title: string;
  designer: string;
  year: number;
  imageUrl: string | null;
  artistName: string | null;
  venueName: string | null;
}

export interface Rewind {
  year: number;
  shows: RewindShow[];
  posters: RewindPoster[];
  performerCount: number;
  venueCount: number;
  cityCount: number;
  topPerformers: Array<{ id: string; name: string; count: number }>;
  topVenue?: { id: string; name: string; city: string; count: number };
  firstShow?: RewindShow;
  lastShow?: RewindShow;
}

/** Years (newest first) in which the collector attended a show or
 * cataloged a poster — the picker for /rewind. */
export async function rewindYears(db: Db, userId: string): Promise<number[]> {
  const years = new Set<number>();
  try {
    const rows = await db
      .select({ date: t.shows.date })
      .from(t.userShows)
      .innerJoin(t.shows, eq(t.userShows.showId, t.shows.id))
      .where(eq(t.userShows.userId, userId));
    for (const row of rows) {
      const year = Number(row.date?.slice(0, 4));
      if (year) years.add(year);
    }
  } catch {
    /* ignore */
  }
  try {
    const rows = await db
      .select({ year: t.posters.year })
      .from(t.posters)
      .where(eq(t.posters.userId, userId));
    for (const row of rows) if (row.year) years.add(row.year);
  } catch {
    /* ignore */
  }
  return [...years].sort((a, b) => b - a);
}

export async function getRewind(
  db: Db,
  userId: string,
  year: number,
): Promise<Rewind | null> {
  if (!Number.isFinite(year) || year < 1900 || year > 2100) return null;

  let shows: RewindShow[] = [];
  try {
    const rows = await db
      .select({
        id: t.shows.id,
        name: t.shows.name,
        date: t.shows.date,
        artistId: t.shows.artistId,
        artistName: t.artists.name,
        venueId: t.shows.venueId,
        venueName: t.venues.name,
        venueCity: t.venues.city,
      })
      .from(t.userShows)
      .innerJoin(t.shows, eq(t.userShows.showId, t.shows.id))
      .leftJoin(t.artists, eq(t.shows.artistId, t.artists.id))
      .leftJoin(t.venues, eq(t.shows.venueId, t.venues.id))
      .where(
        and(eq(t.userShows.userId, userId), like(t.shows.date, `${year}-%`)),
      );
    shows = rows
      .map((row) => ({
        id: row.id,
        label: row.name ?? row.artistName ?? "Show",
        name: row.name,
        artistName: row.artistName,
        venueName: row.venueName,
        venueCity: row.venueCity,
        date: row.date,
      }))
      .sort((a, b) => a.date.localeCompare(b.date));
  } catch {
    /* ignore */
  }

  let posters: RewindPoster[] = [];
  try {
    const rows = await db
      .select({
        id: t.posters.id,
        title: t.posters.title,
        designer: t.posters.designer,
        year: t.posters.year,
        imageUrl: t.posters.imageUrl,
        artistName: t.artists.name,
        venueName: t.venues.name,
      })
      .from(t.posters)
      .leftJoin(t.shows, eq(t.posters.showId, t.shows.id))
      .leftJoin(t.artists, eq(t.shows.artistId, t.artists.id))
      .leftJoin(t.venues, eq(t.shows.venueId, t.venues.id))
      .where(and(eq(t.posters.userId, userId), eq(t.posters.year, year)));
    posters = rows;
  } catch {
    /* ignore */
  }

  if (shows.length === 0 && posters.length === 0) return null;

  // Aggregates from the show list (bill-aware extras are a later pass —
  // headline attribution keeps the numbers honest and simple).
  const performerIds = new Map<string, { name: string; count: number }>();
  const venueIds = new Map<string, { name: string; city: string; count: number }>();
  const cities = new Set<string>();
  // Re-query minimal fields was avoided: reuse rows above via ids.
  for (const show of shows) {
    if (show.artistName) {
      const key = show.artistName;
      const entry = performerIds.get(key) ?? { name: key, count: 0 };
      entry.count += 1;
      performerIds.set(key, entry);
    }
    if (show.venueName) {
      const key = `${show.venueName}|${show.venueCity ?? ""}`;
      const entry =
        venueIds.get(key) ?? {
          name: show.venueName,
          city: show.venueCity ?? "",
          count: 0,
        };
      entry.count += 1;
      venueIds.set(key, entry);
    }
    if (show.venueCity) cities.add(show.venueCity);
  }
  const topPerformers = [...performerIds.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 5)
    .map((entry, index) => ({ id: String(index), ...entry }));
  const topVenueEntry = [...venueIds.values()].sort(
    (a, b) => b.count - a.count,
  )[0];

  return {
    year,
    shows,
    posters,
    performerCount: performerIds.size,
    venueCount: venueIds.size,
    cityCount: cities.size,
    topPerformers,
    topVenue: topVenueEntry
      ? { id: "0", ...topVenueEntry }
      : undefined,
    firstShow: shows[0],
    lastShow: shows[shows.length - 1],
  };
}
