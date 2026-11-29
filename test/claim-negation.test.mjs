import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  classifyEvidence,
  classifyEvidenceForClaim,
  explainStance,
  extractKeywords,
  flipStance,
  isNegatedClaim,
  summarizeVerdict,
  verdictCopyLines,
} from "../claimcheck.js";

// The same debunking extract, used for the negated claim and the
// plain claim, so the flip is the only thing that changes.
const debunkingExtract =
  "Moon landing conspiracy theories claim the Apollo landings were faked. " +
  "The idea has been debunked, and there is no evidence for it.";
const debunkingKeywords = ["moon", "landings", "faked"];
const supportingExtract =
  "Apollo 11 was the American spaceflight that first landed humans on the Moon in 1969.";

describe("isNegatedClaim", () => {
  it("spots not, never and no", () => {
    assert.equal(isNegatedClaim("The moon landings were not faked"), true);
    assert.equal(isNegatedClaim("Vaccines never cause autism"), true);
    assert.equal(isNegatedClaim("There is no link between vaccines and autism"), true);
  });

  it("spots the n't contractions", () => {
    for (const claim of [
      "The moon landings weren't faked",
      "The moon landings isn't faked",
      "Vaccines didn't cause autism",
      "Vaccines don't cause autism",
      "Vaccines can't cause autism",
      "The earth wasn't flat",
      "He couldn't have done it",
    ]) {
      assert.equal(isNegatedClaim(claim), true, claim);
    }
  });

  it("spots cannot and no evidence that phrasing", () => {
    assert.equal(isNegatedClaim("Vaccines cannot cause autism"), true);
    assert.equal(
      isNegatedClaim("There is no evidence that vaccines cause autism"),
      true
    );
    assert.equal(
      isNegatedClaim("There is no proof that the moon landings were faked"),
      true
    );
  });

  it("spots none, nothing and nobody", () => {
    assert.equal(isNegatedClaim("Nobody faked the moon landings"), true);
    assert.equal(isNegatedClaim("Nothing proves the moon landings were faked"), true);
    assert.equal(isNegatedClaim("None of the landings were faked"), true);
  });

  it("leaves a plain claim alone", () => {
    assert.equal(isNegatedClaim("The moon landings were faked"), false);
    assert.equal(isNegatedClaim("Apollo 11 landed humans on the Moon"), false);
    assert.equal(isNegatedClaim("Vaccines work"), false);
  });

  it("does not fire on a word that only contains not", () => {
    assert.equal(isNegatedClaim("The notable landings were real"), false);
    assert.equal(isNegatedClaim("Nothingham is a city"), false);
  });

  it("handles empty or missing input without crashing", () => {
    assert.equal(isNegatedClaim(""), false);
    assert.equal(isNegatedClaim(null), false);
    assert.equal(isNegatedClaim(undefined), false);
  });
});

describe("flipStance", () => {
  it("swaps supporting and questioning, and leaves background alone", () => {
    assert.equal(flipStance("supports"), "questions");
    assert.equal(flipStance("questions"), "supports");
    assert.equal(flipStance("related"), "related");
    assert.equal(flipStance("all"), "all");
  });
});

describe("classifyEvidence with negation", () => {
  it("the same debunking extract supports the negated claim and pushes back on the plain one", () => {
    const negated = classifyEvidenceForClaim(
      debunkingExtract,
      debunkingKeywords,
      "Moon landing conspiracy theories",
      "The moon landings were not faked"
    );
    assert.equal(negated.stance, "supports");
    assert.equal(negated.negated, true);

    const plain = classifyEvidenceForClaim(
      debunkingExtract,
      debunkingKeywords,
      "Moon landing conspiracy theories",
      "The moon landings were faked"
    );
    assert.equal(plain.stance, "questions");
    assert.equal(plain.negated, false);
  });

  it("a supporting extract counts against the negated claim and for the plain one", () => {
    const negated = classifyEvidenceForClaim(
      supportingExtract,
      ["apollo", "moon"],
      "Apollo 11",
      "Apollo 11 did not land humans on the Moon"
    );
    assert.equal(negated.stance, "questions");

    const plain = classifyEvidenceForClaim(
      supportingExtract,
      ["apollo", "moon"],
      "Apollo 11",
      "Apollo 11 landed humans on the Moon"
    );
    assert.equal(plain.stance, "supports");
  });

  it("background stays background when the claim is negated", () => {
    const result = classifyEvidenceForClaim(
      "Water is an inorganic compound with the chemical formula H2O.",
      ["headache", "cure"],
      "Water",
      "Headaches are not cured by water"
    );
    assert.equal(result.stance, "related");
    assert.equal(result.negated, true);
  });

  it("classifyEvidence without the flag behaves exactly as before", () => {
    const result = classifyEvidence(
      debunkingExtract,
      debunkingKeywords,
      "Moon landing conspiracy theories"
    );
    assert.equal(result.stance, "questions");
    assert.equal(result.negated, false);
  });

  it("the negated flag alone flips the stance", () => {
    assert.equal(
      classifyEvidence(debunkingExtract, debunkingKeywords, "Moon landing conspiracy theories", true).stance,
      "supports"
    );
    assert.equal(
      classifyEvidence(supportingExtract, ["apollo", "moon"], "Apollo 11", true).stance,
      "questions"
    );
  });
});

