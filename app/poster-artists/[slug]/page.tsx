import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { BadgeCheck, ChevronLeft, Globe } from "lucide-react";

import { getPosterArtistBySlug } from "@/lib/public";
import { posterPath } from "@/lib/paths";
import { getDb, type Db } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { displayHost, formatShortDate } from "@/lib/utils";
import {
  submitArtistClaimAction,
  updateArtistWebsiteAction,
} from "@/app/poster-artists/actions";
import { PageHeader } from "@/components/page-header";
import { FollowButton } from "@/components/follow-button";
import { viewerFollows } from "@/lib/viewer-follows";
import { Button } from "@/components/ui/button";
import { Field, inputClass } from "@/components/form-controls";
import { currentUserId } from "@/auth";
import { JsonLd } from "@/components/json-ld";
import { thumbUrl } from "@/lib/img";
import {
  breadcrumbJsonLd,
  itemListJsonLd,
  personJsonLd,
  routeMetadata,
} from "@/lib/seo";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const artist = await getPosterArtistBySlug(slug);
  if (!artist) return { title: "Poster artist" };
  return routeMetadata({
    title: `${artist.name} Concert Posters & Posterography | Concert Collect`,
    description: `Explore concert posters by ${artist.name}, including ${artist.works.length} print${artist.works.length === 1 ? "" : "s"}${artist.years ? ` (${artist.years})` : ""} — show history, editions, and posterography.`,
    path: `/poster-artists/${slug}`,
    image: artist.works.find((w) => w.imageUrl)?.imageUrl,
  });
}

