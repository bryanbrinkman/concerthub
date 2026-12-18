import Link from "next/link";
import { eq } from "drizzle-orm";
import { Heart, LogIn, Star } from "lucide-react";

import { findArtist, findShow, findVenue, getArchive, posterState } from "@/lib/archive";
import { getDb, type Db } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { findTradeMatches } from "@/lib/trading";
import {
  setPosterStateAction,
  setWantedVariantAction,
  setWantlistPublicAction,
  setWantPriorityAction,
} from "@/app/manage-actions";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { ShareButton } from "@/components/share-button";
import { inputClass } from "@/components/form-controls";
import { thumbUrl } from "@/lib/img";

export const metadata = { title: "Wantlist" };

/**
 * The dedicated wantlist: every WANT-state copy in the viewer's archive,
 * filterable, with grail priority, desired-variant notes, Trading Post
 * matches, and opt-in public sharing (/u/[id]/wantlist). Wanting is
 * independent of owning and of attendance — a want is its own record.
 */
export default async function WantlistPage({
  searchParams,
}: {
  searchParams: Promise<{
    performer?: string;
    artist?: string;
    year?: string;
    venue?: string;
  }>;
}) {
  const filters = await searchParams;
  const archive = await getArchive();
  if (archive.demo) {
    return (
      <EmptyState
        icon={LogIn}
        title="Sign in to build a wantlist"
        description="Mark any poster as Wanted and it collects here — your hunting list."
      />
    );
  }

  const db = getDb();
  const wants = archive.posters
    .filter((p) => posterState(p) === "want")
    .map((p) => {
      const show = p.showId ? findShow(archive, p.showId) : undefined;
      return {
        poster: p,
        performer: show ? findArtist(archive, show.artistId)?.name : undefined,
        venue: show ? findVenue(archive, show.venueId)?.name : undefined,
      };
    })
    .filter(({ poster, performer, venue }) => {
      const match = (value: string | undefined, filter?: string) =>
        !filter || (value ?? "").toLowerCase().includes(filter.toLowerCase());
      return (
        match(performer, filters.performer) &&
        match(poster.designer, filters.artist) &&
        match(venue, filters.venue) &&
        (!filters.year || String(poster.year) === filters.year.trim())
      );
    })
    .sort(
      (a, b) =>
        Number(b.poster.wantPriority ?? false) -
        Number(a.poster.wantPriority ?? false),
    );

  // Sharing state (0020 user_pref) — guarded; defaults private.
  let isPublic = false;
  if (db && archive.userId) {
    try {
      const [pref] = await db
        .select({ wantlistPublic: t.userPrefs.wantlistPublic })
        .from(t.userPrefs)
        .where(eq(t.userPrefs.userId, archive.userId));
      isPublic = pref?.wantlistPublic ?? false;
    } catch {
      // user_pref not migrated yet (0020)
    }
  }

  // Trading Post matches for wanted designs.
  const matches =
    db && archive.userId
      ? await findTradeMatches(db as Db, archive.userId)
      : { youWant: [], theyWant: [] };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Wantlist"
        subtitle="The hunt list — every print you're after, grails first. Mark any poster as Wanted and it lands here."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {isPublic && archive.userId ? (
              <ShareButton path={`/u/${archive.userId}/wantlist`} label="Share wantlist" />
            ) : null}
            <form action={setWantlistPublicAction}>
              <input type="hidden" name="public" value={isPublic ? "0" : "1"} />
              <Button type="submit" variant="outline" size="sm">
                {isPublic ? "Make wantlist private" : "Share wantlist publicly"}
              </Button>
            </form>
          </div>
        }
      />

      {matches.youWant.length > 0 ? (
        <section className="rounded-xl border border-primary/30 bg-primary/[0.06] px-4 py-3">
          <p className="text-sm">
            <span className="font-medium">
              {matches.youWant.length} of your wants{" "}
              {matches.youWant.length === 1 ? "is" : "are"} on the Trading
              Post right now
            </span>{" "}
            —{" "}
            <Link href="/trading" className="text-primary hover:underline">
              see your matches →
            </Link>
          </p>
        </section>
      ) : null}

      <form action="/wantlist" method="get" className="flex flex-wrap gap-2">
        <input
          name="performer"
          defaultValue={filters.performer ?? ""}
          placeholder="Performer"
          className={`${inputClass} h-8 w-36 flex-none text-sm`}
        />
        <input
          name="artist"
          defaultValue={filters.artist ?? ""}
          placeholder="Poster artist"
          className={`${inputClass} h-8 w-36 flex-none text-sm`}
        />
        <input
          name="venue"
          defaultValue={filters.venue ?? ""}
          placeholder="Venue"
          className={`${inputClass} h-8 w-36 flex-none text-sm`}
        />
        <input
          name="year"
          defaultValue={filters.year ?? ""}
          inputMode="numeric"
          placeholder="Year"
          className={`${inputClass} h-8 w-20 flex-none text-sm`}
        />
        <Button type="submit" variant="outline" size="sm">
          Filter
        </Button>
      </form>

      {wants.length === 0 ? (
        <EmptyState
          icon={Heart}
          title={
            Object.values(filters).some(Boolean)
              ? "No wants match those filters"
              : "Nothing on the hunt list yet"
          }
          description="Browse the poster database and hit Want on anything you're chasing — it collects here with priority and variant notes."
          actionLabel="Browse posters"
          actionHref="/posters"
        />
      ) : (
        <ul className="space-y-2">
          {wants.map(({ poster, performer, venue }) => (
            <li
              key={poster.id}
              className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card p-3"
            >
              <Link href={`/posters/${poster.id}`} className="shrink-0">
                {poster.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={thumbUrl(poster.imageUrl, 420)}
                    alt={poster.title}
                    loading="lazy"
                    className="h-20 w-16 rounded-md border border-white/10 bg-black/40 object-contain"
                  />
                ) : (
                  <span className="flex h-20 w-16 items-center justify-center rounded-md border border-border bg-secondary p-1 text-center font-mono text-[9px] uppercase text-muted-foreground">
                    {poster.title.slice(0, 24)}
                  </span>
                )}
              </Link>
              <div className="min-w-0 flex-1">
                <Link
                  href={`/posters/${poster.id}`}
                  className="font-medium hover:text-primary"
                >
                  {performer ?? poster.title}
                </Link>
                <p className="truncate text-xs text-muted-foreground">
                  {[
                    poster.designer !== "Unknown"
                      ? `Art by ${poster.designer}`
                      : null,
                    venue,
                    poster.year,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <form
                  action={setWantedVariantAction}
                  className="mt-1.5 flex max-w-xs gap-1.5"
                >
                  <input type="hidden" name="id" value={poster.id} />
                  <input
                    name="wantedVariant"
                    defaultValue={poster.wantedVariant ?? ""}
                    placeholder="Which variant? (foil, AP, any…)"
                    className={`${inputClass} h-7 text-xs`}
                  />
                  <Button type="submit" variant="ghost" size="sm" className="h-7 text-xs">
                    Save
                  </Button>
                </form>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <form action={setWantPriorityAction}>
                  <input type="hidden" name="id" value={poster.id} />
                  <input
                    type="hidden"
                    name="priority"
                    value={poster.wantPriority ? "0" : "1"}
                  />
                  <Button
                    type="submit"
                    variant={poster.wantPriority ? "default" : "outline"}
                    size="sm"
                    aria-label={
                      poster.wantPriority
                        ? "Remove grail priority"
                        : "Mark as grail"
                    }
                  >
                    <Star
                      className={poster.wantPriority ? "fill-current" : ""}
                    />
                    {poster.wantPriority ? "Grail" : "Grail?"}
                  </Button>
                </form>
                <form action={setPosterStateAction}>
                  <input type="hidden" name="id" value={poster.id} />
                  <input type="hidden" name="state" value="own" />
                  <Button type="submit" variant="outline" size="sm">
                    Got it!
                  </Button>
                </form>
              </div>
            </li>
          ))}
        </ul>
      )}

      <p className="text-xs text-muted-foreground">
        Wanting is its own relationship — independent of what you own and
        the shows you attended. Your wantlist is private unless you share
        it{isPublic ? " (currently shared)" : ""}.
      </p>
    </div>
  );
}
