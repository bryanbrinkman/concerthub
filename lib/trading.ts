/**
 * Trading Post matching: connects collectors who WANT a design with
 * collectors who have a copy of it marked for trade / open to offers.
 * Matching runs on the canonical design id (0015), honors blocks in
 * both directions, and only ever exposes collector names + profile
 * links — never contact details.
 */

import { and, eq, inArray, ne, sql } from "drizzle-orm";

import type { Db } from "@/lib/db";
import * as t from "@/lib/db/schema";

export interface TradeMatch {
  designId: string;
  posterId: string;
  title: string;
  imageUrl?: string;
  /** The other collector (name + profile id only). */
  counterpartId: string;
  counterpartName: string;
  /** trade = available for trade · sell = open to offers */
  state: string;
}

export interface TradeMatches {
  /** Designs YOU want that someone has made available. */
  youWant: TradeMatch[];
  /** Your available copies that someone else wants. */
  theyWant: TradeMatch[];
}

/** Ids blocked in either direction — guarded (0020). */
export async function blockedIds(db: Db, userId: string): Promise<Set<string>> {
  try {
    const rows = await db
      .select({
        blockerId: t.userBlocks.blockerId,
        blockedId: t.userBlocks.blockedId,
      })
      .from(t.userBlocks)
      .where(
        sql`${t.userBlocks.blockerId} = ${userId} OR ${t.userBlocks.blockedId} = ${userId}`,
      );
    const ids = new Set<string>();
    for (const row of rows) {
      ids.add(row.blockerId === userId ? row.blockedId : row.blockerId);
    }
    return ids;
  } catch {
    return new Set(); // user_block not migrated yet (0020)
  }
}

const AVAILABLE = ["trade", "sell"];

export async function findTradeMatches(
  db: Db,
  userId: string,
): Promise<TradeMatches> {
  const empty: TradeMatches = { youWant: [], theyWant: [] };
  try {
    const blocked = await blockedIds(db, userId);
    const notBlocked = (id: string) => !blocked.has(id);

    // My wants + my available copies, keyed by design.
    const mine = await db
      .select({
        designId: t.posters.designId,
        state: t.posters.state,
        owned: t.posters.owned,
      })
      .from(t.posters)
      .where(eq(t.posters.userId, userId));
    const wantDesigns = [
      ...new Set(
        mine
          .filter((p) => (p.state ?? (p.owned ? "own" : "want")) === "want")
          .map((p) => p.designId)
          .filter((x): x is string => Boolean(x)),
      ),
    ];
    const availableDesigns = [
      ...new Set(
        mine
          .filter((p) => AVAILABLE.includes(p.state ?? ""))
          .map((p) => p.designId)
          .filter((x): x is string => Boolean(x)),
      ),
    ];

    const youWant: TradeMatch[] = wantDesigns.length
      ? (
          await db
            .select({
              designId: t.posters.designId,
              posterId: t.posters.id,
              title: t.posters.title,
              imageUrl: t.posters.imageUrl,
              state: t.posters.state,
              counterpartId: t.posters.userId,
              counterpartName: t.users.name,
            })
            .from(t.posters)
            .innerJoin(t.users, eq(t.posters.userId, t.users.id))
            .where(
              and(
                inArray(t.posters.designId, wantDesigns),
                inArray(t.posters.state, AVAILABLE),
                ne(t.posters.userId, userId),
              ),
            )
            .limit(30)
        )
          .filter((row) => notBlocked(row.counterpartId))
          .map((row) => ({
            designId: row.designId as string,
            posterId: row.posterId,
            title: row.title,
            imageUrl: row.imageUrl ?? undefined,
            state: row.state ?? "trade",
            counterpartId: row.counterpartId,
            counterpartName: row.counterpartName ?? "A collector",
          }))
      : [];

    const theyWant: TradeMatch[] = availableDesigns.length
      ? (
          await db
            .select({
              designId: t.posters.designId,
              posterId: t.posters.id,
              title: t.posters.title,
              imageUrl: t.posters.imageUrl,
              state: t.posters.state,
              counterpartId: t.posters.userId,
              counterpartName: t.users.name,
            })
            .from(t.posters)
            .innerJoin(t.users, eq(t.posters.userId, t.users.id))
            .where(
              and(
                inArray(t.posters.designId, availableDesigns),
                eq(t.posters.state, "want"),
                ne(t.posters.userId, userId),
              ),
            )
            .limit(30)
        )
          .filter((row) => notBlocked(row.counterpartId))
          .map((row) => ({
            designId: row.designId as string,
            posterId: row.posterId,
            title: row.title,
            imageUrl: row.imageUrl ?? undefined,
            state: "want",
            counterpartId: row.counterpartId,
            counterpartName: row.counterpartName ?? "A collector",
          }))
      : [];

    return { youWant, theyWant };
  } catch (error) {
    console.warn("[trading] match query failed:", error);
    return empty;
  }
}
