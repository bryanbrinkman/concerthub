/**
 * Record-merge machinery for the communal catalog (admin-only callers).
 *
 * Every merge re-points child rows FIRST and deletes the duplicate
 * parent LAST, so a failure mid-way leaves both records intact (just
 * partially re-pointed — re-running the merge completes it). The Neon
 * HTTP driver has no transactions, so this ordering is the safety
 * model; nothing here ever deletes user artifacts (posters, attendance,
 * memories, photos, ephemera, collections survive every merge).
 *
 * Scalar fields are FILL-ONLY onto the kept record (same rule as
 * communal show edits): the duplicate can only supply what the kept
 * record is missing, never overwrite it.
 */

import { and, eq } from "drizzle-orm";

import type { Db } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { normalizeVenueName } from "@/lib/normalize";
import { recordMergeRedirect } from "@/lib/redirects";

/** Best-effort update for tables/columns that may lag migrations. */
async function tryRun(step: () => Promise<unknown>): Promise<void> {
  try {
    await step();
  } catch (error) {
    console.warn("[merge] optional step failed:", error);
  }
}

/**
 * Merge duplicate shows: keep `keepId`, fold `dropId` into it.
 * Attendance is unioned, bills merge additively, artifacts re-point.
 */
export async function mergeShows(
  db: Db,
  keepId: string,
  dropId: string,
): Promise<void> {
  if (keepId === dropId) return;
  const [keep] = await db
    .select({
      id: t.shows.id,
      name: t.shows.name,
      tourId: t.shows.tourId,
      endDate: t.shows.endDate,
      showTime: t.shows.showTime,
      setlistFmId: t.shows.setlistFmId,
    })
    .from(t.shows)
    .where(eq(t.shows.id, keepId));
  const [drop] = await db
    .select({
      id: t.shows.id,
      name: t.shows.name,
      tourId: t.shows.tourId,
      endDate: t.shows.endDate,
      showTime: t.shows.showTime,
      setlistFmId: t.shows.setlistFmId,
      setlistFmUrl: t.shows.setlistFmUrl,
    })
    .from(t.shows)
    .where(eq(t.shows.id, dropId));
  if (!keep || !drop) return;

  // Attendance union: copy the duplicate's attendee rows (PK user+show
  // dedupes), then remove them so the parent delete can't cascade data.
  const attendance = await db
    .select()
    .from(t.userShows)
    .where(eq(t.userShows.showId, dropId));
  for (const row of attendance) {
    await db
      .insert(t.userShows)
      .values({ ...row, showId: keepId })
      .onConflictDoNothing();
  }
  await db.delete(t.userShows).where(eq(t.userShows.showId, dropId));

  // Bill merge: additive, keep existing billing on conflicts.
  const bill = await db
    .select()
    .from(t.showPerformers)
    .where(eq(t.showPerformers.showId, dropId));
  for (const row of bill) {
    await db
      .insert(t.showPerformers)
      .values({ ...row, showId: keepId })
      .onConflictDoNothing();
  }
  await db.delete(t.showPerformers).where(eq(t.showPerformers.showId, dropId));

  // User artifacts + catalog children re-point wholesale.
  await db
    .update(t.posters)
    .set({ showId: keepId })
    .where(eq(t.posters.showId, dropId));
  await db
    .update(t.memories)
    .set({ showId: keepId })
    .where(eq(t.memories.showId, dropId));
  await db
    .update(t.showPhotos)
    .set({ showId: keepId })
    .where(eq(t.showPhotos.showId, dropId));
  await db
    .update(t.ephemeraItems)
    .set({ showId: keepId })
    .where(eq(t.ephemeraItems.showId, dropId));
  await db
    .update(t.mediaLinks)
    .set({ showId: keepId })
    .where(eq(t.mediaLinks.showId, dropId));
  await tryRun(() =>
    db
      .update(t.posterDesigns)
      .set({ showId: keepId })
      .where(eq(t.posterDesigns.showId, dropId)),
  );
  await tryRun(() =>
    db
      .update(t.dataCandidates)
      .set({ showId: keepId })
      .where(eq(t.dataCandidates.showId, dropId)),
  );
  await tryRun(() =>
    db
      .update(t.shows)
      .set({ festivalId: keepId })
      .where(eq(t.shows.festivalId, dropId)),
  );

  // Fill-only scalars. setlist.fm id is unique, so free it from the
  // duplicate BEFORE claiming it on the kept record.
  if (!keep.setlistFmId && drop.setlistFmId) {
    await db
      .update(t.shows)
      .set({ setlistFmId: null, setlistFmUrl: null })
      .where(eq(t.shows.id, dropId));
    await db
      .update(t.shows)
      .set({ setlistFmId: drop.setlistFmId, setlistFmUrl: drop.setlistFmUrl })
      .where(eq(t.shows.id, keepId));
  }
  const fill: Record<string, unknown> = {};
  if (!keep.name && drop.name) fill.name = drop.name;
  if (!keep.tourId && drop.tourId) fill.tourId = drop.tourId;
  if (!keep.endDate && drop.endDate) fill.endDate = drop.endDate;
  if (!keep.showTime && drop.showTime) fill.showTime = drop.showTime;
  if (Object.keys(fill).length > 0) {
    await db.update(t.shows).set(fill).where(eq(t.shows.id, keepId));
  }

  await tryRun(() =>
    db.insert(t.recordRevisions).values({
      entity: "show",
      entityId: keepId,
      editorId: null,
      change: { merged_from: dropId },
    }),
  );
  await recordMergeRedirect(db, "show", keepId, dropId);
  await db.delete(t.shows).where(eq(t.shows.id, dropId));
}

