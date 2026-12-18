import { strict as assert } from "node:assert";
import { test } from "node:test";

import {
  coverage,
  fold,
  parseQuery,
  similarity,
  termScore,
} from "../lib/search";

test("parseQuery splits terms, years, months, and exact dates", () => {
  const parsed = parseQuery("Cursive 2012 Bowery Ballroom");
  assert.deepEqual(parsed.terms, ["cursive", "bowery", "ballroom"]);
  assert.deepEqual(parsed.years, [2012]);
  assert.deepEqual(parsed.months, []);
  assert.deepEqual(parsed.dates, []);
});

test("parseQuery reads month names and ISO dates", () => {
  const monthly = parseQuery("march 2012 fillmore");
  assert.deepEqual(monthly.months, [3]);
  assert.deepEqual(monthly.years, [2012]);
  assert.deepEqual(monthly.terms, ["fillmore"]);

  const exact = parseQuery("2012-03-10 cursive");
  assert.deepEqual(exact.dates, ["2012-03-10"]);
  assert.deepEqual(exact.terms, ["cursive"]);
});

test("parseQuery treats band-name numbers as years only in range", () => {
  // "311" and "65daysofstatic" stay terms; 1999 is a year.
  const parsed = parseQuery("311 1999");
  assert.deepEqual(parsed.terms, ["311"]);
  assert.deepEqual(parsed.years, [1999]);
});

test("fold strips accents and punctuation", () => {
  assert.equal(fold("Mötley Crüe!"), "motley crue");
  assert.equal(fold("Beyoncé & JAY-Z"), "beyonce and jay z");
});

test("similarity is 1 for equal strings and low for unrelated ones", () => {
  assert.equal(similarity("ballroom", "ballroom"), 1);
  assert.ok(similarity("ballroom", "balroom") > 0.5); // typo stays close
  assert.ok(similarity("ballroom", "stadium") < 0.3);
});

test("termScore: substring match beats fuzzy, short terms never fuzz", () => {
  assert.equal(termScore("bowery", "the bowery ballroom new york"), 1);
  // Typo tolerance on a long-enough term.
  assert.ok(termScore("balroom", "bowery ballroom") > 0.4);
  // 3-letter terms are substring-only (no trigram noise).
  assert.equal(termScore("xyz", "bowery ballroom"), 0);
});

test("coverage rewards records matching the whole combined query", () => {
  const full = coverage(
    ["cursive", "bowery", "ballroom"],
    fold("Cursive Bowery Ballroom New York"),
  );
  const partial = coverage(
    ["cursive", "bowery", "ballroom"],
    fold("Cursive Slowdown Omaha"),
  );
  assert.equal(full, 1);
  assert.ok(partial < full);
  assert.ok(partial > 0); // the performer still matched
});
