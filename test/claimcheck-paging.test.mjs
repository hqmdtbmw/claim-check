import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  hasMoreSearchResults,
  mergeSources,
  nextSearchOffset,
  SEARCH_PAGE_SIZE,
} from "../claimcheck.js";

// The paging helpers behind the "Show more sources" button.
// The offset maths, the "is there another page" check, and the
// merge that keeps the list free of duplicates all live in
// claimcheck.js, so they can be tested here without a browser
// or a network call. The button wiring itself is covered by
// the stub-page test in app-more-sources.test.mjs.

describe("nextSearchOffset", () => {
  it("starts the second page five along, then ten", () => {
    assert.equal(SEARCH_PAGE_SIZE, 5);
    assert.equal(nextSearchOffset(0), 5);
    assert.equal(nextSearchOffset(5), 10);
    assert.equal(nextSearchOffset(10), 15);
  });

  it("respects a different page size when one is given", () => {
    assert.equal(nextSearchOffset(0, 10), 10);
    assert.equal(nextSearchOffset(10, 10), 20);
  });

  it("falls back to the start when the offset or size is broken", () => {
    assert.equal(nextSearchOffset(undefined), 5);
    assert.equal(nextSearchOffset(-3), 5);
    assert.equal(nextSearchOffset("nope"), 5);
    assert.equal(nextSearchOffset(5, 0), 10);
    assert.equal(nextSearchOffset(5, -2), 10);
  });
});

describe("hasMoreSearchResults", () => {
  it("says yes while a full page still leaves matches unseen", () => {
    assert.equal(hasMoreSearchResults(0, 5, 12), true);
    assert.equal(hasMoreSearchResults(5, 5, 12), true);
  });

  it("says no once the next page would reach or pass the total", () => {
    assert.equal(hasMoreSearchResults(5, 5, 10), false);
    assert.equal(hasMoreSearchResults(10, 5, 12), false);
    assert.equal(hasMoreSearchResults(0, 5, 5), false);
    assert.equal(hasMoreSearchResults(0, 5, 3), false);
  });

  it("says no when the total is unknown, instead of fetching blind", () => {
    assert.equal(hasMoreSearchResults(0, 5, null), false);
    assert.equal(hasMoreSearchResults(0, 5, undefined), false);
    assert.equal(hasMoreSearchResults(0, 5, "lots"), false);
  });

  it("says no for a broken offset or page size", () => {
    assert.equal(hasMoreSearchResults(undefined, 5, 12), false);
    assert.equal(hasMoreSearchResults(0, 0, 12), false);
    assert.equal(hasMoreSearchResults(0, -5, 12), false);
  });
});

describe("mergeSources", () => {
  const firstPage = [
    { title: "Moon landing conspiracy theories", stance: "questions" },
    { title: "Apollo 11", stance: "supports" },
  ];
  const secondPage = [
    { title: "Bill Kaysing", stance: "related" },
    { title: "Moon theory", stance: "related" },
  ];

  it("adds the new articles after the old ones, in order", () => {
    const merged = mergeSources(firstPage, secondPage);
    assert.deepEqual(
      merged.map((item) => item.title),
      [
        "Moon landing conspiracy theories",
        "Apollo 11",
        "Bill Kaysing",
        "Moon theory",
      ]
    );
  });

  it("does not add an article that is already on the page", () => {
    const merged = mergeSources(firstPage, [
      { title: "Apollo 11", stance: "supports" },
      { title: "apollo 11 ", stance: "supports" },
      { title: "Bill Kaysing", stance: "related" },
    ]);
    assert.deepEqual(
      merged.map((item) => item.title),
      ["Moon landing conspiracy theories", "Apollo 11", "Bill Kaysing"]
    );
  });

  it("leaves the old list alone when the new page is empty", () => {
    assert.deepEqual(mergeSources(firstPage, []), firstPage);
    assert.deepEqual(mergeSources(firstPage, null), firstPage);
    assert.deepEqual(mergeSources(firstPage, undefined), firstPage);
  });

  it("starts from nothing when there is no old list", () => {
    assert.deepEqual(mergeSources(null, secondPage), secondPage);
    assert.deepEqual(mergeSources(undefined, secondPage), secondPage);
  });

  it("skips entries with no usable title", () => {
    const merged = mergeSources(firstPage, [
      { stance: "related" },
      { title: "", stance: "related" },
      { title: "   ", stance: "related" },
      { title: "Bill Kaysing", stance: "related" },
    ]);
    assert.deepEqual(
      merged.map((item) => item.title),
      ["Moon landing conspiracy theories", "Apollo 11", "Bill Kaysing"]
    );
  });

  it("does not change the lists it was given", () => {
    const before = [...firstPage];
    mergeSources(firstPage, secondPage);
    assert.deepEqual(firstPage, before);
  });
});
