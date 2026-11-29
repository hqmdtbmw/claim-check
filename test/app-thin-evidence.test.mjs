import { describe, it } from "node:test";
import assert from "node:assert/strict";

// These tests load the real app.js behind a stub page, so the
// thin-evidence note itself gets exercised, not just the helper
// that writes it. The stub stands in for the browser: fake
// elements, fake storage, fake timers, and a canned Wikipedia
// that always answers with one Vaccine article. One article is
// exactly the thin case: the note should show under the verdict
// in a single check, and under each result in a batch.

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
// back the elements. The query string makes each load a fresh copy
// of the module.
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
    "mode-single",
    "mode-batch",
    "claim-label",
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

  await import(`../app.js?thin-evidence-${loadCount}`);

  globalThis.setInterval = realSetInterval;
  globalThis.clearInterval = realClearInterval;

  return { elements, intervals };
}

function submitEvent() {
  return { preventDefault() {} };
}

// Let the async submit handler run to the end.
async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 50));
}

describe("thin-evidence note wiring", () => {
  it("shows the note under the verdict when only one source turned up", async () => {
    const app = await loadApp();
    app.elements["claim-input"].value = "Vaccines work";
    app.elements["claim-form"].dispatch("submit", submitEvent());
    await settle();
    assert.match(app.elements["results"].innerHTML, /thin-evidence/);
    assert.match(
      app.elements["results"].innerHTML,
      /I only found one source, so this verdict leans on a single article\./
    );
    // The verdict label itself does not change.
    assert.match(app.elements["results"].innerHTML, /Related, but no clear answer/);
  });

  it("shows a note under each result in a batch", async () => {
    const app = await loadApp();
    app.elements["mode-batch"].dispatch("click", {});
    app.elements["claim-input"].value =
      "Vaccines work well\nThe moon landings were faked";
    app.elements["claim-form"].dispatch("submit", submitEvent());
    await settle();
    const notes =
      app.elements["results"].innerHTML.match(/thin-evidence/g) || [];
    assert.equal(notes.length, 2);
  });
});
