/**
 * Activity: community + followed events, derived live from real rows
 * (no event table, so nothing to dedupe and nothing can leak — every
 * query touches only public-safe fields). Each source is guarded, so a
 * lagging migration drops that source instead of the feed.
 */

import { and, desc, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";

import type { Db } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { posterArtistSlug } from "@/lib/utils";
import type { FollowSets } from "@/lib/follows";

export interface ActivityEvent {
  kind:
    | "poster_added"
    | "variant_added"
    | "design_credited"
    | "collection_created"
    | "show_completed";
  at: string; // ISO
  title: string;
  href: string;
  subtitle?: string;
  imageUrl?: string;
  /** Matching metadata for followed-filtering. */
  meta: {
    ownerId?: string;
    artistId?: string;
    designerSlug?: string;
    venueId?: string;
  };
}

const iso = (d: Date | string | null | undefined): string =>
  d instanceof Date ? d.toISOString() : (d ?? new Date(0).toISOString());

export async function getCommunityActivity(
  db: Db,
  limit = 40,
): Promise<ActivityEvent[]> {
  const events: ActivityEvent[] = [];

  // Newly archived posters (+ newly documented variants).
  try {
    const rows = await db
      .select({
        id: t.posters.id,
        title: t.posters.title,
        designer: t.posters.designer,
        imageUrl: t.posters.imageUrl,
        createdAt: t.posters.createdAt,
        variantOf: t.posters.variantOf,
        ownerId: t.posters.userId,
        ownerName: t.users.name,
        artistId: t.shows.artistId,
        venueId: t.shows.venueId,
      })
      .from(t.posters)
      .innerJoin(t.users, eq(t.posters.userId, t.users.id))
      .leftJoin(t.shows, eq(t.posters.showId, t.shows.id))
      .where(isNotNull(t.posters.createdAt))
      .orderBy(sql`${t.posters.createdAt} DESC`)
      .limit(limit);
    for (const row of rows) {
      events.push({
        kind: row.variantOf ? "variant_added" : "poster_added",
        at: iso(row.createdAt),
        title: row.variantOf
          ? `New variant documented: ${row.title}`
          : `${row.ownerName ?? "A collector"} archived ${row.title}`,
        subtitle:
          row.designer !== "Unknown" ? `Art by ${row.designer}` : undefined,
        href: `/posters/${row.id}`,
        imageUrl: row.imageUrl ?? undefined,
        meta: {
          ownerId: row.ownerId,
          artistId: row.artistId ?? undefined,
          venueId: row.venueId ?? undefined,
          designerSlug:
            row.designer !== "Unknown"
              ? posterArtistSlug(row.designer)
              : undefined,
        },
      });
    }
  } catch {
    /* created_at not migrated (0018) */
  }

  // Recently credited poster artists (new canonical designs with credit).
  try {
    const rows = await db
      .select({
        id: t.posterDesigns.id,
        title: t.posterDesigns.title,
        designer: t.posterDesigns.designer,
        imageUrl: t.posterDesigns.imageUrl,
        createdAt: t.posterDesigns.createdAt,
      })
      .from(t.posterDesigns)
      .where(ne(t.posterDesigns.designer, "Unknown"))
      .orderBy(desc(t.posterDesigns.createdAt))
      .limit(Math.ceil(limit / 2));
    for (const row of rows) {
      events.push({
        kind: "design_credited",
        at: iso(row.createdAt),
        title: `${row.designer} credited on ${row.title}`,
        href: `/designs/${row.id}`,
        imageUrl: row.imageUrl ?? undefined,
        meta: { designerSlug: posterArtistSlug(row.designer) },
      });
    }
  } catch {
    /* poster_design not migrated (0015) */
  }

  // New public collections. The print count is derived LIVE from the
  // collection_poster join — the stored item_count column drifts (it
  // was seeded/denormalized and is not maintained by add/remove), which
  // let the feed advertise prints that /c/<id> then couldn't show.
  try {
    const realCount = sql<number>`(select count(*) from "collection_poster" cp where cp."collection_id" = ${t.collections.id})`;
    const rows = await db
      .select({
        id: t.collections.id,
        name: t.collections.name,
        itemCount: realCount.as("real_count"),
        createdAt: t.collections.createdAt,
        ownerId: t.collections.userId,
        ownerName: t.users.name,
      })
      .from(t.collections)
      .innerJoin(t.users, eq(t.collections.userId, t.users.id))
      .where(and(isNotNull(t.collections.createdAt), sql`${realCount} >= 1`))
      .orderBy(sql`${t.collections.createdAt} DESC`)
      .limit(Math.ceil(limit / 3));
    for (const row of rows) {
      events.push({
        kind: "collection_created",
        at: iso(row.createdAt),
        title: `${row.ownerName ?? "A collector"} published “${row.name}”`,
        subtitle: `${row.itemCount} print${row.itemCount === 1 ? "" : "s"}`,
        href: `/c/${row.id}`,
        meta: { ownerId: row.ownerId },
      });
    }
  } catch {
    /* created_at not migrated (0023) */
  }

  // Significant verified contributions: communal show records completed.
  try {
    const rows = await db
      .select({
        entityId: t.recordRevisions.entityId,
        editorId: t.recordRevisions.editorId,
        createdAt: t.recordRevisions.createdAt,
        editorName: t.users.name,
      })
      .from(t.recordRevisions)
      .leftJoin(t.users, eq(t.recordRevisions.editorId, t.users.id))
      .where(eq(t.recordRevisions.entity, "show"))
      .orderBy(desc(t.recordRevisions.createdAt))
      .limit(Math.ceil(limit / 3));
    const showIds = [...new Set(rows.map((row) => row.entityId))];
    const shows = showIds.length
      ? await db
          .select({
            id: t.shows.id,
            name: t.shows.name,
            artistName: t.artists.name,
            artistId: t.shows.artistId,
            venueId: t.shows.venueId,
          })
          .from(t.shows)
          .innerJoin(t.artists, eq(t.shows.artistId, t.artists.id))
          .where(inArray(t.shows.id, showIds))
      : [];
    const showById = new Map(shows.map((show) => [show.id, show]));
    for (const row of rows) {
      const show = showById.get(row.entityId);
      if (!show) continue;
      events.push({
        kind: "show_completed",
        at: iso(row.createdAt),
        title: `${row.editorName ?? "A collector"} filled in details on ${show.name ?? show.artistName}`,
        href: `/shows/${show.id}`,
        meta: {
          ownerId: row.editorId ?? undefined,
          artistId: show.artistId,
          venueId: show.venueId,
        },
      });
    }
  } catch {
    /* record_revision not migrated (0018) */
  }

  return events.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}

/** Events touching entities the viewer follows. */
export function filterFollowed(
  events: ActivityEvent[],
  follows: FollowSets,
  viewerId: string,
): ActivityEvent[] {
  if (follows.total === 0) return [];
  return events.filter((event) => {
    if (event.meta.ownerId === viewerId) return false; // own activity
    return (
      (event.meta.ownerId && follows.users.has(event.meta.ownerId)) ||
      (event.meta.artistId && follows.artists.has(event.meta.artistId)) ||
      (event.meta.venueId && follows.venues.has(event.meta.venueId)) ||
      (event.meta.designerSlug &&
        follows.posterArtists.has(event.meta.designerSlug))
    );
  });
}
