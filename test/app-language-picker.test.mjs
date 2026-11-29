import { describe, it } from "node:test";
import assert from "node:assert/strict";

// These tests load the real app.js behind a stub page, so the
// language picker itself gets exercised, not just the helpers
// behind it. The stub stands in for the browser: fake elements,
// fake storage, fake timers, and a canned Wikipedia that answers
// the search and the extracts call. The point is the picker
// wiring: picking French has to send both calls to
// fr.wikipedia.org, the pick has to be saved, and a saved pick
// has to be in force from the moment the page loads.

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
// back the elements, the storage and the fetch calls. The query
// string makes each load a fresh copy of the module.
async function loadApp(seed = {}) {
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

  const storage = makeStorage(seed);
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
        json: async () => ({ query: { search: [{ title: "Vaccine" }] } }),
      };
    }
    return {
      ok: true,
      json: async () => ({
        query: {
          pages: {
            123: {
              pageid: 123,
              title: "Vaccine",
              extract:
                "A vaccine is a biological preparation that provides active acquired immunity. Vaccines work by training the immune system.",
              fullurl: "https://en.wikipedia.org/wiki/Vaccine",
              revisions: [{ timestamp: "2026-11-20T10:00:00Z" }],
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

  await import(`../app.js?language-picker-${loadCount}`);

  globalThis.setInterval = realSetInterval;
  globalThis.clearInterval = realClearInterval;

  return {
    elements,
    intervals,
    fetchCalls,
    storage,
  };
}

function submitEvent() {
  return { preventDefault() {} };
}

// Let the async submit handler run to the end.
async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 50));
}

describe("language picker wiring", () => {
  it("checks in English by default, search and extracts both", async () => {
    const app = await loadApp();
    assert.equal(app.elements["language-select"].value, "en");
    app.elements["claim-input"].value = "Vaccines work";
    app.elements["claim-form"].dispatch("submit", submitEvent());
    await settle();
    assert.equal(app.fetchCalls.length, 2);
    assert.match(app.fetchCalls[0], /^https:\/\/en\.wikipedia\.org\/w\/api\.php/);
    assert.match(app.fetchCalls[0], /list=search/);
    assert.match(app.fetchCalls[1], /^https:\/\/en\.wikipedia\.org\/w\/api\.php/);
    assert.match(app.fetchCalls[1], /prop=extracts/);
    assert.match(app.elements["results"].innerHTML, /Vaccine/);
  });

  it("switches both calls to French when the picker changes, and saves the pick", async () => {
    const app = await loadApp();
    app.elements["language-select"].value = "fr";
    app.elements["language-select"].dispatch("change", {});
    assert.equal(app.storage.getItem("claim-check-language"), "fr");
    app.elements["claim-input"].value = "Vaccines work";
    app.elements["claim-form"].dispatch("submit", submitEvent());
    await settle();
    assert.equal(app.fetchCalls.length, 2);
    assert.match(app.fetchCalls[0], /^https:\/\/fr\.wikipedia\.org\/w\/api\.php/);
    assert.match(app.fetchCalls[0], /list=search/);
    assert.match(app.fetchCalls[1], /^https:\/\/fr\.wikipedia\.org\/w\/api\.php/);
    assert.match(app.fetchCalls[1], /prop=extracts/);
  });

  it("uses the saved language from the start, and a batch check uses it too", async () => {
    const app = await loadApp({ "claim-check-language": "fr" });
    assert.equal(app.elements["language-select"].value, "fr");
    app.elements["mode-batch"].dispatch("click", {});
    app.elements["claim-input"].value =
      "The moon landings were faked\nHumans use only 10 percent of their brains";
    app.elements["claim-form"].dispatch("submit", submitEvent());
    await settle();
    assert.equal(app.fetchCalls.length, 4);
    for (const url of app.fetchCalls) {
      assert.match(url, /^https:\/\/fr\.wikipedia\.org\/w\/api\.php/);
    }
    assert.match(app.elements["results"].innerHTML, /2 claims checked/);
  });

  it("falls back to English when the saved language is not on the list", async () => {
    const app = await loadApp({ "claim-check-language": "xx" });
    assert.equal(app.elements["language-select"].value, "en");
    app.elements["claim-input"].value = "Vaccines work";
    app.elements["claim-form"].dispatch("submit", submitEvent());
    await settle();
    assert.match(app.fetchCalls[0], /^https:\/\/en\.wikipedia\.org\/w\/api\.php/);
  });
});
