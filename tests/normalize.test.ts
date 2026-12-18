import { strict as assert } from "node:assert";
import { test } from "node:test";

import {
  classifyPerformerName,
  normalizeArtistName,
  normalizeCity,
  normalizeVenueName,
} from "../lib/normalize";

test("venue normalization folds spelling variants to one key", () => {
  assert.equal(
    normalizeVenueName("The Fillmore Theatre"),
    normalizeVenueName("Fillmore Theater"),
  );
  assert.equal(
    normalizeVenueName("Red Rocks Amphitheatre"),
    normalizeVenueName("Red Rocks Amphitheater"),
  );
});

test("artist/city normalization", () => {
  assert.equal(normalizeArtistName("The Faint"), normalizeArtistName("Faint"));
  assert.equal(normalizeCity("St Paul"), normalizeCity("Saint Paul"));
});

test("classifyPerformerName drops schedule junk as hard", () => {
  for (const junk of ["Saturday", "June 7", "Main Stage", "Doors", "TBA"]) {
    const verdict = classifyPerformerName(junk);
    assert.equal(verdict.ok, false, junk);
    assert.equal(verdict.hard, true, junk);
  }
});

test("classifyPerformerName keeps legitimate oddities", () => {
  for (const name of ["311", "The 1975", "65daysofstatic", "Elton John & Billy Joel"]) {
    assert.equal(classifyPerformerName(name).ok, true, name);
  }
});

test("classifyPerformerName flags (soft) pasted schedule lines", () => {
  const verdict = classifyPerformerName("A + B + C + D");
  assert.equal(verdict.ok, false);
  assert.equal(verdict.hard, false); // review, never auto-delete
});
