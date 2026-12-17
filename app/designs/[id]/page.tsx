import Link from "next/link";
import { notFound } from "next/navigation";
import { desc, eq } from "drizzle-orm";

import { currentUserId } from "@/auth";
import { getDb } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { ReportFlag } from "@/components/report-flag";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { JsonLd } from "@/components/json-ld";
import { breadcrumbJsonLd, posterJsonLd, routeMetadata } from "@/lib/seo";
import { formatShortDate, posterArtistSlug } from "@/lib/utils";
import { posterDisplayTitle } from "@/lib/normalize";

/**
 * Canonical design page — the Discogs move. One public page per
 * poster_design aggregating every collector's copy of the artwork:
 * design facts, the show it documents, the poster artist, community
 * have/want counts, and the copies-in-collections grid. Copy (poster)
 * pages stay the per-collector view and link up to this page.
 *
 * All reads are explicit-column + guarded, so a lagging schema or a
 * missing design renders notFound instead of erroring.
 */

export const dynamic = "force-dynamic";

interface DesignBundle {
  design: {
    id: string;
    title: string;
    designer: string;
    year: number | null;
    showId: string | null;
    posterType: string;
    imageUrl: string | null;
  };
  show?: {
    id: string;
    date: string;
    name: string | null;
    artistName: string;
    venueName: string;
    venueCity: string;
  };
  copies: Array<{
    id: string;
    title: string;
    year: number;
    imageUrl: string | null;
    state: string | null;
    owned: boolean;
    ownerId: string;
    ownerName: string | null;
  }>;
}