/**
 * Merge duplicate venues: keep `keepId`, fold `dropId` into it, and
 * record the duplicate's name as a normalized alias so future adds
 * resolve to the canonical row.
 */
export async function mergeVenues(
  db: Db,
  keepId: string,
  dropId: string,
): Promise<void> {
  if (keepId === dropId) return;
  const [keep] = await db
    .select()
    .from(t.venues)
    .where(eq(t.venues.id, keepId));
  const [drop] = await db
    .select()
    .from(t.venues)
    .where(eq(t.venues.id, dropId));
  if (!keep || !drop) return;

  await db
    .update(t.shows)
    .set({ venueId: keepId })
    .where(eq(t.shows.venueId, dropId));
  await tryRun(() =>
    db
      .update(t.venueAliases)
      .set({ venueId: keepId })
      .where(eq(t.venueAliases.venueId, dropId)),
  );
  await tryRun(() =>
    db
      .insert(t.venueAliases)
      .values({
        venueId: keepId,
        alias: normalizeVenueName(drop.name),
        city: drop.city,
      })
      .onConflictDoNothing(),
  );

  const fill: Record<string, unknown> = {};
  if (!keep.region && drop.region) fill.region = drop.region;
  if (!keep.country && drop.country) fill.country = drop.country;
  if (!keep.capacity && drop.capacity) fill.capacity = drop.capacity;
  if (!keep.city && drop.city) fill.city = drop.city;
  if (Object.keys(fill).length > 0) {
    await db.update(t.venues).set(fill).where(eq(t.venues.id, keepId));
  }

  await recordMergeRedirect(db, "venue", keepId, dropId);
  await db.delete(t.venues).where(eq(t.venues.id, dropId));
}

/**
 * Merge duplicate performers: keep `keepId`, fold `dropId` into it.
 * Also the cleanup path for junk performer rows that accumulated real
 * references (merge the junk row into the correct artist); junk with no
 * references is deleted directly by the admin action instead.
 */
export async function mergeArtists(
  db: Db,
  keepId: string,
  dropId: string,
): Promise<void> {
  if (keepId === dropId) return;
  const [keep] = await db
    .select({ id: t.artists.id })
    .from(t.artists)
    .where(eq(t.artists.id, keepId));
  if (!keep) return;
  const [drop] = await db
    .select({ name: t.artists.name })
    .from(t.artists)
    .where(eq(t.artists.id, dropId));

  // Keep the dropped spelling as an alias (0025) so search and future
  // imports still resolve it to the canonical performer.
  await tryRun(() =>
    db
      .update(t.artistAliases)
      .set({ artistId: keepId })
      .where(eq(t.artistAliases.artistId, dropId)),
  );
  if (drop?.name) {
    await tryRun(() =>
      db
        .insert(t.artistAliases)
        .values({ artistId: keepId, alias: drop.name })
        .onConflictDoNothing(),
    );
  }

  await db
    .update(t.shows)
    .set({ artistId: keepId })
    .where(eq(t.shows.artistId, dropId));
  await db
    .update(t.tours)
    .set({ artistId: keepId })
    .where(eq(t.tours.artistId, dropId));

  // Bill rows: PK (show, artist) — re-point row by row, keeping the
  // kept artist's existing billing when both were on the same bill.
  const bill = await db
    .select()
    .from(t.showPerformers)
    .where(eq(t.showPerformers.artistId, dropId));
  for (const row of bill) {
    await db
      .insert(t.showPerformers)
      .values({ ...row, artistId: keepId })
      .onConflictDoNothing();
    await db
      .delete(t.showPerformers)
      .where(
        and(
          eq(t.showPerformers.showId, row.showId),
          eq(t.showPerformers.artistId, dropId),
        ),
      );
  }

  await recordMergeRedirect(db, "artist", keepId, dropId);
  await db.delete(t.artists).where(eq(t.artists.id, dropId));
}
