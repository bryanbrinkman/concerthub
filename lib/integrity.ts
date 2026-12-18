/**
 * Integrity review: duplicate + junk candidate detection over the
 * communal catalog. Pure detection — callers (the admin page and the
 * dry-run audit script) decide what to do; nothing here writes, and
 * nothing anywhere merges without a human choosing keep/drop.
 */

import { sql } from "drizzle-orm";

import type { Db } from "@/lib/db";
import * as t from "@/lib/db/schema";
import {
  classifyPerformerName,
  normalizeArtistName,
  normalizeCity,
  normalizeVenueName,
  type PerformerVerdict,
} from "@/lib/normalize";
import { similarity } from "@/lib/search";

export interface DupShowEntry {
  id: string;
  date: string;
  label: string;
  venueName: string;
  venueId: string;
  eventType: string;
  hasSetlistFm: boolean;
  artifacts: number;
}

export interface DupShowGroup {
  /** likely_duplicate | venue_variants | same_venue_date */
  kind: "likely_duplicate" | "venue_variants" | "same_venue_date";
  shows: DupShowEntry[];
}

export interface SuspectArtist {
  id: string;
  name: string;
  reason: NonNullable<PerformerVerdict["reason"]>;
  hard: boolean;
  references: number;
}

export interface DupVenueGroup {
  venues: Array<{ id: string; name: string; city: string; showCount: number }>;
}

export interface IntegrityReport {
  dupShows: DupShowGroup[];
  suspectArtists: SuspectArtist[];
  dupVenues: DupVenueGroup[];
  unlinkedPosters: number;
}

export async function findIntegrityIssues(db: Db): Promise<IntegrityReport> {
  const [shows, artists, venues, billCounts, posterCounts] = await Promise.all([
    db
      .select({
        id: t.shows.id,
        date: t.shows.date,
        name: t.shows.name,
        eventType: t.shows.eventType,
        artistId: t.shows.artistId,
        venueId: t.shows.venueId,
        setlistFmId: t.shows.setlistFmId,
      })
      .from(t.shows),
    db.select({ id: t.artists.id, name: t.artists.name }).from(t.artists),
    db
      .select({ id: t.venues.id, name: t.venues.name, city: t.venues.city })
      .from(t.venues),
    db
      .select({
        artistId: t.showPerformers.artistId,
        n: sql<number>`count(*)`,
      })
      .from(t.showPerformers)
      .groupBy(t.showPerformers.artistId),
    db
      .select({ showId: t.posters.showId, n: sql<number>`count(*)` })
      .from(t.posters)
      .groupBy(t.posters.showId),
  ]);

  const artistName = new Map(artists.map((a) => [a.id, a.name]));
  const venueById = new Map(venues.map((v) => [v.id, v]));
  const billCount = new Map(billCounts.map((r) => [r.artistId, Number(r.n)]));
  const postersByShow = new Map(
    posterCounts
      .filter((r) => r.showId)
      .map((r) => [r.showId as string, Number(r.n)]),
  );
  const headlineCount = new Map<string, number>();
  for (const s of shows) {
    headlineCount.set(s.artistId, (headlineCount.get(s.artistId) ?? 0) + 1);
  }

  /* Duplicate show candidates: same date + normalized venue/city. */
  const dupShows: DupShowGroup[] = [];
  const byKey = new Map<string, typeof shows>();
  for (const s of shows) {
    const venue = venueById.get(s.venueId);
    const key = `${s.date}|${normalizeVenueName(venue?.name ?? "")}|${normalizeCity(venue?.city ?? "")}`;
    const list = byKey.get(key) ?? [];
    list.push(s);
    byKey.set(key, list);
  }
  for (const group of byKey.values()) {
    if (group.length < 2) continue;
    const normArtists = group.map((s) =>
      normalizeArtistName(artistName.get(s.artistId) ?? ""),
    );
    // Same night + same room + SIMILAR performer names ("Jeff Lynne's
    // ELO" vs "ELO") is a likely duplicate too, not just exact-name
    // matches. Trigram similarity, conservative threshold — this only
    // raises review confidence; nothing ever merges automatically.
    const similarArtists = normArtists.some((a, i) =>
      normArtists.some(
        (b, j) =>
          i < j &&
          (a === b ||
            a.includes(b) ||
            b.includes(a) ||
            similarity(a, b) >= 0.55),
      ),
    );
    const venueIds = new Set(group.map((s) => s.venueId));
    const kind: DupShowGroup["kind"] = similarArtists
      ? "likely_duplicate"
      : venueIds.size > 1
        ? "venue_variants"
        : "same_venue_date";
    dupShows.push({
      kind,
      shows: group.map((s) => ({
        id: s.id,
        date: s.date,
        label: s.name ?? artistName.get(s.artistId) ?? "Unknown",
        venueName: venueById.get(s.venueId)?.name ?? "Unknown venue",
        venueId: s.venueId,
        eventType: s.eventType,
        hasSetlistFm: Boolean(s.setlistFmId),
        artifacts: postersByShow.get(s.id) ?? 0,
      })),
    });
  }
  const rank = (g: DupShowGroup) => (g.kind === "likely_duplicate" ? 0 : 1);
  dupShows.sort((a, b) => rank(a) - rank(b));

  /* Suspect performers. */
  const suspectArtists: SuspectArtist[] = [];
  for (const a of artists) {
    const verdict = classifyPerformerName(a.name);
    if (verdict.ok || !verdict.reason) continue;
    suspectArtists.push({
      id: a.id,
      name: a.name,
      reason: verdict.reason,
      hard: verdict.hard,
      references: (headlineCount.get(a.id) ?? 0) + (billCount.get(a.id) ?? 0),
    });
  }
  suspectArtists.sort((a, b) => a.references - b.references);

  /* Duplicate venues: same normalized name + same normalized city.
   * Same name in DIFFERENT cities is legitimate and never flagged. */
  const dupVenues: DupVenueGroup[] = [];
  const showsPerVenue = new Map<string, number>();
  for (const s of shows) {
    showsPerVenue.set(s.venueId, (showsPerVenue.get(s.venueId) ?? 0) + 1);
  }
  const byVenueKey = new Map<string, typeof venues>();
  for (const v of venues) {
    const key = `${normalizeVenueName(v.name)}|${normalizeCity(v.city)}`;
    const list = byVenueKey.get(key) ?? [];
    list.push(v);
    byVenueKey.set(key, list);
  }
  for (const group of byVenueKey.values()) {
    if (group.length < 2) continue;
    dupVenues.push({
      venues: group.map((v) => ({
        id: v.id,
        name: v.name,
        city: v.city,
        showCount: showsPerVenue.get(v.id) ?? 0,
      })),
    });
  }

  const unlinked = await db
    .select({ n: sql<number>`count(*)` })
    .from(t.posters)
    .where(sql`${t.posters.designId} IS NULL`);

  return {
    dupShows,
    suspectArtists,
    dupVenues,
    unlinkedPosters: Number(unlinked[0]?.n ?? 0),
  };
}
