import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Award, ExternalLink, Heart, Settings2, Star } from "lucide-react";
import { and, eq, isNotNull } from "drizzle-orm";

import { currentUserId } from "@/auth";
import { getDb, type Db } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { getProfileData } from "@/lib/profile";
import { formatShortDate, parsePosterSizeIn } from "@/lib/utils";
import { badgesOf } from "@/lib/badges";
import { setProfileSectionsAction } from "@/app/manage-actions";
import { BadgePin } from "@/components/badge-pin";
import { FollowButton } from "@/components/follow-button";
import { viewerFollows } from "@/lib/viewer-follows";
import { Button } from "@/components/ui/button";
import {
  GalleryWall,
  type WallPosterItem,
  type WallSettings,
  type WallSlot,
} from "@/components/gallery-wall";

/** Dynamic preview so a shared profile link shows the collector's name. */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const db = getDb();
  if (!db) return { title: "Collector profile" };
  try {
    const [user] = await db
      .select({ name: t.users.name })
      .from(t.users)
      .where(eq(t.users.id, id));
    const name = user?.name ?? "A collector";
    const title = `${name}'s archive`;
    const description = `${name}'s live music archive on Concert Collect — poster wall, concert timeline, and collection statistics.`;
    return {
      title,
      description,
      openGraph: { title, description, type: "profile" },
      twitter: { card: "summary", title, description },
    };
  } catch {
    return { title: "Collector profile" };
  }
}

const NAV = [
  ["#wall", "Poster Wall"],
  ["#stats", "Statistics"],
  ["#timeline", "Timeline"],
  ["#performers", "Performers"],
  ["#contributions", "Contributions"],
] as const;

/**
 * Public collector profile — a personal music archive: overview, poster
 * wall, statistics, concert timeline, favorite performers, wantlist
 * (opt-in), contributions. Every section is owner-toggleable (0022);
 * memories appear only when individually shared; ephemera details,
 * photos, and private copy fields never render here.
 */
