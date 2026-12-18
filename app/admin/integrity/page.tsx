import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { ShieldAlert } from "lucide-react";

import { getDb, type Db } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { isAdmin } from "@/lib/admin";
import { findIntegrityIssues, type IntegrityReport } from "@/lib/integrity";
import { formatShortDate } from "@/lib/utils";
import {
  deleteUnusedArtistAction,
  mergeShowsAction,
  mergeVenuesAction,
  removeJunkPerformerAction,
  resolveArtistClaimAction,
  resolveFlagAction,
} from "@/app/admin/actions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";

export const metadata = {
  title: "Data integrity",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

const KIND_LABEL = {
  likely_duplicate: "Likely duplicate — same performer, night, and venue",
  venue_variants: "Same date, venue spelled differently",
  same_venue_date:
    "Same venue + date — could be early/late shows or a shared bill",
} as const;

const REASON_LABEL: Record<string, string> = {
  day_of_week: "Day of week",
  calendar_date: "Calendar date",
  stage_label: "Stage label",
  schedule_label: "Schedule label",
  combined_names: "Combined artist string",
  too_long: "Suspiciously long",
};

interface FlagRow {
  id: string;
  entity: string;
  entityId: string;
  reason: string;
  detail: string | null;
  reporterName: string | null;
  createdAt: Date | null;
}

async function loadFlags(db: Db): Promise<FlagRow[] | null> {
  try {
    return await db
      .select({
        id: t.recordFlags.id,
        entity: t.recordFlags.entity,
        entityId: t.recordFlags.entityId,
        reason: t.recordFlags.reason,
        detail: t.recordFlags.detail,
        reporterName: t.users.name,
        createdAt: t.recordFlags.createdAt,
      })
      .from(t.recordFlags)
      .leftJoin(t.users, eq(t.recordFlags.reporterId, t.users.id))
      .where(eq(t.recordFlags.status, "open"))
      .orderBy(desc(t.recordFlags.createdAt))
      .limit(50);
  } catch {
    return null; // record_flag not migrated yet (0018)
  }
}

interface ClaimRow {
  id: string;
  slug: string;
  evidence: string;
  createdAt: Date | null;
  claimantName: string | null;
  claimantId: string;
  artistName: string | null;
}

async function loadClaims(db: Db): Promise<ClaimRow[] | null> {
  try {
    return await db
      .select({
        id: t.artistClaims.id,
        slug: t.artistClaims.slug,
        evidence: t.artistClaims.evidence,
        createdAt: t.artistClaims.createdAt,
        claimantName: t.users.name,
        claimantId: t.artistClaims.userId,
        artistName: t.posterArtists.name,
      })
      .from(t.artistClaims)
      .leftJoin(t.users, eq(t.artistClaims.userId, t.users.id))
      .leftJoin(t.posterArtists, eq(t.artistClaims.slug, t.posterArtists.slug))
      .where(eq(t.artistClaims.status, "open"))
      .orderBy(desc(t.artistClaims.createdAt))
      .limit(50);
  } catch {
    return null; // artist_claim not migrated yet (0024)
  }
}

const entityHref = (entity: string, id: string): string | null =>
  entity === "show"
    ? `/shows/${id}`
    : entity === "poster"
      ? `/posters/${id}`
      : entity === "design"
        ? `/designs/${id}`
        : entity === "user"
          ? `/u/${id}`
          : null;

export default async function IntegrityPage() {
  if (!(await isAdmin())) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="Admin only"
        description="Sign in on the admin page first."
      />
    );
  }
  const db = getDb();
  if (!db) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="Database unavailable"
        description="DATABASE_URL isn't configured."
      />
    );
  }

  let report: IntegrityReport | null = null;
  try {
    report = await findIntegrityIssues(db as Db);
  } catch (error) {
    console.warn("[integrity] scan failed:", error);
  }
  const flags = await loadFlags(db as Db);
  const claims = await loadClaims(db as Db);

  if (!report) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="Scan failed"
        description="The integrity scan errored — check the server logs."
      />
    );
  }

  const mergeRow = (
    action: (formData: FormData) => Promise<void>,
    keepId: string,
    dropId: string,
    label: string,
  ) => (
    <form action={action}>
      <input type="hidden" name="keepId" value={keepId} />
      <input type="hidden" name="dropId" value={dropId} />
      <Button type="submit" variant="outline" size="sm">
        {label}
      </Button>
    </form>
  );

  return (
    <div className="space-y-8">
      <PageHeader
        title="Data integrity"
        subtitle="Review duplicates and junk before merging — nothing merges automatically, and merges preserve every poster, attendance record, memory, photo, and collection."
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href="/admin">Back to admin</Link>
          </Button>
        }
      />

      {/* Community flags */}
      <section>
        <h2 className="mb-3 text-base font-semibold">
          Open reports {flags ? `(${flags.length})` : ""}
        </h2>
        {flags === null ? (
          <p className="text-sm text-muted-foreground">
            Run migration 0018 to enable community reports.
          </p>
        ) : flags.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-4 py-5 text-sm text-muted-foreground">
            No open reports.
          </p>
        ) : (
          <div className="space-y-2">
            {flags.map((flag) => {
              const href = entityHref(flag.entity, flag.entityId);
              return (
                <Card key={flag.id}>
                  <CardContent className="flex flex-wrap items-center gap-3 p-4">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm">
                        <span className="font-medium capitalize">
                          {flag.entity}
                        </span>{" "}
                        · {flag.reason.replace(/_/g, " ")}
                        {flag.reporterName ? ` · by ${flag.reporterName}` : ""}
                        {flag.createdAt
                          ? ` · ${formatShortDate(flag.createdAt.toISOString().slice(0, 10))}`
                          : ""}
                      </p>
                      {flag.detail ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          {flag.detail}
                        </p>
                      ) : null}
                      {href ? (
                        <Link
                          href={href}
                          className="text-xs text-primary hover:underline"
                        >
                          View record
                        </Link>
                      ) : null}
                    </div>
                    <form action={resolveFlagAction}>
                      <input type="hidden" name="flagId" value={flag.id} />
                      <input type="hidden" name="status" value="resolved" />
                      <Button type="submit" variant="outline" size="sm">
                        Mark resolved
                      </Button>
                    </form>
                    <form action={resolveFlagAction}>
                      <input type="hidden" name="flagId" value={flag.id} />
                      <input type="hidden" name="status" value="dismissed" />
                      <Button type="submit" variant="ghost" size="sm">
                        Dismiss
                      </Button>
                    </form>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* Artist page claims — identity review before verification */}
      <section>
        <h2 className="mb-3 text-base font-semibold">
          Artist page claims {claims ? `(${claims.length})` : ""}
        </h2>
        {claims === null ? (
          <p className="text-sm text-muted-foreground">
            Run migration 0024 to enable artist page claims.
          </p>
        ) : claims.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-4 py-5 text-sm text-muted-foreground">
            No open claims.
          </p>
        ) : (
          <div className="space-y-2">
            {claims.map((claim) => (
              <Card key={claim.id}>
                <CardContent className="space-y-3 p-4">
                  <div>
                    <p className="text-sm">
                      <Link
                        href={`/u/${claim.claimantId}`}
                        className="font-medium hover:text-primary"
                      >
                        {claim.claimantName ?? "Unnamed account"}
                      </Link>{" "}
                      claims{" "}
                      <Link
                        href={`/poster-artists/${claim.slug}`}
                        className="font-medium hover:text-primary"
                      >
                        {claim.artistName ?? claim.slug}
                      </Link>
                      {claim.createdAt
                        ? ` · ${formatShortDate(claim.createdAt.toISOString().slice(0, 10))}`
                        : ""}
                    </p>
                    <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">
                      {claim.evidence}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Verify identity off-platform (the artist&apos;s own site,
                      socials, or email from a listed address) before
                      approving — approval links the page to this account and
                      grants the Verified Poster Artist badge.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <form
                      action={resolveArtistClaimAction}
                      className="flex items-center gap-2"
                    >
                      <input type="hidden" name="claimId" value={claim.id} />
                      <input type="hidden" name="decision" value="approved" />
                      <Button type="submit" variant="outline" size="sm">
                        Approve &amp; verify
                      </Button>
                    </form>
                    <form
                      action={resolveArtistClaimAction}
                      className="flex items-center gap-2"
                    >
                      <input type="hidden" name="claimId" value={claim.id} />
                      <input type="hidden" name="decision" value="rejected" />
                      <input
                        name="resolution"
                        placeholder="Reason (kept on record)"
                        className="h-8 rounded-md border border-border bg-background px-2 text-xs"
                      />
                      <Button type="submit" variant="ghost" size="sm">
                        Reject
                      </Button>
                    </form>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>

      {/* Duplicate shows */}
      <section>
        <h2 className="mb-3 text-base font-semibold">
          Duplicate show candidates ({report.dupShows.length})
        </h2>
        {report.dupShows.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-4 py-5 text-sm text-muted-foreground">
            No candidates found.
          </p>
        ) : (
          <div className="space-y-3">
            {report.dupShows.slice(0, 25).map((group, gi) => (
              <Card key={gi}>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium text-muted-foreground">
                    {KIND_LABEL[group.kind]}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {group.shows.map((show) => (
                    <div
                      key={show.id}
                      className="flex flex-wrap items-center gap-3 rounded-lg border border-border px-3 py-2"
                    >
                      <div className="min-w-0 flex-1 text-sm">
                        <Link
                          href={`/shows/${show.id}`}
                          className="font-medium hover:text-primary"
                        >
                          {show.label}
                        </Link>{" "}
                        <span className="text-muted-foreground">
                          {formatShortDate(show.date)} · {show.venueName} ·{" "}
                          {show.eventType}
                          {show.hasSetlistFm ? " · setlist.fm" : ""} ·{" "}
                          {show.artifacts} poster
                          {show.artifacts === 1 ? "" : "s"}
                        </span>
                      </div>
                      {group.shows
                        .filter((other) => other.id !== show.id)
                        .slice(0, 1)
                        .map((other) =>
                          mergeRow(
                            mergeShowsAction,
                            show.id,
                            other.id,
                            "Keep this one",
                          ),
                        )}
                    </div>
                  ))}
                  {group.kind === "same_venue_date" ? (
                    <p className="text-xs text-muted-foreground">
                      Early/late shows and shared bills are legitimate —
                      merge only if these are truly the same event.
                    </p>
                  ) : null}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>

      {/* Suspect performers */}
      <section>
        <h2 className="mb-3 text-base font-semibold">
          Suspect performers ({report.suspectArtists.length})
        </h2>
        {report.suspectArtists.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-4 py-5 text-sm text-muted-foreground">
            No junk performer rows detected.
          </p>
        ) : (
          <div className="space-y-2">
            {report.suspectArtists.slice(0, 40).map((artist) => (
              <div
                key={artist.id}
                className="flex flex-wrap items-center gap-3 rounded-lg border border-border px-3 py-2"
              >
                <div className="min-w-0 flex-1 text-sm">
                  <Link
                    href={`/artists/${artist.id}`}
                    className="font-medium hover:text-primary"
                  >
                    {artist.name}
                  </Link>{" "}
                  <span className="text-muted-foreground">
                    {REASON_LABEL[artist.reason] ?? artist.reason} ·{" "}
                    {artist.references} reference
                    {artist.references === 1 ? "" : "s"}
                  </span>
                </div>
                {artist.references === 0 ? (
                  <form action={deleteUnusedArtistAction}>
                    <input type="hidden" name="artistId" value={artist.id} />
                    <Button type="submit" variant="outline" size="sm">
                      Delete (unused)
                    </Button>
                  </form>
                ) : (
                  <form action={removeJunkPerformerAction}>
                    <input type="hidden" name="artistId" value={artist.id} />
                    <Button type="submit" variant="outline" size="sm">
                      Remove from bills &amp; delete
                    </Button>
                  </form>
                )}
              </div>
            ))}
            <p className="text-xs text-muted-foreground">
              “Remove from bills” refuses when the name is a show&apos;s
              primary act — reassign the show first, or merge the row into
              the correct artist via the duplicate tools.
            </p>
          </div>
        )}
      </section>

      {/* Duplicate venues */}
      <section>
        <h2 className="mb-3 text-base font-semibold">
          Duplicate venue candidates ({report.dupVenues.length})
        </h2>
        {report.dupVenues.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-4 py-5 text-sm text-muted-foreground">
            No candidates — venues with the same name in different cities
            are intentionally not flagged.
          </p>
        ) : (
          <div className="space-y-3">
            {report.dupVenues.slice(0, 25).map((group, gi) => (
              <Card key={gi}>
                <CardContent className="space-y-2 p-4">
                  {group.venues.map((venue) => (
                    <div
                      key={venue.id}
                      className="flex flex-wrap items-center gap-3 rounded-lg border border-border px-3 py-2"
                    >
                      <div className="min-w-0 flex-1 text-sm">
                        <span className="font-medium">{venue.name}</span>{" "}
                        <span className="text-muted-foreground">
                          {venue.city || "no city"} · {venue.showCount} show
                          {venue.showCount === 1 ? "" : "s"}
                        </span>
                      </div>
                      {group.venues
                        .filter((other) => other.id !== venue.id)
                        .slice(0, 1)
                        .map((other) =>
                          mergeRow(
                            mergeVenuesAction,
                            venue.id,
                            other.id,
                            "Keep this spelling",
                          ),
                        )}
                    </div>
                  ))}
                  <p className="text-xs text-muted-foreground">
                    Merging keeps the chosen spelling and records the other
                    as an alias, so future adds resolve to the canonical
                    venue.
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>

      <p className="text-xs text-muted-foreground">
        {report.unlinkedPosters} poster
        {report.unlinkedPosters === 1 ? "" : "s"} not yet linked to a
        canonical design. The same report runs headless via{" "}
        <code className="rounded bg-secondary px-1">npm run db:audit</code>.
      </p>
    </div>
  );
}
