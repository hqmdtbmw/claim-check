import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_LANGUAGE,
  LANGUAGE_KEY,
  SUPPORTED_LANGUAGES,
  isSupportedLanguage,
  loadLanguage,
  normalizeLanguage,
  saveLanguage,
  wikipediaApiBase,
} from "../claimcheck.js";

function makeStorage(seed = {}) {
  const store = new Map(Object.entries(seed));
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, value);
    },
  };
}

describe("wikipedia language picker", () => {
  it("lists English plus seven big Wikipedias, each with a code and a name", () => {
    assert.deepEqual(
      SUPPORTED_LANGUAGES.map((lang) => lang.code),
      ["en", "fr", "es", "de", "pt", "ar", "it", "nl"]
    );
    for (const lang of SUPPORTED_LANGUAGES) {
      assert.equal(typeof lang.name, "string");
      assert.ok(lang.name.length > 0);
    }
    assert.equal(DEFAULT_LANGUAGE, "en");
  });

  it("builds the API address from the language code", () => {
    assert.equal(
      wikipediaApiBase("en"),
      "https://en.wikipedia.org/w/api.php?format=json&origin=*"
    );
    assert.equal(
      wikipediaApiBase("fr"),
      "https://fr.wikipedia.org/w/api.php?format=json&origin=*"
    );
    assert.equal(
      wikipediaApiBase("ar"),
      "https://ar.wikipedia.org/w/api.php?format=json&origin=*"
    );
  });

  it("falls back to English for anything that is not on the list", () => {
    assert.equal(wikipediaApiBase("xx"), wikipediaApiBase("en"));
    assert.equal(wikipediaApiBase(""), wikipediaApiBase("en"));
    assert.equal(wikipediaApiBase(undefined), wikipediaApiBase("en"));
    assert.equal(wikipediaApiBase("FR"), wikipediaApiBase("en"));
    assert.equal(normalizeLanguage("es"), "es");
    assert.equal(normalizeLanguage("xx"), "en");
    assert.equal(isSupportedLanguage("de"), true);
    assert.equal(isSupportedLanguage("xx"), false);
    assert.equal(isSupportedLanguage("EN"), false);
    assert.equal(isSupportedLanguage(null), false);
  });

  it("remembers the pick in storage and reads it back", () => {
    const storage = makeStorage();
    assert.equal(loadLanguage(storage), "en");
    saveLanguage(storage, "fr");
    assert.equal(storage.getItem(LANGUAGE_KEY), "fr");
    assert.equal(loadLanguage(storage), "fr");
    saveLanguage(storage, "pt");
    assert.equal(loadLanguage(storage), "pt");
  });

  it("reads English back when nothing was saved, or the saved value is bad", () => {
    assert.equal(loadLanguage(makeStorage()), "en");
    assert.equal(
      loadLanguage(makeStorage({ [LANGUAGE_KEY]: "xx" })),
      "en"
    );
    assert.equal(loadLanguage(makeStorage({ [LANGUAGE_KEY]: "" })), "en");
  });

  it("saves English instead of a bad code, and never breaks on blocked storage", () => {
    const storage = makeStorage();
    saveLanguage(storage, "xx");
    assert.equal(storage.getItem(LANGUAGE_KEY), "en");
    const broken = {
      getItem() {
        throw new Error("blocked");
      },
      setItem() {
        throw new Error("blocked");
      },
    };
    assert.equal(loadLanguage(broken), "en");
    assert.doesNotThrow(() => saveLanguage(broken, "fr"));
  });
});
