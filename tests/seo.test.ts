import { strict as assert } from "node:assert";
import { test } from "node:test";

import {
  breadcrumbJsonLd,
  canonical,
  collectionPageJsonLd,
  locationLine,
  metaDatePhrase,
  posterJsonLd,
  routeMetadata,
} from "../lib/seo";

test("canonical builds absolute URLs", () => {
  assert.equal(canonical("/posters/x"), "https://concertcollect.com/posters/x");
  assert.equal(canonical("posters/x"), "https://concertcollect.com/posters/x");
});

test("locationLine skips blanks and a country equal to the region", () => {
  assert.equal(locationLine("Omaha", "NE", "USA"), "Omaha, NE, USA");
  assert.equal(locationLine("Omaha", undefined, undefined), "Omaha");
  // Only country-vs-region dedupes (e.g. "Berlin, Berlin" is the real
  // city-state spelling; the country is the duplicate to drop).
  assert.equal(locationLine("Berlin", "Berlin", "Berlin"), "Berlin, Berlin");
  assert.equal(locationLine("London", undefined, "UK"), "London, UK");
});

test("metaDatePhrase renders single days and ranges", () => {
  assert.equal(metaDatePhrase("2014-06-06"), "Jun 6, 2014");
  assert.ok(metaDatePhrase("2014-06-06", "2014-06-08").includes("–"));
});

test("routeMetadata sets canonical, OG, and optional noindex", () => {
  const meta = routeMetadata({
    title: "T",
    description: "D",
    path: "/x",
    noindex: true,
  });
  assert.equal(meta.alternates?.canonical, "https://concertcollect.com/x");
  assert.deepEqual(meta.robots, { index: false, follow: false });
  const indexable = routeMetadata({ title: "T", description: "D", path: "/x" });
  assert.equal(indexable.robots, undefined);
});

test("JSON-LD builders only publish real fields", () => {
  const poster = posterJsonLd({ title: "P", path: "/posters/1" });
  assert.equal(poster["@type"], "VisualArtwork");
  assert.ok(!("creator" in poster)); // absent designer never fabricated
  const unknownDesigner = posterJsonLd({
    title: "P",
    path: "/posters/1",
    designer: "Unknown",
  });
  assert.ok(!("creator" in unknownDesigner)); // "Unknown" isn't a Person
  const credited = posterJsonLd({
    title: "P",
    path: "/posters/1",
    designer: "EMEK",
  });
  assert.deepEqual(credited.creator, { "@type": "Person", name: "EMEK" });

  const crumbs = breadcrumbJsonLd([{ name: "Posters", path: "/posters" }]);
  assert.equal(crumbs["@type"], "BreadcrumbList");

  const page = collectionPageJsonLd({
    name: "N",
    description: "D",
    path: "/posters",
  });
  assert.equal(page["@type"], "CollectionPage");
  assert.ok(!("numberOfItems" in page)); // unknown totals stay out
});
