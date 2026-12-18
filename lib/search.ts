/**
 * Archive-wide search: typo-tolerant, alias-aware, grouped by entity.
 *
 * Works entirely on the existing database — bounded name/title selects
 * plus in-process trigram scoring — so it needs no extensions and keeps
 * working on a lagging schema (each source is guarded). Ranking is pure
 * RELEVANCE (term coverage against the record's own fields); there is
 * no popularity weighting anywhere.
 *
 * Query grammar (all free-form):
 *   - 4-digit tokens 1900–2099 are years ("cursive 2012")
 *   - yyyy-mm-dd tokens are exact dates
 *   - month names narrow a year ("march 2012")
 *   - everything else matches names/titles/aliases with typo tolerance
 */

import type { Db } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { posterArtistSlug } from "@/lib/utils";

/* ------------------------------------------------------------------ */
/* Fuzzy matching (trigram dice similarity, accent/case-insensitive)   */
/* ------------------------------------------------------------------ */

export const fold = (s: string): string =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const trigrams = (s: string): Set<string> => {
  const padded = `  ${s} `;
  const grams = new Set<string>();
  for (let i = 0; i < padded.length - 2; i++) grams.add(padded.slice(i, i + 3));
  return grams;
};

/** Dice coefficient over trigrams — 0..1. */
export function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const ta = trigrams(a);
  const tb = trigrams(b);
  let shared = 0;
  for (const gram of ta) if (tb.has(gram)) shared++;
  return (2 * shared) / (ta.size + tb.size);
}

/**
 * How well one query term matches a (folded) haystack: exact substring
 * wins; otherwise the best trigram similarity against any word (typo
 * tolerance: "balroom" still finds "ballroom"). 0 = no match.
 */
export function termScore(term: string, haystack: string): number {
  if (!term || !haystack) return 0;
  if (haystack.includes(term)) return 1;
  if (term.length < 4) return 0; // too short for fuzzy — substring only
  let best = 0;
  for (const word of haystack.split(" ")) {
    const s = similarity(term, word);
    if (s > best) best = s;
  }
  return best >= 0.5 ? best * 0.9 : 0;
}

/** Coverage score: how much of the query a record satisfies (0..1). */
export function coverage(terms: string[], haystack: string): number {
  if (terms.length === 0) return 0;
  let total = 0;
  for (const term of terms) total += termScore(term, haystack);
  return total / terms.length;
}

/* ------------------------------------------------------------------ */
/* Query parsing                                                       */
/* ------------------------------------------------------------------ */

const MONTHS: Record<string, number> = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4,
  apr: 4, may: 5, june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8,
  september: 9, sep: 9, sept: 9, october: 10, oct: 10, november: 11,
  nov: 11, december: 12, dec: 12,
};

export interface ParsedQuery {
  /** Non-date words, folded. */
  terms: string[];
  years: number[];
  months: number[];
  /** Exact yyyy-mm-dd dates. */
  dates: string[];
}

export function parseQuery(q: string): ParsedQuery {
  const parsed: ParsedQuery = { terms: [], years: [], months: [], dates: [] };
  for (const raw of q.trim().split(/\s+/)) {
    const isoDate = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (isoDate) {
      parsed.dates.push(raw);
      continue;
    }
    const token = fold(raw);
    if (!token) continue;
    if (/^(19|20)\d{2}$/.test(token)) {
      parsed.years.push(Number(token));
      continue;
    }
    if (MONTHS[token] !== undefined) {
      parsed.months.push(MONTHS[token]);
      continue;
    }
    parsed.terms.push(token);
  }
  return parsed;
}

/** Does an ISO date satisfy the query's year/month/date constraints? */
function dateMatches(date: string | null | undefined, p: ParsedQuery): boolean {
  if (p.dates.length === 0 && p.years.length === 0 && p.months.length === 0) {
    return true;
  }
  if (!date) return false;
  if (p.dates.length > 0) return p.dates.includes(date.slice(0, 10));
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  if (p.years.length > 0 && !p.years.includes(year)) return false;
  if (p.months.length > 0 && !p.months.includes(month)) return false;
  return true;
}

/* ------------------------------------------------------------------ */
/* Search                                                              */
/* ------------------------------------------------------------------ */

export interface SearchHitShow {
  id: string;
  label: string;
  name: string | null;
  artistName: string | null;
  venueName: string | null;
  venueCity: string | null;
  date: string;
  score: number;
}

export interface SearchHitPoster {
  id: string;
  title: string;
  designer: string;
  year: number;
  imageUrl: string | null;
  artistName: string | null;
  venueName: string | null;
  score: number;
}

