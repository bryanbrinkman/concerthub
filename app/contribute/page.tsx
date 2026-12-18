import Link from "next/link";
import {
  CalendarSearch,
  CheckCircle2,
  ClipboardList,
  Hammer,
  ShieldAlert,
  Sparkles,
} from "lucide-react";

import { currentUserId } from "@/auth";
import { getDb, type Db } from "@/lib/db";
import { isAdmin } from "@/lib/admin";
import { getCommunityActivity } from "@/lib/activity";
import { BADGES } from "@/lib/badges";
import {
  communityGapCounts,
  myFixCounts,
  openFlagCount,
  unknownPosterShows,
} from "@/lib/contribute";
import { findIntegrityIssues } from "@/lib/integrity";
import { followsOf } from "@/lib/follows";
import { formatShortDate } from "@/lib/utils";
import { BadgePin } from "@/components/badge-pin";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";

export const metadata = {
  title: "Contribute",
  description:
    "Where the Concert Collect archive needs work — fill in credits, editions, and poster availability for the shows you know.",
};
export const dynamic = "force-dynamic";

/**
 * The contribution dashboard: honest, actionable gaps in the archive,
 * steered toward what the signed-in collector knows (their performers
 * and venues). Quality over volume by design — every task is "complete
 * or verify a real record", never "add more rows".
 */
