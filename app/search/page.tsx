import Link from "next/link";
import { CalendarDays, Frame, MapPin, Paintbrush, Search, Users } from "lucide-react";

import { getDb, type Db } from "@/lib/db";
import { searchArchive, type SearchResults } from "@/lib/search";
import { artistPath, posterPath, showPath, venuePath } from "@/lib/paths";
import { formatShortDate } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { thumbUrl } from "@/lib/img";

/** Internal search results — useful to people, kept out of the index
 * (robots.txt disallows /search and the page is noindex). */
export const metadata = {
  title: "Search",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

/**
 * Archive-wide search, grouped by entity. Typo-tolerant, alias-aware,
 * date-aware, ranked purely by relevance: "Cursive 2012 Bowery Ballroom"
 * finds the night where performer, venue, and year all line up.
 */
export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
  const query = (q ?? "").trim();
  const db = getDb() as Db | null;

  let results: SearchResults | null = null;
  if (db && query) {
    try {
      results = await searchArchive(db, query);
    } catch (error) {
      console.warn("[search] failed:", error);
    }
  }

  return (
    <div className="space-y-8">
      <PageHeader
        title="Search the archive"
        subtitle="Shows, posters, performers, venues, and poster artists — combine them freely: “cursive 2012 bowery ballroom”, “emek flaming lips”, “fillmore 1997”."
      />

      <form action="/search" method="get" className="flex max-w-xl gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            name="q"
            defaultValue={query}
            autoFocus={!query}
            placeholder="Artist, venue, poster artist, year, date…"
            className="h-10 w-full rounded-lg border border-border bg-secondary pl-9 pr-3 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
        <Button type="submit">Search</Button>
      </form>

      {!query ? null : !results || results.total === 0 ? (
        <p className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
          Nothing in the archive matches “{query}” — check the spelling, or
          try fewer words. Typos are usually fine; very short fragments
          aren&apos;t.
        </p>
      ) : (
        <div className="space-y-8">
          {/* ---- Shows ---- */}
          {results.shows.length > 0 ? (
            <section>
              <h2 className="mb-3 flex items-center gap-2 text-base font-semibold">
                <CalendarDays className="h-4 w-4 text-primary" />
                Shows
              </h2>
              <ol className="grid gap-2 sm:grid-cols-2">
                {results.shows.map((show) => (
                  <li key={show.id}>
                    <Link
                      href={showPath(show.id, {
                        name: show.name,
                        artistName: show.artistName,
                        venueName: show.venueName,
                        date: show.date,
                      })}
                      className="block rounded-lg border border-border bg-card px-3.5 py-2.5 transition-colors hover:border-white/20"
                    >
                      <p className="truncate text-sm font-medium">{show.label}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {[show.venueName, show.venueCity, formatShortDate(show.date)]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </Link>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}

          {/* ---- Posters ---- */}
          {results.posters.length > 0 ? (
            <section>
              <h2 className="mb-3 flex items-center gap-2 text-base font-semibold">
                <Frame className="h-4 w-4 text-primary" />
                Posters
              </h2>
              <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
                {results.posters.map((poster) => (
                  <Link
                    key={poster.id}
                    href={posterPath(poster.id, poster)}
                    className="group block"
                  >
                    {poster.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={thumbUrl(poster.imageUrl, 420)}
                        alt={`${poster.artistName ?? poster.title} concert poster by ${poster.designer}`}
                        loading="lazy"
                        className="aspect-[3/4] w-full rounded-lg border border-white/10 bg-black/40 object-contain transition-transform group-hover:scale-[1.02]"
                      />
                    ) : (
                      <div className="flex aspect-[3/4] items-center justify-center rounded-lg border border-border bg-secondary p-2 text-center font-mono text-[10px] uppercase text-muted-foreground">
                        {poster.title}
                      </div>
                    )}
                    <p className="mt-1.5 truncate text-xs text-muted-foreground">
                      {poster.year} · {poster.designer}
                    </p>
                  </Link>
                ))}
              </div>
            </section>
          ) : null}

          {/* ---- Performers ---- */}
          {results.artists.length > 0 ? (
            <section>
              <h2 className="mb-3 flex items-center gap-2 text-base font-semibold">
                <Users className="h-4 w-4 text-primary" />
                Performers
              </h2>
              <div className="flex flex-wrap gap-2">
                {results.artists.map((artist) => (
                  <Link
                    key={artist.id}
                    href={artistPath(artist.id, artist.name)}
                    className="rounded-full border border-border bg-card px-3.5 py-2 text-sm transition-colors hover:border-white/25"
                  >
                    {artist.name}
                    {artist.matchedAlias ? (
                      <span className="ml-1.5 text-xs text-muted-foreground">
                        also “{artist.matchedAlias}”
                      </span>
                    ) : null}
                  </Link>
                ))}
              </div>
            </section>
          ) : null}

          {/* ---- Venues ---- */}
          {results.venues.length > 0 ? (
            <section>
              <h2 className="mb-3 flex items-center gap-2 text-base font-semibold">
                <MapPin className="h-4 w-4 text-primary" />
                Venues
              </h2>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {results.venues.map((venue) => (
                  <Link
                    key={venue.id}
                    href={venuePath(venue.id, venue)}
                    className="rounded-lg border border-border bg-card px-3.5 py-2.5 transition-colors hover:border-white/20"
                  >
                    <p className="truncate text-sm font-medium">{venue.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {venue.city}
                      {venue.matchedAlias ? ` · also “${venue.matchedAlias}”` : ""}
                    </p>
                  </Link>
                ))}
              </div>
            </section>
          ) : null}

          {/* ---- Poster artists ---- */}
          {results.posterArtists.length > 0 ? (
            <section>
              <h2 className="mb-3 flex items-center gap-2 text-base font-semibold">
                <Paintbrush className="h-4 w-4 text-primary" />
                Poster artists
              </h2>
              <div className="flex flex-wrap gap-2">
                {results.posterArtists.map((pa) => (
                  <Link
                    key={pa.slug}
                    href={`/poster-artists/${pa.slug}`}
                    className="rounded-full border border-border bg-card px-3.5 py-2 text-sm transition-colors hover:border-white/25"
                  >
                    {pa.name}
                  </Link>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}
