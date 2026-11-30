// claimcheck.js holds the pure logic behind Claim Check.
// No DOM, no network. app.js uses it in the browser and the
// test suite uses it under test/. Keeping it separate from the
// fetching means the verdict logic can be tested without Wikipedia.

export const STOPWORDS = new Set([
  "a", "an", "the", "and", "or", "but", "of", "to", "in", "on", "for",
  "with", "by", "at", "from", "is", "are", "was", "were", "be", "been",
  "being", "it", "its", "this", "that", "these", "those", "i", "you",
  "he", "she", "we", "they", "them", "his", "her", "their", "our",
  "your", "my", "as", "if", "so", "do", "does", "did", "can", "could",
  "will", "would", "should", "has", "have", "had", "not", "no", "yes",
  "never", "cannot",
  "than", "then", "there", "here", "when", "where", "which", "who",
  "whom", "what", "how", "why", "all", "any", "some", "more", "most",
  "only", "very", "just", "also", "into", "over", "under", "about",
  "between", "after", "before", "during", "against", "without",
]);

// Phrases that usually mean a source is disputing, debunking or
// qualifying a claim rather than confirming it.
export const NEGATION_SIGNALS = [
  "no evidence",
  "no scientific evidence",
  "no credible evidence",
  "not supported",
  "false",
  "debunked",
  "myth",
  "hoax",
  "conspiracy theory",
  "disputed",
  "not true",
  "incorrect",
  "misleading",
  "unsubstantiated",
  "pseudoscience",
  "refuted",
  "urban legend",
  "fabricated",
  "no basis",
];

