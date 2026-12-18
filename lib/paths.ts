/**
 * Canonical, human-readable URLs for public records.
 *
 * Pattern: /<type>/<id>/<slug> — the id stays the lookup key (so every
 * pre-slug URL keeps working), and the page issues a permanent redirect
 * to the slugged canonical when the slug is missing or stale. The slug
 * is derived purely from real record fields; a record without enough
 * data simply keeps its bare-id URL.
 */

import { posterArtistSlug } from "@/lib/utils";

/** URL-safe slug (ascii, hyphenated), capped so URLs stay sane. */
export function slugify(text: string): string {
  return posterArtistSlug(text).slice(0, 80).replace(/^-+|-+$/g, "");
}

const join = (parts: Array<string | number | null | undefined>): string =>
  slugify(
    parts
      .filter((part) => part !== undefined && part !== null && part !== "")
      .join(" "),
  );

/* ---- slugs -------------------------------------------------------- */

export function posterSlug(poster: {
  title?: string | null;
  artistName?: string | null;
  venueName?: string | null;
  year?: number | null;
}): string {
  return join([
    poster.artistName ?? poster.title,
    poster.venueName,
    poster.year,
  ]);
}

export function showSlug(show: {
  name?: string | null;
  artistName?: string | null;
  venueName?: string | null;
  date?: string | null;
}): string {
  return join([
    show.name ?? show.artistName,
    show.venueName,
    show.date, // ISO yyyy-mm-dd slugs to yyyy-mm-dd
  ]);
}

export const artistSlug = (name?: string | null): string => join([name]);

export function venueSlug(venue: {
  name?: string | null;
  city?: string | null;
}): string {
  return join([venue.name, venue.city]);
}

/* ---- paths -------------------------------------------------------- */

const withSlug = (base: string, slug: string): string =>
  slug ? `${base}/${slug}` : base;

export const posterPath = (
  id: string,
  poster?: Parameters<typeof posterSlug>[0],
): string => withSlug(`/posters/${id}`, poster ? posterSlug(poster) : "");

export const showPath = (
  id: string,
  show?: Parameters<typeof showSlug>[0],
): string => withSlug(`/shows/${id}`, show ? showSlug(show) : "");

export const artistPath = (id: string, name?: string | null): string =>
  withSlug(`/artists/${id}`, artistSlug(name));

export const venuePath = (
  id: string,
  venue?: Parameters<typeof venueSlug>[0],
): string => withSlug(`/venues/${id}`, venue ? venueSlug(venue) : "");

/**
 * The slug the request carried (optional catch-all segment), normalized
 * for comparison against the canonical slug.
 */
export const givenSlug = (slug?: string[]): string =>
  (slug ?? []).join("/").toLowerCase();
