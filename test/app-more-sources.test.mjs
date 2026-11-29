import { describe, it } from "node:test";
import assert from "node:assert/strict";

// These tests load the real app.js behind a stub page, so the
// "Show more sources" button itself gets exercised, not just
// the helpers it calls. The stub stands in for the browser: fake
// elements, fake storage, fake timers, and a canned Wikipedia
// that answers two pages of search results for the claim, nine
// matches in total, five on the first page and four on the
// second. The point is the reader who gets five thin sources
// and is stuck: the test proves the button fetches the next
// page for the same claim, adds the new articles without
// showing any twice, and goes away when there is nothing left
// to fetch.

let loadCount = 0;

function makeElement() {
  const listeners = new Map();
  return {
    textContent: "",
    innerHTML: "",
    value: "",
    hidden: false,
    disabled: false,
    rows: 3,
    placeholder: "",
    dataset: {},
    classList: {
      toggle() {},
      add() {},
      remove() {},
    },
    setAttribute() {},
    getAttribute() {
      return null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener() {},
    dispatch(type, event) {
      for (const fn of listeners.get(type) || []) fn(event);
    },
    focus() {},
    requestSubmit() {},
    querySelectorAll() {
      return [];
    },
    querySelector() {
      return null;
    },
    closest() {
      return null;
    },
  };
}

function makeStorage(seed = {}) {
  const store = new Map(Object.entries(seed));
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, value);
    },
    removeItem(key) {
      store.delete(key);
    },
  };
}

// The canned Wikipedia: five results on the first page, four
// more on the second, nine matches in total unless the test
// says otherwise. Every article's extract mentions the claim's
// key words, so the sorting treats them the same way on both
// pages. The titles on the two pages never overlap, the way
// a real offset page works. The canned extracts for the moon
// landings claim all line up with it, so the "supports" filter
// shows every card; the brains claim lands as background, so
// its cards sit under "related". The tests also prove loading
// more keeps your place: the filter you picked stays picked,
// the batch rows you opened stay open, and a fresh check still
// starts back on All with the first row open.
function makeFetch(totalHits = 9) {
  const firstPage = ["A", "B", "C", "D", "E"].map(
    (letter) => `Moon Landings ${letter}`
  );
  const secondPage = ["F", "G", "H", "I"].map(
    (letter) => `Moon Landings ${letter}`
  );
  const fetchCalls = [];
  const fetch = async (url) => {
    fetchCalls.push(url);
    const params = new URL(url).searchParams;
    if (url.includes("list=search")) {
      const offset = Number(params.get("sroffset") || 0);
      const titles = offset > 0 ? secondPage : firstPage;
      return {
        ok: true,
        json: async () => ({
          query: {
            searchinfo: { totalhits: totalHits },
            search: titles.map((title) => ({ title })),
          },
        }),
      };
    }
    const titles = (params.get("titles") || "").split("|");
    const pages = {};
    titles.forEach((title, i) => {
      pages[i + 1] = {
        pageid: i + 1,
        title,
        extract:
          "The moon landings were real, and the evidence for the landings is clear.",
        fullurl: `https://en.wikipedia.org/wiki/${encodeURIComponent(title)}`,
        revisions: [{ timestamp: "2026-11-20T10:00:00Z" }],
      };
    });
    return {
      ok: true,
      json: async () => ({ query: { pages } }),
    };
  };
  return { fetch, fetchCalls };
}