export default async function ContributePage({
  searchParams,
}: {
  searchParams: Promise<{ scope?: string }>;
}) {
  const { scope } = await searchParams;
  const db = getDb() as Db | null;
  const viewerId = await currentUserId();

  if (!db) {
    return (
      <EmptyState
        icon={ClipboardList}
        title="Archive unavailable"
        description="The database isn't reachable right now."
      />
    );
  }

  const followed = scope !== "all" && Boolean(viewerId);
  const [mine, community, flags, follows, admin] = await Promise.all([
    viewerId
      ? myFixCounts(db, viewerId)
      : Promise.resolve({ missingCredit: 0, missingEdition: 0, missingImage: 0 }),
    communityGapCounts(db),
    openFlagCount(db),
    viewerId
      ? followsOf(db, viewerId)
      : Promise.resolve({
          artists: new Set<string>(),
          posterArtists: new Set<string>(),
          venues: new Set<string>(),
          users: new Set<string>(),
          total: 0,
        }),
    isAdmin(),
  ]);

  const useFollows = followed && follows.total > 0;
  const unknownShows = await unknownPosterShows(db, {
    follows: useFollows ? follows : undefined,
    limit: 24,
  });

  // Potential duplicates — counts only here; resolution is admin-reviewed.
  let dupShows = 0;
  let dupVenues = 0;
  try {
    const report = await findIntegrityIssues(db);
    dupShows = report.dupShows.length;
    dupVenues = report.dupVenues.length;
  } catch {
    /* scan unavailable */
  }

  // Recently completed metadata — real, recent fill-ins to show the
  // loop closing (and to credit the people doing it).
  const recentDone = (await getCommunityActivity(db, 30).catch(() => []))
    .filter((e) => e.kind === "show_completed" || e.kind === "design_credited")
    .slice(0, 8);

  const myTasks: Array<{ n: number; label: string; href: string }> = viewerId
    ? [
        {
          n: mine.missingCredit,
          label: "of your posters missing an artist credit",
          href: "/my-posters?missing=credit",
        },
        {
          n: mine.missingEdition,
          label: "missing edition details",
          href: "/my-posters?missing=edition",
        },
        {
          n: mine.missingImage,
          label: "missing an image",
          href: "/my-posters?missing=image",
        },
      ].filter((task) => task.n > 0)
    : [];

  return (
    <div className="space-y-10">
      <PageHeader
        title="Contribute"
        subtitle="Where the archive needs work. Good contributions complete and verify real records — they're what the badges on profiles are made of."
      />

      {/* ---- Your quickest wins ---- */}
      {viewerId ? (
        <section>
          <h2 className="mb-3 flex items-center gap-2 text-base font-semibold">
            <Hammer className="h-4 w-4 text-primary" />
            Your records, completable now
          </h2>
          {myTasks.length === 0 ? (
            <p className="flex items-center gap-2 rounded-xl border border-dashed border-border px-4 py-5 text-sm text-muted-foreground">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              Your own posters are fully documented — credits, editions, and
              images all filled in.
            </p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-3">
              {myTasks.map((task) => (
                <Link
                  key={task.href}
                  href={task.href}
                  className="rounded-xl border border-border bg-card px-4 py-3 transition-colors hover:border-white/20"
                >
                  <p className="text-2xl font-semibold tabular-nums">{task.n}</p>
                  <p className="text-xs text-muted-foreground">{task.label}</p>
                </Link>
              ))}
            </div>
          )}
        </section>
      ) : (
        <p className="rounded-xl border border-border bg-card px-4 py-4 text-sm text-muted-foreground">
          <Link href="/login" className="text-primary hover:underline">
            Sign in
          </Link>{" "}
          to see contribution tasks matched to the performers, venues, and
          poster artists you follow.
        </p>
      )}

      {/* ---- Poster availability research queue ---- */}
      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <CalendarSearch className="h-4 w-4 text-primary" />
            Did these shows have posters?
          </h2>
          {viewerId && follows.total > 0 ? (
            <div className="flex gap-1.5 text-xs">
              <Link
                href="/contribute"
                className={`rounded-full border px-3 py-1 ${useFollows ? "border-primary/50 bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}
              >
                Who you follow
              </Link>
              <Link
                href="/contribute?scope=all"
                className={`rounded-full border px-3 py-1 ${!useFollows ? "border-primary/50 bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}
              >
                Everything
              </Link>
            </div>
          ) : null}
        </div>
        <p className="mb-3 text-xs text-muted-foreground">
          These shows have no cataloged poster and no availability record. If
          you know the answer, record it on the show page — a definitive
          “confirmed none” needs a citable source. If a poster DID exist, the
          best contribution is cataloging it.
        </p>
        {unknownShows.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-4 py-5 text-sm text-muted-foreground">
            {useFollows
              ? "Nothing unknown among the performers and venues you follow — switch to “Everything” for the full queue."
              : "No open questions — every tracked show has either a poster or an availability record."}
          </p>
        ) : (
          <ol className="grid gap-2 sm:grid-cols-2">
            {unknownShows.map((show) => (
              <li key={show.id}>
                <Link
                  href={`/shows/${show.id}`}
                  className="block rounded-lg border border-border bg-card px-3.5 py-2.5 transition-colors hover:border-white/20"
                >
                  <p className="truncate text-sm font-medium">
                    {show.name ?? show.artistName ?? "Show"}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {[show.venueName, formatShortDate(show.date)]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </Link>
              </li>
            ))}
          </ol>
        )}
      </section>

      {/* ---- Archive-wide state ---- */}
      <section>
        <h2 className="mb-3 flex items-center gap-2 text-base font-semibold">
          <ShieldAlert className="h-4 w-4 text-primary" />
          The archive&apos;s open work
        </h2>
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
          {(
            [
              [community.missingCredit, "posters without an artist credit"],
              [community.missingEdition, "posters without edition details"],
              [community.unverified, "records not yet verified"],
              [flags ?? 0, "open community reports"],
              [dupShows + dupVenues, "possible duplicates (admin-reviewed)"],
            ] as Array<[number, string]>
          ).map(([n, label]) => (
            <div
              key={label}
              className="rounded-xl border border-border bg-card px-4 py-3"
            >
              <p className="text-2xl font-semibold tabular-nums">{n}</p>
              <p className="text-xs text-muted-foreground">{label}</p>
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Credits and editions are completed by each poster&apos;s owner;
          anything that looks wrong can be reported from its page, and
          duplicates are merged only after human review
          {admin ? (
            <>
              {" "}
              — <Link href="/admin/integrity" className="text-primary hover:underline">
                open the review queue
              </Link>
            </>
          ) : null}
          .
        </p>
      </section>

      {/* ---- Recently completed ---- */}
      {recentDone.length > 0 ? (
        <section>
          <h2 className="mb-3 flex items-center gap-2 text-base font-semibold">
            <CheckCircle2 className="h-4 w-4 text-primary" />
            Recently completed
          </h2>
          <ol className="space-y-1.5">
            {recentDone.map((event, index) => (
              <li key={`${event.href}-${index}`}>
                <Link
                  href={event.href}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-3.5 py-2 text-sm transition-colors hover:border-white/20"
                >
                  <span className="min-w-0 truncate">
                    {event.title}
                    {event.subtitle ? (
                      <span className="text-muted-foreground">
                        {" "}
                        · {event.subtitle}
                      </span>
                    ) : null}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {formatShortDate(event.at.slice(0, 10))}
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      {/* ---- The pins ---- */}
      <section>
        <h2 className="mb-1 flex items-center gap-2 text-base font-semibold">
          <Sparkles className="h-4 w-4 text-primary" />
          Collector pins
        </h2>
        <p className="mb-4 text-xs text-muted-foreground">
          Earned from real milestones and accepted contributions — never raw
          submission volume. Founding Collector is awarded by the site, and
          Verified Poster Artist only after a human identity review.
        </p>
        <div className="flex flex-wrap items-start gap-x-5 gap-y-4">
          {BADGES.map((badge) => (
            <BadgePin key={badge.key} badge={badge.key} />
          ))}
        </div>
      </section>
    </div>
  );
}
