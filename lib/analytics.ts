/**
 * Privacy-conscious product analytics.
 *
 * Principles (enforced by the schema, not just policy):
 *  - Server-side only: no client fingerprinting, no cookies beyond the
 *    session that already exists, no third-party scripts.
 *  - Events record WHAT happened and WHO crossed a milestone — never
 *    where from. There are no IP / user-agent / referrer / payload
 *    columns to fill in.
 *  - Milestones ('account_created', 'first_*') store only the first
 *    occurrence per user (partial unique index, drizzle/0026).
 *  - Rows cascade away when the account is deleted.
 *  - Everything is best-effort: analytics must never break a feature,
 *    so every write is guarded and failures are swallowed.
 *
 * The point is ACTIVATION and RETENTION — how many collectors reach
 * each milestone and how many come back — not raw registration counts.
 */

import { desc, eq, gte, sql } from "drizzle-orm";

import type { Db } from "@/lib/db";
import * as t from "@/lib/db/schema";

/** Milestones: recorded once per user (first occurrence wins). */
export const MILESTONE_EVENTS = [
  "account_created",
  "first_concert",
  "first_poster",
  "first_wantlist",
  "first_contribution",
] as const;

/** Repeatable events: every occurrence is a row. */
export const REPEATABLE_EVENTS = [
  "setlistfm_import",
  "poster_upload",
  "profile_shared",
  "rewind_shared",
  "return_7d",
  "return_30d",
] as const;

export type ProductEvent =
  | (typeof MILESTONE_EVENTS)[number]
  | (typeof REPEATABLE_EVENTS)[number];

const ALL_EVENTS = new Set<string>([...MILESTONE_EVENTS, ...REPEATABLE_EVENTS]);

/** Record one event. Safe to call from any server action/route — never
 * throws, no-ops when the table isn't migrated (0026) or the name is
 * off the allowlist. */
export async function track(
  db: Db,
  userId: string,
  event: ProductEvent,
): Promise<void> {
  if (!ALL_EVENTS.has(event)) return;
  try {
    // Bare ON CONFLICT DO NOTHING: the partial unique index dedupes
    // milestone events; repeatable events never conflict.
    await db
      .insert(t.productEvents)
      .values({ userId, event })
      .onConflictDoNothing();
  } catch {
    /* product_event not migrated yet (0026) — analytics never breaks features */
  }
}

/**
 * Return-visit detection, throttled to one write per hour: when a
 * signed-in collector shows up ≥7 or ≥30 days after their last visit,
 * record the return, then move the marker.
 */
export async function touchLastSeen(db: Db, userId: string): Promise<void> {
  try {
    const [pref] = await db
      .select({ lastSeenAt: t.userPrefs.lastSeenAt })
      .from(t.userPrefs)
      .where(eq(t.userPrefs.userId, userId));
    const now = Date.now();
    const last = pref?.lastSeenAt?.getTime();
    if (last !== undefined && now - last < 60 * 60 * 1000) return; // throttle
    if (last !== undefined) {
      const days = (now - last) / 86_400_000;
      if (days >= 30) await track(db, userId, "return_30d");
      else if (days >= 7) await track(db, userId, "return_7d");
    }
    await db
      .insert(t.userPrefs)
      .values({ userId, lastSeenAt: new Date() })
      .onConflictDoUpdate({
        target: t.userPrefs.userId,
        set: { lastSeenAt: new Date() },
      });
  } catch {
    /* last_seen_at not migrated yet (0026) */
  }
}

export interface FunnelRow {
  event: string;
  users: number;
  last30d: number;
}

export interface AnalyticsReadout {
  funnel: FunnelRow[];
  returns7d: number;
  returns30d: number;
  recent: Array<{ event: string; createdAt: Date | null }>;
}

/** Activation funnel + retention for the admin dashboard. */
export async function analyticsReadout(
  db: Db,
): Promise<AnalyticsReadout | null> {
  try {
    const since = new Date(Date.now() - 30 * 86_400_000);
    const [counts, recentCounts, recent] = await Promise.all([
      db
        .select({
          event: t.productEvents.event,
          users: sql<number>`count(distinct ${t.productEvents.userId})`,
        })
        .from(t.productEvents)
        .groupBy(t.productEvents.event),
      db
        .select({
          event: t.productEvents.event,
          users: sql<number>`count(distinct ${t.productEvents.userId})`,
        })
        .from(t.productEvents)
        .where(gte(t.productEvents.createdAt, since))
        .groupBy(t.productEvents.event),
      db
        .select({
          event: t.productEvents.event,
          createdAt: t.productEvents.createdAt,
        })
        .from(t.productEvents)
        .orderBy(desc(t.productEvents.createdAt))
        .limit(20),
    ]);
    const all = new Map(counts.map((row) => [row.event, Number(row.users)]));
    const month = new Map(
      recentCounts.map((row) => [row.event, Number(row.users)]),
    );
    const funnelOrder = [
      "account_created",
      "first_concert",
      "first_poster",
      "first_wantlist",
      "first_contribution",
      "setlistfm_import",
      "poster_upload",
      "profile_shared",
      "rewind_shared",
    ];
    return {
      funnel: funnelOrder.map((event) => ({
        event,
        users: all.get(event) ?? 0,
        last30d: month.get(event) ?? 0,
      })),
      returns7d: month.get("return_7d") ?? 0,
      returns30d: month.get("return_30d") ?? 0,
      recent,
    };
  } catch {
    return null; // product_event not migrated yet (0026)
  }
}