async function loadDesign(id: string): Promise<DesignBundle | null> {
  const db = getDb();
  if (!db) return null;
  try {
    const [design] = await db
      .select({
        id: t.posterDesigns.id,
        title: t.posterDesigns.title,
        designer: t.posterDesigns.designer,
        year: t.posterDesigns.year,
        showId: t.posterDesigns.showId,
        posterType: t.posterDesigns.posterType,
        imageUrl: t.posterDesigns.imageUrl,
      })
      .from(t.posterDesigns)
      .where(eq(t.posterDesigns.id, id));
    if (!design) return null;

    let show: DesignBundle["show"];
    if (design.showId) {
      const [row] = await db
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
        .where(eq(t.shows.id, design.showId));
      show = row ?? undefined;
    }

    const copies = await db
      .select({
        id: t.posters.id,
        title: t.posters.title,
        year: t.posters.year,
        imageUrl: t.posters.imageUrl,
        state: t.posters.state,
        owned: t.posters.owned,
        ownerId: t.posters.userId,
        ownerName: t.users.name,
      })
      .from(t.posters)
      .innerJoin(t.users, eq(t.posters.userId, t.users.id))
      .where(eq(t.posters.designId, id))
      .orderBy(desc(t.posters.year))
      .limit(60);

    return { design, show, copies };
  } catch (error) {
    console.warn("[design page] query failed:", error);
    return null;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const bundle = await loadDesign(id);
  if (!bundle) return { title: "Poster design" };
  const { design, show, copies } = bundle;
  // Consistent display title from available metadata — unknowns drop out.
  const display = posterDisplayTitle({
    artistName: show?.artistName,
    venueName: show?.venueName,
    city: show?.venueCity,
    year: design.year ?? undefined,
    fallbackTitle: design.title,
  });
  const by =
    design.designer && design.designer !== "Unknown"
      ? ` by ${design.designer}`
      : "";
  return routeMetadata({
    title: `${display}${by} — Concert Poster Design | Concert Collect`,
    description: `${design.title}${by} — the canonical record for this concert poster design, with every documented copy${show ? ` from ${show.artistName} at ${show.venueName}` : ""}.`,
    path: `/designs/${id}`,
    image: design.imageUrl ?? copies.find((c) => c.imageUrl)?.imageUrl ?? undefined,
  });
}

export default async function DesignPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const bundle = await loadDesign(id);
  if (!bundle) notFound();
  const { design, show, copies } = bundle;
  const viewerId = await currentUserId();

  const heroImage =
    design.imageUrl ?? copies.find((c) => c.imageUrl)?.imageUrl ?? null;
  const state = (c: { state: string | null; owned: boolean }) =>
    c.state ?? (c.owned ? "own" : "want");
  const have = copies.filter((c) => state(c) !== "want").length;
  const want = copies.filter((c) => state(c) === "want").length;
  const forTrade = copies.filter((c) => ["trade", "sell"].includes(state(c)));
  const year = design.year ?? copies[0]?.year;

  return (
    <div className="space-y-8">
      <JsonLd
        data={posterJsonLd({
          title: design.title,
          path: `/designs/${design.id}`,
          designer: design.designer,
          year: year ?? undefined,
          image: heroImage ?? undefined,
        })}
      />
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "Posters", path: "/posters" },
          { name: design.title, path: `/designs/${design.id}` },
        ])}
      />

      <div className="grid gap-8 lg:grid-cols-[minmax(0,420px)_1fr]">
        {/* Artwork */}
        <div>
          {heroImage ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={heroImage}
              alt={design.title}
              fetchPriority="high"
              className="w-full rounded-xl border border-white/10 bg-black/40 object-contain"
            />
          ) : (
            <div className="flex aspect-[3/4] items-center justify-center rounded-xl border border-border bg-secondary p-6 text-center font-mono text-sm uppercase text-muted-foreground">
              {design.title}
            </div>
          )}
        </div>

        {/* Design record */}
        <div className="space-y-5">
          <div>
            <p className="font-mono text-xs uppercase tracking-wide text-muted-foreground">
              Poster design
            </p>
            <h1 className="mt-1 text-2xl font-semibold sm:text-3xl">
              {design.title}
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {design.designer !== "Unknown" ? (
                <>
                  by{" "}
                  <Link
                    href={`/poster-artists/${posterArtistSlug(design.designer)}`}
                    className="text-primary hover:underline"
                  >
                    {design.designer}
                  </Link>
                </>
              ) : (
                "Poster artist unknown — know who made it? Open a copy below and add the credit."
              )}
              {year ? ` · ${year}` : ""}
            </p>
          </div>

          {show ? (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle>The show it documents</CardTitle>
              </CardHeader>
              <CardContent>
                <Link
                  href={`/shows/${show.id}`}
                  className="group flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium group-hover:text-primary">
                      {show.name ?? show.artistName}
                    </p>
                    <p className="truncate text-sm text-muted-foreground">
                      {show.venueName}
                      {show.venueCity ? ` · ${show.venueCity}` : ""} ·{" "}
                      {formatShortDate(show.date)}
                    </p>
                  </div>
                </Link>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader className="pb-3">
              <CardTitle>In the community</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm">
                <span className="font-semibold tabular-nums">{have}</span>{" "}
                collector{have === 1 ? "" : "s"} have this design
                {want > 0 ? (
                  <>
                    {" · "}
                    <span className="font-semibold tabular-nums">{want}</span>{" "}
                    want it
                  </>
                ) : null}
                {forTrade.length > 0 ? (
                  <>
                    {" · "}
                    <span className="font-semibold tabular-nums">
                      {forTrade.length}
                    </span>{" "}
                    for trade or sale
                  </>
                ) : null}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                Have this print? Add it to your archive and it joins this
                record.
              </p>
              <Button asChild size="sm" className="mt-3">
                <Link href="/add/poster">Add my copy</Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Copies across collections */}
      {copies.length > 0 ? (
        <section>
          <h2 className="mb-3 text-base font-semibold">
            Copies in collections ({copies.length})
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {copies.map((copy) => (
              <Link
                key={copy.id}
                href={`/posters/${copy.id}`}
                className="group block"
              >
                {copy.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={copy.imageUrl}
                    alt={copy.title}
                    loading="lazy"
                    className="aspect-[3/4] w-full rounded-lg border border-white/10 bg-black/40 object-contain transition-transform group-hover:scale-[1.02]"
                  />
                ) : (
                  <div className="flex aspect-[3/4] items-center justify-center rounded-lg border border-border bg-secondary p-2 text-center font-mono text-[10px] uppercase text-muted-foreground">
                    {copy.title}
                  </div>
                )}
                <p className="mt-1.5 truncate text-xs text-muted-foreground">
                  {copy.ownerName ?? "A collector"}
                  {["trade", "sell"].includes(state(copy))
                    ? " · for trade/sale"
                    : ""}
                </p>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <ReportFlag
        entity="design"
        entityId={design.id}
        signedIn={viewerId != null}
      />
    </div>
  );
}
