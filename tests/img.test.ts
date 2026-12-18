import { strict as assert } from "node:assert";
import { test } from "node:test";

import { thumbUrl } from "../lib/img";

const CLOUDINARY =
  "https://res.cloudinary.com/demo/image/upload/v123/posters/abc.jpg";

test("thumbUrl inserts a sizing transformation for Cloudinary URLs", () => {
  assert.equal(
    thumbUrl(CLOUDINARY, 560),
    "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_limit,w_560/v123/posters/abc.jpg",
  );
});

test("thumbUrl leaves non-Cloudinary and already-transformed URLs alone", () => {
  const external = "https://example.com/poster.jpg";
  assert.equal(thumbUrl(external, 560), external);
  const transformed =
    "https://res.cloudinary.com/demo/image/upload/w_600,c_fill/v123/x.jpg";
  assert.equal(thumbUrl(transformed, 560), transformed);
  assert.equal(thumbUrl(undefined, 560), undefined);
  assert.equal(thumbUrl(null, 560), undefined);
});
