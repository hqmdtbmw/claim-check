import { describe, it } from "node:test";
import assert from "node:assert/strict";

// These tests load the real app.js behind a stub page, so the
// source order gets exercised end to end, not just the helper
// that sorts it. The stub stands in for the browser: fake
// elements, fake storage, fake timers, and a canned Wikipedia
// that answers the search with three titles in rank order, then
// hands the extracts back keyed by page id in a different order,
// with one article carrying no extract and one page marked
// missing. The point is the order the reader sees: Wikipedia
// returns pages by page id, which has nothing to do with how
// well each article matches, so the closest match used to land
// wherever its page id put it. The test proves the cards come
// out in search order, the article with no extract still shows,
// and the missing page does not.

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

// Load the real app.js once, with the stub page in place, and hand
// back the elements. The query string makes each load a fresh
// copy of the module. The form's requestSubmit is wired to run
// the submit handler, the way a real browser would, so typing a
// claim and submitting runs the whole check.
async function loadApp() {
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
    "download-history",
    "mode-single",
    "mode-batch",
    "claim-label",
    "language-select",
  ];
  const elements = {};
  for (const id of ids) elements[id] = makeElement();
  elements["claim-form"].requestSubmit = () => {
    elements["claim-form"].dispatch("submit", submitEvent());
  };

  const storage = makeStorage();
  const intervals = [];
  const fetchCalls = [];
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
  globalThis.fetch = async (url) => {
    fetchCalls.push(url);
    if (url.includes("list=search")) {
      return {
        ok: true,
        json: async () => ({
          query: {
            searchinfo: { totalhits: 3 },
            search: [
              { title: "Moon landing" },
              { title: "Apollo 11" },
              { title: "Moon landing conspiracy theories" },
            ],
          },
        }),
      };
    }
    return {
      ok: true,
      json: async () => ({
        query: {
          pages: {
            // Keyed by page id, in a different order from the
            // search: Apollo 11 has the biggest id, Moon
            // landing the smallest, so page-id order would put
            // them backwards.
            999: {
              pageid: 999,
              title: "Apollo 11",
              extract:
                "Apollo 11 landed the first humans on the Moon in 1969. The moon landings were real, and the crew returned safely.",
              fullurl: "https://en.wikipedia.org/wiki/Apollo_11",
              revisions: [{ timestamp: "2026-11-20T10:00:00Z" }],
            },
            12: {
              pageid: 12,
              title: "Moon landing",
              extract:
                "A Moon landing is the arrival of a spacecraft on the surface of the Moon. The moon landings were carried out by NASA.",
              fullurl: "https://en.wikipedia.org/wiki/Moon_landing",
              revisions: [{ timestamp: "2026-11-18T10:00:00Z" }],
            },
            500: {
              pageid: 500,
              title: "Moon landing conspiracy theories",
              // No extract on purpose: a real article that
              // still has to show, with the reason line on
              // its own.
              fullurl:
                "https://en.wikipedia.org/wiki/Moon_landing_conspiracy_theories",
              revisions: [{ timestamp: "2026-11-15T10:00:00Z" }],
            },
            777: {
              pageid: 777,
              title: "Missing page",
              missing: "",
              fullurl: "https://en.wikipedia.org/wiki/Missing_page",
            },
          },
        },
      }),
    };
  };
  globalThis.setInterval = (fn, ms) => {
    timerId += 1;
    intervals.push({ id: timerId, fn, ms });
    return timerId;
  };

  await import(`../app.js?source-order-${loadCount}`);

  globalThis.setInterval = realSetInterval;
  globalThis.clearInterval = realClearInterval;

  return {
    elements,
    intervals,
    fetchCalls,
  };
}

function submitEvent() {
  return { preventDefault() {} };
}

// Let the async submit handler run to the end.
async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 50));
}

describe("source order on the page", () => {
  it("shows sources in search order, not page id order", async () => {
    const app = await loadApp();
    app.elements["claim-input"].value = "The moon landings were faked";
    app.elements["claim-form"].dispatch("submit", submitEvent());
    await settle();

    const html = app.elements["results"].innerHTML;
    const moon = html.indexOf("Moon landing</h3>");
    const apollo = html.indexOf("Apollo 11</h3>");
    const theories = html.indexOf("Moon landing conspiracy theories</h3>");
    assert.ok(moon !== -1, "Moon landing card is shown");
    assert.ok(apollo !== -1, "Apollo 11 card is shown");
    assert.ok(theories !== -1, "conspiracy theories card is shown");
    assert.ok(
      moon < apollo && apollo < theories,
      "cards come out in the order the search ranked them"
    );
  });

  it("keeps a real article with no extract and drops a missing page", async () => {
    const app = await loadApp();
    app.elements["claim-input"].value = "The moon landings were faked";
    app.elements["claim-form"].dispatch("submit", submitEvent());
    await settle();

    const html = app.elements["results"].innerHTML;
    assert.match(html, /Moon landing conspiracy theories/);
    assert.doesNotMatch(html, /Missing page/);
  });
});
