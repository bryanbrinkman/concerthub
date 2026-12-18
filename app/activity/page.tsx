import Link from "next/link";
import { eq } from "drizzle-orm";
import { CalendarClock, Hand, Sparkles } from "lucide-react";

import {
  findShow,
  getArchive,
  memoryForShow,
  photosForShow,
  postersForShow,
} from "@/lib/archive";
import { getDb, type Db } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { filterFollowed, getCommunityActivity, type ActivityEvent } from "@/lib/activity";
import { followsOf } from "@/lib/follows";
import { findTradeMatches } from "@/lib/trading";
import { formatShortDate } from "@/lib/utils";
import { setDigestAction } from "@/app/manage-actions";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";

export const metadata = { title: "Activity" };
export const dynamic = "force-dynamic";

/**
 * The between-concerts page: your history today, wants that became
 * available, activity from who you follow, and the community feed —
 * all derived live from public-safe records (private collection fields
 * never enter the event stream). Notification prefs live here too.
 */

function EventRow({ event }: { event: ActivityEvent }) {
  return (
    <li className="flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-2">
      {event.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={event.imageUrl}
          alt=""
          loading="lazy"
          className="h-14 w-11 shrink-0 rounded border border-white/10 bg-black/40 object-contain"
        />
      ) : null}
      <div className="min-w-0 flex-1">
        <Link href={event.href} className="text-sm font-medium hover:text-primary">
          {event.title}
        </Link>
        <p className="text-xs text-muted-foreground">
          {event.subtitle ? `${event.subtitle} · ` : ""}
          {formatShortDate(event.at.slice(0, 10))}
        </p>
      </div>
    </li>
  );
}

