import Link from "next/link";
import { CalendarRange } from "lucide-react";

import { currentUserId } from "@/auth";
import { getDb, type Db } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { getRewind, rewindYears } from "@/lib/rewind";
import { PageHeader } from "@/components/page-header";
import { RewindView } from "@/components/rewind-view";
import { ShareButton } from "@/components/share-button";
import { EmptyState } from "@/components/empty-state";

export const metadata = {
  title: "Rewind",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

/**
 * The signed-in collector's yearly Rewind: pick a year, see the real
 * record of it, share the public version. Built only from the viewer's
 * own documented shows and posters — an empty year simply isn't offered.
 */
export default async function RewindPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string }>;
}) {
  const { year: yearParam } = await searchParams;
  const userId = await currentUserId();
  const db = getDb() as Db | null;

  if (!userId || !db) {
    return (
      <EmptyState
        icon={CalendarRange}
        title="Sign in for your Rewind"
        description="Rewind is your year in live music — the shows you saw and the prints you brought home. Sign in and document a show to start one."
        actionLabel="Sign in"
        actionHref="/login"
      />
    );
  }

  const years = await rewindYears(db, userId);
  if (years.length === 0) {
    return (
      <EmptyState
        icon={CalendarRange}
        title="No years to rewind yet"
        description="Add the shows you've been to (or import your setlist.fm history) and your Rewind builds itself from the real record."
        actionLabel="Add a show"
        actionHref="/add/show"
      />
    );
  }

  const requested = Number(yearParam);
  const year = years.includes(requested) ? requested : years[0];
  const rewind = await getRewind(db, userId, year);

  const [user] = await db
    .select({ name: t.users.name })
    .from(t.users)
    .where(eq(t.users.id, userId));
  const name = user?.name ?? "Your";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Rewind"
        subtitle="Your year in live music, from your own records — share it when it's a good one."
        actions={
          <ShareButton
            path={`/u/${userId}/rewind/${year}`}
            label={`Share ${year}`}
            trackEvent="rewind_shared"
          />
        }
      />

      {/* Year picker */}
      <div className="flex flex-wrap gap-1.5">
        {years.map((y) => (
          <Link
            key={y}
            href={y === years[0] ? "/rewind" : `/rewind?year=${y}`}
            aria-current={y === year ? "page" : undefined}
            className={`rounded-full border px-3.5 py-1.5 text-sm tabular-nums transition-colors ${
              y === year
                ? "border-primary/50 bg-primary/10 text-primary"
                : "border-border text-muted-foreground hover:text-foreground"
            }`}
          >
            {y}
          </Link>
        ))}
      </div>

      {rewind ? (
        <RewindView rewind={rewind} name={name} />
      ) : (
        <p className="rounded-xl border border-dashed border-border px-4 py-6 text-sm text-muted-foreground">
          Nothing documented for {year} yet.
        </p>
      )}

      <p className="text-xs text-muted-foreground">
        The share link shows this same page to anyone — it includes your
        attended shows and poster art for the year (never prices or private
        notes), and respects your profile&apos;s timeline visibility setting.
      </p>
    </div>
  );
}
