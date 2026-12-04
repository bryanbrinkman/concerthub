/**
 * Bulk poster import from a CSV — for your own data, artist-submitted
 * posterographies, and collector spreadsheets you have permission to use.
 * Every row can carry a source credit (source_name + source_url), which
 * renders as a visible "Catalog data via …" link on the poster page.
 *
 * Requires migrations through drizzle/0016 to be applied.
 *
 * Usage:
 *   DATABASE_URL=postgres://… npm run db:import-posters -- posters.csv you@example.com
 *   (DATABASE_URL is also read from .env.local; the email picks the account
 *    the records are filed under — sign in once so the user row exists.)
 *
 * CSV columns (header row required; order doesn't matter; blanks are fine):
 *   title*        poster title (required)
 *   designer      poster artist credit (default "Unknown")
 *   year          4-digit year (required unless date is given)
 *   artist        performer/band — with date (+ venue) links/creates a show
 *   date          show date, YYYY-MM-DD
 *   venue, city, region, country   venue for show linking
 *   poster_type   show | tour | festival (default show)
 *   edition       edition/variant name (e.g. "Foil", "Artist Proof")
 *   run_size      edition size (number)
 *   technique     e.g. "6-color screen print"
 *   width_in, height_in            print size in inches
 *   signed        yes/true if autographed
 *   image_url     direct image URL you have the right to display
 *   state         own | want | trade | sell (default want = archive record)
 *   notes         public notes
 *   source_name   credit label, e.g. "Expresso Beans" / "GigPosters archive"
 *   source_url    link to the source record
 *   eb_id         Expresso Beans item id (also renders a credit link)
 *
 * Dedupe: a row whose (title, year, designer) matches an existing poster
 * owned by the same account is skipped. Shows dedupe by venue + date.
 */

import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { and, eq } from "drizzle-orm";

import * as schema from "../lib/db/schema";
import type { Db } from "../lib/db";
import { gradientFor } from "../lib/gradient";
import {
  upsertArtist,
  upsertPosterArtist,
  upsertPosterDesign,
  upsertVenue,
} from "../lib/upserts";
import type { Edition } from "../lib/types";

const t = schema;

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

/** Minimal CSV parser: quoted fields, embedded commas/quotes/newlines. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((f) => f !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f !== "")) rows.push(row);
  return rows;
}

const truthy = (v?: string) => /^(y|yes|true|1)$/i.test((v ?? "").trim());
const num = (v?: string) => {
  const n = Number((v ?? "").trim());
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

/** Find-or-create the show for a (artist, date, venue) row. */
async function linkShow(
  db: Db,
  r: Record<string, string>,
): Promise<string | undefined> {
  const artist = r.artist?.trim();
  const date = r.date?.trim();
  const venue = r.venue?.trim();
  if (!artist || !date || !venue || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return undefined;
  }
  const artistId = await upsertArtist(db, artist);
  const venueId = await upsertVenue(
    db,
    venue,
    r.city?.trim() ?? "",
    r.region?.trim() || undefined,
    r.country?.trim() || undefined,
  );
  const existing = await db
    .select({ id: t.shows.id })
    .from(t.shows)
    .where(and(eq(t.shows.venueId, venueId), eq(t.shows.date, date)));
  if (existing[0]) return existing[0].id;
  const inserted = await db
    .insert(t.shows)
    .values({
      artistId,
      venueId,
      date,
      gradient: gradientFor(artist + date),
    })
    .returning({ id: t.shows.id });
  const showId = inserted[0].id;
  await db
    .insert(t.showPerformers)
    .values({ showId, artistId, billingRole: "headliner", billingOrder: 1 })
    .onConflictDoNothing();
  return showId;
}

async function main() {
  loadEnvLocal();
  const [csvPath, email] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  if (!csvPath || !email) {
    console.error(
      "Usage: npm run db:import-posters -- posters.csv you@example.com",
    );
    process.exit(1);
  }
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL is not set (env or .env.local).");
    process.exit(1);
  }

  const db = drizzle(neon(process.env.DATABASE_URL as string), {
    schema,
  }) as unknown as Db;

  const [user] = await db
    .select({ id: t.users.id })
    .from(t.users)
    .where(eq(t.users.email, email.toLowerCase()));
  if (!user) {
    console.error(`No account with email ${email} — sign in once first.`);
    process.exit(1);
  }

  const rows = parseCsv(readFileSync(csvPath, "utf8"));
  if (rows.length < 2) {
    console.error("CSV needs a header row plus at least one data row.");
    process.exit(1);
  }
  const headers = rows[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));

  let imported = 0;
  let skipped = 0;
  let failed = 0;
  for (const raw of rows.slice(1)) {
    const r: Record<string, string> = {};
    headers.forEach((h, i) => (r[h] = raw[i] ?? ""));
    const title = r.title?.trim();
    const designer = r.designer?.trim() || "Unknown";
    const year =
      num(r.year) ?? (r.date ? Number(r.date.trim().slice(0, 4)) : undefined);
    if (!title || !year) {
      console.warn(`  skipped (needs title + year/date): ${raw.join(",").slice(0, 60)}`);
      skipped++;
      continue;
    }
    try {
      const dupe = await db
        .select({ id: t.posters.id })
        .from(t.posters)
        .where(
          and(
            eq(t.posters.userId, user.id),
            eq(t.posters.title, title),
            eq(t.posters.year, year),
            eq(t.posters.designer, designer),
          ),
        );
      if (dupe[0]) {
        skipped++;
        continue;
      }

      const showId = await linkShow(db, r);
      const posterType = /^(tour|festival)$/i.test(r.poster_type?.trim() ?? "")
        ? r.poster_type.trim().toLowerCase()
        : "show";
      const state = /^(own|want|trade|sell)$/i.test(r.state?.trim() ?? "")
        ? r.state.trim().toLowerCase()
        : "want";
      const imageUrl = r.image_url?.trim() || undefined;

      const edition: Edition | undefined =
        r.edition || r.run_size || r.technique || r.width_in || r.signed
          ? {
              id: randomUUID(),
              name: r.edition?.trim() || "Regular",
              runSize: num(r.run_size),
              technique: r.technique?.trim() || undefined,
              widthIn: num(r.width_in),
              heightIn: num(r.height_in),
              signed: truthy(r.signed) || undefined,
            }
          : undefined;

      let designId: string | undefined;
      try {
        designId = await upsertPosterDesign(db, {
          showId,
          posterType,
          title,
          designer,
          year,
          imageUrl,
        });
      } catch {
        /* poster_design not migrated — copy still imports */
      }
      try {
        await upsertPosterArtist(db, designer);
      } catch {
        /* poster_artist not migrated — non-fatal */
      }

      await db.insert(t.posters).values({
        userId: user.id,
        showId,
        title,
        designer,
        year,
        posterType,
        designId,
        owned: state !== "want",
        state,
        imageUrl,
        gradient: gradientFor(imageUrl ?? title + designer),
        editions: edition ? [edition] : [],
        notes: r.notes?.trim() || undefined,
        expressoBeansId: num(r.eb_id),
        sourceName: r.source_name?.trim() || undefined,
        sourceUrl: r.source_url?.trim() || undefined,
      });
      imported++;
      if (imported % 25 === 0) console.log(`  …${imported} imported`);
    } catch (error) {
      failed++;
      console.warn(`  failed "${title}":`, error);
    }
  }
  console.log(
    `\nDone: ${imported} imported, ${skipped} skipped (dupes/invalid), ${failed} failed.`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