export default async function ActivityPage() {
  const archive = await getArchive();
  const db = getDb() as Db | null;
  const signedIn = !archive.demo && Boolean(archive.userId);

  const community = db ? await getCommunityActivity(db, 40) : [];

  // Personal sections (signed-in only).
  const monthDay = new Date().toISOString().slice(5, 10);
  const onThisDay = signedIn
    ? archive.shows
        .filter(
          (show) =>
            show.date.slice(5, 10) === monthDay &&
            show.date.slice(0, 4) !== new Date().toISOString().slice(0, 4),
        )
        .map((show) => {
          const full = findShow(archive, show.id);
          const poster = postersForShow(archive, show.id).find((p) => p.imageUrl);
          return {
            show,
            label: full
              ? (full.name ??
                archive.artists.find((a) => a.id === full.artistId)?.name ??
                "Show")
              : "Show",
            posterImage: poster?.imageUrl,
            posterId: poster?.id,
            memory: memoryForShow(archive, show.id)?.text,
            photoCount: photosForShow(archive, show.id).length,
            yearsAgo:
              new Date().getUTCFullYear() - Number(show.date.slice(0, 4)),
          };
        })
    : [];

  const follows =
    signedIn && db && archive.userId
      ? await followsOf(db, archive.userId)
      : null;
  const followed =
    follows && archive.userId
      ? filterFollowed(community, follows, archive.userId)
      : [];
  const matches =
    signedIn && db && archive.userId
      ? await findTradeMatches(db, archive.userId)
      : { youWant: [], theyWant: [] };

  let digest = "off";
  if (signedIn && db && archive.userId) {
    try {
      const [pref] = await db
        .select({ digest: t.userPrefs.digest })
        .from(t.userPrefs)
        .where(eq(t.userPrefs.userId, archive.userId));
      digest = pref?.digest ?? "off";
    } catch {
      /* digest not migrated yet (0023) */
    }
  }

  return (
    <div className="space-y-10">
      <PageHeader
        title="Activity"
        subtitle="What's happening in the archive — your history today, your follows, and the community's latest additions."
      />

      {/* ---- On this day (personal) ---- */}
      {onThisDay.length > 0 ? (
        <section aria-label="Your history today">
          <h2 className="mb-3 flex items-center gap-2 font-serif text-2xl">
            <CalendarClock className="h-5 w-5 text-primary" />
            You were there — {formatShortDate(new Date().toISOString().slice(0, 10))}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {onThisDay.map((entry) => (
              <div
                key={entry.show.id}
                className="flex items-start gap-3 rounded-lg border border-primary/30 bg-primary/[0.05] p-3"
              >
                {entry.posterImage ? (
                  <Link href={`/posters/${entry.posterId}`} className="shrink-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={entry.posterImage}
                      alt=""
                      className="h-24 w-20 rounded-md border border-white/10 bg-black/40 object-contain"
                    />
                  </Link>
                ) : null}
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/shows/${entry.show.id}`}
                    className="font-medium hover:text-primary"
                  >
                    {entry.label}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {entry.yearsAgo} year{entry.yearsAgo === 1 ? "" : "s"} ago
                    today · {formatShortDate(entry.show.date)}
                    {entry.photoCount > 0
                      ? ` · ${entry.photoCount} photo${entry.photoCount === 1 ? "" : "s"}`
                      : ""}
                  </p>
                  {entry.memory ? (
                    <blockquote className="mt-1.5 border-l-2 border-primary/50 pl-2 text-sm italic text-muted-foreground">
                      &ldquo;
                      {entry.memory.length > 160
                        ? `${entry.memory.slice(0, 160)}…`
                        : entry.memory}
                      &rdquo;
                    </blockquote>
                  ) : (
                    <p className="mt-1 text-xs text-muted-foreground">
                      No memory written yet —{" "}
                      <Link
                        href={`/shows/${entry.show.id}#memory`}
                        className="text-primary hover:underline"
                      >
                        what do you remember?
                      </Link>
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* ---- Wants now available ---- */}
      {matches.youWant.length > 0 ? (
        <section aria-label="Wanted posters now available">
          <h2 className="mb-3 flex items-center gap-2 font-serif text-2xl">
            <Hand className="h-5 w-5 text-primary" />
            Wants of yours, available now
          </h2>
          <ul className="space-y-2">
            {matches.youWant.slice(0, 6).map((match) => (
              <li
                key={match.posterId}
                className="rounded-lg border border-border bg-card px-3 py-2 text-sm"
              >
                <Link
                  href={`/posters/${match.posterId}`}
                  className="font-medium hover:text-primary"
                >
                  {match.title}
                </Link>{" "}
                <span className="text-muted-foreground">
                  — {match.state === "sell" ? "open to offers" : "for trade"} from{" "}
                  <Link
                    href={`/u/${match.counterpartId}`}
                    className="hover:text-foreground"
                  >
                    {match.counterpartName}
                  </Link>{" "}
                  ·{" "}
                  <Link href="/trading" className="text-primary hover:underline">
                    Trading Post →
                  </Link>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* ---- From who you follow ---- */}
      {signedIn ? (
        <section aria-label="Activity from who you follow">
          <h2 className="mb-3 font-serif text-2xl">From who you follow</h2>
          {follows && follows.total === 0 ? (
            <p className="rounded-xl border border-dashed border-border px-4 py-5 text-sm text-muted-foreground">
              Follow performers, poster artists, venues, or collectors (the
              Follow button on their pages) and their archive activity
              collects here.
            </p>
          ) : followed.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border px-4 py-5 text-sm text-muted-foreground">
              Nothing new from your follows yet — check the community feed
              below.
            </p>
          ) : (
            <ul className="space-y-2">
              {followed.slice(0, 12).map((event) => (
                <EventRow key={`${event.kind}-${event.href}-${event.at}`} event={event} />
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {/* ---- Community feed ---- */}
      <section aria-label="Community activity">
        <h2 className="mb-3 flex items-center gap-2 font-serif text-2xl">
          <Sparkles className="h-5 w-5 text-primary" />
          Across the archive
        </h2>
        {community.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-4 py-5 text-sm text-muted-foreground">
            Activity appears as collectors catalog posters, credit artists,
            and complete show records.
          </p>
        ) : (
          <ul className="space-y-2">
            {community.slice(0, 25).map((event) => (
              <EventRow key={`${event.kind}-${event.href}-${event.at}`} event={event} />
            ))}
          </ul>
        )}
        {!signedIn ? (
          <p className="mt-3 text-sm text-muted-foreground">
            <Link href="/login?mode=signup" className="text-primary hover:underline">
              Create an account
            </Link>{" "}
            to follow artists and collectors, and get your own history here.
          </p>
        ) : null}
      </section>

      {/* ---- Notification preferences ---- */}
      {signedIn ? (
        <section
          aria-label="Notification preferences"
          className="max-w-md rounded-xl border border-border bg-card p-4"
        >
          <h2 className="text-base font-semibold">Email digest</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            An optional summary of this page — your on-this-day shows,
            available wants, and followed activity. Off by default; only
            sent when there&apos;s something real to say. In-app activity
            here always works without it.
          </p>
          <form action={setDigestAction} className="mt-3 flex items-center gap-2">
            <select
              name="digest"
              defaultValue={digest}
              className="h-9 rounded-lg border border-border bg-secondary px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Email digest frequency"
            >
              <option value="off">Off (default)</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
            </select>
            <Button type="submit" variant="outline" size="sm">
              Save
            </Button>
          </form>
        </section>
      ) : null}
    </div>
  );
}
