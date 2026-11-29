import { describe, it } from "node:test";
import assert from "node:assert/strict";

// These tests load the real app.js behind a stub page, so the
// thumbnail rendering gets exercised end to end, not just the
// helper that reads the address out. The stub Wikipedia answers
// with two articles: Apollo 11 has a picture, Moon landing does
// not. The point is the card shows the picture for the one that
// has it and renders exactly as before for the one that does not,
// and the extracts call asks Wikipedia for the pictures in the
// first place.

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
// back the elements and the fetch calls. The query string makes
// each load a fresh copy of the module.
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
          query: { search: [{ title: "Apollo 11" }, { title: "Moon landing" }] },
        }),
      };
    }
    return {
      ok: true,
      json: async () => ({
        query: {
          pages: {
            1: {
              pageid: 1,
              title: "Apollo 11",
              extract:
                "Apollo 11 landed the first humans on the Moon. It launched in 1969.",
              fullurl: "https://en.wikipedia.org/wiki/Apollo_11",
              revisions: [{ timestamp: "2026-11-20T10:00:00Z" }],
              thumbnail: {
                source: "https://example.org/apollo.jpg",
                width: 200,
                height: 202,
              },
            },
            2: {
              pageid: 2,
              title: "Moon landing",
              extract:
                "A Moon landing is the arrival of a spacecraft on the surface of the Moon.",
              fullurl: "https://en.wikipedia.org/wiki/Moon_landing",
              revisions: [{ timestamp: "2026-11-19T10:00:00Z" }],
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

  await import(`../app.js?thumbnail-${loadCount}`);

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

describe("source thumbnails in the results", () => {
  it("asks Wikipedia for page images on the extracts call", async () => {
    const app = await loadApp();
    app.elements["claim-input"].value = "Apollo 11 landed on the Moon";
    app.elements["claim-form"].dispatch("submit", submitEvent());
    await settle();
    assert.equal(app.fetchCalls.length, 2);
    assert.match(app.fetchCalls[1], /pageimages/);
    assert.match(app.fetchCalls[1], /pithumbsize=200/);
  });

  it("shows a picture for the source that has one and none for the one that does not", async () => {
    const app = await loadApp();
    app.elements["claim-input"].value = "Apollo 11 landed on the Moon";
    app.elements["claim-form"].dispatch("submit", submitEvent());
    await settle();
    const html = app.elements["results"].innerHTML;
    assert.match(html, /Apollo 11/);
    assert.match(html, /Moon landing/);
    assert.match(html, /<img class="thumb" src="https:\/\/example\.org\/apollo\.jpg"/);
    assert.match(html, /loading="lazy"/);
    assert.match(html, /onerror="this\.remove\(\)"/);
    assert.equal((html.match(/<img /g) || []).length, 1);
  });

  it("keeps the copied verdict free of any picture address", async () => {
    const app = await loadApp();
    app.elements["claim-input"].value = "Apollo 11 landed on the Moon";
    app.elements["claim-form"].dispatch("submit", submitEvent());
    await settle();
    // The copy text is built from the same classified sources, so
    // the picture address must not leak into it. The verdict copy
    // helper is pure, so check it directly against a classified
    // source that carries a thumbnail.
    const { verdictCopyLines } = await import("../claimcheck.js");
    const lines = verdictCopyLines(
      "Apollo 11 landed on the Moon",
      { label: "The evidence lines up", detail: "Looks right." },
      [
        {
          title: "Apollo 11",
          url: "https://en.wikipedia.org/wiki/Apollo_11",
          extract: "Apollo 11 landed the first humans on the Moon.",
          snippet: "Apollo 11 landed the first humans on the Moon.",
          updatedAt: "2026-11-20T10:00:00Z",
          thumbnail: "https://example.org/apollo.jpg",
          stance: "supports",
          matchedKeywords: ["apollo", "moon"],
          titleKeywords: ["apollo"],
          signals: [],
          negated: false,
        },
      ]
    );
    assert.doesNotMatch(lines.join("\n"), /example\.org/);
  });
});
