import Link from "next/link";
import { Frame, Plus } from "lucide-react";
import { desc, eq } from "drizzle-orm";

import { getArchive, posterState } from "@/lib/archive";
import { getDb } from "@/lib/db";
import { posterPath } from "@/lib/paths";
import * as t from "@/lib/db/schema";
import { formatShortDate } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { StateBadge } from "@/components/state-badge";
import { EmptyState } from "@/components/empty-state";
import { collectionPageJsonLd, routeMetadata } from "@/lib/seo";
import { JsonLd } from "@/components/json-ld";
import { thumbUrl } from "@/lib/img";

export const metadata = routeMetadata({
  title: "Concert Posters — The Community Archive | Concert Collect",
  description:
    "Browse every concert poster cataloged by the Concert Collect community — gig posters, screen prints, editions, and variants, connected to the shows they're from.",
  path: "/posters",
});

interface WallPoster {
  id: string;
  title: string;
  designer: string;
  year: number;
  imageUrl?: string;
  state: "own" | "want" | "trade" | "sell";
  artistName?: string;
  venueName?: string;
  showDate?: string;
  ownerName?: string;
}

/**
 * The community poster database: every cataloged print across all
 * collectors, searchable. Personal collections live at /my-posters.
 */
export default async function PostersPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    year?: string;
    status?: string;
    layout?: string;
    page?: string;
  }>;
}) {
  const { q, year, status, layout, page } = await searchParams;
  const masonry = layout === "masonry";
  // Layout toggle links preserve the active filters.
  const baseParams = new URLSearchParams();
  if (q) baseParams.set("q", q);
  if (year) baseParams.set("year", year);
  if (status) baseParams.set("status", status);
  const layoutHref = (l?: string) => {
    const p = new URLSearchParams(baseParams);
    if (l) p.set("layout", l);
    const qs = p.toString();
    return `/posters${qs ? `?${qs}` : ""}`;
  };
  const db = getDb();
  const archive = await getArchive();

  let posters: WallPoster[] = [];
  if (db) {
    try {
      const rows = await db
        .select({
          id: t.posters.id,
          title: t.posters.title,
          designer: t.posters.designer,
          year: t.posters.year,
          imageUrl: t.posters.imageUrl,
          state: t.posters.state,
          owned: t.posters.owned,
          artistName: t.artists.name,
          venueName: t.venues.name,
          showDate: t.shows.date,
          ownerName: t.users.name,
        })
        .from(t.posters)
        .innerJoin(t.users, eq(t.posters.userId, t.users.id))
        .leftJoin(t.shows, eq(t.posters.showId, t.shows.id))
        .leftJoin(t.artists, eq(t.shows.artistId, t.artists.id))
        .leftJoin(t.venues, eq(t.shows.venueId, t.venues.id))
        .orderBy(desc(t.posters.year))
        .limit(2000);
      posters = rows.map((row) => ({
        id: row.id,
        title: row.title,
        designer: row.designer,
        year: row.year,
        imageUrl: row.imageUrl ?? undefined,
        state: (row.state ?? (row.owned ? "own" : "want")) as WallPoster["state"],
        artistName: row.artistName ?? undefined,
        venueName: row.venueName ?? undefined,
        showDate: row.showDate ?? undefined,
        ownerName: row.ownerName ?? undefined,
      }));
    } catch (error) {
      console.warn("[posters] community query failed:", error);
    }
  }
  // Demo mode / unreachable DB: the seeded archive stands in.
  if (posters.length === 0 && archive.demo) {
    posters = archive.posters.map((p) => ({
      id: p.id,
      title: p.title,
      designer: p.designer,
      year: p.year,
      imageUrl: p.imageUrl,
      state: posterState(p),
    }));
  }

  const tokens = (q ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length > 0) {
    posters = posters.filter((p) => {
      const hay =
        `${p.title} ${p.designer} ${p.artistName ?? ""} ${p.venueName ?? ""} ${p.year} ${p.ownerName ?? ""}`.toLowerCase();
      return tokens.every((token) => hay.includes(token));
    });
  }
  if (year && /^\d{4}$/.test(year.trim())) {
    posters = posters.filter((p) => String(p.year) === year.trim());
  }
  if (status && ["want", "trade", "sell"].includes(status)) {
    posters = posters.filter((p) => p.state === status);
  }

  // Pagination AFTER filters so every page is full. 60 keeps the grid
  // fast on phones; prev/next are plain links (crawlable, no JS).
  const PER_PAGE = 60;
  const pageNum = Math.max(1, Number(page) || 1);
  const pageCount = Math.max(1, Math.ceil(posters.length / PER_PAGE));
  const current = Math.min(pageNum, pageCount);
  const paged = posters.slice((current - 1) * PER_PAGE, current * PER_PAGE);
  const pageHref = (n: number) => {
    const p = new URLSearchParams(baseParams);
    if (layout) p.set("layout", layout);
    if (n > 1) p.set("page", String(n));
    const qs = p.toString();
    return `/posters${qs ? `?${qs}` : ""}`;
  };

  return (
    <div>
      <JsonLd
        data={[
          collectionPageJsonLd({
            name: "Concert posters on Concert Collect",
            description:
              "Concert posters cataloged by the Concert Collect community — prints, editions, and variants connected to real shows.",
            path: "/posters",
          }),
        ]}
      />
      <PageHeader
        title="Poster Database"
        subtitle="Every print cataloged by the community — the visual record of live music. Your own flat file lives in My Posters."
        actions={
          <Button asChild>
            <Link href="/add/poster">
              <Plus />
              Add poster
            </Link>
          </Button>
        }
      />

      <form
        action="/posters"
        method="get"
        className="mb-5 flex max-w-2xl flex-wrap items-center gap-2"
      >
        <input
          type="search"
          name="q"
          defaultValue={q ?? ""}
          placeholder="Search — artist, poster artist, venue…"
          className="h-8 min-w-0 flex-1 basis-52 rounded-lg border border-border bg-secondary px-3 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <input
          name="year"
          defaultValue={year ?? ""}
          inputMode="numeric"
          placeholder="Year"
          className="h-8 w-20 rounded-lg border border-border bg-secondary px-3 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <select
          name="status"
          defaultValue={status ?? ""}
          className="h-8 rounded-lg border border-border bg-secondary px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="">Any status</option>
          <option value="trade">For Trade</option>
          <option value="sell">For Sale</option>
          <option value="want">Wanted</option>
        </select>
        {masonry ? <input type="hidden" name="layout" value="masonry" /> : null}
        <Button type="submit" variant="outline">
          Search
        </Button>
        <div
          className="ml-auto flex items-center gap-1 text-xs"
          role="group"
          aria-label="Gallery layout"
        >
          <Link
            href={layoutHref()}
            aria-current={!masonry ? "page" : undefined}
            className={`rounded-md px-2.5 py-1.5 transition-colors ${!masonry ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground"}`}
          >
            Grid
          </Link>
          <Link
            href={layoutHref("masonry")}
            aria-current={masonry ? "page" : undefined}
            className={`rounded-md px-2.5 py-1.5 transition-colors ${masonry ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground"}`}
          >
            Masonry
          </Link>
        </div>
      </form>

      {posters.length === 0 ? (
        <EmptyState
          icon={Frame}
          title={q ? `Nothing matches "${q}"` : "No posters in the archive yet"}
          description="Prints appear here as collectors catalog them. Know of one? Help complete the archive."
          actionLabel="Add a poster"
          actionHref="/add/poster"
        />
      ) : (
        <div
          className={
            masonry
              ? // Masonry: CSS columns, each print at its TRUE aspect ratio —
                // no letterboxing, no cropping, museum-wall rhythm.
                "columns-2 gap-4 sm:columns-3 lg:columns-4 xl:columns-5 [&>a]:mb-4 [&>a]:break-inside-avoid"
              : "grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"
          }
        >
          {paged.map((poster) => (
            <Link
              key={poster.id}
              href={posterPath(poster.id, poster)}
              className="group block"
            >
              {poster.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={thumbUrl(poster.imageUrl, 560)}
                  alt={`${poster.title} — art by ${poster.designer}`}
                  loading="lazy"
                  decoding="async"
                  className={
                    masonry
                      ? "w-full rounded-lg border border-white/10 bg-black/40 transition-transform duration-300 group-hover:scale-[1.01]"
                      : "aspect-[3/4] w-full rounded-lg border border-white/10 bg-black/40 object-contain transition-transform duration-300 group-hover:scale-[1.02]"
                  }
                />
              ) : (
                <div className="flex aspect-[3/4] items-center justify-center rounded-lg border border-border bg-secondary p-3 text-center font-mono text-[10px] uppercase text-muted-foreground">
                  {poster.title}
                </div>
              )}
              <div className="mt-2 space-y-0.5 px-0.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-sm font-medium">
                    {poster.artistName ?? poster.title}
                  </p>
                  {poster.state !== "own" ? (
                    <StateBadge state={poster.state} />
                  ) : null}
                </div>
                <p className="truncate text-xs text-muted-foreground">
                  {[
                    poster.venueName,
                    poster.showDate
                      ? formatShortDate(poster.showDate)
                      : String(poster.year),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {poster.designer && poster.designer !== "Unknown" ? (
                  <p className="truncate text-xs text-muted-foreground">
                    Art by {poster.designer}
                  </p>
                ) : null}
              </div>
            </Link>
          ))}
        </div>
      )}

      {pageCount > 1 ? (
        <nav
          aria-label="Pagination"
          className="mt-6 flex items-center justify-center gap-3 text-sm"
        >
          {current > 1 ? (
            <Link
              href={pageHref(current - 1)}
              className="rounded-lg border border-border px-3 py-1.5 text-muted-foreground transition-colors hover:text-foreground"
            >
              ← Newer
            </Link>
          ) : null}
          <span className="text-xs text-muted-foreground">
            Page {current} of {pageCount} · {posters.length} print{posters.length === 1 ? "" : "s"}
          </span>
          {current < pageCount ? (
            <Link
              href={pageHref(current + 1)}
              className="rounded-lg border border-border px-3 py-1.5 text-muted-foreground transition-colors hover:text-foreground"
            >
              Older →
            </Link>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}
