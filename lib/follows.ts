/**
 * Follow graph helpers (drizzle/0023). Entities: artist (performer id),
 * poster_artist (designer slug), venue (venue id), user (collector id).
 * Everything is guarded — pre-migration, nobody follows anything and
 * every surface renders without the feature.
 */

import { and, eq } from "drizzle-orm";

import type { Db } from "@/lib/db";
import * as t from "@/lib/db/schema";

export type FollowEntity = "artist" | "poster_artist" | "venue" | "user";

export const FOLLOW_ENTITIES = new Set<FollowEntity>([
  "artist",
  "poster_artist",
  "venue",
  "user",
]);

export async function isFollowing(
  db: Db,
  followerId: string,
  entity: FollowEntity,
  entityId: string,
): Promise<boolean> {
  try {
    const [row] = await db
      .select({ entityId: t.follows.entityId })
      .from(t.follows)
      .where(
        and(
          eq(t.follows.followerId, followerId),
          eq(t.follows.entity, entity),
          eq(t.follows.entityId, entityId),
        ),
      );
    return Boolean(row);
  } catch {
    return false; // follow not migrated yet (0023)
  }
}

export interface FollowSets {
  artists: Set<string>;
  posterArtists: Set<string>;
  venues: Set<string>;
  users: Set<string>;
  total: number;
}

export async function followsOf(db: Db, userId: string): Promise<FollowSets> {
  const sets: FollowSets = {
    artists: new Set(),
    posterArtists: new Set(),
    venues: new Set(),
    users: new Set(),
    total: 0,
  };
  try {
    const rows = await db
      .select({ entity: t.follows.entity, entityId: t.follows.entityId })
      .from(t.follows)
      .where(eq(t.follows.followerId, userId));
    for (const row of rows) {
      if (row.entity === "artist") sets.artists.add(row.entityId);
      else if (row.entity === "poster_artist") sets.posterArtists.add(row.entityId);
      else if (row.entity === "venue") sets.venues.add(row.entityId);
      else if (row.entity === "user") sets.users.add(row.entityId);
    }
    sets.total = rows.length;
  } catch {
    // follow not migrated yet (0023)
  }
  return sets;
}
