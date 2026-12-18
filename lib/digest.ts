/**
 * Optional email digests (off by default; user_pref.digest = daily |
 * weekly). A digest is only sent when there is REAL content — on-this-
 * day shows, newly available wants, followed activity — never an empty
 * engagement nag. Email itself is feature-flagged on RESEND_API_KEY
 * (lib/email no-ops without it); in-app activity never depends on this.
 */

import { createHmac, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";

import type { Db } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { filterFollowed, getCommunityActivity } from "@/lib/activity";
import { followsOf } from "@/lib/follows";
import { findTradeMatches } from "@/lib/trading";
import { siteToday } from "@/lib/dates";

const BASE = "https://concertcollect.com";

/** Stable unsubscribe token: HMAC(userId) with AUTH_SECRET. */
export function unsubscribeToken(userId: string): string {
  return createHmac("sha256", process.env.AUTH_SECRET ?? "cc")
    .update(`digest:${userId}`)
    .digest("hex")
    .slice(0, 32);
}

export function verifyUnsubscribeToken(userId: string, token: string): boolean {
  const expected = Buffer.from(unsubscribeToken(userId));
  const actual = Buffer.from(token);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

export interface DigestResult {
  subject: string;
  html: string;
  itemCount: number;
}

/** Build one user's digest. Returns null when there's nothing worth
 * sending — no content means no email, period. */
export async function buildDigest(
  db: Db,
  userId: string,
  sinceDays: number,
): Promise<DigestResult | null> {
  const parts: string[] = [];
  let items = 0;

  // On this day.
  const { monthDay, year } = siteToday();
  const thisYear = String(year);
  const attended = await db
    .select({ id: t.shows.id, date: t.shows.date, name: t.shows.name, artistName: t.artists.name })
    .from(t.userShows)
    .innerJoin(t.shows, eq(t.userShows.showId, t.shows.id))
    .innerJoin(t.artists, eq(t.shows.artistId, t.artists.id))
    .where(eq(t.userShows.userId, userId));
  const onThisDay = attended.filter(
    (show) =>
      show.date.slice(5, 10) === monthDay && show.date.slice(0, 4) !== thisYear,
  );
  if (onThisDay.length > 0) {
    parts.push(
      `<h3>You were there — on this day</h3><ul>${onThisDay
        .slice(0, 4)
        .map(
          (show) =>
            `<li><a href="${BASE}/shows/${show.id}">${escapeHtml(show.name ?? show.artistName)}</a> — ${Number(thisYear) - Number(show.date.slice(0, 4))} years ago today</li>`,
        )
        .join("")}</ul>`,
    );
    items += onThisDay.length;
  }

  // Wants now available.
  const matches = await findTradeMatches(db, userId);
  if (matches.youWant.length > 0) {
    parts.push(
      `<h3>Wants of yours, available on the Trading Post</h3><ul>${matches.youWant
        .slice(0, 5)
        .map(
          (match) =>
            `<li><a href="${BASE}/posters/${match.posterId}">${escapeHtml(match.title)}</a> — ${match.state === "sell" ? "open to offers" : "for trade"}</li>`,
        )
        .join("")}</ul>`,
    );
    items += matches.youWant.length;
  }

  // Followed activity in the window.
  const follows = await followsOf(db, userId);
  if (follows.total > 0) {
    const since = Date.now() - sinceDays * 86_400_000;
    const events = filterFollowed(
      await getCommunityActivity(db, 40),
      follows,
      userId,
    ).filter((event) => Date.parse(event.at) >= since);
    if (events.length > 0) {
      parts.push(
        `<h3>From who you follow</h3><ul>${events
          .slice(0, 6)
          .map(
            (event) =>
              `<li><a href="${BASE}${event.href}">${escapeHtml(event.title)}</a></li>`,
          )
          .join("")}</ul>`,
      );
      items += events.length;
    }
  }

  if (items === 0) return null;

  const unsubscribe = `${BASE}/api/digest/unsubscribe?u=${encodeURIComponent(userId)}&t=${unsubscribeToken(userId)}`;
  return {
    subject: `Concert Collect — ${items} thing${items === 1 ? "" : "s"} waiting for you`,
    html: `${parts.join("")}<p style="margin-top:24px;font-size:12px;color:#888">You asked for this digest on Concert Collect. <a href="${unsubscribe}">Unsubscribe with one click</a> or change the cadence on <a href="${BASE}/activity">your activity page</a>.</p>`,
    itemCount: items,
  };
}
