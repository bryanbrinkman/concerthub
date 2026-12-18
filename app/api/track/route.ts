import { NextResponse } from "next/server";
import { gte, sql, and, eq } from "drizzle-orm";

import { currentUserId } from "@/auth";
import { track, type ProductEvent } from "@/lib/analytics";
import { getDb } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { badContentType, isJsonRequest } from "@/lib/request-guard";

/**
 * POST /api/track — the ONLY client-initiated analytics path, for the
 * two events that happen purely in the browser (copying a share link).
 * Strictly allowlisted, signed-in only, capped per user per day, and
 * carries no payload beyond the event name. Everything else is tracked
 * server-side where the action actually happens.
 */

const CLIENT_EVENTS = new Set<ProductEvent>(["profile_shared", "rewind_shared"]);
const DAILY_CAP = 50;

export async function POST(request: Request) {
  if (!isJsonRequest(request)) return badContentType();
  const userId = await currentUserId();
  const db = getDb();
  if (!userId || !db) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  let event = "";
  try {
    const body = (await request.json()) as { event?: string };
    event = String(body.event ?? "");
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  if (!CLIENT_EVENTS.has(event as ProductEvent)) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  // Simple abuse cap: a person sharing is a handful of clicks, not fifty.
  try {
    const since = new Date(Date.now() - 86_400_000);
    const [row] = await db
      .select({ n: sql<number>`count(*)` })
      .from(t.productEvents)
      .where(
        and(
          eq(t.productEvents.userId, userId),
          gte(t.productEvents.createdAt, since),
        ),
      );
    if (Number(row?.n ?? 0) >= DAILY_CAP) {
      return NextResponse.json({ ok: true }); // silently drop
    }
  } catch {
    /* table not migrated — track() below no-ops too */
  }

  await track(db, userId, event as ProductEvent);
  return NextResponse.json({ ok: true });
}
