import { describe, it } from "node:test";
import assert from "node:assert/strict";

// These tests load the real app.js behind a stub page, so the Copy
// link button itself gets exercised, not just the helper it calls.
// The stub stands in for the browser: fake elements, fake storage,
// fake timers, a fake clipboard that records what it was asked to
// copy, and a canned Wikipedia that answers the search and the
// extracts call. The point is the gap the button closes: every
// check already wrote a shareable link into the address bar, but
// the only way to get it was copying it out of the bar by hand.
// The test proves the button copies the full address, hash and
// all, for one claim and for a whole batch, and that it is out of
// reach until there is a check to share.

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
// back the elements and what the clipboard was asked to copy. The
// query string makes each load a fresh copy of the module.
// trackHash decides whether replaceState updates the address bar
// the way a real browser does; turning it off leaves the bar with
// no hash, which is how the disabled state gets exercised.
// clipboardFails makes the clipboard throw, the way it does on a
// page without clipboard permission.
async function loadApp({ trackHash = true, clipboardFails = false } = {}) {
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
    "copy-verdict",
    "copy-link",
  ];
  const elements = {};
  for (const id of ids) elements[id] = makeElement();

  const storage = makeStorage();
  const intervals = [];
  const fetchCalls = [];
  const copied = [];
  let timerId = 0;

  const location = { hash: "", href: "https://example.test/" };
  const windowStub = {
    localStorage: storage,
    location,
    addEventListener() {},
  };

  const realSetInterval = globalThis.setInterval;
  const realClearInterval = globalThis.clearInterval;

  globalThis.document = {
    getElementById: (id) => elements[id] || makeElement(),
    querySelectorAll: () => [],
  };
  globalThis.window = windowStub;
  globalThis.history = {
    replaceState(_state, _title, url) {
      if (!trackHash) return;
      if (typeof url === "string" && url.startsWith("#")) {
        location.hash = url;
        location.href = `https://example.test/${url}`;
      }
    },
  };
  // Node's own navigator is getter-only, so it has to be replaced
  // with defineProperty rather than a plain assignment.
  Object.defineProperty(globalThis, "navigator", {
    value: {
      clipboard: {
        async writeText(text) {
          if (clipboardFails) throw new Error("clipboard unavailable");
          copied.push(text);
        },
      },
    },
    configurable: true,
    writable: true,
  });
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

  await import(`../app.js?copy-link-${loadCount}`);

  globalThis.setInterval = realSetInterval;
  globalThis.clearInterval = realClearInterval;

  return {
    elements,
    intervals,
    fetchCalls,
    copied,
    location,
  };
}

function submitEvent() {
  return { preventDefault() {} };
}

// Let the async submit handler, and a click handler, run to the end.
async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 50));
}

describe("Copy link button wiring", () => {
  it("copies the full address, hash and all, after a single check", async () => {
    const app = await loadApp();
    app.elements["claim-input"].value = "The moon landings were faked";
    app.elements["claim-form"].dispatch("submit", submitEvent());
    await settle();
    const button = app.elements["copy-link"];
    assert.match(app.elements["results"].innerHTML, /id="copy-link"/);
    assert.equal(button.disabled, false);
    button.dispatch("click", {});
    await settle();
    assert.equal(app.copied.length, 1);
    assert.equal(
      app.copied[0],
      "https://example.test/#claim=The%20moon%20landings%20were%20faked"
    );
    assert.equal(button.textContent, "Copied");
  });

  it("copies the whole batch link after a batch check", async () => {
    const app = await loadApp();
    app.elements["mode-batch"].dispatch("click", {});
    app.elements["claim-input"].value =
      "The moon landings were faked\nHumans use only 10% of their brains";
    app.elements["claim-form"].dispatch("submit", submitEvent());
    await settle();
    const button = app.elements["copy-link"];
    assert.equal(button.disabled, false);
    button.dispatch("click", {});
    await settle();
    assert.equal(app.copied.length, 1);
    const expected =
      "https://example.test/#claims=" +
      encodeURIComponent(
        JSON.stringify([
          "The moon landings were faked",
          "Humans use only 10% of their brains",
        ])
      );
    assert.equal(app.copied[0], expected);
    assert.match(app.copied[0], /moon%20landings/);
    assert.match(app.copied[0], /10%25%20of%20their%20brains/);
  });

  it("has no copy link button before any check runs", async () => {
    const app = await loadApp();
    assert.doesNotMatch(app.elements["results"].innerHTML, /copy-link/);
    assert.equal(app.copied.length, 0);
  });

  it("stays disabled when the address bar holds no link yet", async () => {
    const app = await loadApp({ trackHash: false });
    app.elements["claim-input"].value = "The moon landings were faked";
    app.elements["claim-form"].dispatch("submit", submitEvent());
    await settle();
    assert.match(app.elements["results"].innerHTML, /id="copy-link"/);
    assert.equal(app.elements["copy-link"].disabled, true);
    assert.equal(app.copied.length, 0);
  });

  it("says so plainly when the clipboard is unavailable", async () => {
    const app = await loadApp({ clipboardFails: true });
    app.elements["claim-input"].value = "The moon landings were faked";
    app.elements["claim-form"].dispatch("submit", submitEvent());
    await settle();
    const button = app.elements["copy-link"];
    button.dispatch("click", {});
    await settle();
    assert.equal(app.copied.length, 0);
    assert.equal(
      button.textContent,
      "Copy did not work, copy the link from the address bar instead"
    );
  });
});