// Pull the words that carry the meaning out of a claim.
// "The moon landings were faked" -> ["moon", "landings", "faked"]
// A contraction like "wasn't" is cut back to "was" first, so the
// leftover "wasn" never becomes a keyword on its own.
export function extractKeywords(claim) {
  if (!claim || typeof claim !== "string") return [];
  const words = claim
    .toLowerCase()
    .replace(/n['’]t\b/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w));
  return [...new Set(words)].slice(0, 6);
}

// Does the claim say the opposite of the plain form, like "The
// moon landings were not faked" instead of "The moon landings
// were faked"? The words that flip a claim are "not", "never",
// "no", "none", "nothing" and "nobody", the "n't" contractions
// (isn't, wasn't, didn't, don't, can't and the rest), "cannot",
// and "no evidence that" style phrasing, which "no" already
// covers. A word that only contains one of these, like "notable",
// does not count: the match has to land on a whole word. A
// claim with no negation in it gives back false, and so does
// empty or missing input.
const NEGATED_CONTRACTIONS = new Set([
  "isnt", "wasnt", "didnt", "dont", "cant", "wont", "couldnt",
  "shouldnt", "wouldnt", "havent", "hasnt", "hadnt", "doesnt",
  "arent", "werent", "mustnt", "neednt",
]);

export function isNegatedClaim(claim) {
  if (!claim || typeof claim !== "string") return false;
  const text = claim.toLowerCase().replace(/[’‘]/g, "'");
  if (/\b(not|never|no|none|nothing|nobody|cannot)\b/.test(text)) {
    return true;
  }
  if (/\b\w+n['’]t\b/.test(text)) return true;
  const bare = text.replace(/[^a-z0-9\s]/g, " ").split(/\s+/);
  return bare.some((word) => NEGATED_CONTRACTIONS.has(word));
}

// Flip a stance for a negated claim: a source that pushed back
// on the plain form now lines up with what the person said, and
// a source that lined up with the plain form now counts against
// it. Background stays background, it never spoke to the claim
// either way.
export function flipStance(stance) {
  if (stance === "supports") return "questions";
  if (stance === "questions") return "supports";
  return stance;
}

// Build the query sent to Wikipedia. Falls back to the raw claim
// when it is too short or made only of stopwords.
export function buildSearchQuery(claim) {
  const keywords = extractKeywords(claim);
  if (keywords.length > 0) return keywords.join(" ");
  return (claim || "").trim();
}

// The searches to try for a claim, most specific first. A narrow
// query often finds nothing, so the app tries again with fewer
// keywords before giving up. The full keyword query comes first,
// then the first three keywords, then the first keyword on its
// own, then the raw claim as a last resort. Repeats are dropped
// (a match ignores case), so a one-word claim gives one query.
export function searchQueryFallbacks(claim) {
  const keywords = extractKeywords(claim);
  const raw = (claim || "").trim();
  const candidates = [
    buildSearchQuery(claim),
    keywords.slice(0, 3).join(" "),
    keywords[0] || "",
    raw,
  ];
  const seen = new Set();
  return candidates.filter((query) => {
    if (!query) return false;
    const key = query.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// How many sources one search page holds. Wikipedia hands back
// five at a time here, and says how many matches there are in
// total, so the next page starts five further along.
export const SEARCH_PAGE_SIZE = 5;

// The Wikipedias you can check a claim against. English is the
// default, and the rest are the big ones with enough articles to
// be worth checking against: French, Spanish, German, Portuguese,
// Arabic, Italian and Dutch. The code is the subdomain Wikipedia
// uses, so fr means fr.wikipedia.org.
export const SUPPORTED_LANGUAGES = [
  { code: "en", name: "English" },
  { code: "fr", name: "French" },
  { code: "es", name: "Spanish" },
  { code: "de", name: "German" },
  { code: "pt", name: "Portuguese" },
  { code: "ar", name: "Arabic" },
  { code: "it", name: "Italian" },
  { code: "nl", name: "Dutch" },
];

export const DEFAULT_LANGUAGE = "en";

// Is this code one of the Wikipedias on the list? Anything else
// is not, including an empty value or a code with the wrong case,
// so "FR" does not count.
export function isSupportedLanguage(code) {
  return (
    typeof code === "string" &&
    SUPPORTED_LANGUAGES.some((lang) => lang.code === code)
  );
}

// The code to use for a stored or picked value. Anything that is
// not one of the supported codes falls back to English, so a bad
// value saved in the browser never breaks a check.
export function normalizeLanguage(code) {
  return isSupportedLanguage(code) ? code : DEFAULT_LANGUAGE;
}

// The Wikipedia API address for a language. The code becomes the
// subdomain, so fr gives fr.wikipedia.org and en gives the
// English one the app used from the start.
export function wikipediaApiBase(code) {
  const lang = normalizeLanguage(code);
  return `https://${lang}.wikipedia.org/w/api.php?format=json&origin=*`;
}

// The language pick lives in the browser only, next to the recent
// checks. These helpers are pure, so the tests can use them
// without a real localStorage.

export const LANGUAGE_KEY = "claim-check-language";

// Read the saved pick out of a storage shaped like localStorage.
// A missing key, bad JSON or a code that is not on the list just
// means English, the default.
export function loadLanguage(storage) {
  try {
    return normalizeLanguage(storage.getItem(LANGUAGE_KEY));
  } catch {
    return DEFAULT_LANGUAGE;
  }
}

// Write the pick back. If the browser blocks storage, this does
// nothing instead of breaking the page.
export function saveLanguage(storage, code) {
  try {
    storage.setItem(LANGUAGE_KEY, normalizeLanguage(code));
  } catch {
    // storage unavailable, the page still works in English
  }
}

// Work out where the next page of search results starts. The
// first page starts at 0, the next at 5, then 10, and so on.
// A bad offset or page size just falls back to the start and
// the usual page size, so a wrong number never breaks the fetch.
export function nextSearchOffset(offset, pageSize = SEARCH_PAGE_SIZE) {
  const from = Number(offset);
  const size = Number(pageSize);
  const start = Number.isFinite(from) && from > 0 ? Math.floor(from) : 0;
  const step = Number.isFinite(size) && size > 0 ? Math.floor(size) : SEARCH_PAGE_SIZE;
  return start + step;
}

// Whether there is another page of results worth asking for.
// The total has to be known: when Wikipedia does not say how
// many matches there are, this says no, so the button stays
// hidden instead of fetching a page that may not exist.
export function hasMoreSearchResults(offset, pageSize, totalHits) {
  const from = Number(offset);
  const size = Number(pageSize);
  const total = Number(totalHits);
  if (!Number.isFinite(from) || !Number.isFinite(size) || size <= 0) {
    return false;
  }
  if (!Number.isFinite(total)) return false;
  return from + size < total;
}

// Merge a fresh page of sources into the ones already shown.
// An article already on the page is not added again, even if
// Wikipedia hands it back twice, so the list never shows the
// same source twice. Titles decide: two entries with the same
// title, ignoring case and stray spaces, are the same article.
// The old list keeps its order, the new ones go on the end, and
// an entry with no title is skipped, it could not be shown
// properly anyway.
export function mergeSources(existing, incoming) {
  const list = (existing || []).filter(Boolean);
  const seen = new Set(
    list
      .map((item) => (item.title || "").trim().toLowerCase())
      .filter(Boolean)
  );
  const merged = [...list];
  for (const item of incoming || []) {
    if (!item || typeof item.title !== "string") continue;
    const key = item.title.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }
  return merged;
}

// Put the pages Wikipedia hands back in the order the search
// ranked them, so the most relevant article is shown first.
// Wikipedia returns pages keyed by page id, which sorts by id,
// not by how well each article matches. Titles match ignoring
// case and stray spaces, a page listed twice only shows once,
// and a page the search did not list stays at the end, in the
// order it came in, instead of vanishing. A page with no title
// is left out, it could not be shown properly anyway.
export function orderPagesByTitles(pages, titles) {
  const list = (pages || []).filter(Boolean);
  const wanted = (titles || [])
    .filter((title) => typeof title === "string")
    .map((title) => title.trim().toLowerCase())
    .filter(Boolean);
  const byTitle = new Map();
  for (const page of list) {
    const key = (page.title || "").trim().toLowerCase();
    if (!key || byTitle.has(key)) continue;
    byTitle.set(key, page);
  }
  const ordered = [];
  const used = new Set();
  for (const key of wanted) {
    const page = byTitle.get(key);
    if (page && !used.has(key)) {
      ordered.push(page);
      used.add(key);
    }
  }
  for (const page of list) {
    const key = (page.title || "").trim().toLowerCase();
    if (!key || used.has(key)) continue;
    if (!ordered.includes(page)) ordered.push(page);
  }
  return ordered;
}

// Words in a title that mean the article is about a depiction of
// the topic, a film, a song or a novel, rather than the topic itself.
const DEPICTION_WORDS = [
  "film",
  "novel",
  "documentary",
  "mockumentary",
  "song",
  "album",
  "in popular culture",
  "television",
  "video game",
];
// Returns the stance, which keywords the extract actually mentions,
// and which doubt-phrases it contains, so the UI can show its work.
//
// A source only counts as supporting when it both mentions the claim's
// keywords in the text AND shares one of them with its title. Without
// that, a keyword match is usually a coincidence. A film about faking
// the Moon landing is not evidence the landings were faked.
//
// The optional negated flag flips the reading for a claim that says
// "not", like "The moon landings were not faked": pushback on the
// plain form then supports the claim, and support for the plain form
// then counts against it. The result carries negated: true so the
// reason line can say the flip in plain words. Without the flag,
// nothing changes.
export function classifyEvidence(extract, keywords, title = "", negated = false) {
  const text = (extract || "").toLowerCase();
  const titleText = (title || "").toLowerCase();
  const matchedKeywords = (keywords || []).filter((k) =>
    text.includes(k.toLowerCase())
  );
  const titleKeywords = (keywords || []).filter((k) =>
    titleText.includes(k.toLowerCase())
  );
  const signals = NEGATION_SIGNALS.filter((s) => text.includes(s));
  const isDepiction = DEPICTION_WORDS.some((w) => titleText.includes(w));

  let stance;
  if (signals.length > 0) {
    stance = "questions";
  } else if (matchedKeywords.length >= 2 && titleKeywords.length >= 1 && !isDepiction) {
    stance = "supports";
  } else {
    stance = "related";
  }
  if (negated) stance = flipStance(stance);
  return { stance, matchedKeywords, titleKeywords, signals, negated: Boolean(negated) };
}

// The same sorting, with the negation worked out from the claim
// itself, so the caller only has to hand over the claim text.
// This is what app.js uses: a debunking article supports "The
// moon landings were not faked" and pushes back on "The moon
// landings were faked", from the same extract.
export function classifyEvidenceForClaim(extract, keywords, title = "", claim = "") {
  return classifyEvidence(extract, keywords, title, isNegatedClaim(claim));
}

// Say, in plain words, why an article landed where it did. The
// reason names the claim keywords the article actually mentions,
// the title match when there is one, and any pushback words found
// in it, so the sorting is not a black box. It takes the result
// classifyEvidence returns.
export function explainStance(result) {
  const item = result || {};
  const matched = (item.matchedKeywords || []).filter(Boolean);
  const signals = (item.signals || []).filter(Boolean);
  const titleMatches = (item.titleKeywords || []).filter(Boolean);

  const joinWords = (words) => {
    if (words.length === 1) return words[0];
    return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
  };
  const quoted = (words) => joinWords(words.map((w) => `"${w}"`));

  // A negated claim flips the reading, and the reason has to say
  // so, or the reader sees a debunking article counted as
  // supporting and thinks the sorting is broken. Pushback on the
  // plain form lines up with a claim that says "not", and support
  // for the plain form counts against it. Background stays
  // background, so it falls through to the plain wording below.
  if (item.negated) {
    if (item.stance === "supports") {
      if (matched.length > 0 && signals.length > 0) {
        return `This counts as supporting because it pushes back on the idea behind the claim, mentioning ${joinWords(matched)}, and it uses ${quoted(signals)}. Your claim says the opposite, so that pushback lines up with what you said.`;
      }
      if (signals.length > 0) {
        return `This counts as supporting because it pushes back on the idea behind the claim, using ${quoted(signals)}. Your claim says the opposite, so that pushback lines up with what you said.`;
      }
      if (matched.length > 0) {
        return `This counts as supporting because it mentions ${joinWords(matched)}. Your claim says the opposite, so that pushback lines up with what you said.`;
      }
      return "This counts as supporting because it pushes back on the idea behind the claim. Your claim says the opposite, so that pushback lines up with what you said.";
    }
    if (item.stance === "questions") {
      if (titleMatches.length > 0 && matched.length > 0) {
        return `This counts as pushback because it lines up with the idea your claim argues against, mentioning ${joinWords(matched)}, and its title covers ${joinWords(titleMatches)}. Your claim says the opposite, so that support counts against what you said.`;
      }
      if (matched.length > 0) {
        return `This counts as pushback because it lines up with the idea your claim argues against, mentioning ${joinWords(matched)}. Your claim says the opposite, so that support counts against what you said.`;
      }
      return "This counts as pushback because it lines up with the idea your claim argues against. Your claim says the opposite, so that support counts against what you said.";
    }
  }

  if (item.stance === "questions") {
    if (matched.length > 0) {
      return `This counts as pushback because it mentions ${joinWords(matched)}, and it uses ${quoted(signals)}.`;
    }
    return `This counts as pushback because it uses ${quoted(signals)}.`;
  }
  if (item.stance === "supports") {
    if (titleMatches.length > 0) {
      return `This counts as supporting because it mentions ${joinWords(matched)}, and its title covers ${joinWords(titleMatches)}.`;
    }
    return `This counts as supporting because it mentions ${joinWords(matched)}.`;
  }
  if (matched.length > 0) {
    return `This is background only: it mentions ${joinWords(matched)}, but it never confirms the claim or pushes back on it.`;
  }
  return "This is background only: it never mentions the claim's key words, and nothing in it pushes back either.";
}

// The stances a source can have, in the order the filter buttons
// show them: the support first, then the pushback, then the
// background.
export const SOURCE_STANCES = ["supports", "questions", "related"];

// Keep only the sources with the stance asked for, so the reader
// can look at just the pushback or just the support. "all", an
// unknown stance or a missing one gives back everything, so the
// filter can never hide the whole list by mistake. The copied
// verdict text does not use this, it always copies every source.
export function filterSourcesByStance(sources, stance) {
  const list = sources || [];
  if (SOURCE_STANCES.includes(stance)) {
    return list.filter((item) => item && item.stance === stance);
  }
  return [...list];
}

// Which stances show up in a sources list, in button order, so
// the UI can show a count on each filter button or leave out a
// stance with nothing in it.
export function stancesPresent(sources) {
  const list = sources || [];
  return SOURCE_STANCES.filter((stance) =>
    list.some((item) => item && item.stance === stance)
  );
}

// Shorten a source extract to the first one or two sentences, so
// the reader sees the article's own words under the reason line
// without a wall of text. A long sentence is cut at a word
// boundary around 280 characters. Missing or empty extracts give
// back "", and the UI just shows the reason line on its own.
const SENTENCE_ABBREVIATIONS = [
  "u.s.", "u.k.", "e.g.", "i.e.", "dr.", "mr.", "mrs.", "ms.",
  "st.", "vs.", "etc.", "no.",
];

// Split text into sentences. A full stop only ends a sentence when
// the next word starts with a capital, a digit or a quote, and the
// word before it is not a common abbreviation, so "U.S. Navy" and
// "Dr. Smith" stay in one piece.
function splitSentences(text) {
  const sentences = [];
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch !== "." && ch !== "!" && ch !== "?") continue;
    const isEnd = i === text.length - 1;
    if (!isEnd) {
      if (text[i + 1] !== " ") continue;
      const nextChar = text[i + 2];
      if (nextChar && !/[A-Z0-9"“(]/.test(nextChar)) continue;
      const tail = text.slice(Math.max(0, i - 5), i + 1).toLowerCase();
      if (SENTENCE_ABBREVIATIONS.some((abbr) => tail.endsWith(abbr))) {
        continue;
      }
    }
    sentences.push(text.slice(start, i + 1).trim());
    start = i + 2;
  }
  const rest = text.slice(start).trim();
  if (rest) sentences.push(rest);
  return sentences.filter(Boolean);
}

export function shortenExtract(extract, maxSentences = 2, maxLength = 280) {
  const text = (extract || "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  const sentences = splitSentences(text);
  let out = sentences.slice(0, maxSentences).join(" ");
  if (!out) out = text;
  if (out.length > maxLength) {
    const cut = out.slice(0, maxLength);
    const lastSpace = cut.lastIndexOf(" ");
    out = (lastSpace > 0 ? cut.slice(0, lastSpace) : cut).trimEnd() + "…";
  }
  return out;
}

// When an article was last edited, in plain words, so the reader
// can tell fresh evidence from a page nobody has touched in years.
// Wikipedia gives the last revision as an ISO timestamp, like
// "2026-11-25T12:34:56Z". A missing or broken timestamp gives
// back "", and the UI just leaves the date out, never a guess.
const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function formatUpdatedDate(timestamp) {
  if (!timestamp || typeof timestamp !== "string") return "";
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getUTCDate()} ${MONTH_NAMES[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

// Pull the last revision time out of a Wikipedia page object, the
// shape fetchExtracts returns. The revisions list can be missing
// or empty, and then there is simply no date to show.
export function pageUpdatedAt(page) {
  const revisions = (page && page.revisions) || [];
  const first = revisions[0] || {};
  return typeof first.timestamp === "string" ? first.timestamp : "";
}

// The thumbnail picture for a Wikipedia page, when it has one, so
// the reader can spot the right article at a glance. Wikipedia
// hands it back as page.thumbnail.source, the address of a small
// image. A page with no picture, or a broken page object, gives
// back null, and the UI just shows the source as before.
export function sourceThumbnail(page) {
  try {
    const source = page && page.thumbnail && page.thumbnail.source;
    return typeof source === "string" && source ? source : null;
  } catch {
    return null;
  }
}

// The one line a source card shows about freshness, or "" when
// there is no date, so the caller can leave it out entirely.
export function updatedLine(timestamp) {
  const date = formatUpdatedDate(timestamp);
  return date ? `Last updated ${date}` : "";
}

// A disambiguation page lists several topics that share a name,
// it is not an article about any of them. Its extract starts
// with "may refer to:", and its title often says so too.
export function isDisambiguationPage(title, extract) {
  const titleText = (title || "").toLowerCase();
  const text = (extract || "").toLowerCase();
  return (
    titleText.includes("(disambiguation)") ||
    text.includes("may refer to:")
  );
}

// Turn a list of classified results into one plain-language verdict.
// This is a guide, not a fact-checker: the sources below it are the
// real answer, and the UI says so.
export function summarizeVerdict(results) {
  const supports = results.filter((r) => r.stance === "supports").length;
  const questions = results.filter((r) => r.stance === "questions").length;

  if (results.length === 0) {
    return {
      label: "Nothing found",
      detail:
        "Wikipedia had no article that matched this claim. Try rephrasing it, or checking the claim against another source.",
    };
  }
  if (questions > 0 && supports === 0) {
    return {
      label: "The evidence raises doubts",
      detail:
        "The sources found describe this claim as disputed, a myth, or unsupported. Read them before believing it.",
    };
  }
  if (supports > 0 && questions === 0) {
    return {
      label: "The evidence lines up",
      detail:
        "The sources found are consistent with the claim. That is a good sign, but it is still worth reading the sources.",
    };
  }
  if (supports > 0 && questions > 0) {
    return {
      label: "Mixed picture",
      detail:
        "Some sources line up with the claim and others push back on it. Read both sides before deciding.",
    };
  }
  return {
    label: "Related, but no clear answer",
    detail:
      "The sources found are about the topic, but none of them clearly confirms or disputes the claim.",
  };
}

// Say plainly when the evidence is thin, so a verdict that rests
// on one short stub does not read the same as one backed by five
// solid articles. A solid set of sources gives back "", and the
// page just shows the verdict on its own. The note names what is
// actually true about the sources: how many turned up, whether
// any of them had a quote to read, and whether any of them
// actually speaks to the claim. It never invents a number or a
// score, it just says what is there. More than one thin thing can
// be true at once, so the sentences are joined together.
export function thinEvidenceNote(classified) {
  const list = (classified || []).filter(Boolean);
  if (list.length === 0) return "";
  const notes = [];
  if (list.length === 1) {
    notes.push(
      "I only found one source, so this verdict leans on a single article."
    );
  }
  const hasQuote = list.some((item) =>
    (item.snippet || item.extract || "").trim()
  );
  if (!hasQuote) {
    notes.push(
      "None of the sources had a quote I could read, so I could only go on their titles."
    );
  }
  if (list.every((item) => item.stance === "related")) {
    notes.push(
      "Every source is background only, so nothing here actually speaks to the claim."
    );
  }
  return notes.join(" ");
}

// Sum up a batch of checks in one plain line, like
// "3 checked: 1 looks right, 1 has doubts, 1 found nothing".
// It counts by verdict label and only mentions a category when
// at least one claim landed there. The line is worked out fresh
// from the results every time, so re-checking a claim gives a
// fresh summary. An empty batch has no summary, so it gives
// back "".
const BATCH_SUMMARY_PARTS = [
  ["The evidence lines up", (n) => `${n} look${n === 1 ? "s" : ""} right`],
  ["The evidence raises doubts", (n) => `${n} ha${n === 1 ? "s" : "ve"} doubts`],
  ["Mixed picture", (n) => `${n} ${n === 1 ? "is" : "are"} mixed`],
  ["Related, but no clear answer", (n) => `${n} ha${n === 1 ? "s" : "ve"} no clear answer`],
  ["Nothing found", (n) => `${n} found nothing`],
  ["Could not check this one", (n) => `${n} could not be checked`],
];

export function batchSummary(results) {
  const list = results || [];
  if (list.length === 0) return "";
  const counts = new Map();
  for (const item of list) {
    const label =
      (item && item.verdict && item.verdict.label) ||
      (item && item.label) ||
      "";
    if (!label) continue;
    counts.set(label, (counts.get(label) || 0) + 1);
  }
  const parts = [];
  for (const [label, phrase] of BATCH_SUMMARY_PARTS) {
    const n = counts.get(label);
    if (n) parts.push(phrase(n));
  }
  const checked = `${list.length} checked`;
  return parts.length ? `${checked}: ${parts.join(", ")}` : checked;
}

// The plain-text version of one check, for the copy button. The
// thin-evidence note goes in after the verdict detail, so a copied
// verdict carries the same caveat the page showed.
export function verdictCopyLines(claim, verdict, classified) {
  const note = thinEvidenceNote(classified);
  return [
    `Claim: ${claim}`,
    `Verdict: ${verdict.label}`,
    verdict.detail,
    ...(note ? [note] : []),
    "",
    "Sources:",
    ...(classified || []).flatMap((item) => {
      const lines = [
        `- ${item.title} (${item.url})`,
        `  ${explainStance(item)}`,
      ];
      if (item.snippet) lines.push(`  "${item.snippet}"`);
      const updated = updatedLine(item.updatedAt);
      if (updated) lines.push(`  ${updated}`);
      return lines;
    }),
  ];
}

// The plain-text version of a whole batch, for the copy button.
// The summary line goes at the top, then a blank line, then one
// check after another with a blank line between them. An empty
// batch copies nothing.
export function batchCopyLines(results) {
  const list = results || [];
  const summary = batchSummary(list);
  if (!summary) return [];
  const lines = [summary, ""];
  list.forEach((result, i) => {
    if (i > 0) lines.push("");
    lines.push(
      ...verdictCopyLines(result.claim, result.verdict, result.classified || [])
    );
  });
  return lines;
}

// What the form should check, from what is in the box. In batch
// mode the box holds a pasted paragraph, so splitClaims drops the
// short lines and the junk. In single mode the box holds one claim
// the person typed on purpose, so a short one still counts:
// "Vaccines work" is two words and a real claim, and telling the
// person to type a claim first when they already did is just
// wrong. A paste with more than one line still runs as a batch,
// the same as before.
export function claimsToCheck(text, batch) {
  const raw = (text || "").trim();
  if (!raw) return [];
  if (batch) return splitClaims(text);
  if (raw.includes("\n")) return splitClaims(text);
  return [raw];
}

// Split pasted text into one claim per line. People usually
// fact-check a paragraph, not a single sentence, so the batch
// mode runs each line as its own claim. Blank lines are dropped,
// and so are lines too short to be a claim: under three words,
// or under ten characters. A lone "yes" or "the moon" is not
// worth a Wikipedia search.
export function splitClaims(text) {
  if (!text || typeof text !== "string") return [];
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => {
      if (!line || line.length < 10) return false;
      return line.split(/\s+/).length >= 3;
    });
}

// Ctrl+Enter (or Cmd+Enter on a Mac) runs the check from the
// keyboard, so pasting claim after claim does not mean reaching
// for the button each time. Plain Enter is not a shortcut: in
// batch mode it just adds a newline, and Enter with only alt or
// shift is left alone too.
export function isRunShortcut(event) {
  if (!event || event.key !== "Enter") return false;
  return Boolean(event.ctrlKey || event.metaKey);
}

// Shareable links: a check lives in the URL hash as
// #claim=<encoded claim>, so the link can be copied and sent to
// someone else. Anyone opening it sees the same claim checked.
// encodeURIComponent keeps every character URL-safe, including
// &, #, ?, = and unicode, so the claim survives the round trip
// intact. There is no length cap here: browsers accept hashes
// far longer than any claim a person would paste.

export const HASH_CLAIM_PARAM = "claim";

export function encodeClaimInHash(claim) {
  const clean = (claim || "").trim();
  if (!clean) return "";
  return `#${HASH_CLAIM_PARAM}=${encodeURIComponent(clean)}`;
}

// Pull a claim back out of a hash. Returns "" when there is no
// claim in it, the hash is empty, or the encoding is broken.
export function decodeClaimFromHash(hash) {
  if (!hash || typeof hash !== "string") return "";
  try {
    const raw = hash.startsWith("#") ? hash.slice(1) : hash;
    const value = new URLSearchParams(raw).get(HASH_CLAIM_PARAM);
    if (!value) return "";
    return value.trim();
  } catch {
    return "";
  }
}

// Shareable links for a batch: the whole list of claims lives in
// the URL hash as #claims=<encoded JSON list>, so a copied link
// re-opens the same batch. JSON keeps commas, quotes and line
// breaks inside a claim intact, and encodeURIComponent keeps the
// JSON URL-safe. A single-claim #claim= link is a different
// parameter, so the two never step on each other.

export const HASH_CLAIMS_PARAM = "claims";

export function encodeClaimsInHash(claims) {
  const clean = (claims || [])
    .filter((claim) => typeof claim === "string")
    .map((claim) => claim.trim())
    .filter(Boolean);
  if (clean.length === 0) return "";
  return `#${HASH_CLAIMS_PARAM}=${encodeURIComponent(JSON.stringify(clean))}`;
}

// Pull a batch back out of a hash. Returns [] when there is no
// batch in it, the hash is empty, or the encoding is broken.
export function decodeClaimsFromHash(hash) {
  if (!hash || typeof hash !== "string") return [];
  try {
    const raw = hash.startsWith("#") ? hash.slice(1) : hash;
    const value = new URLSearchParams(raw).get(HASH_CLAIMS_PARAM);
    if (!value) return [];
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((claim) => typeof claim === "string")
      .map((claim) => claim.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

// The tone of a verdict label, so the history list can colour it:
// green when the evidence lines up, red when it raises doubts,
// amber when the picture is mixed, and plain grey for everything
// else. The labels come from summarizeVerdict, plus the "could not
// check" label a failed batch check records. An old entry with no
// label, or a label we do not recognise, is plain grey, never an
// error.
export function verdictTone(label) {
  if (label === "The evidence lines up") return "good";
  if (label === "The evidence raises doubts") return "bad";
  if (label === "Mixed picture") return "mixed";
  return "none";
}

// How long ago a check happened, in plain words, so the recent
// checks list can say when each verdict was earned. A verdict
// from three days ago is stale news next to one from five minutes
// ago, and the reader should see that at a glance. The time is
// passed in so the tests can pin "now" down. A missing or broken
// timestamp gives back "", so an old entry just shows no age
// instead of a wrong one. A time in the future counts as just now.
export function checkedAgo(checkedAt, now = Date.now()) {
  const when = Number(checkedAt);
  const at = Number(now);
  if (!Number.isFinite(when) || when <= 0 || !Number.isFinite(at)) return "";
  const seconds = Math.floor((at - when) / 1000);
  if (seconds < 60) return "checked just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `checked ${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `checked ${hours} hour${hours === 1 ? "" : "s"} ago`;
  }
  const days = Math.floor(hours / 24);
  if (days === 1) return "checked yesterday";
  if (days < 7) return `checked ${days} days ago`;
  const date = formatUpdatedDate(new Date(when).toISOString());
  return date ? `checked on ${date}` : "";
}

// Refresh the age text on the recent checks rows, in place, so the
// page can update them while it sits open without re-rendering the
// list or re-checking anything. Each row carries its saved check
// time in a data-checked-at attribute, and the fresh age is worked
// out from that, so a row with no saved time is left alone instead
// of getting a wrong age. It takes span-like objects with a
// dataset.checkedAt and a textContent, so the tests can use fake
// rows instead of a real browser, and it gives back how many rows
// it updated. The time is passed in so the tests can pin "now" down.
export function updateHistoryAges(spans, now = Date.now()) {
  let updated = 0;
  for (const span of spans || []) {
    const age = checkedAgo(Number(span?.dataset?.checkedAt), now);
    if (!age) continue;
    span.textContent = age;
    updated += 1;
  }
  return updated;
}

// History: the last few claims you checked, so you can run one again
// without typing it out. It lives in the browser only, nothing
// leaves your machine. These helpers are pure, so the tests can use
// them without a real localStorage.

export const HISTORY_KEY = "claim-check-history";
export const MAX_HISTORY = 8;

// Put a new check at the front. If the same claim is already in the
// list, it moves to the front instead of appearing twice.
export function addToHistory(history, entry) {
  const clean = (entry && entry.claim ? entry.claim : "").trim();
  if (!clean) return [...(history || [])];
  const rest = (history || []).filter(
    (item) =>
      (item.claim || "").trim().toLowerCase() !== clean.toLowerCase()
  );
  return [
    {
      claim: clean,
      label: (entry && entry.label) || "",
      checkedAt: (entry && entry.checkedAt) || Date.now(),
    },
    ...rest,
  ].slice(0, MAX_HISTORY);
}

// Read the saved list out of a storage shaped like localStorage.
// A missing key or bad JSON just means an empty list.
export function loadHistory(storage) {
  try {
    const raw = storage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && typeof item.claim === "string");
  } catch {
    return [];
  }
}

// Write the list back. If the browser blocks storage, this does
// nothing instead of breaking the page.
export function saveHistory(storage, history) {
  try {
    storage.setItem(HISTORY_KEY, JSON.stringify(history || []));
  } catch {
    // storage unavailable, the page still works without history
  }
}

// The plain-text version of the recent checks list, for the
// download button. One check after another, newest first like
// the list on the page, with a blank line between them. A check
// with no verdict yet just leaves that line out, and one with no
// saved time leaves the date out, so an old entry still exports
// instead of breaking the file. An empty list exports nothing.
export function historyExportLines(history) {
  const list = (history || []).filter(
    (item) => item && typeof item.claim === "string" && item.claim.trim()
  );
  if (list.length === 0) return [];
  const lines = [];
  list.forEach((item, i) => {
    if (i > 0) lines.push("");
    lines.push(`Claim: ${item.claim.trim()}`);
    if (item.label) lines.push(`Verdict: ${item.label}`);
    const when = Number(item.checkedAt);
    if (Number.isFinite(when) && when > 0) {
      const date = formatUpdatedDate(new Date(when).toISOString());
      if (date) lines.push(`Checked: ${date}`);
    }
  });
  return lines;
}

// The name for the downloaded file, with today's date in it, so
// a copy saved last week is not overwritten by today's. A broken
// time just gives the plain name, never an error.
export function historyExportFilename(now = Date.now()) {
  const date = new Date(Number(now));
  if (Number.isNaN(date.getTime())) return "claim-check-history.txt";
  const day = String(date.getUTCDate()).padStart(2, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `claim-check-history-${date.getUTCFullYear()}-${month}-${day}.txt`;
}
