import Link from "next/link";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { ArrowLeftRight, Hand } from "lucide-react";

import { currentUserId } from "@/auth";
import { getDb, type Db } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { blockedIds, findTradeMatches } from "@/lib/trading";
import { formatShortDate } from "@/lib/utils";
import {
  blockUserAction,
  toggleInterestAction,
} from "@/app/trading/actions";
import { reportFlagAction } from "@/app/manage-actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";

export const metadata = { title: "Trading Post" };
export const dynamic = "force-dynamic";

/**
 * Trading Post v1 — lightweight collector matching, in-app only.
 * Owners mark copies For Trade or Open to Offers (the existing one-click
 * states); wanters raise a hand; matches surface both directions via the
 * canonical design. No payments, escrow, shipping, or marketplace —
 * and no contact details: names + profile links only.
 */

const STATE_LABEL: Record<string, string> = {
  // Same terms as StateBadge everywhere else — one vocabulary site-wide.
  trade: "For Trade",
  sell: "For Sale",
};

export default async function TradingPage() {
  const db = getDb();
  const viewerId = await currentUserId();

  // Browse: every available print, newest first.
  let listings: Array<{
    id: string;
    title: string;
    designer: string;
    year: number;
    imageUrl: string | null;
    state: string | null;
    ownerId: string;
    ownerName: string | null;
    artistName: string | null;
  }> = [];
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
          ownerId: t.posters.userId,
          ownerName: t.users.name,
          artistName: t.artists.name,
        })
        .from(t.posters)
        .innerJoin(t.users, eq(t.posters.userId, t.users.id))
        .leftJoin(t.shows, eq(t.posters.showId, t.shows.id))
        .leftJoin(t.artists, eq(t.shows.artistId, t.artists.id))
        .where(inArray(t.posters.state, ["trade", "sell"]))
        .orderBy(desc(t.posters.year))
        .limit(60);
      listings = rows;
    } catch (error) {
      console.warn("[trading] listings query failed:", error);
    }
  }

  // Viewer-specific: blocks, matches, my interests, interest in my prints.
  const blocked = db && viewerId ? await blockedIds(db as Db, viewerId) : new Set<string>();
  const visibleListings = listings.filter(
    (listing) => !blocked.has(listing.ownerId),
  );
  const matches =
    db && viewerId
      ? await findTradeMatches(db as Db, viewerId)
      : { youWant: [], theyWant: [] };

  let myInterestIds = new Set<string>();
  let incoming: Array<{
    posterId: string;
    posterTitle: string;
    note: string | null;
    createdAt: Date;
    userId: string;
    userName: string | null;
  }> = [];
  if (db && viewerId) {
    try {
      const mine = await db
        .select({ id: t.posterInterests.posterId })
        .from(t.posterInterests)
        .where(eq(t.posterInterests.userId, viewerId));
      myInterestIds = new Set(mine.map((row) => row.id));
      const rows = await db
        .select({
          posterId: t.posterInterests.posterId,
          note: t.posterInterests.note,
          createdAt: t.posterInterests.createdAt,
          userId: t.posterInterests.userId,
          userName: t.users.name,
          posterTitle: t.posters.title,
          ownerId: t.posters.userId,
        })
        .from(t.posterInterests)
        .innerJoin(t.posters, eq(t.posterInterests.posterId, t.posters.id))
        .innerJoin(t.users, eq(t.posterInterests.userId, t.users.id))
        .where(
          and(eq(t.posters.userId, viewerId), ne(t.posterInterests.userId, viewerId)),
        )
        .orderBy(desc(t.posterInterests.createdAt))
        .limit(30);
      incoming = rows.filter((row) => !blocked.has(row.userId));
    } catch (error) {
      console.warn("[trading] interest query failed:", error);
    }
  }

  return (
    <div className="space-y-8">
      <PageHeader
        title="Trading Post"
        subtitle="Collector matching, not a marketplace: mark a print For Trade or For Sale, raise a hand on one you want, and work out the rest collector-to-collector. No payments here, and your contact details are never shared."
      />

      {viewerId && (matches.youWant.length > 0 || matches.theyWant.length > 0) ? (
        <section aria-label="Your matches" className="grid gap-4 lg:grid-cols-2">
          {matches.youWant.length > 0 ? (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle>Wants of yours, available now</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {matches.youWant.map((match) => (
                  <div
                    key={`${match.posterId}`}
                    className="flex items-center gap-3 rounded-lg border border-border px-3 py-2"
                  >
                    <div className="min-w-0 flex-1 text-sm">
                      <Link
                        href={`/posters/${match.posterId}`}
                        className="font-medium hover:text-primary"
                      >
                        {match.title}
                      </Link>{" "}
                      <span className="text-muted-foreground">
                        · {STATE_LABEL[match.state] ?? match.state} ·{" "}
                        <Link
                          href={`/u/${match.counterpartId}`}
                          className="hover:text-primary"
                        >
                          {match.counterpartName}
                        </Link>
                      </span>
                    </div>
                    <form action={toggleInterestAction}>
                      <input type="hidden" name="posterId" value={match.posterId} />
                      <Button type="submit" size="sm" variant="outline">
                        <Hand />
                        {myInterestIds.has(match.posterId)
                          ? "Hand raised"
                          : "Raise a hand"}
                      </Button>
                    </form>
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}
          {matches.theyWant.length > 0 ? (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle>Collectors want what you&apos;re trading</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {matches.theyWant.map((match) => (
                  <p
                    key={`${match.posterId}`}
                    className="rounded-lg border border-border px-3 py-2 text-sm"
                  >
                    <Link
                      href={`/u/${match.counterpartId}`}
                      className="font-medium hover:text-primary"
                    >
                      {match.counterpartName}
                    </Link>{" "}
                    <span className="text-muted-foreground">
                      wants a design you have available —
                    </span>{" "}
                    <Link
                      href={`/posters/${match.posterId}`}
                      className="text-primary hover:underline"
                    >
                      their want
                    </Link>
                  </p>
                ))}
              </CardContent>
            </Card>
          ) : null}
        </section>
      ) : null}

      {viewerId && incoming.length > 0 ? (
        <section aria-label="Interest in your prints">
          <h2 className="mb-3 text-base font-semibold">
            Hands raised on your prints
          </h2>
          <div className="space-y-2">
            {incoming.map((interest) => (
              <div
                key={`${interest.posterId}-${interest.userId}`}
                className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card px-3 py-2"
              >
                <div className="min-w-0 flex-1 text-sm">
                  <Link
                    href={`/u/${interest.userId}`}
                    className="font-medium hover:text-primary"
                  >
                    {interest.userName ?? "A collector"}
                  </Link>{" "}
                  <span className="text-muted-foreground">
                    is interested in{" "}
                    <Link
                      href={`/posters/${interest.posterId}`}
                      className="text-primary hover:underline"
                    >
                      {interest.posterTitle}
                    </Link>{" "}
                    · {formatShortDate(interest.createdAt.toISOString().slice(0, 10))}
                  </span>
                  {interest.note ? (
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      “{interest.note}”
                    </p>
                  ) : null}
                </div>
                <form action={reportFlagAction}>
                  <input type="hidden" name="entity" value="user" />
                  <input type="hidden" name="entityId" value={interest.userId} />
                  <input type="hidden" name="reason" value="other" />
                  <input
                    type="hidden"
                    name="detail"
                    value="Trading Post conduct report"
                  />
                  <Button
                    type="submit"
                    variant="ghost"
                    size="sm"
                    className="text-muted-foreground"
                  >
                    Report
                  </Button>
                </form>
                <form action={blockUserAction}>
                  <input type="hidden" name="userId" value={interest.userId} />
                  <Button
                    type="submit"
                    variant="ghost"
                    size="sm"
                    className="text-muted-foreground hover:text-destructive"
                  >
                    Block
                  </Button>
                </form>
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Check their collection, then arrange the trade wherever you both
            prefer — Concert Collect never shares emails or handles payment.
          </p>
        </section>
      ) : null}

      <section aria-label="Available prints">
        <h2 className="mb-3 text-base font-semibold">
          On the post now ({visibleListings.length})
        </h2>
        {visibleListings.length === 0 ? (
          <EmptyState
            icon={ArrowLeftRight}
            title="Nothing listed yet"
            description="Mark any poster you own as For Trade or For Sale (one tap on its page) and it appears here for matching."
            actionLabel="My posters"
            actionHref="/my-posters"
          />
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {visibleListings.map((listing) => (
              <div key={listing.id} className="group">
                <Link href={`/posters/${listing.id}`} className="block">
                  {listing.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={listing.imageUrl}
                      alt={`${listing.title} — art by ${listing.designer}`}
                      loading="lazy"
                      decoding="async"
                      className="aspect-[3/4] w-full rounded-lg border border-white/10 bg-black/40 object-contain transition-transform duration-300 group-hover:scale-[1.02]"
                    />
                  ) : (
                    <div className="flex aspect-[3/4] items-center justify-center rounded-lg border border-border bg-secondary p-3 text-center font-mono text-[10px] uppercase text-muted-foreground">
                      {listing.title}
                    </div>
                  )}
                </Link>
                <div className="mt-2 space-y-1 px-0.5">
                  <p className="truncate text-sm font-medium">
                    {listing.artistName ?? listing.title}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {STATE_LABEL[listing.state ?? ""] ?? "Available"} ·{" "}
                    <Link
                      href={`/u/${listing.ownerId}`}
                      className="hover:text-foreground"
                    >
                      {listing.ownerName ?? "a collector"}
                    </Link>
                  </p>
                  {viewerId && viewerId !== listing.ownerId ? (
                    <form action={toggleInterestAction}>
                      <input type="hidden" name="posterId" value={listing.id} />
                      <Button
                        type="submit"
                        size="sm"
                        variant={
                          myInterestIds.has(listing.id) ? "default" : "outline"
                        }
                        className="w-full"
                      >
                        <Hand />
                        {myInterestIds.has(listing.id)
                          ? "Hand raised"
                          : "Raise a hand"}
                      </Button>
                    </form>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {!viewerId ? (
        <p className="text-sm text-muted-foreground">
          <Link href="/login?mode=signup" className="text-primary hover:underline">
            Create an account
          </Link>{" "}
          to list prints, raise a hand, and get matched with collectors who
          have your grails.
        </p>
      ) : null}
    </div>
  );
}
