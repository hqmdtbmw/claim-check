import { describe, it } from "node:test";
import assert from "node:assert/strict";

// These tests load the real app.js behind a stub page, so the
// "Check again" button in Recent checks gets exercised, not just
// the helper it calls. The stub stands in for the browser: fake
// elements, fake storage, fake timers, and a canned Wikipedia
// that answers the search and the extracts call for
// "Vaccines work". The point is the short claim that used to be
// dropped when you checked it again from Several claims mode:
// the batch splitting threw away anything under three words,
// so the form answered "Type at least one claim first" even
// though the claim was right there in the list. The test proves
// the re-check runs as one claim and the mode flips back.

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
// each load a fresh copy of the module. The form's requestSubmit
// is wired to run the submit handler, the way a real browser
// would, so a "Check again" click runs the whole check.
async function loadApp(seedHistory) {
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

  const storage = makeStorage({
    "claim-check-history": JSON.stringify(seedHistory),
  });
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

  await import(`../app.js?history-recheck-${loadCount}`);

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

// A click on the "Check again" button of the history row at the
// given index. The button is rendered as a string in the list,
// so the event carries a fake target whose closest() hands back
// a button-shaped object with the row index on it.
function historyClickEvent(index) {
  const button = { dataset: { historyIndex: String(index) } };
  return { target: { closest: () => button } };
}

// Let the async submit handler run to the end.
async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 50));
}

describe("check again from history", () => {
  it("re-checks a short saved claim even from Several claims mode", async () => {
    const app = await loadApp([
      {
        claim: "Vaccines work",
        label: "The evidence lines up",
        checkedAt: Date.now(),
      },
    ]);
    // Switch to Several claims first, the way a reader would
    // after pasting a paragraph, then check the saved claim again.
    app.elements["mode-batch"].dispatch("click", {});
    assert.equal(app.elements["check-button"].textContent, "Check the claims");

    app.elements["history-list"].dispatch("click", historyClickEvent(0));
    await settle();

    // The mode flipped back to one claim, and the check ran
    // instead of complaining that no claim was typed.
    assert.equal(app.elements["check-button"].textContent, "Check the claim");
    assert.equal(app.fetchCalls.length, 2);
    assert.match(app.fetchCalls[0], /list=search/);
    assert.match(app.fetchCalls[1], /prop=extracts/);
    assert.match(app.elements["results"].innerHTML, /Vaccine/);
    assert.notEqual(app.elements["status"].textContent, "Type a claim first.");
    assert.notEqual(
      app.elements["status"].textContent,
      "Type at least one claim first."
    );
  });

  it("still re-checks a long saved claim from Several claims mode", async () => {
    const app = await loadApp([
      {
        claim: "The moon landings were faked",
        label: "The evidence raises doubts",
        checkedAt: Date.now(),
      },
    ]);
    app.elements["mode-batch"].dispatch("click", {});
    app.elements["history-list"].dispatch("click", historyClickEvent(0));
    await settle();

    assert.equal(app.elements["check-button"].textContent, "Check the claim");
    assert.equal(app.fetchCalls.length, 2);
    assert.match(app.elements["results"].innerHTML, /Vaccine/);
  });

  it("does nothing when the saved row is gone", async () => {
    const app = await loadApp([
      {
        claim: "Vaccines work",
        label: "The evidence lines up",
        checkedAt: Date.now(),
      },
    ]);
    app.elements["history-list"].dispatch("click", historyClickEvent(5));
    await settle();

    assert.equal(app.fetchCalls.length, 0);
    assert.equal(app.elements["results"].innerHTML, "");
  });
});
