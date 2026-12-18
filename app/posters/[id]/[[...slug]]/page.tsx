import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { ArrowUpRight, ChevronLeft, Pencil } from "lucide-react";
import { and, eq, ne, or } from "drizzle-orm";

import { currentUserId } from "@/auth";
import { getDb } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { getArchive, posterState } from "@/lib/archive";
import {
  addOwnCopyAction,
  refreshPosterValueAction,
  setPosterStateAction,
  setPosterValueFromEbayAction,
} from "@/app/manage-actions";
import { searchEbayComps } from "@/lib/ebay";
import type { Edition, PosterState, PosterType } from "@/lib/types";
import {
  displayHost,
  formatEditionSize,
  formatShortDate,
  formatUsd,
  posterArtistSlug,
} from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { PosterGallery } from "@/components/poster-gallery";
import { StateBadge } from "@/components/state-badge";
import { JsonLd } from "@/components/json-ld";
import { ReportFlag } from "@/components/report-flag";
import { getPublicPoster } from "@/lib/public";
import { givenSlug, posterPath, posterSlug } from "@/lib/paths";
import { isGenericPosterTitle, posterDisplayTitle } from "@/lib/normalize";
import { thumbUrl } from "@/lib/img";
import {
  breadcrumbJsonLd,
  posterJsonLd,
  routeMetadata,
} from "@/lib/seo";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string; slug?: string[] }>;
}) {
  const { id } = await params;
  const poster = await getPublicPoster(id);
  if (!poster) return { title: "Poster record" };

  const subject = poster.artistName ?? poster.title;
  const place = poster.venueName ? ` ${poster.venueName}` : "";
  const title = `${subject}${place} ${poster.year} Concert Poster | Concert Collect`;
  const by =
    poster.designer && poster.designer !== "Unknown"
      ? ` by ${poster.designer}`
      : "";
  const description = `View the ${poster.title} concert poster${by}${poster.showDate ? ` from ${formatShortDate(poster.showDate)}` : ` (${poster.year})`}, including print details, edition information, poster artist, and related show history.`;

  return routeMetadata({
    title,
    description,
    path: posterPath(id, poster),
    image: poster.imageUrl,
  });
}

interface PosterRecord {
  id: string;
  title: string;
  designer: string;
  year: number;
  notes?: string;
  images: string[];
  editions: Edition[];
  state: PosterState;
  posterType: PosterType;
  variantOf?: string;
  tourId?: string;
  tourName?: string;
  ownerId?: string;
  ownerName?: string;
  showId?: string;
  showDate?: string;
  artistName?: string;
  venueName?: string;
  venueCity?: string;
  isOwner: boolean;
}

/**
 * Canonical poster record: the collectible object, always connected back
 * to its show. Resolves from the viewer's archive first (covers demo
 * mode), then the shared database (covers Trading Post links).
 */
