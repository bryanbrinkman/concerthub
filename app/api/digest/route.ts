import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";

import { getDb, type Db } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { buildDigest } from "@/lib/digest";
import { sendEmail } from "@/lib/email";

/**
 * GET /api/digest?period=daily|weekly — the digest cron. Secured with
 * CRON_SECRET (Vercel Cron sends it as a Bearer token automatically).
 * Dedup by design: digests are rebuilt from live data at send time and
 * users exist once per run, so nothing can double-send within a run;
 * empty digests are skipped entirely. Without RESEND_API_KEY this
 * no-ops (lib/email is feature-flagged).
 */
export const maxDuration = 300;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = request.headers.get("authorization");
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const db = getDb() as Db | null;
  if (!db) return NextResponse.json({ sent: 0, reason: "no database" });

  const { searchParams } = new URL(request.url);
  const period = searchParams.get("period") === "weekly" ? "weekly" : "daily";
  const sinceDays = period === "weekly" ? 7 : 1;

  let subscribers: Array<{ userId: string; email: string | null }> = [];
  try {
    subscribers = await db
      .select({ userId: t.userPrefs.userId, email: t.users.email })
      .from(t.userPrefs)
      .innerJoin(t.users, eq(t.userPrefs.userId, t.users.id))
      .where(eq(t.userPrefs.digest, period))
      .limit(500);
  } catch {
    return NextResponse.json({ sent: 0, reason: "digest pref not migrated" });
  }

  let sent = 0;
  let skipped = 0;
  for (const subscriber of subscribers) {
    if (!subscriber.email) continue;
    try {
      const digest = await buildDigest(db, subscriber.userId, sinceDays);
      if (!digest) {
        skipped++;
        continue; // nothing real to say — no email
      }
      await sendEmail({
        to: subscriber.email,
        subject: digest.subject,
        html: digest.html,
      });
      sent++;
    } catch (error) {
      console.warn(`[digest] failed for ${subscriber.userId}:`, error);
    }
  }

  return NextResponse.json({ period, subscribers: subscribers.length, sent, skipped });
}
