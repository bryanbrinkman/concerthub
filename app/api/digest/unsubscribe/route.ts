import { eq } from "drizzle-orm";

import { getDb, type Db } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { verifyUnsubscribeToken } from "@/lib/digest";

/**
 * One-click digest unsubscribe from the email footer — tokenized
 * (HMAC per user), no login required, sets digest to off and nothing
 * else. Idempotent.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const userId = searchParams.get("u") ?? "";
  const token = searchParams.get("t") ?? "";
  const db = getDb() as Db | null;

  const ok =
    Boolean(db && userId && token) && verifyUnsubscribeToken(userId, token);
  if (ok && db) {
    try {
      await db
        .update(t.userPrefs)
        .set({ digest: "off", updatedAt: new Date() })
        .where(eq(t.userPrefs.userId, userId));
    } catch {
      /* pref table lagging — nothing to unsubscribe */
    }
  }

  return new Response(
    `<!doctype html><meta charset="utf-8"><title>Concert Collect</title><body style="font-family:system-ui;background:#121010;color:#f0ebe4;display:grid;place-items:center;min-height:100vh"><div style="text-align:center"><h1 style="font-size:20px">${ok ? "You're unsubscribed" : "That link didn't check out"}</h1><p style="color:#a69d91">${ok ? "No more digest emails. In-app activity keeps working as always." : "The unsubscribe link looks invalid or expired — you can change email settings on your activity page."}</p><a href="/activity" style="color:#f5a524">Back to Concert Collect</a></div>`,
    { headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}
