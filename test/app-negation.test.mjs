import { describe, it } from "node:test";
import assert from "node:assert/strict";

// Load the real app.js behind a stub page, with a canned
// Wikipedia that answers with the same debunking extract for
// both claims, so the only difference is the "not" in the claim.
// The negated claim has to come out looking right, and the plain
// one has to come out with doubts, through the real form submit.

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
    classList: { toggle() {}, add() {}, remove() {} },
    setAttribute() {},
    getAttribute() { return null; },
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
    querySelectorAll() { return []; },
    querySelector() { return null; },
    closest() { return null; },
  };
}

function makeStorage(seed = {}) {
  const store = new Map(Object.entries(seed));
  return {
    getItem(key) { return store.has(key) ? store.get(key) : null; },
    setItem(key, value) { store.set(key, value); },
    removeItem(key) { store.delete(key); },
  };
}

async function loadApp() {
  loadCount += 1;
  const ids = [
    "claim-form", "claim-input", "check-button", "status", "results",
    "history", "history-list", "clear-history", "download-history",
    "mode-single", "mode-batch", "claim-label",
  ];
  const elements = {};
  for (const id of ids) elements[id] = makeElement();

  const storage = makeStorage();
  const intervals = [];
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
    if (url.includes("list=search")) {
      return {
        ok: true,
        json: async () => ({
          query: { search: [{ title: "Moon landing conspiracy theories" }] },
        }),
      };
    }
    return {
      ok: true,
      json: async () => ({
        query: {
          pages: {
            123: {
              pageid: 123,
              title: "Moon landing conspiracy theories",
              extract:
                "Moon landing conspiracy theories claim the Apollo landings were faked. " +
                "The idea has been debunked, and there is no evidence for it.",
              fullurl: "https://en.wikipedia.org/wiki/Moon_landing_conspiracy_theories",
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

  await import(`../app.js?negation-${loadCount}`);

  globalThis.setInterval = realSetInterval;
  globalThis.clearInterval = realClearInterval;

  return { elements, intervals };
}

function submitEvent() {
  return { preventDefault() {} };
}

async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 50));
}

describe("negated claim submit wiring", () => {
  it("the same debunking source lines up for the negated claim", async () => {
    const app = await loadApp();
    app.elements["claim-input"].value = "The moon landings were not faked";
    app.elements["claim-form"].dispatch("submit", submitEvent());
    await settle();
    assert.match(app.elements["results"].innerHTML, /The evidence lines up/);
    assert.match(
      app.elements["results"].innerHTML,
      /that pushback lines up with what you said/
    );
  });

  it("the same debunking source raises doubts for the plain claim", async () => {
    const app = await loadApp();
    app.elements["claim-input"].value = "The moon landings were faked";
    app.elements["claim-form"].dispatch("submit", submitEvent());
    await settle();
    assert.match(app.elements["results"].innerHTML, /The evidence raises doubts/);
    assert.doesNotMatch(
      app.elements["results"].innerHTML,
      /that pushback lines up with what you said/
    );
  });
});