export interface SearchHitArtist {
  id: string;
  name: string;
  matchedAlias?: string;
  score: number;
}

export interface SearchHitVenue {
  id: string;
  name: string;
  city: string;
  matchedAlias?: string;
  score: number;
}

export interface SearchHitPosterArtist {
  slug: string;
  name: string;
  score: number;
}

export interface SearchResults {
  parsed: ParsedQuery;
  shows: SearchHitShow[];
  posters: SearchHitPoster[];
  artists: SearchHitArtist[];
  venues: SearchHitVenue[];
  posterArtists: SearchHitPosterArtist[];
  total: number;
}

const PER_GROUP = 12;
/** Minimum coverage to keep a hit — relevance bar, not popularity. */
const MIN_SCORE = 0.45;

const top = <T extends { score: number }>(hits: T[]): T[] =>
  hits
    .filter((hit) => hit.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score)
    .slice(0, PER_GROUP);

export async function searchArchive(
  db: Db,
  q: string,
): Promise<SearchResults> {
  const parsed = parseQuery(q);
  const { terms } = parsed;
  const dated =
    parsed.years.length > 0 || parsed.months.length > 0 || parsed.dates.length > 0;

  const empty: SearchResults = {
    parsed,
    shows: [],
    posters: [],
    artists: [],
    venues: [],
    posterArtists: [],
    total: 0,
  };
  if (terms.length === 0 && !dated) return empty;

  /* ---- candidates (bounded, guarded) ---- */

  let artistRows: Array<{ id: string; name: string }> = [];
  try {
    artistRows = await db
      .select({ id: t.artists.id, name: t.artists.name })
      .from(t.artists)
      .limit(20000);
  } catch {
    /* ignore */
  }
  const artistAliasRows = new Map<string, string[]>();
  try {
    const rows = await db
      .select({ artistId: t.artistAliases.artistId, alias: t.artistAliases.alias })
      .from(t.artistAliases)
      .limit(20000);
    for (const row of rows) {
      const list = artistAliasRows.get(row.artistId) ?? [];
      list.push(fold(row.alias));
      artistAliasRows.set(row.artistId, list);
    }
  } catch {
    /* artist_alias not migrated yet (0025) */
  }

  let venueRows: Array<{ id: string; name: string; city: string }> = [];
  try {
    venueRows = await db
      .select({ id: t.venues.id, name: t.venues.name, city: t.venues.city })
      .from(t.venues)
      .limit(20000);
  } catch {
    /* ignore */
  }
  const venueAliasRows = new Map<string, string[]>();
  try {
    const rows = await db
      .select({ venueId: t.venueAliases.venueId, alias: t.venueAliases.alias })
      .from(t.venueAliases)
      .limit(20000);
    for (const row of rows) {
      const list = venueAliasRows.get(row.venueId) ?? [];
      list.push(fold(row.alias));
      venueAliasRows.set(row.venueId, list);
    }
  } catch {
    /* venue_alias not migrated yet (0018) */
  }

  let showRows: Array<{
    id: string;
    name: string | null;
    date: string;
    artistId: string;
    venueId: string;
  }> = [];
  try {
    showRows = await db
      .select({
        id: t.shows.id,
        name: t.shows.name,
        date: t.shows.date,
        artistId: t.shows.artistId,
        venueId: t.shows.venueId,
      })
      .from(t.shows)
      .limit(20000);
  } catch {
    /* ignore */
  }

  let posterRows: Array<{
    id: string;
    title: string;
    designer: string;
    year: number;
    imageUrl: string | null;
    showId: string | null;
  }> = [];
  try {
    posterRows = await db
      .select({
        id: t.posters.id,
        title: t.posters.title,
        designer: t.posters.designer,
        year: t.posters.year,
        imageUrl: t.posters.imageUrl,
        showId: t.posters.showId,
      })
      .from(t.posters)
      .limit(20000);
  } catch {
    /* ignore */
  }

  // Poster-artist display names: the curated table first, every credited
  // designer as fallback.
  const posterArtistNames = new Map<string, string>();
  for (const p of posterRows) {
    const name = p.designer?.trim();
    if (!name || name.toLowerCase() === "unknown") continue;
    const slug = posterArtistSlug(name);
    if (slug && !posterArtistNames.has(slug)) posterArtistNames.set(slug, name);
  }
  try {
    const rows = await db
      .select({ slug: t.posterArtists.slug, name: t.posterArtists.name })
      .from(t.posterArtists)
      .limit(20000);
    for (const row of rows) posterArtistNames.set(row.slug, row.name);
  } catch {
    /* poster_artist not migrated yet */
  }

  /* ---- entity scoring ---- */

  const artistInfo = new Map(
    artistRows.map((a) => [a.id, { name: a.name, folded: fold(a.name) }]),
  );
  const venueInfo = new Map(
    venueRows.map((v) => [
      v.id,
      { name: v.name, city: v.city, folded: fold(`${v.name} ${v.city}`) },
    ]),
  );

  const artists: SearchHitArtist[] =
    terms.length === 0
      ? []
      : artistRows.map((a) => {
          const direct = coverage(terms, artistInfo.get(a.id)!.folded);
          let aliasScore = 0;
          let matchedAlias: string | undefined;
          for (const alias of artistAliasRows.get(a.id) ?? []) {
            const s = coverage(terms, alias);
            if (s > aliasScore) {
              aliasScore = s;
              matchedAlias = alias;
            }
          }
          return {
            id: a.id,
            name: a.name,
            matchedAlias: aliasScore > direct ? matchedAlias : undefined,
            score: Math.max(direct, aliasScore),
          };
        });

  const venues: SearchHitVenue[] =
    terms.length === 0
      ? []
      : venueRows.map((v) => {
          const direct = coverage(terms, venueInfo.get(v.id)!.folded);
          let aliasScore = 0;
          let matchedAlias: string | undefined;
          for (const alias of venueAliasRows.get(v.id) ?? []) {
            const s = coverage(terms, alias);
            if (s > aliasScore) {
              aliasScore = s;
              matchedAlias = alias;
            }
          }
          return {
            id: v.id,
            name: v.name,
            city: v.city,
            matchedAlias: aliasScore > direct ? matchedAlias : undefined,
            score: Math.max(direct, aliasScore),
          };
        });

  const posterArtists: SearchHitPosterArtist[] =
    terms.length === 0
      ? []
      : [...posterArtistNames.entries()].map(([slug, name]) => ({
          slug,
          name,
          score: coverage(terms, fold(name)),
        }));

  // Shows: coverage over the combined record (title + performer + venue
  // + city + aliases), hard-filtered by any date constraint. A combined
  // query like "Cursive 2012 Bowery Ballroom" scores full coverage only
  // on the show where all three line up.
  const shows: SearchHitShow[] = showRows
    .filter((s) => dateMatches(s.date, parsed))
    .map((s) => {
      const artist = artistInfo.get(s.artistId);
      const venue = venueInfo.get(s.venueId);
      const aliasText = [
        ...(artistAliasRows.get(s.artistId) ?? []),
        ...(venueAliasRows.get(s.venueId) ?? []),
      ].join(" ");
      const haystack = fold(
        `${s.name ?? ""} ${artist?.name ?? ""} ${venue?.name ?? ""} ${venue?.city ?? ""} ${aliasText}`,
      );
      // A pure date query ("march 2012") lists the matching shows.
      const score = terms.length === 0 ? 1 : coverage(terms, haystack);
      return {
        id: s.id,
        label: s.name ?? artist?.name ?? "Show",
        name: s.name,
        artistName: artist?.name ?? null,
        venueName: venue?.name ?? null,
        venueCity: venue?.city ?? null,
        date: s.date,
        score,
      };
    });

  // Posters: own fields + their show's context, same date filter via the
  // show (or the poster's year when unlinked).
  const showById = new Map(showRows.map((s) => [s.id, s]));
  const posters: SearchHitPoster[] = posterRows
    .filter((p) => {
      const show = p.showId ? showById.get(p.showId) : undefined;
      return show
        ? dateMatches(show.date, parsed)
        : dateMatches(`${p.year}-01-01`, {
            ...parsed,
            months: [],
            dates: [],
          });
    })
    .map((p) => {
      const show = p.showId ? showById.get(p.showId) : undefined;
      const artist = show ? artistInfo.get(show.artistId) : undefined;
      const venue = show ? venueInfo.get(show.venueId) : undefined;
      const haystack = fold(
        `${p.title} ${p.designer} ${artist?.name ?? ""} ${venue?.name ?? ""} ${venue?.city ?? ""} ${p.year}`,
      );
      const score = terms.length === 0 ? 1 : coverage(terms, haystack);
      return {
        id: p.id,
        title: p.title,
        designer: p.designer,
        year: p.year,
        imageUrl: p.imageUrl,
        artistName: artist?.name ?? null,
        venueName: venue?.name ?? null,
        score,
      };
    });

  const results: SearchResults = {
    parsed,
    shows: top(shows),
    posters: top(posters),
    artists: top(artists),
    venues: top(venues),
    posterArtists: top(posterArtists),
    total: 0,
  };
  results.total =
    results.shows.length +
    results.posters.length +
    results.artists.length +
    results.venues.length +
    results.posterArtists.length;
  return results;
}
