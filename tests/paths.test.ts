import { strict as assert } from "node:assert";
import { test } from "node:test";

import {
  artistPath,
  artistSlug,
  givenSlug,
  posterPath,
  posterSlug,
  showPath,
  showSlug,
  slugify,
  venuePath,
  venueSlug,
} from "../lib/paths";

test("slugify folds accents, ampersands, and punctuation", () => {
  assert.equal(slugify("Beyoncé & JAY-Z!"), "beyonce-and-jay-z");
  assert.equal(slugify("  The 1975  "), "the-1975");
  assert.equal(slugify(""), "");
});

test("slugify caps length without trailing hyphens", () => {
  const long = slugify("a".repeat(70) + " " + "b".repeat(70));
  assert.ok(long.length <= 80);
  assert.ok(!long.endsWith("-"));
});

test("posterSlug prefers performer + venue + year", () => {
  assert.equal(
    posterSlug({
      title: "Night Owls",
      artistName: "Cursive",
      venueName: "Bowery Ballroom",
      year: 2012,
    }),
    "cursive-bowery-ballroom-2012",
  );
  // Falls back to the title when no performer is linked.
  assert.equal(
    posterSlug({ title: "Night Owls", year: 2012 }),
    "night-owls-2012",
  );
  // No data at all → empty slug → bare-id URL.
  assert.equal(posterSlug({}), "");
});

test("showSlug includes the ISO date", () => {
  assert.equal(
    showSlug({
      artistName: "Cursive",
      venueName: "Bowery Ballroom",
      date: "2012-03-10",
    }),
    "cursive-bowery-ballroom-2012-03-10",
  );
  // A named event (festival) wins over the headliner.
  assert.equal(
    showSlug({ name: "Primavera Sound", artistName: "X", date: "2019-05-30" }),
    "primavera-sound-2019-05-30",
  );
});

test("paths join id and slug, omitting an empty slug", () => {
  assert.equal(
    posterPath("abc", { artistName: "Cursive", year: 2012 }),
    "/posters/abc/cursive-2012",
  );
  assert.equal(posterPath("abc"), "/posters/abc");
  assert.equal(artistPath("a1", "The Faint"), "/artists/a1/the-faint");
  assert.equal(artistPath("a1", null), "/artists/a1");
  assert.equal(
    venuePath("v1", { name: "Slowdown", city: "Omaha" }),
    "/venues/v1/slowdown-omaha",
  );
  assert.equal(
    showPath("s1", { artistName: "Cursive", date: "2012-03-10" }),
    "/shows/s1/cursive-2012-03-10",
  );
});

test("givenSlug normalizes the request's catch-all segment", () => {
  assert.equal(givenSlug(undefined), "");
  assert.equal(givenSlug([]), "");
  assert.equal(givenSlug(["Cursive-2012"]), "cursive-2012");
  // Canonical slugs never contain "/", so a multi-segment path can
  // never equal one — it redirects.
  assert.equal(givenSlug(["a", "b"]), "a/b");
  assert.equal(artistSlug("Cursive"), "cursive");
  assert.equal(venueSlug({ name: "Théâtre Corona", city: "Montréal" }), "theatre-corona-montreal");
});
