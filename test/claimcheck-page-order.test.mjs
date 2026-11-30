import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { orderPagesByTitles } from "../claimcheck.js";

// Wikipedia hands pages back keyed by page id, which sorts by
// id, not by how well each article matches the search. These
// tests prove the list comes back in search order, so the
// closest match is shown first.

describe("orderPagesByTitles", () => {
  it("orders pages by the search titles, not by page id order", () => {
    const pages = [
      { title: "Apollo 11", pageid: 999 },
      { title: "Moon landing", pageid: 12 },
      { title: "Moon landing conspiracy theories", pageid: 500 },
    ];
    const ordered = orderPagesByTitles(pages, [
      "Moon landing",
      "Apollo 11",
      "Moon landing conspiracy theories",
    ]);
    assert.deepEqual(
      ordered.map((p) => p.title),
      ["Moon landing", "Apollo 11", "Moon landing conspiracy theories"]
    );
  });

  it("matches titles ignoring case and stray spaces", () => {
    const pages = [
      { title: "  apollo 11 " },
      { title: "Moon Landing" },
    ];
    const ordered = orderPagesByTitles(pages, [
      "moon landing",
      "APOLLO 11",
    ]);
    assert.deepEqual(
      ordered.map((p) => p.title),
      ["Moon Landing", "  apollo 11 "]
    );
  });

  it("keeps only the first page when a title shows up twice", () => {
    const pages = [
      { title: "Apollo 11", pageid: 1 },
      { title: "Apollo 11", pageid: 2 },
    ];
    const ordered = orderPagesByTitles(pages, ["Apollo 11"]);
    assert.equal(ordered.length, 1);
    assert.equal(ordered[0].pageid, 1);
  });

  it("keeps pages the search did not list at the end, in their own order", () => {
    const pages = [
      { title: "Apollo 11" },
      { title: "Something else" },
      { title: "Moon landing" },
      { title: "Another extra" },
    ];
    const ordered = orderPagesByTitles(pages, [
      "Moon landing",
      "Apollo 11",
    ]);
    assert.deepEqual(
      ordered.map((p) => p.title),
      ["Moon landing", "Apollo 11", "Something else", "Another extra"]
    );
  });

  it("leaves out pages with no title", () => {
    const pages = [{ title: "Apollo 11" }, { pageid: 7 }, { title: "" }];
    const ordered = orderPagesByTitles(pages, ["Apollo 11"]);
    assert.deepEqual(
      ordered.map((p) => p.title),
      ["Apollo 11"]
    );
  });

  it("gives back an empty list for missing or empty input", () => {
    assert.deepEqual(orderPagesByTitles(), []);
    assert.deepEqual(orderPagesByTitles(null, null), []);
    assert.deepEqual(orderPagesByTitles([], ["Apollo 11"]), []);
    assert.deepEqual(orderPagesByTitles([{ title: "Apollo 11" }], []), [
      { title: "Apollo 11" },
    ]);
  });
});