// Load the real app.js once, with the stub page in place, and hand
// back the elements and the fetch calls. The query string makes
// each load a fresh copy of the module. The results element hands
// back one fake evidence list for querySelector, so a filter
// click has somewhere to put its cards, the way the real page
// has a list element inside the results.
async function loadApp(totalHits) {
  loadCount += 1;
  const ids = [
    "claim-form",
    "claim-input",
    "check-button",
    "status",
    "results",
    "history",
    "history-list",
    "clear-history",
    "mode-single",
    "mode-batch",
    "claim-label",
  ];
  const elements = {};
  for (const id of ids) elements[id] = makeElement();
  const listEl = makeElement();
  elements["results"].querySelector = () => listEl;

  const storage = makeStorage();
  const intervals = [];
  const { fetch, fetchCalls } = makeFetch(totalHits);
  let timerId = 0;

  const windowStub = {
    localStorage: storage,
    location: { hash: "" },
    addEventListener() {},
  };

  const realSetInterval = globalThis.setInterval;
  const realClearInterval = globalThis.clearInterval;

  globalThis.document = {
    getElementById: (id) => elements[id] || makeElement(),
    querySelectorAll: () => [],
  };
  globalThis.window = windowStub;
  globalThis.history = { replaceState() {} };
  globalThis.fetch = fetch;
  globalThis.setInterval = (fn, ms) => {
    timerId += 1;
    intervals.push({ id: timerId, fn, ms });
    return timerId;
  };

  await import(`../app.js?more-sources-${loadCount}`);

  globalThis.setInterval = realSetInterval;
  globalThis.clearInterval = realClearInterval;

  return {
    elements,
    listEl,
    fetchCalls,
  };
}

function submitEvent() {
  return { preventDefault() {} };
}

// A click on the "Show more sources" button, as the results
// container would see it in a real browser.
function moreSourcesClick(groupId) {
  const button = {
    dataset: { moreSources: groupId },
    disabled: false,
    textContent: "Show more sources",
  };
  return {
    button,
    event: {
      target: {
        closest(selector) {
          return selector === "[data-more-sources]" ? button : null;
        },
      },
    },
  };
}

// A click on a stance filter button, as the results container
// would see it in a real browser. The canned extracts for the
// moon landings claim all line up with it, so "supports" shows
// every card; the second batch claim lands as background, so
// "related" shows its cards.
function filterClick(groupId, stance) {
  const button = {
    dataset: { filterGroup: groupId, stance },
    disabled: false,
  };
  return {
    target: {
      closest(selector) {
        return selector === "[data-stance]" ? button : null;
      },
    },
  };
}

// A click on a batch row heading, as the results container
// would see it in a real browser. The click runs before the
// browser flips the row, so the row still holds its old open
// state when the app reads it.
function batchRowClick(index, open) {
  const details = { open, dataset: { batchIndex: String(index) } };
  const summary = {
    closest(selector) {
      return selector === "details.batch-item" ? details : null;
    },
  };
  return {
    target: {
      closest(selector) {
        return selector === "summary" ? summary : null;
      },
    },
  };
}

// Let the async submit and click handlers run to the end.
async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 50));
}

