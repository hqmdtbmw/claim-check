import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { sourceThumbnail } from "../claimcheck.js";

// The thumbnail helper just reads the picture address out of a
// Wikipedia page object. Most articles have one, some do not,
// and a broken page object must never take the check down with
// it, so a missing picture is null and the card renders as
// before.

describe("sourceThumbnail", () => {
  it("returns the thumbnail address when the page has one", () => {
    assert.equal(
      sourceThumbnail({
        thumbnail: {
          source: "https://example.org/apollo.jpg",
          width: 200,
          height: 202,
        },
      }),
      "https://example.org/apollo.jpg"
    );
  });

  it("returns null when the page has no thumbnail", () => {
    assert.equal(sourceThumbnail({ title: "Apollo 11" }), null);
    assert.equal(sourceThumbnail({ thumbnail: {} }), null);
    assert.equal(sourceThumbnail({ thumbnail: { source: "" } }), null);
  });

  it("returns null and never throws on null or garbage input", () => {
    assert.equal(sourceThumbnail(null), null);
    assert.equal(sourceThumbnail(undefined), null);
    assert.equal(sourceThumbnail("Apollo 11"), null);
    assert.equal(sourceThumbnail(42), null);
    assert.equal(sourceThumbnail({ thumbnail: "not an object" }), null);
    assert.equal(sourceThumbnail({ thumbnail: { source: 42 } }), null);
  });
});
