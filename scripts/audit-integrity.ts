/**
 * Data-integrity audit — DRY RUN ONLY. Reads the database, prints the
 * duplicate/junk report from lib/integrity.ts, writes NOTHING. Merging
 * happens in the admin UI (/admin/integrity) after human review.
 *
 * Usage:
 *   DATABASE_URL=postgres://… npm run db:audit
 *   (DATABASE_URL is also read from .env.local if present.)
 */

import { readFileSync } from "node:fs";
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";

import * as schema from "../lib/db/schema";
import type { Db } from "../lib/db";
import { findIntegrityIssues } from "../lib/integrity";

function loadEnvLocal() {
  try {
    for (const line of readFileSync(".env.local", "utf8").split("\n")) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
    }
  } catch {
    /* no .env.local — rely on the environment */
  }
}

const KIND_LABEL = {
  likely_duplicate: "LIKELY DUPLICATE (same performer, same night, same venue)",
  venue_variants: "venue-spelling variants on the same date",
  same_venue_date: "same venue + date (could be early/late shows or a shared bill)",
} as const;

async function main() {
  loadEnvLocal();
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL is not set (env or .env.local).");
    process.exit(1);
  }
  const db = drizzle(neon(process.env.DATABASE_URL as string), {
    schema,
  }) as unknown as Db;

  const report = await findIntegrityIssues(db);

  console.log("\n=== Duplicate show candidates (review, never auto-merge) ===");
  for (const group of report.dupShows) {
    console.log(`\n  [${KIND_LABEL[group.kind]}]`);
    for (const s of group.shows) {
      console.log(
        `    ${s.id.slice(0, 8)} ${s.date} ${s.label} @ ${s.venueName}` +
          `${s.hasSetlistFm ? " [sfm]" : ""} (${s.eventType}, ${s.artifacts} posters)`,
      );
    }
  }
  if (report.dupShows.length === 0) console.log("  none found");

  console.log("\n=== Suspect performer records ===");
  for (const a of report.suspectArtists) {
    console.log(
      `  [${a.reason}${a.hard ? " · hard" : ""}] "${a.name}" — ${a.references} reference${a.references === 1 ? "" : "s"} (${a.id.slice(0, 8)})`,
    );
  }
  if (report.suspectArtists.length === 0) console.log("  none found");

  console.log("\n=== Duplicate venue candidates (same name + city) ===");
  for (const group of report.dupVenues) {
    console.log(
      `  ${group.venues
        .map((v) => `"${v.name}" (${v.city || "no city"}, ${v.showCount} shows, ${v.id.slice(0, 8)})`)
        .join("  vs  ")}`,
    );
  }
  if (report.dupVenues.length === 0) console.log("  none found");

  console.log(
    `\nPosters without a canonical design link: ${report.unlinkedPosters}`,
  );
  console.log(
    `Summary: ${report.dupShows.length} duplicate-show group(s), ${report.suspectArtists.length} suspect performer(s), ${report.dupVenues.length} duplicate-venue group(s).`,
  );
  console.log("Dry run only — review and merge in /admin/integrity.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
