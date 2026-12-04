/**
 * Bulk-seed the communal show catalog from setlist.fm — the legitimate
 * "massive database" backbone. Pulls an artist's full gig history through
 * the official API (keyed, rate-limited, each show stores its setlist.fm
 * id + URL, which is the attribution setlist.fm's terms ask for) and
 * upserts shows/venues/artists/lineups with the same dedupe logic as the
 * attendance importer. Creates COMMUNAL records only — nothing is added
 * to anyone's personal collection.
 *
 * Usage:
 *   SETLISTFM_API_KEY=… DATABASE_URL=postgres://… \
 *     npm run db:seed-shows -- "Phish" "LCD Soundsystem" [--pages 10]
 *   (both vars are also read from .env.local if present)
 *
 *   --pages N   max pages per artist (20 shows/page; default 5 ≈ 100 shows)
 *   --dry       fetch + report only, write nothing
 *
 * Idempotent: re-runs no-op on already-imported setlist ids.
 */

import { readFileSync } from "node:fs";
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";

import * as schema from "../lib/db/schema";
import type { Db } from "../lib/db";
import { upsertImportedShow } from "../lib/show-import";
import { searchArtistSetlists } from "../lib/setlistfm";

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

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  loadEnvLocal();

  const args = process.argv.slice(2);
  const dry = args.includes("--dry");
  const pagesIdx = args.indexOf("--pages");
  const maxPages =
    pagesIdx >= 0 ? Math.max(1, Number(args[pagesIdx + 1]) || 5) : 5;
  const artists = args.filter(
    (a, i) => !a.startsWith("--") && (pagesIdx < 0 || i !== pagesIdx + 1),
  );

  if (artists.length === 0) {
    console.error(
      'Usage: npm run db:seed-shows -- "Artist Name" ["Another"] [--pages 10] [--dry]',
    );
    process.exit(1);
  }
  if (!process.env.SETLISTFM_API_KEY) {
    console.error("SETLISTFM_API_KEY is not set (env or .env.local).");
    process.exit(1);
  }
  if (!dry && !process.env.DATABASE_URL) {
    console.error("DATABASE_URL is not set (env or .env.local).");
    process.exit(1);
  }

  const db = dry
    ? null
    : (drizzle(neon(process.env.DATABASE_URL as string), {
        schema,
      }) as unknown as Db);

  let grandTotal = 0;
  for (const artist of artists) {
    console.log(`\n=== ${artist} ===`);
    let imported = 0;
    let failed = 0;
    for (let page = 1; page <= maxPages; page++) {
      const result = await searchArtistSetlists(artist, page);
      if (!result.ok) {
        console.warn(`  page ${page}: ${result.error}`);
        break;
      }
      for (const item of result.shows) {
        if (dry) {
          console.log(
            `  [dry] ${item.date} · ${item.artistName} @ ${item.venueName}, ${item.city}`,
          );
          imported++;
          continue;
        }
        try {
          await upsertImportedShow(db as Db, item);
          imported++;
        } catch (error) {
          failed++;
          console.warn(`  failed ${item.setlistFmId} (${item.date}):`, error);
        }
      }
      const seen = page * result.itemsPerPage;
      process.stdout.write(
        `  page ${page}/${Math.min(maxPages, Math.ceil(result.total / result.itemsPerPage))} — ${imported} upserted\r`,
      );
      if (seen >= result.total) break;
      // setlist.fm free tier allows ~2 req/s — stay well under it.
      await sleep(700);
    }
    console.log(
      `\n  done: ${imported} shows upserted${failed ? `, ${failed} failed` : ""}`,
    );
    grandTotal += imported;
  }
  console.log(`\nTotal: ${grandTotal} shows across ${artists.length} artist(s).`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