export default async function ProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const db = getDb() as Db | null;
  if (!db) notFound();

  const [user] = await db
    .select({ id: t.users.id, name: t.users.name })
    .from(t.users)
    .where(eq(t.users.id, id));
  if (!user) notFound();

  const viewerId = await currentUserId();
  const isOwner = viewerId === user.id;

  // Section visibility (0022) + wantlist opt-in — default: all visible.
  let sections: Record<string, boolean> = {};
  let wantlistPublic = false;
  let showAttendance = false;
  try {
    const [pref] = await db
      .select({
        profileSections: t.userPrefs.profileSections,
        wantlistPublic: t.userPrefs.wantlistPublic,
        showAttendance: t.userPrefs.showAttendance,
      })
      .from(t.userPrefs)
      .where(eq(t.userPrefs.userId, user.id));
    sections = pref?.profileSections ?? {};
    wantlistPublic = pref?.wantlistPublic ?? false;
    showAttendance = pref?.showAttendance ?? false;
  } catch {
    try {
      const [pref] = await db
        .select({ wantlistPublic: t.userPrefs.wantlistPublic })
        .from(t.userPrefs)
        .where(eq(t.userPrefs.userId, user.id));
      wantlistPublic = pref?.wantlistPublic ?? false;
    } catch {
      /* user_pref not migrated yet (0020) */
    }
  }
  const visible = (key: string) => sections[key] !== false;

  const profile = await getProfileData(db, user.id);
  const { stats, timeline, favoritePerformers, contributions } = profile;

  // Persisted badges only — Founding Collector is administrator-assigned
  // and Verified Poster Artist is identity-reviewed, so nothing here is
  // ever derived or implied.
  const badges = await badgesOf(db, user.id);
  const isFoundingCollector = badges.includes("founding_collector");
  const isVerifiedArtist = badges.includes("verified_poster_artist");

  // Wall: saved layout + style, or auto-arranged from artwork.
  let wallLayout: WallSlot[] | undefined;
  let wallSettings: WallSettings | undefined;
  try {
    const [row] = await db
      .select({ layout: t.galleryWalls.layout, settings: t.galleryWalls.settings })
      .from(t.galleryWalls)
      .where(eq(t.galleryWalls.userId, user.id));
    wallLayout = row?.layout;
    wallSettings = row?.settings ?? undefined;
  } catch {
    try {
      const [row] = await db
        .select({ layout: t.galleryWalls.layout })
        .from(t.galleryWalls)
        .where(eq(t.galleryWalls.userId, user.id));
      wallLayout = row?.layout;
    } catch {
      /* no saved wall */
    }
  }
  const wallPosters = await db
    .select({
      id: t.posters.id,
      title: t.posters.title,
      imageUrl: t.posters.imageUrl,
      editions: t.posters.editions,
    })
    .from(t.posters)
    .where(and(eq(t.posters.userId, user.id), isNotNull(t.posters.imageUrl)));
  const wallItems: WallPosterItem[] = wallPosters.map((poster) => ({
    posterId: poster.id,
    imageUrl: poster.imageUrl as string,
    title: poster.title,
    widthIn:
      poster.editions?.[0]?.widthIn ??
      parsePosterSizeIn(poster.editions?.[0]?.dimensions)?.widthIn,
  }));

  const name = user.name ?? "A collector";
  const maxYearly = Math.max(1, ...stats.yearly.map((y) => y.count));

  // Counting semantics are deliberate and consistent site-wide:
  // events (one per night, bills grouped) vs performances (one per act
  // witnessed) vs unique performers (deduped) vs festival days.
  const statTiles: Array<[string, string]> = [
    [String(stats.concerts), "concert events attended"],
    [String(stats.performances), "artist sets witnessed"],
    [String(stats.uniquePerformers), "unique performers seen"],
    [String(stats.uniqueVenues), "venues visited"],
    [String(stats.uniqueCities), "cities"],
    [String(stats.posters), "posters collected"],
  ];
  if (stats.festivalDays > 0) {
    statTiles.splice(1, 0, [String(stats.festivalDays), "festival days"]);
  }
  if (stats.posterArtists > 0) {
    statTiles.push([String(stats.posterArtists), "poster artists collected"]);
  }

  return (
    <div className="space-y-10">
      {/* ---- Overview ---- */}
      <div>
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="font-serif text-3xl tracking-tight">
            {name}&apos;s archive
          </h1>
          {isFoundingCollector ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs text-primary">
              <Award className="h-3.5 w-3.5" />
              Founding Collector
            </span>
          ) : null}
          {isVerifiedArtist ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-400">
              <Award className="h-3.5 w-3.5" />
              Verified Poster Artist
            </span>
          ) : null}
          {!isOwner ? (
            <FollowButton
              entity="user"
              entityId={user.id}
              following={await viewerFollows("user", user.id)}
              signedIn={Boolean(viewerId)}
            />
          ) : null}
        </div>
        <p className="mt-1.5 text-sm text-muted-foreground">
          {stats.concerts} show{stats.concerts === 1 ? "" : "s"} ·{" "}
          {stats.posters} print{stats.posters === 1 ? "" : "s"}
          {stats.span && stats.span.last > stats.span.first
            ? ` · ${stats.span.first}–${stats.span.last} (${stats.span.last - stats.span.first + 1} years of live music)`
            : ""}
        </p>
        {badges.length > 0 ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {badges.map((badge) => (
              <BadgePin key={badge} badge={badge} size="sm" />
            ))}
          </div>
        ) : null}
        <nav
          aria-label="Profile sections"
          className="mt-4 flex flex-wrap gap-1.5 text-xs"
        >
          {NAV.filter(([href]) => visible(href.slice(1))).map(([href, label]) => (
            <a
              key={href}
              href={href}
              className="rounded-full border border-border px-3 py-1.5 text-muted-foreground transition-colors hover:border-white/25 hover:text-foreground"
            >
              {label}
            </a>
          ))}
          {wantlistPublic ? (
            <Link
              href={`/u/${user.id}/wantlist`}
              className="rounded-full border border-border px-3 py-1.5 text-muted-foreground transition-colors hover:border-white/25 hover:text-foreground"
            >
              Wantlist
            </Link>
          ) : null}
        </nav>

        {/* Owner-only visibility controls */}
        {isOwner ? (
          <details className="mt-4 max-w-md rounded-lg border border-dashed border-border px-3 py-2 text-xs">
            <summary className="flex cursor-pointer items-center gap-1.5 text-muted-foreground transition-colors hover:text-foreground">
              <Settings2 className="h-3.5 w-3.5" />
              Profile visibility — choose what the world sees
            </summary>
            <form action={setProfileSectionsAction} className="mt-2 space-y-1.5">
              {NAV.map(([href, label]) => (
                <label key={href} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    name={`section-${href.slice(1)}`}
                    defaultChecked={visible(href.slice(1))}
                    className="h-3.5 w-3.5 accent-[#f5a524]"
                  />
                  {label}
                </label>
              ))}
              <label className="flex items-center gap-2 border-t border-border pt-1.5">
                <input
                  type="checkbox"
                  name="show-attendance"
                  defaultChecked={showAttendance}
                  className="h-3.5 w-3.5 accent-[#f5a524]"
                />
                Let other attendees discover me on show pages (&ldquo;Who
                was there&rdquo;)
              </label>
              <p className="text-muted-foreground">
                Wantlist sharing is on the Wantlist page; each memory has
                its own share toggle. Prices and private notes never show
                here regardless.
              </p>
              <Button type="submit" variant="outline" size="sm">
                Save visibility
              </Button>
            </form>
          </details>
        ) : null}
      </div>

      {/* ---- Poster wall ---- */}
      {visible("wall") && wallItems.length > 0 ? (
        <section id="wall" className="scroll-mt-20">
          <h2 className="mb-4 font-serif text-2xl">Poster wall</h2>
          <GalleryWall
            items={wallItems}
            initialLayout={wallLayout}
            initialSettings={wallSettings}
          />
        </section>
      ) : null}

      {/* ---- Statistics ---- */}
      {visible("stats") && stats.concerts + stats.posters > 0 ? (
        <section id="stats" className="scroll-mt-20">
          <h2 className="mb-4 font-serif text-2xl">Statistics</h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {statTiles.map(([value, label]) => (
              <div
                key={label}
                className="rounded-lg border border-border bg-card px-3 py-2.5"
              >
                <p className="text-lg font-semibold tabular-nums">{value}</p>
                <p className="text-xs text-muted-foreground">{label}</p>
              </div>
            ))}
          </div>
          <div className="mt-3 space-y-1 text-sm text-muted-foreground">
            {stats.firstShow ? (
              <p>
                First recorded concert:{" "}
                <Link
                  href={`/shows/${stats.firstShow.id}`}
                  className="text-foreground hover:text-primary"
                >
                  {stats.firstShow.label}
                </Link>{" "}
                · {formatShortDate(stats.firstShow.date)}
              </p>
            ) : null}
            {stats.mostSeenPerformer && stats.mostSeenPerformer.count > 1 ? (
              <p>
                Most seen:{" "}
                <Link
                  href={`/artists/${stats.mostSeenPerformer.id}`}
                  className="text-foreground hover:text-primary"
                >
                  {stats.mostSeenPerformer.name}
                </Link>{" "}
                ({stats.mostSeenPerformer.count} show{stats.mostSeenPerformer.count === 1 ? "" : "s"})
              </p>
            ) : null}
            {stats.mostVisitedVenue && stats.mostVisitedVenue.count > 1 ? (
              <p>
                Most visited venue:{" "}
                <Link
                  href={`/venues/${stats.mostVisitedVenue.id}`}
                  className="text-foreground hover:text-primary"
                >
                  {stats.mostVisitedVenue.name}
                </Link>{" "}
                ({stats.mostVisitedVenue.count} show{stats.mostVisitedVenue.count === 1 ? "" : "s"})
              </p>
            ) : null}
          </div>
          {stats.yearly.length > 1 ? (
            <div className="mt-4">
              <p className="mb-2 text-xs text-muted-foreground">
                Shows per year
              </p>
              <div
                className="flex h-24 items-end gap-1"
                role="img"
                aria-label={`Concert attendance by year, ${stats.span?.first} to ${stats.span?.last}`}
              >
                {stats.yearly.map((year) => (
                  <div
                    key={year.year}
                    className="group relative flex-1"
                    title={`${year.year}: ${year.count} show${year.count === 1 ? "" : "s"}`}
                  >
                    <div
                      className="w-full rounded-t bg-primary/70 transition-colors group-hover:bg-primary"
                      style={{
                        height: `${Math.max(year.count > 0 ? 8 : 2, (year.count / maxYearly) * 96)}px`,
                      }}
                    />
                  </div>
                ))}
              </div>
              <div className="mt-1 flex justify-between text-[10px] text-muted-foreground">
                <span>{stats.span?.first}</span>
                <span>{stats.span?.last}</span>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* ---- Concert timeline ---- */}
      {visible("timeline") && timeline.length > 0 ? (
        <section id="timeline" className="scroll-mt-20">
          <h2 className="mb-4 font-serif text-2xl">Concert timeline</h2>
          <ol className="space-y-3 border-l border-border pl-4">
            {timeline.map((entry) => (
              <li key={entry.showId} className="relative">
                <span className="absolute -left-[21px] top-2 h-2 w-2 rounded-full bg-primary/70" />
                <div className="flex flex-wrap items-start gap-3 rounded-lg border border-border bg-card p-3">
                  {entry.posterImage ? (
                    <Link href={`/posters/${entry.posterId}`} className="shrink-0">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={entry.posterImage}
                        alt=""
                        loading="lazy"
                        className="h-20 w-16 rounded-md border border-white/10 bg-black/40 object-contain"
                      />
                    </Link>
                  ) : null}
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-1.5">
                      <Link
                        href={`/shows/${entry.showId}`}
                        className="font-medium hover:text-primary"
                      >
                        {entry.label}
                      </Link>
                      {entry.favorite ? (
                        <Star
                          aria-label="Favorite show"
                          className="h-3.5 w-3.5 fill-primary text-primary"
                        />
                      ) : null}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatShortDate(entry.date)} · {entry.venueName}
                      {entry.venueCity ? ` · ${entry.venueCity}` : ""}
                      {entry.setlistUrl ? (
                        <>
                          {" · "}
                          <a
                            href={entry.setlistUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-0.5 text-primary hover:underline"
                          >
                            setlist
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </>
                      ) : null}
                    </p>
                    {entry.memory ? (
                      <blockquote className="mt-1.5 border-l-2 border-primary/50 pl-2 text-sm italic text-muted-foreground">
                        &ldquo;
                        {entry.memory.length > 200
                          ? `${entry.memory.slice(0, 200)}…`
                          : entry.memory}
                        &rdquo;
                      </blockquote>
                    ) : null}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      {/* ---- Favorite performers ---- */}
      {visible("performers") && favoritePerformers.length > 0 ? (
        <section id="performers" className="scroll-mt-20">
          <h2 className="mb-4 font-serif text-2xl">Favorite performers</h2>
          <div className="flex flex-wrap gap-2">
            {favoritePerformers.map((performer) => (
              <Link
                key={performer.id}
                href={`/artists/${performer.id}`}
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-2 text-sm transition-colors hover:border-white/25"
              >
                {performer.starred ? (
                  <Heart className="h-3.5 w-3.5 fill-primary text-primary" />
                ) : null}
                {performer.name}
                <span className="text-xs text-muted-foreground">
                  ×{performer.count}
                </span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {/* ---- Contributions ---- */}
      {visible("contributions") &&
      contributions &&
      contributions.showsDocumented +
        contributions.editsLogged +
        contributions.memoriesShared >
        0 ? (
        <section id="contributions" className="scroll-mt-20">
          <h2 className="mb-4 font-serif text-2xl">Contributions</h2>
          <p className="text-sm text-muted-foreground">
            {name} has documented{" "}
            <span className="text-foreground">
              {contributions.showsDocumented} show
              {contributions.showsDocumented === 1 ? "" : "s"}
            </span>{" "}
            for the communal archive, logged{" "}
            <span className="text-foreground">
              {contributions.editsLogged} record edit
              {contributions.editsLogged === 1 ? "" : "s"}
            </span>
            , and shared{" "}
            <span className="text-foreground">
              {contributions.memoriesShared} memor
              {contributions.memoriesShared === 1 ? "y" : "ies"}
            </span>
            .
          </p>
        </section>
      ) : null}

      <p className="text-xs text-muted-foreground">
        Concert Collect — your shows, your story.{" "}
        <Link href="/" className="text-primary hover:underline">
          Start your own archive
        </Link>
      </p>
    </div>
  );
}
