import { currentUserId } from "@/auth";
import { getDb, type Db } from "@/lib/db";
import { isFollowing, type FollowEntity } from "@/lib/follows";

/** Does the signed-in viewer follow this entity? (false when signed out
 * or pre-migration — the button then renders in its default state.) */
export async function viewerFollows(
  entity: FollowEntity,
  entityId: string,
): Promise<boolean> {
  const userId = await currentUserId();
  const db = getDb();
  if (!userId || !db) return false;
  return isFollowing(db as Db, userId, entity, entityId);
}
