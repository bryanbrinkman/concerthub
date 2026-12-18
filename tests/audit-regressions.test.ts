import { strict as assert } from "node:assert";
import { test } from "node:test";

import { siteToday } from "../lib/dates";
import {
  isGenericPosterTitle,
  posterDisplayTitle,
} from "../lib/normalize";

/* Bug 5 — generic display titles give way to verified context, real
 * user-entered titles never do. */
test("isGenericPosterTitle flags placeholders, keeps real titles", () => {
  for (const generic of ["Untitled", "poster", "Print", "N/A", "", "  ", "Gig Poster"]) {
    assert.equal(isGenericPosterTitle(generic), true, generic);
  }
  for (const real of ["Night Owls", "Doof Warrior Foil", "The 1975 at MSG"]) {
    assert.equal(isGenericPosterTitle(real), false, real);
  }
});

test("posterDisplayTitle builds from verified context, falls back honestly", () => {
  assert.equal(
    posterDisplayTitle({
      artistName: "Cursive",
      venueName: "Bowery Ballroom",
      city: "New York",
      year: 2012,
      fallbackTitle: "Untitled",
    }),
    "Cursive — Bowery Ballroom, New York 2012",
  );
  assert.equal(
    posterDisplayTitle({ tourName: "Summer Tour", artistName: "Phish", year: 1999, fallbackTitle: "x" }),
    "Phish — Summer Tour 1999",
  );
  // No verified subject at all → the stored title stands, never invented.
  assert.equal(posterDisplayTitle({ fallbackTitle: "Untitled" }), "Untitled");
});

/* Bug 9 — anniversary boundaries follow the site timezone, not UTC.
 * 2026-07-04 02:00 UTC is still July 3rd in America/New_York. */
test("siteToday uses the site timezone for day boundaries", () => {
  const lateEveningUtc = new Date("2026-07-04T02:00:00Z");
  const today = siteToday(lateEveningUtc);
  assert.equal(today.monthDay, "07-03");
  assert.equal(today.year, 2026);
  assert.equal(today.iso, "2026-07-03");

  const midday = siteToday(new Date("2026-07-04T17:00:00Z"));
  assert.equal(midday.monthDay, "07-04");
});