export default async function PosterRecordPage({
  params,
}: {
  params: Promise<{ id: string; slug?: string[] }>;
}) {
  const { id, slug } = await params;
  const archive = await getArchive();
  const db = getDb();
  const viewerId = await currentUserId();

  let record: PosterRecord | undefined;
  const mine = archive.posters.find((p) => p.id === id);
  if (mine) {
    const show = mine.showId
      ? archive.shows.find((s) => s.id === mine.showId)
      : undefined;
    const artist = show
      ? archive.artists.find((a) => a.id === show.artistId)
      : undefined;
    const venue = show
      ? archive.venues.find((v) => v.id === show.venueId)
      : undefined;
    record = {
      id: mine.id,
      title: mine.title,
      designer: mine.designer,
      year: mine.year,
      notes: mine.notes,
      images: [
        ...(mine.imageUrl ? [mine.imageUrl] : []),
        ...(mine.imageUrls ?? []),
      ],
      editions: mine.editions,
      state: posterState(mine),
      posterType: mine.posterType ?? "show",
      variantOf: mine.variantOf,
      tourName: mine.tourId
        ? archive.tours.find((tr) => tr.id === mine.tourId)?.name
        : undefined,
      showId: show?.id,
      showDate: show?.date,
      artistName: artist?.name,
      venueName: venue?.name,
      venueCity: venue?.city,
      isOwner: !archive.demo,
    };
  } else if (db) {
    try {
      const [row] = await db
        .select({
          id: t.posters.id,
          title: t.posters.title,
          designer: t.posters.designer,
          year: t.posters.year,
          notes: t.posters.notes,
          imageUrl: t.posters.imageUrl,
          imageUrls: t.posters.imageUrls,
          editions: t.posters.editions,
          state: t.posters.state,
          owned: t.posters.owned,
          ownerId: t.posters.userId,
          ownerName: t.users.name,
          showId: t.posters.showId,
          showDate: t.shows.date,
          artistName: t.artists.name,
          venueName: t.venues.name,
          venueCity: t.venues.city,
        })
        .from(t.posters)
        .innerJoin(t.users, eq(t.posters.userId, t.users.id))
        .leftJoin(t.shows, eq(t.posters.showId, t.shows.id))
        .leftJoin(t.artists, eq(t.shows.artistId, t.artists.id))
        .leftJoin(t.venues, eq(t.shows.venueId, t.venues.id))
        .where(eq(t.posters.id, id));
      if (row) {
        record = {
          id: row.id,
          title: row.title,
          designer: row.designer,
          year: row.year,
          notes: row.notes ?? undefined,
          images: [
            ...(row.imageUrl ? [row.imageUrl] : []),
            ...(row.imageUrls ?? []),
          ],
          editions: row.editions ?? [],
          state: (row.state ?? (row.owned ? "own" : "want")) as PosterState,
          ownerId: row.ownerId,
          ownerName: row.ownerName ?? undefined,
          // Defaults; enriched below in an isolated query so a pending
          // poster_type migration can't 404 the public page.
          posterType: "show",
          showId: row.showId ?? undefined,
          showDate: row.showDate ?? undefined,
          artistName: row.artistName ?? undefined,
          venueName: row.venueName ?? undefined,
          venueCity: row.venueCity ?? undefined,
          isOwner: viewerId != null && row.ownerId === viewerId,
        };
      }
    } catch (error) {
      console.warn("[poster record] query failed:", error);
    }
  }
  if (!record) notFound();

  // Canonical human-readable URL: /posters/<id>/<artist-venue-year>.
  // Bare-id and stale-slug URLs permanently redirect, so every URL ever
  // shared keeps working while search engines see one canonical.
  const canonicalSlug = posterSlug(record);
  if (canonicalSlug && givenSlug(slug) !== canonicalSlug) {
    permanentRedirect(`/posters/${id}/${canonicalSlug}`);
  }

  // Poster type + tour name for DB-loaded records (isolated: a pending
  // migration must not break the page).
  if (!mine && db) {
    try {
      const [meta] = await db
        .select({
          posterType: t.posters.posterType,
          tourId: t.posters.tourId,
          tourName: t.tours.name,
        })
        .from(t.posters)
        .leftJoin(t.tours, eq(t.posters.tourId, t.tours.id))
        .where(eq(t.posters.id, record.id));
      if (meta) {
        record.posterType = (meta.posterType ?? "show") as PosterType;
        record.tourName = meta.tourName ?? undefined;
        record.tourId = meta.tourId ?? undefined;
      }
    } catch {
      // poster_type not migrated yet — stays "show"
    }
    try {
      const [v] = await db
        .select({ variantOf: t.posters.variantOf })
        .from(t.posters)
        .where(eq(t.posters.id, record.id));
      record.variantOf = v?.variantOf ?? undefined;
    } catch {
      // variant_of not migrated yet (0013) — no grouping
    }
  }

  // Variant family: the parent design + every variant of it, so foils and
  // color ways read as one design instead of fragmenting the catalog.
  let parentPoster: { id: string; title: string; imageUrl: string | null; year: number } | null = null;
  let variantFamily: Array<{ id: string; title: string; imageUrl: string | null; year: number }> = [];
  if (db) {
    try {
      const rootId = record.variantOf ?? record.id;
      const family = await db
        .select({
          id: t.posters.id,
          title: t.posters.title,
          imageUrl: t.posters.imageUrl,
          year: t.posters.year,
        })
        .from(t.posters)
        .where(
          and(
            or(eq(t.posters.id, rootId), eq(t.posters.variantOf, rootId)),
            ne(t.posters.id, record.id),
          ),
        )
        .limit(12);
      parentPoster = family.find((p) => p.id === record.variantOf) ?? null;
      variantFamily = family;
    } catch {
      // variant_of not migrated yet — section stays hidden
    }
  }

  // Related records (best effort; shared catalog only).
  let sameBand: Array<{ id: string; title: string; imageUrl: string | null; year: number }> = [];
  let samePosterArtist: typeof sameBand = [];
  if (db) {
    try {
      if (record.showId) {
        const [showRow] = await db
          .select({ artistId: t.shows.artistId })
          .from(t.shows)
          .where(eq(t.shows.id, record.showId));
        if (showRow) {
          sameBand = await db
            .select({
              id: t.posters.id,
              title: t.posters.title,
              imageUrl: t.posters.imageUrl,
              year: t.posters.year,
            })
            .from(t.posters)
            .innerJoin(t.shows, eq(t.posters.showId, t.shows.id))
            .where(
              and(eq(t.shows.artistId, showRow.artistId), ne(t.posters.id, record.id)),
            )
            .limit(6);
        }
      }
      // "More by <designer>" only exists for a REAL credit: a missing
      // or "Unknown" designer is absent data, not a shared identity,
      // so it never groups unrelated posters together.
      if (record.designer && record.designer.toLowerCase() !== "unknown") {
        samePosterArtist = await db
          .select({
            id: t.posters.id,
            title: t.posters.title,
            imageUrl: t.posters.imageUrl,
            year: t.posters.year,
          })
          .from(t.posters)
          .where(
            and(eq(t.posters.designer, record.designer), ne(t.posters.id, record.id)),
          )
          .limit(6);
      }
    } catch (error) {
      console.warn("[poster record] related query failed:", error);
    }
  }
  // Same tour + same venue — real entity relationships, not heuristics.
  let sameTour: typeof sameBand = [];
  let sameVenue: typeof sameBand = [];
  if (db) {
    try {
      const tourId = record.tourId ?? (mine ? mine.tourId : undefined);
      if (tourId) {
        sameTour = await db
          .select({
            id: t.posters.id,
            title: t.posters.title,
            imageUrl: t.posters.imageUrl,
            year: t.posters.year,
          })
          .from(t.posters)
          .where(and(eq(t.posters.tourId, tourId), ne(t.posters.id, record.id)))
          .limit(6);
      }
      if (record.showId) {
        const [showRow] = await db
          .select({ venueId: t.shows.venueId })
          .from(t.shows)
          .where(eq(t.shows.id, record.showId));
        if (showRow) {
          sameVenue = await db
            .select({
              id: t.posters.id,
              title: t.posters.title,
              imageUrl: t.posters.imageUrl,
              year: t.posters.year,
            })
            .from(t.posters)
            .innerJoin(t.shows, eq(t.posters.showId, t.shows.id))
            .where(
              and(eq(t.shows.venueId, showRow.venueId), ne(t.posters.id, record.id)),
            )
            .limit(6);
        }
      }
    } catch (error) {
      console.warn("[poster record] tour/venue related failed:", error);
    }
  }

  // Cross-collector counts via the canonical design (0015) — aggregate
  // who-has/who-wants only, never anyone's copy details.
  let communityHave = 0;
  let communityWant = 0;
  let designId: string | null = null;
  if (db) {
    try {
      const [me] = await db
        .select({ designId: t.posters.designId })
        .from(t.posters)
        .where(eq(t.posters.id, record.id));
      designId = me?.designId ?? null;
      if (me?.designId) {
        const copies = await db
          .select({ state: t.posters.state, owned: t.posters.owned })
          .from(t.posters)
          .where(eq(t.posters.designId, me.designId));
        for (const c of copies) {
          const s = c.state ?? (c.owned ? "own" : "want");
          if (s === "want") communityWant++;
          else communityHave++;
        }
      }
    } catch {
      // poster_design not migrated yet (0015) — counts stay hidden
    }
  }

  // Provenance credit (0016) + Expresso Beans catalog link — isolated so
  // a pending migration never breaks the page.
  let credit: { name?: string; url?: string } | null = null;
  let ebId: number | null = null;
  if (db) {
    try {
      const [src] = await db
        .select({
          sourceName: t.posters.sourceName,
          sourceUrl: t.posters.sourceUrl,
          expressoBeansId: t.posters.expressoBeansId,
        })
        .from(t.posters)
        .where(eq(t.posters.id, record.id));
      ebId = src?.expressoBeansId ?? null;
      if (src?.sourceName || src?.sourceUrl) {
        credit = {
          name: src.sourceName ?? undefined,
          url: src.sourceUrl ?? undefined,
        };
      }
    } catch {
      // source_* not migrated yet (0016) — credit line stays hidden
    }
  }

  // Verification status (0018) — isolated so a pending migration hides
  // the badge instead of breaking the page.
  let verified = false;
  if (db) {
    try {
      const [v] = await db
        .select({ verification: t.posters.verification })
        .from(t.posters)
        .where(eq(t.posters.id, record.id));
      verified = v?.verification === "verified";
    } catch {
      // verification not migrated yet (0018)
    }
  }

  // "The night this is from" — the poster owner's memory of the linked
  // show. Shown to others ONLY when that memory is opted public (0019);
  // the owner always sees their own, with a prompt when it's missing.
  let nightMemory: { text: string; isPublic: boolean; byViewer: boolean } | null =
    null;
  if (db && record.showId) {
    const ownerId = record.ownerId ?? (mine ? archive.userId : undefined);
    if (ownerId) {
      try {
        const [m] = await db
          .select({ text: t.memories.text, pub: t.memories.public })
          .from(t.memories)
          .where(
            and(
              eq(t.memories.userId, ownerId),
              eq(t.memories.showId, record.showId),
            ),
          );
        if (m && (record.isOwner || m.pub === true)) {
          nightMemory = {
            text: m.text,
            isPublic: m.pub ?? false,
            byViewer: record.isOwner,
          };
        }
      } catch {
        // public flag not migrated yet (0019) — owner still sees their own.
        if (record.isOwner) {
          try {
            const [m] = await db
              .select({ text: t.memories.text })
              .from(t.memories)
              .where(
                and(
                  eq(t.memories.userId, ownerId),
                  eq(t.memories.showId, record.showId),
                ),
              );
            if (m) {
              nightMemory = { text: m.text, isPublic: false, byViewer: true };
            }
          } catch {
            // memories unreadable — card simply omits the memory
          }
        }
      }
    }
  }

  // Live eBay asking-price comps (official Browse API). Renders nothing
  // when EBAY_* keys aren't configured; cached ~6h per query.
  const comps = await searchEbayComps(
    [record.artistName, record.title, "poster"].filter(Boolean).join(" "),
  );

  const edition = record.editions[0];
  const isTour = record.posterType === "tour";
  const isFestival = record.posterType === "festival";

  // Headline: a generic stored title ("Untitled", "Poster") gives way
  // to a title derived from VERIFIED context (performer, venue, tour,
  // year). The user-entered title is preserved untouched and shown in
  // the subtitle whenever the derived one leads.
  const headline = isGenericPosterTitle(record.title)
    ? posterDisplayTitle({
        artistName: record.artistName,
        tourName: record.tourName,
        venueName: record.venueName,
        city: record.venueCity,
        year: record.year,
        fallbackTitle: record.title,
      })
    : record.title;
  const typeLabel = isTour
    ? "Tour poster (multiple dates)"
    : isFestival
      ? "Festival poster"
      : "Show poster";
  const rows: Array<[string, string]> = [["Poster Artist", record.designer]];
  rows.push(["Type", typeLabel]);
  if (isTour && record.tourName) rows.push(["Tour", record.tourName]);
  if (record.artistName) rows.push(["Artist / Band", record.artistName]);
  if (record.showDate) rows.push(["Show date", formatShortDate(record.showDate)]);
  if (record.venueName)
    rows.push([
      "Venue",
      `${record.venueName}${record.venueCity ? ` · ${record.venueCity}` : ""}`,
    ]);
  rows.push(["Year", String(record.year)]);
  if (parentPoster) rows.push(["Variant of", parentPoster.title]);
  if (edition?.name) rows.push(["Variant", edition.name]);
  const editionSize = formatEditionSize(edition);
  if (editionSize) rows.push(["Dimensions", editionSize]);
  if (edition?.technique) rows.push(["Printing method", edition.technique]);
  if (edition?.printer) rows.push(["Printer", edition.printer]);
  if (edition?.runSize)
    rows.push([
      "Edition size",
      edition.copyNumber
        ? `#${edition.copyNumber} of ${edition.runSize}`
        : String(edition.runSize),
    ]);
  if (edition?.signed) rows.push(["Autographed", "Yes — signed"]);
  if (edition?.markings) rows.push(["Markings", edition.markings]);
  if (record.notes) rows.push(["Notes", record.notes]);

  // Contribution prompts: nudge the community to complete the record.
  const missingBits: string[] = [];
  if (!record.designer || record.designer === "Unknown")
    missingBits.push("poster artist credit");
  if (!edition?.runSize) missingBits.push("edition size");
  if (!edition?.technique) missingBits.push("printing method");
  if (!formatEditionSize(edition)) missingBits.push("dimensions");
  if (record.images.length === 0) missingBits.push("an image");

  const relatedGrid = (items: typeof sameBand, heading: string) =>
    items.length > 0 ? (
      <section>
        <h2 className="mb-3 text-base font-semibold">{heading}</h2>
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {items.map((p) => (
            <Link key={p.id} href={`/posters/${p.id}`} className="group block">
              {p.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={thumbUrl(p.imageUrl, 480)}
                  alt={p.title}
                  loading="lazy"
                  className="aspect-[3/4] w-full rounded-lg border border-white/10 bg-black/40 object-contain transition-transform group-hover:scale-[1.02]"
                />
              ) : (
                <div className="flex aspect-[3/4] items-center justify-center rounded-lg border border-border bg-secondary p-2 text-center font-mono text-[10px] uppercase text-muted-foreground">
                  {p.title}
                </div>
              )}
              <p className="mt-1.5 truncate text-xs text-muted-foreground">
                {p.title} · {p.year}
              </p>
            </Link>
          ))}
        </div>
      </section>
    ) : null;

  return (
    <div className="space-y-8">
      <JsonLd
        data={[
          posterJsonLd({
            title: record.title,
            path: posterPath(record.id, record),
            designer: record.designer,
            year: record.year,
            image: record.images[0],
            widthIn: edition?.widthIn,
            heightIn: edition?.heightIn,
            technique: edition?.technique,
          }),
          breadcrumbJsonLd([
            { name: "Posters", path: "/posters" },
            { name: record.title, path: posterPath(record.id, record) },
          ]),
        ]}
      />
      <Link
        href="/posters"
        className="flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronLeft className="h-4 w-4" />
        Posters
      </Link>

      <PageHeader
        title={headline}
        subtitle={`${
          isTour ? "Tour poster" : isFestival ? "Festival poster" : "Show poster"
        }${record.designer && record.designer !== "Unknown" ? ` · art by ${record.designer}` : ""}${
          headline !== record.title ? ` · cataloged as “${record.title}”` : ""
        }`}
        actions={
          record.isOwner ? (
            <Button variant="outline" asChild>
              <Link href={`/edit/poster/${record.id}`}>
                <Pencil />
                Edit details
              </Link>
            </Button>
          ) : viewerId ? (
            // Another collector's record: one click starts YOUR copy of
            // the same design (catalog facts only — their copy details
            // and private fields are never cloned).
            <div className="flex items-center gap-2">
              <form action={addOwnCopyAction}>
                <input type="hidden" name="posterId" value={record.id} />
                <input type="hidden" name="state" value="own" />
                <Button type="submit" variant="outline" size="sm">
                  I have this print
                </Button>
              </form>
              <form action={addOwnCopyAction}>
                <input type="hidden" name="posterId" value={record.id} />
                <input type="hidden" name="state" value="want" />
                <Button type="submit" variant="ghost" size="sm">
                  I want it
                </Button>
              </form>
            </div>
          ) : undefined
        }
      />

      {missingBits.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3">
          <p className="text-sm text-amber-200">
            <span className="font-medium">Know more about this print?</span>{" "}
            This record is missing {missingBits.join(", ")}.
          </p>
          {record.isOwner ? (
            <Button variant="outline" size="sm" asChild>
              <Link href={`/edit/poster/${record.id}`}>Complete the record</Link>
            </Button>
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        {/* Artwork */}
        {record.images.length > 0 ? (
          <PosterGallery images={record.images} title={record.title} />
        ) : (
          <div className="flex aspect-[3/4] flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border p-6 text-center">
            <p className="text-sm text-muted-foreground">
              No artwork on this record yet.
            </p>
            {record.isOwner ? (
              <Button variant="outline" size="sm" asChild>
                <Link href={`/edit/poster/${record.id}`}>Upload an image</Link>
              </Button>
            ) : null}
          </div>
        )}

        {/* Metadata panel */}
        <div className="space-y-5">
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
              <CardTitle>Print details</CardTitle>
              <div className="flex items-center gap-2">
                {verified ? (
                  <span className="rounded-full border border-emerald-400/40 bg-emerald-400/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-emerald-300">
                    Verified
                  </span>
                ) : null}
                <StateBadge state={record.state} />
              </div>
            </CardHeader>
            <CardContent>
              <dl className="space-y-2 text-sm">
                {rows.map(([label, value]) => (
                  <div key={label} className="flex gap-3">
                    <dt className="w-32 shrink-0 text-muted-foreground">
                      {label}
                    </dt>
                    <dd className="min-w-0 flex-1 font-medium">
                      {label === "Poster Artist" &&
                      value &&
                      value !== "Unknown" ? (
                        <Link
                          href={`/poster-artists/${posterArtistSlug(value)}`}
                          className="text-primary hover:underline"
                        >
                          {value}
                        </Link>
                      ) : label === "Variant of" && parentPoster ? (
                        <Link
                          href={`/posters/${parentPoster.id}`}
                          className="text-primary hover:underline"
                        >
                          {value}
                        </Link>
                      ) : (
                        value
                      )}
                    </dd>
                  </div>
                ))}
                {record.ownerName ? (
                  <div className="flex gap-3">
                    <dt className="w-32 shrink-0 text-muted-foreground">
                      Collection
                    </dt>
                    <dd className="min-w-0 flex-1 font-medium">
                      {record.ownerId ? (
                        <Link
                          href={`/u/${record.ownerId}`}
                          className="hover:text-primary"
                        >
                          {record.ownerName}
                        </Link>
                      ) : (
                        record.ownerName
                      )}
                    </dd>
                  </div>
                ) : null}
              </dl>
              {designId || communityHave + communityWant > 1 ? (
                <p className="mt-3 text-xs text-muted-foreground">
                  {communityHave + communityWant > 1 ? (
                    <>
                      Community: {communityHave} collector
                      {communityHave === 1 ? "" : "s"} have this design
                      {communityWant > 0 ? ` · ${communityWant} want it` : ""}
                      {designId ? " · " : ""}
                    </>
                  ) : null}
                  {designId ? (
                    <Link
                      href={`/designs/${designId}`}
                      className="text-primary hover:underline"
                    >
                      View design page
                    </Link>
                  ) : null}
                </p>
              ) : null}
              {credit || ebId ? (
                <p className="mt-3 text-xs text-muted-foreground">
                  Catalog data via{" "}
                  {credit ? (
                    credit.url ? (
                      <a
                        href={credit.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary hover:underline"
                      >
                        {credit.name ?? displayHost(credit.url)}
                      </a>
                    ) : (
                      credit.name
                    )
                  ) : null}
                  {credit && ebId ? " · " : null}
                  {ebId ? (
                    <a
                      href={`https://www.expressobeans.com/public/detail.php/${ebId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary hover:underline"
                    >
                      Expresso Beans #{ebId}
                    </a>
                  ) : null}
                </p>
              ) : null}
              {record.isOwner ? (
                <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-border pt-4">
                  <span className="mr-1 text-xs text-muted-foreground">
                    In my collection:
                  </span>
                  {(
                    [
                      ["own", "Have"],
                      ["want", "Want"],
                      ["trade", "For Trade"],
                      ["sell", "For Sale"],
                    ] as const
                  ).map(([value, label]) => (
                    <form key={value} action={setPosterStateAction}>
                      <input type="hidden" name="id" value={record.id} />
                      <input type="hidden" name="state" value={value} />
                      <Button
                        type="submit"
                        size="sm"
                        variant={record.state === value ? "default" : "outline"}
                      >
                        {label}
                      </Button>
                    </form>
                  ))}
                </div>
              ) : null}
            </CardContent>
          </Card>

          {/* Related show card */}
          {record.showId && record.artistName ? (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle>The night this is from</CardTitle>
              </CardHeader>
              <CardContent>
                <Link
                  href={`/shows/${record.showId}`}
                  className="group flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium group-hover:text-primary">
                      {record.artistName}
                    </p>
                    <p className="truncate text-sm text-muted-foreground">
                      {record.venueName}
                      {record.venueCity ? ` · ${record.venueCity}` : ""}
                      {record.showDate
                        ? ` · ${formatShortDate(record.showDate)}`
                        : ""}
                    </p>
                  </div>
                  <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground group-hover:text-primary" />
                </Link>
                {nightMemory ? (
                  <blockquote className="mt-3 border-l-2 border-primary/50 pl-3 text-sm italic text-muted-foreground">
                    &ldquo;
                    {nightMemory.text.length > 220
                      ? `${nightMemory.text.slice(0, 220)}…`
                      : nightMemory.text}
                    &rdquo;
                    <footer className="mt-1 text-xs not-italic">
                      {nightMemory.byViewer ? (
                        <>
                          Your memory of this night
                          {nightMemory.isPublic ? "" : " (private — only you see it)"}
                          {" · "}
                          <Link
                            href={`/shows/${record.showId}#memory`}
                            className="text-primary hover:underline"
                          >
                            Edit
                          </Link>
                        </>
                      ) : (
                        `${record.ownerName ?? "The collector"} remembers this night`
                      )}
                    </footer>
                  </blockquote>
                ) : record.isOwner ? (
                  <p className="mt-3 text-xs text-muted-foreground">
                    What do you remember about this night?{" "}
                    <Link
                      href={`/shows/${record.showId}#memory`}
                      className="text-primary hover:underline"
                    >
                      Write it down →
                    </Link>
                  </p>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          {/* My copy — owner-only; price and private notes never render for
              anyone else. */}
          {record.isOwner &&
          mine &&
          (mine.condition ||
            mine.framed ||
            mine.acquiredOn ||
            mine.acquiredPrice ||
            mine.acquiredFrom ||
            mine.valueCents != null ||
            mine.expressoBeansId ||
            mine.privateNotes) ? (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle>My copy</CardTitle>
              </CardHeader>
              <CardContent>
                <dl className="space-y-2 text-sm">
                  {mine.condition ? (
                    <div className="flex gap-3">
                      <dt className="w-32 shrink-0 text-muted-foreground">Condition</dt>
                      <dd className="min-w-0 flex-1 font-medium">{mine.condition}</dd>
                    </div>
                  ) : null}
                  {mine.framed ? (
                    <div className="flex gap-3">
                      <dt className="w-32 shrink-0 text-muted-foreground">Framing</dt>
                      <dd className="min-w-0 flex-1 font-medium">Framed</dd>
                    </div>
                  ) : null}
                  {mine.acquiredOn ? (
                    <div className="flex gap-3">
                      <dt className="w-32 shrink-0 text-muted-foreground">Acquired</dt>
                      <dd className="min-w-0 flex-1 font-medium">
                        {formatShortDate(mine.acquiredOn)}
                      </dd>
                    </div>
                  ) : null}
                  {mine.acquiredPrice ? (
                    <div className="flex gap-3">
                      <dt className="w-32 shrink-0 text-muted-foreground">Paid</dt>
                      <dd className="min-w-0 flex-1 font-medium">{mine.acquiredPrice}</dd>
                    </div>
                  ) : null}
                  {mine.acquiredFrom ? (
                    <div className="flex gap-3">
                      <dt className="w-32 shrink-0 text-muted-foreground">Source</dt>
                      <dd className="min-w-0 flex-1 font-medium">{mine.acquiredFrom}</dd>
                    </div>
                  ) : null}
                  {mine.valueCents != null ? (
                    <div className="flex gap-3">
                      <dt className="w-32 shrink-0 text-muted-foreground">
                        Est. value
                      </dt>
                      <dd className="min-w-0 flex-1 font-medium">
                        {formatUsd(mine.valueCents)}
                        <span className="ml-2 text-xs font-normal text-muted-foreground">
                          {mine.valueSource === "manual"
                            ? "your estimate"
                            : `via ${mine.valueSource ?? "catalog"}`}
                          {mine.valuedAt
                            ? ` · ${formatShortDate(mine.valuedAt.slice(0, 10))}`
                            : ""}
                        </span>
                      </dd>
                    </div>
                  ) : null}
                  {mine.privateNotes ? (
                    <div className="flex gap-3">
                      <dt className="w-32 shrink-0 text-muted-foreground">Notes</dt>
                      <dd className="min-w-0 flex-1">{mine.privateNotes}</dd>
                    </div>
                  ) : null}
                </dl>
                {mine.expressoBeansId ? (
                  <form action={refreshPosterValueAction} className="mt-3">
                    <input type="hidden" name="id" value={mine.id} />
                    <Button type="submit" variant="outline" size="sm">
                      {mine.valueCents != null
                        ? "Refresh value from Expresso Beans"
                        : "Pull value from Expresso Beans"}
                    </Button>
                  </form>
                ) : null}
                <p className="mt-3 text-[11px] text-muted-foreground">
                  Price, value, and notes are private — only you can see them.
                </p>
              </CardContent>
            </Card>
          ) : null}

          {/* Live market comps — asking prices from eBay's official API. */}
          {comps.ok && comps.items.length > 0 ? (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle>On eBay right now</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2">
                  {comps.items.slice(0, 4).map((item) => (
                    <li key={item.url}>
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        className="group flex items-center gap-3"
                      >
                        {item.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={item.imageUrl}
                            alt=""
                            loading="lazy"
                            className="h-10 w-10 shrink-0 rounded border border-white/10 bg-black/40 object-cover"
                          />
                        ) : null}
                        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground transition-colors group-hover:text-foreground">
                          {item.title}
                        </span>
                        <span className="shrink-0 text-sm font-medium tabular-nums">
                          {item.currency === "USD"
                            ? formatUsd(item.priceCents)
                            : `${item.currency} ${Math.round(item.priceCents / 100)}`}
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-[11px] text-muted-foreground">
                  Live asking prices via eBay — not sold values.
                  {comps.medianCents
                    ? ` Median asking: ${formatUsd(comps.medianCents)}.`
                    : ""}
                </p>
                {record.isOwner && mine && comps.medianCents ? (
                  <form action={setPosterValueFromEbayAction} className="mt-2">
                    <input type="hidden" name="id" value={mine.id} />
                    <input type="hidden" name="cents" value={comps.medianCents} />
                    <Button type="submit" variant="outline" size="sm">
                      Save {formatUsd(comps.medianCents)} as my est. value
                    </Button>
                  </form>
                ) : null}
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>

      {relatedGrid(variantFamily, "Variants of this design")}
      {relatedGrid(sameBand, `More posters — ${record.artistName ?? "this band"}`)}
      {relatedGrid(samePosterArtist, `More by ${record.designer}`)}
      {relatedGrid(sameTour, `More from ${record.tourName ?? "this tour"}`)}
      {relatedGrid(
        sameVenue.filter((p) => !sameBand.some((b) => b.id === p.id)),
        `More from ${record.venueName ?? "this venue"}`,
      )}
      <ReportFlag
        entity="poster"
        entityId={record.id}
        signedIn={viewerId != null}
      />
    </div>
  );
}
