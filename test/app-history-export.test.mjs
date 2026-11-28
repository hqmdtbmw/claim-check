import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";

// These tests load the real app.js behind a stub page, so the
// history download wiring itself gets exercised, not just the
// helper it calls. The stub stands in for the browser: fake
// elements, fake storage, fake timers, and a fake URL object
// that records the blob the download button hands it. A fixed
// "now" pins the date in the file name down.

const NOW = Date.UTC(2026, 10, 28, 12, 0, 0);

let loadCount = 0;
let realNow;
let realURL;

function makeElement() {
  const listeners = new Map();
  const clicks = [];
  return {
    textContent: "",
    value: "",
    hidden: false,
    disabled: false,
    rows: 3,
    placeholder: "",
    dataset: {},
    href: "",
    download: "",
    clicks,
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
    click() {
      clicks.push(true);
      for (const fn of listeners.get("click") || []) fn({});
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

function makeHistoryList() {
  const el = makeElement();
  el.innerHTML = "";
  el.querySelectorAll = () => [];
  return el;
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

// Load the real app.js once, with the stub page in place, and
// hand back the elements and the recorded downloads. The query
// string makes each load a fresh copy of the module.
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
  ];
  const elements = {};
  for (const id of ids) elements[id] = makeElement();
  elements["history-list"] = makeHistoryList();

  const storage = makeStorage({
    "claim-check-history": JSON.stringify(seedHistory),
  });
  const intervals = [];
  const fetchCalls = [];
  const downloads = [];
  const revoked = [];
  const anchors = [];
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
    createElement(tag) {
      const anchor = makeElement();
      anchor.tagName = tag;
      anchors.push(anchor);
      return anchor;
    },
    body: {
      appendChild() {},
      removeChild() {},
    },
  };
  globalThis.window = windowStub;
  globalThis.history = { replaceState() {} };
  globalThis.fetch = async (url) => {
    fetchCalls.push(url);
    throw new Error("fetch must not run in this test");
  };
  globalThis.URL = {
    createObjectURL(blob) {
      downloads.push(blob);
      return "blob:fake-url";
    },
    revokeObjectURL(url) {
      revoked.push(url);
    },
  };
  globalThis.setInterval = (fn, ms) => {
    timerId += 1;
    intervals.push({ id: timerId, fn, ms });
    return timerId;
  };

  await import(`../app.js?history-export-${loadCount}`);

  globalThis.setInterval = realSetInterval;
  globalThis.clearInterval = realClearInterval;

  return {
    elements,
    storage,
    intervals,
    fetchCalls,
    downloads,
    revoked,
    anchors,
  };
}

beforeEach(() => {
  realNow = Date.now;
  realURL = globalThis.URL;
  Date.now = () => NOW;
});

afterEach(() => {
  Date.now = realNow;
  globalThis.URL = realURL;
});

describe("history download wiring", () => {
  it("hands the browser the recent checks as a text file", async () => {
    const app = await loadApp([
      {
        claim: "The moon landings were faked",
        label: "The evidence raises doubts",
        checkedAt: NOW - 30 * 1000,
      },
      {
        claim: "Apollo 11 landed the first humans on the Moon",
        label: "The evidence lines up",
        checkedAt: NOW - 90 * 1000,
      },
    ]);
    assert.equal(app.elements["download-history"].disabled, false);

    app.elements["download-history"].dispatch("click", {});

    assert.equal(app.downloads.length, 1);
    const text = await app.downloads[0].text();
    assert.equal(
      text,
      [
        "Claim: The moon landings were faked",
        "Verdict: The evidence raises doubts",
        "Checked: 28 November 2026",
        "",
        "Claim: Apollo 11 landed the first humans on the Moon",
        "Verdict: The evidence lines up",
        "Checked: 28 November 2026",
      ].join("\n")
    );
    assert.equal(app.anchors.length, 1);
    assert.equal(app.anchors[0].href, "blob:fake-url");
    assert.equal(app.anchors[0].download, "claim-check-history-2026-11-28.txt");
    assert.equal(app.anchors[0].clicks.length, 1);
    assert.deepEqual(app.revoked, ["blob:fake-url"]);
    assert.equal(app.fetchCalls.length, 0);
  });

  it("is disabled with no history, and downloads nothing", async () => {
    const app = await loadApp([]);
    assert.equal(app.elements["download-history"].disabled, true);
    app.elements["download-history"].dispatch("click", {});
    assert.equal(app.downloads.length, 0);
    assert.equal(app.anchors.length, 0);
  });

  it("disables the button again once the history is cleared", async () => {
    const app = await loadApp([
      {
        claim: "The moon landings were faked",
        label: "Mixed picture",
        checkedAt: NOW,
      },
    ]);
    assert.equal(app.elements["download-history"].disabled, false);
    app.elements["clear-history"].dispatch("click", {});
    assert.equal(app.elements["download-history"].disabled, true);
    assert.equal(app.storage.getItem("claim-check-history"), "[]");
  });
});