describe("show more sources wiring", () => {
  it("loads the next page, adds the new articles, and hides the button when done", async () => {
    const app = await loadApp(9);
    app.elements["claim-input"].value = "The moon landings were faked";
    app.elements["claim-form"].dispatch("submit", submitEvent());
    await settle();

    assert.equal(app.fetchCalls.length, 2);
    assert.match(app.elements["results"].innerHTML, /Show more sources/);
    assert.match(app.elements["results"].innerHTML, /Moon Landings A/);
    assert.doesNotMatch(app.elements["results"].innerHTML, /Moon Landings F/);

    const click = moreSourcesClick("single");
    app.elements["results"].dispatch("click", click.event);
    await settle();

    assert.equal(app.fetchCalls.length, 4);
    assert.match(app.fetchCalls[2], /list=search/);
    assert.match(app.fetchCalls[2], /sroffset=5/);
    assert.match(app.fetchCalls[3], /prop=extracts/);
    assert.doesNotMatch(app.fetchCalls[3], /Moon%20Landings%20A/);
    const html = app.elements["results"].innerHTML;
    assert.match(html, /Moon Landings A/);
    assert.match(html, /Moon Landings F/);
    assert.match(html, /9 checked/);
    assert.doesNotMatch(html, /Show more sources/);
  });

  it("shows no button when the first page already holds every match", async () => {
    const app = await loadApp(5);
    app.elements["claim-input"].value = "The moon landings were faked";
    app.elements["claim-form"].dispatch("submit", submitEvent());
    await settle();

    assert.equal(app.fetchCalls.length, 2);
    assert.doesNotMatch(app.elements["results"].innerHTML, /Show more sources/);
  });

  it("keeps the button while another page is still waiting", async () => {
    const app = await loadApp(12);
    app.elements["claim-input"].value = "The moon landings were faked";
    app.elements["claim-form"].dispatch("submit", submitEvent());
    await settle();

    const click = moreSourcesClick("single");
    app.elements["results"].dispatch("click", click.event);
    await settle();

    assert.match(app.elements["results"].innerHTML, /Moon Landings F/);
    assert.match(app.elements["results"].innerHTML, /Show more sources/);
  });

  it("loads more for one claim in a batch without touching the other", async () => {
    const app = await loadApp(9);
    app.elements["claim-input"].value =
      "The moon landings were faked\nHumans use only 10% of their brains";
    app.elements["claim-form"].dispatch("submit", submitEvent());
    await settle();

    assert.equal(app.fetchCalls.length, 4);
    assert.match(app.elements["results"].innerHTML, /Show more sources/);

    const click = moreSourcesClick("batch-0");
    app.elements["results"].dispatch("click", click.event);
    await settle();

    assert.equal(app.fetchCalls.length, 6);
    assert.match(app.fetchCalls[4], /sroffset=5/);
    assert.match(app.elements["results"].innerHTML, /Moon Landings F/);
  });

  it("keeps the chosen filter when more sources load, and starts a fresh check on All", async () => {
    const app = await loadApp(9);
    app.elements["claim-input"].value = "The moon landings were faked";
    app.elements["claim-form"].dispatch("submit", submitEvent());
    await settle();

    app.elements["results"].dispatch(
      "click",
      filterClick("single", "supports")
    );
    assert.match(app.listEl.innerHTML, /Moon Landings A/);

    const click = moreSourcesClick("single");
    app.elements["results"].dispatch("click", click.event);
    await settle();

    const html = app.elements["results"].innerHTML;
    assert.match(html, /Moon Landings F/);
    assert.match(html, /9 checked/);
    assert.match(html, /Supporting \(9\)/);
    assert.match(html, /data-stance="supports" aria-pressed="true"/);
    assert.doesNotMatch(html, /Show more sources/);

    // A fresh check starts the filter back on All.
    app.elements["claim-form"].dispatch("submit", submitEvent());
    await settle();
    const fresh = app.elements["results"].innerHTML;
    assert.match(fresh, /data-stance="all" aria-pressed="true"/);
    assert.doesNotMatch(fresh, /data-stance="supports" aria-pressed="true"/);
  });

  it("keeps open batch rows and each claim's filter when more sources load for one claim", async () => {
    const app = await loadApp(9);
    app.elements["claim-input"].value =
      "The moon landings were faked\nHumans use only 10% of their brains";
    app.elements["claim-form"].dispatch("submit", submitEvent());
    await settle();

    // Open the second row and close the first, so the first row
    // is no longer the one open.
    app.elements["results"].dispatch("click", batchRowClick(1, false));
    app.elements["results"].dispatch("click", batchRowClick(0, true));
    // The second claim's sources are all background, so filter
    // that claim to Background.
    app.elements["results"].dispatch(
      "click",
      filterClick("batch-1", "related")
    );
    assert.match(app.listEl.innerHTML, /Moon Landings A/);

    const click = moreSourcesClick("batch-0");
    app.elements["results"].dispatch("click", click.event);
    await settle();

    const html = app.elements["results"].innerHTML;
    assert.match(html, /Moon Landings F/);
    const rows = html.match(/<details class="batch-item"[^>]*>/g);
    assert.equal(rows.length, 2);
    assert.doesNotMatch(rows[0], /open/);
    assert.match(rows[1], /open/);
    assert.match(
      html,
      /data-filter-group="batch-1" data-stance="related" aria-pressed="true"/
    );
    assert.match(html, /2 claims checked/);
  });
});
