"use server";

import { revalidatePath } from "next/cache";
import { and, eq, gte, sql } from "drizzle-orm";

import { currentUserId } from "@/auth";
import { getDb, type Db } from "@/lib/db";
import * as t from "@/lib/db/schema";

/**
 * Trading Post actions — lightweight collector matching, in-app only.
 * No payments, no escrow, no shipping; interest never shares contact
 * details (owners see the interested collector's NAME + profile link,
 * nothing else, and arrange the rest wherever they choose).
 */

async function requireUserDb() {
  const userId = await currentUserId();
  const db = getDb();
  if (!userId || !db) return null;
  return { userId, db: db as Db };
}

/** True when either collector has blocked the other. Guarded: without
 * 0020 there are no blocks to consult. */
async function blockedEitherWay(
  db: Db,
  a: string,
  b: string,
): Promise<boolean> {
  try {
    const rows = await db
      .select({ blockerId: t.userBlocks.blockerId })
      .from(t.userBlocks)
      .where(
        sql`(${t.userBlocks.blockerId} = ${a} AND ${t.userBlocks.blockedId} = ${b})
         OR (${t.userBlocks.blockerId} = ${b} AND ${t.userBlocks.blockedId} = ${a})`,
      );
    return rows.length > 0;
  } catch {
    return false; // user_block not migrated yet (0020)
  }
}

/**
 * Raise a hand on another collector's print (toggles off if already
 * raised). Spam controls: unique per poster+user (DB constraint), a cap
 * of 20 new interests per day, and blocks apply both ways.
 */
export async function toggleInterestAction(formData: FormData) {
  const posterId = String(formData.get("posterId") ?? "").trim();
  const ctx = await requireUserDb();
  if (!ctx || !posterId) return;
  const { userId, db } = ctx;

  const [poster] = await db
    .select({ ownerId: t.posters.userId })
    .from(t.posters)
    .where(eq(t.posters.id, posterId));
  // No self-interest: owners already have the print.
  if (!poster || poster.ownerId === userId) return;

  const [existing] = await db
    .select({ id: t.posterInterests.id })
    .from(t.posterInterests)
    .where(
      and(
        eq(t.posterInterests.posterId, posterId),
        eq(t.posterInterests.userId, userId),
      ),
    );

  if (existing) {
    await db
      .delete(t.posterInterests)
      .where(eq(t.posterInterests.id, existing.id));
  } else {
    if (await blockedEitherWay(db, userId, poster.ownerId)) return;
    // Daily cap — a hand-raise system, not a broadcast channel.
    const dayAgo = new Date(Date.now() - 86_400_000);
    const [recent] = await db
      .select({ n: sql<number>`count(*)` })
      .from(t.posterInterests)
      .where(
        and(
          eq(t.posterInterests.userId, userId),
          gte(t.posterInterests.createdAt, dayAgo),
        ),
      );
    if (Number(recent?.n ?? 0) >= 20) return;
    const note = String(formData.get("note") ?? "")
      .slice(0, 300)
      .trim();
    await db
      .insert(t.posterInterests)
      .values({ posterId, userId, note: note || undefined })
      .onConflictDoNothing();
  }

  revalidatePath("/trading");
  revalidatePath(`/posters/${posterId}`);
}

/** Block a collector (hides their listings + interest both ways). */
export async function blockUserAction(formData: FormData) {
  const blockedId = String(formData.get("userId") ?? "").trim();
  const ctx = await requireUserDb();
  if (!ctx || !blockedId || blockedId === ctx.userId) return;
  try {
    await ctx.db
      .insert(t.userBlocks)
      .values({ blockerId: ctx.userId, blockedId })
      .onConflictDoNothing();
    // Blocking also clears their standing interest in your prints.
    const mine = await ctx.db
      .select({ id: t.posters.id })
      .from(t.posters)
      .where(eq(t.posters.userId, ctx.userId));
    if (mine.length > 0) {
      await ctx.db
        .delete(t.posterInterests)
        .where(
          and(
            eq(t.posterInterests.userId, blockedId),
            sql`${t.posterInterests.posterId} IN (${sql.join(
              mine.map((p) => sql`${p.id}`),
              sql`, `,
            )})`,
          ),
        );
    }
  } catch {
    // user_block not migrated yet (0020)
  }
  revalidatePath("/trading");
}

export async function unblockUserAction(formData: FormData) {
  const blockedId = String(formData.get("userId") ?? "").trim();
  const ctx = await requireUserDb();
  if (!ctx || !blockedId) return;
  try {
    await ctx.db
      .delete(t.userBlocks)
      .where(
        and(
          eq(t.userBlocks.blockerId, ctx.userId),
          eq(t.userBlocks.blockedId, blockedId),
        ),
      );
  } catch {
    // user_block not migrated yet (0020)
  }
  revalidatePath("/trading");
}
