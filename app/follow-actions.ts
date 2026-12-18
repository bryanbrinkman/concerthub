"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";

import { currentUserId } from "@/auth";
import { getDb } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { FOLLOW_ENTITIES, type FollowEntity } from "@/lib/follows";

/** Toggle following a performer / poster artist / venue / collector. */
export async function toggleFollowAction(formData: FormData) {
  const entity = String(formData.get("entity") ?? "") as FollowEntity;
  const entityId = String(formData.get("entityId") ?? "").slice(0, 200);
  const userId = await currentUserId();
  const db = getDb();
  if (!userId || !db || !entityId || !FOLLOW_ENTITIES.has(entity)) return;
  if (entity === "user" && entityId === userId) return;

  try {
    const [existing] = await db
      .select({ entityId: t.follows.entityId })
      .from(t.follows)
      .where(
        and(
          eq(t.follows.followerId, userId),
          eq(t.follows.entity, entity),
          eq(t.follows.entityId, entityId),
        ),
      );
    if (existing) {
      await db
        .delete(t.follows)
        .where(
          and(
            eq(t.follows.followerId, userId),
            eq(t.follows.entity, entity),
            eq(t.follows.entityId, entityId),
          ),
        );
    } else {
      // Keep follow lists sane (and un-spammable): hard cap per account.
      const rows = await db
        .select({ entityId: t.follows.entityId })
        .from(t.follows)
        .where(eq(t.follows.followerId, userId));
      if (rows.length >= 500) return;
      await db
        .insert(t.follows)
        .values({ followerId: userId, entity, entityId })
        .onConflictDoNothing();
    }
  } catch {
    // follow not migrated yet (0023)
  }
  revalidatePath("/", "layout");
}
