import { describe, it } from "node:test";
import assert from "node:assert/strict";

// These tests load the real app.js behind a stub page, so the
// "Try one" example buttons get exercised, not just the helper
// they call. The stub stands in for the browser: fake elements,
// fake storage, fake timers, and a canned Wikipedia that answers
// the search and the extracts call for "Vaccines work". The point
// is the short example that used to be dropped when you tapped it
// from Several claims mode: the batch splitting threw away
// anything under three words, so the form answered "Type at least
// one claim first" even though the claim was right there on the
// button. The test proves an example always runs as one claim
// and the mode flips back.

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
// would, so an example click runs the whole check.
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

  // The two example buttons the page carries for these tests:
  // the short one that batch splitting would drop, and a long
  // one that would survive it but still has to run as one claim.
  const exampleButtons = ["Vaccines work", "The moon landings were faked"].map(
    (example) => {
      const button = makeElement();
      button.dataset.example = example;
      return button;
    }
  );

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
    querySelectorAll: (selector) =>
      selector === "[data-example]" ? exampleButtons : [],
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

  await import(`../app.js?example-mode-${loadCount}`);

  globalThis.setInterval = realSetInterval;
  globalThis.clearInterval = realClearInterval;

  return {
    elements,
    exampleButtons,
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

describe("example buttons", () => {
  it("checks a short example as one claim even from Several claims mode", async () => {
    const app = await loadApp();
    // Switch to Several claims first, the way a reader would
    // after pasting a paragraph, then tap the short example.
    app.elements["mode-batch"].dispatch("click", {});
    assert.equal(app.elements["check-button"].textContent, "Check the claims");

    app.exampleButtons[0].dispatch("click", {});
    await settle();

    // The mode flipped back to one claim, and the check ran
    // instead of complaining that no claim was typed.
    assert.equal(app.elements["check-button"].textContent, "Check the claim");
    assert.equal(app.elements["claim-input"].value, "Vaccines work");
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

  it("still checks a long example as one claim from Several claims mode", async () => {
    const app = await loadApp();
    app.elements["mode-batch"].dispatch("click", {});
    assert.equal(app.elements["check-button"].textContent, "Check the claims");

    app.exampleButtons[1].dispatch("click", {});
    await settle();

    // The mode flipped back, and the result is a single verdict,
    // not a batch list, even though the claim is long enough
    // that batch splitting would have kept it.
    assert.equal(app.elements["check-button"].textContent, "Check the claim");
    assert.equal(app.fetchCalls.length, 2);
    assert.match(app.elements["results"].innerHTML, /Vaccine/);
    assert.doesNotMatch(app.elements["results"].innerHTML, /claims checked/);
  });

  it("checks an example as one claim when already in One claim mode", async () => {
    const app = await loadApp();

    app.exampleButtons[0].dispatch("click", {});
    await settle();

    assert.equal(app.elements["check-button"].textContent, "Check the claim");
    assert.equal(app.fetchCalls.length, 2);
    assert.match(app.elements["results"].innerHTML, /Vaccine/);
  });
});