describe("negated verdicts", () => {
  it("the same debunking extract lines up for the negated claim and raises doubts for the plain one", () => {
    const negated = summarizeVerdict([
      classifyEvidenceForClaim(
        debunkingExtract,
        debunkingKeywords,
        "Moon landing conspiracy theories",
        "The moon landings were not faked"
      ),
    ]);
    assert.equal(negated.label, "The evidence lines up");

    const plain = summarizeVerdict([
      classifyEvidenceForClaim(
        debunkingExtract,
        debunkingKeywords,
        "Moon landing conspiracy theories",
        "The moon landings were faked"
      ),
    ]);
    assert.equal(plain.label, "The evidence raises doubts");
  });
});

describe("explainStance with negation", () => {
  it("says the pushback lines up with a negated claim", () => {
    const reason = explainStance(
      classifyEvidenceForClaim(
        debunkingExtract,
        debunkingKeywords,
        "Moon landing conspiracy theories",
        "The moon landings were not faked"
      )
    );
    assert.equal(
      reason,
      'This counts as supporting because it pushes back on the idea behind the claim, mentioning moon, landings and faked, and it uses "no evidence" and "debunked". Your claim says the opposite, so that pushback lines up with what you said.'
    );
  });

  it("says the support counts against a negated claim", () => {
    const reason = explainStance(
      classifyEvidenceForClaim(
        supportingExtract,
        ["apollo", "moon"],
        "Apollo 11",
        "Apollo 11 did not land humans on the Moon"
      )
    );
    assert.equal(
      reason,
      "This counts as pushback because it lines up with the idea your claim argues against, mentioning apollo and moon, and its title covers apollo. Your claim says the opposite, so that support counts against what you said."
    );
  });

  it("keeps the plain wording for a non-negated claim", () => {
    const reason = explainStance(
      classifyEvidenceForClaim(
        debunkingExtract,
        debunkingKeywords,
        "Moon landing conspiracy theories",
        "The moon landings were faked"
      )
    );
    assert.match(reason, /This counts as pushback because it mentions moon, landings and faked/);
    assert.doesNotMatch(reason, /Your claim says the opposite/);
  });
});

describe("negation and keywords", () => {
  it("drops not, never and the n't leftovers out of the keywords", () => {
    assert.deepEqual(extractKeywords("The moon landings were not faked"), [
      "moon",
      "landings",
      "faked",
    ]);
    assert.deepEqual(extractKeywords("The moon landings were never faked"), [
      "moon",
      "landings",
      "faked",
    ]);
    assert.deepEqual(extractKeywords("The moon landings weren't faked"), [
      "moon",
      "landings",
      "faked",
    ]);
    assert.deepEqual(extractKeywords("Vaccines cannot cause autism"), [
      "vaccines",
      "cause",
      "autism",
    ]);
  });
});

describe("negated copied verdict", () => {
  it("the copied text carries the flipped reason line", () => {
    const classified = [
      {
        title: "Moon landing conspiracy theories",
        url: "https://en.wikipedia.org/wiki/Moon_landing_conspiracy_theories",
        ...classifyEvidenceForClaim(
          debunkingExtract,
          debunkingKeywords,
          "Moon landing conspiracy theories",
          "The moon landings were not faked"
        ),
        snippet: "The idea has been debunked.",
      },
    ];
    const lines = verdictCopyLines(
      "The moon landings were not faked",
      { label: "The evidence lines up", detail: "The sources line up." },
      classified
    );
    assert.ok(lines.includes("Verdict: The evidence lines up"));
    assert.ok(
      lines.some((line) =>
        line.includes("that pushback lines up with what you said")
      )
    );
  });
});
