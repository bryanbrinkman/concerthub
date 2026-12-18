/**
 * Date boundaries for "on this day" / anniversaries.
 *
 * The server runs in UTC, but the audience's day flips at local
 * midnight — pure getUTC* math shows anniversaries a day early every
 * US evening. Server-rendered pages can't know each visitor's zone, so
 * day boundaries use one deterministic site timezone (SITE_TIMEZONE,
 * default America/New_York) — the honest approximation until per-user
 * timezone preferences exist.
 */

const SITE_TIMEZONE = process.env.SITE_TIMEZONE || "America/New_York";

/** Today's date parts in the site timezone. */
export function siteToday(now: Date = new Date()): {
  year: number;
  /** "MM-DD" — the anniversary key. */
  monthDay: string;
  /** "YYYY-MM-DD" */
  iso: string;
} {
  // en-CA formats as YYYY-MM-DD.
  const iso = new Intl.DateTimeFormat("en-CA", {
    timeZone: SITE_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return {
    year: Number(iso.slice(0, 4)),
    monthDay: iso.slice(5, 10),
    iso,
  };
}