/** A poster artist's full body of work in the archive. */
export default async function PosterArtistPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ claim?: string }>;
}) {
  const { slug } = await params;
  const { claim } = await searchParams;
  const artist = await getPosterArtistBySlug(slug);
  if (!artist) notFound();

  const path = `/poster-artists/${slug}`;
  const viewerId = await currentUserId();
  const isVerifiedOwner = Boolean(
    viewerId && artist.claimedBy && artist.claimedBy === viewerId,
  );

  // Does the signed-in viewer already have an open claim on this page?
  let hasOpenClaim = false;
  if (viewerId && !artist.claimedBy) {
    const db = getDb() as Db | null;
    if (db) {
      try {
        const [open] = await db
          .select({ id: t.artistClaims.id })
          .from(t.artistClaims)
          .where(
            and(
              eq(t.artistClaims.slug, slug),
              eq(t.artistClaims.userId, viewerId),
              eq(t.artistClaims.status, "open"),
            ),
          );
        hasOpenClaim = Boolean(open);
      } catch {
        /* artist_claim not migrated yet (0024) */
      }
    }
  }

  return (
    <div className="space-y-6">
      <JsonLd
        data={[
          personJsonLd(artist.name, path),
          itemListJsonLd(
            `Concert posters by ${artist.name}`,
            artist.works.map((w) => ({ name: w.title, path: posterPath(w.id, w) })),
          ),
          breadcrumbJsonLd([
            { name: "Poster Artists", path: "/poster-artists" },
            { name: artist.name, path },
          ]),
        ]}
      />

      <Link
        href="/poster-artists"
        className="flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronLeft className="h-4 w-4" />
        All poster artists
      </Link>

      <PageHeader
        title={artist.name}
        subtitle={`Poster artist · ${artist.works.length} print${artist.works.length === 1 ? "" : "s"}${artist.years ? ` · ${artist.years}` : ""}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {artist.claimedBy ? (
              <Link
                href={`/u/${artist.claimedBy}`}
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-400 transition-colors hover:border-emerald-400/60"
                title="This page is managed by the identity-verified artist."
              >
                <BadgeCheck className="h-3.5 w-3.5" />
                Verified artist
              </Link>
            ) : null}
            <FollowButton
              entity="poster_artist"
              entityId={slug}
              following={await viewerFollows("poster_artist", slug)}
              signedIn={Boolean(viewerId)}
            />
            {artist.website ? (
              <a
                href={artist.website}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-secondary px-3 py-1.5 text-sm text-foreground transition-colors hover:bg-accent"
              >
                <Globe className="h-4 w-4 text-primary" />
                {displayHost(artist.website)}
              </a>
            ) : null}
          </div>
        }
      />

      {/* Claim + verified-owner tools */}
      {claim === "sent" ? (
        <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300">
          Claim submitted — it goes through a human identity review before
          anything changes on this page.
        </p>
      ) : claim === "evidence" ? (
        <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-red-300">
          Please say a bit more — a sentence or two we can verify (your
          website, portfolio, or socials showing this work).
        </p>
      ) : null}

      {isVerifiedOwner ? (
        <details className="rounded-xl border border-border bg-card px-4 py-3">
          <summary className="cursor-pointer text-sm font-medium">
            Manage your page
          </summary>
          <div className="mt-3 space-y-3">
            <p className="text-xs text-muted-foreground">
              You&apos;re the verified artist for this page. Posterography
              records stay community-editable and moderated like everything
              else — flag anything wrong and it goes to review.
            </p>
            <form
              action={updateArtistWebsiteAction.bind(null, slug)}
              className="flex flex-wrap items-end gap-2"
            >
              <div className="min-w-56 flex-1">
                <Field label="Your website">
                  <input
                    name="website"
                    type="text"
                    defaultValue={artist.website ?? ""}
                    placeholder="https://…"
                    className={inputClass}
                  />
                </Field>
              </div>
              <Button type="submit" variant="outline" size="sm">
                Save
              </Button>
            </form>
          </div>
        </details>
      ) : viewerId && !artist.claimedBy ? (
        hasOpenClaim ? (
          <p className="text-xs text-muted-foreground">
            Your claim on this page is awaiting identity review.
          </p>
        ) : (
          <details className="rounded-xl border border-border bg-card px-4 py-3">
            <summary className="cursor-pointer text-sm text-muted-foreground">
              Are you {artist.name}? Claim this page
            </summary>
            <form
              action={submitArtistClaimAction.bind(null, slug)}
              className="mt-3 space-y-3"
            >
              <input type="hidden" name="artistName" value={artist.name} />
              <Field label="How can we verify it's you?">
                <textarea
                  name="evidence"
                  required
                  minLength={20}
                  rows={3}
                  placeholder="Link your website, portfolio, or socials showing this work — or an email address at your studio domain we can write to."
                  className={`${inputClass} h-auto py-2`}
                />
              </Field>
              <div className="flex items-center gap-3">
                <Button type="submit" variant="outline" size="sm">
                  Submit for review
                </Button>
                <p className="text-xs text-muted-foreground">
                  Reviewed by a human — verification links this page to your
                  account and adds the Verified Poster Artist badge.
                </p>
              </div>
            </form>
          </details>
        )
      ) : null}

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {artist.works.map((work) => (
          <Link key={work.id} href={posterPath(work.id, work)} className="group block">
            {work.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={thumbUrl(work.imageUrl, 560)}
                alt={`${work.artistName ?? work.title} poster by ${artist.name}`}
                loading="lazy"
                className="aspect-[3/4] w-full rounded-lg border border-white/10 bg-black/40 object-contain transition-transform duration-300 group-hover:scale-[1.02]"
              />
            ) : (
              <div className="flex aspect-[3/4] items-center justify-center rounded-lg border border-border bg-secondary p-2 text-center font-mono text-[10px] uppercase text-muted-foreground">
                {work.title}
              </div>
            )}
            <div className="mt-2 space-y-0.5 px-0.5">
              <p className="truncate text-sm font-medium">
                {work.artistName ?? work.title}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {[
                  work.venueName,
                  work.showDate ? formatShortDate(work.showDate) : String(work.year),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
