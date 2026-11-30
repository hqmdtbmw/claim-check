// app.js wires the page up to Wikipedia. It fetches, classifies
// and renders. The real logic is in claimcheck.js, this file just
// talks to the network and the page.

import {
  addToHistory,
  batchCopyLines,
  batchSummary,
  checkedAgo,
  claimsToCheck,
  classifyEvidenceForClaim,
  decodeClaimFromHash,
  decodeClaimsFromHash,
  encodeClaimInHash,
  encodeClaimsInHash,
  explainStance,
  extractKeywords,
  filterSourcesByStance,
  hasMoreSearchResults,
  historyExportFilename,
  historyExportLines,
  isDisambiguationPage,
  isRunShortcut,
  loadLanguage,
  mergeSources,
  nextSearchOffset,
  normalizeLanguage,
  orderPagesByTitles,
  saveLanguage,
  updateHistoryAges,
  loadHistory,
  pageUpdatedAt,
  saveHistory,
  searchQueryFallbacks,
  SEARCH_PAGE_SIZE,
  shortenExtract,
  sourceThumbnail,
  stancesPresent,
  summarizeVerdict,
  thinEvidenceNote,
  updatedLine,
  verdictCopyLines,
  verdictTone,
  wikipediaApiBase,
} from "./claimcheck.js";

// Which Wikipedia to check against. English unless the reader
// picked another one, and the pick is remembered in the browser,
// so a check tomorrow starts in the same language.
let language = loadLanguage(window.localStorage);

function apiBase() {
  return wikipediaApiBase(language);
}

const form = document.getElementById("claim-form");
const input = document.getElementById("claim-input");
const submitButton = document.getElementById("check-button");
const statusEl = document.getElementById("status");
const resultsEl = document.getElementById("results");
const historySection = document.getElementById("history");
const historyList = document.getElementById("history-list");
const clearHistoryButton = document.getElementById("clear-history");
const downloadHistoryButton = document.getElementById("download-history");
const modeSingleButton = document.getElementById("mode-single");
const modeBatchButton = document.getElementById("mode-batch");
const claimLabel = document.getElementById("claim-label");
const languageSelect = document.getElementById("language-select");

// One claim or several: the toggle only changes what the box
// invites you to paste. A paste with more than one line runs as
// a batch either way, so the single-claim flow never changes.
let batchMode = false;

function setMode(batch) {
  batchMode = batch;
  modeSingleButton.setAttribute("aria-pressed", String(!batch));
  modeBatchButton.setAttribute("aria-pressed", String(batch));
  claimLabel.textContent = batch ? "The claims" : "The claim";
  input.rows = batch ? 6 : 3;
  input.placeholder = batch
    ? "One claim per line, like:\nThe moon landings were faked\nHumans use only 10% of their brains"
    : "e.g. The moon landings were faked";
  submitButton.textContent = batch ? "Check the claims" : "Check the claim";
}

modeSingleButton.addEventListener("click", () => setMode(false));
modeBatchButton.addEventListener("click", () => setMode(true));

// The language picker. It only changes where the next check
// looks: the search and the extracts both go to the picked
// Wikipedia, and the pick is saved so it sticks around. A check
// already on the page is left alone, the next one uses the new
// language.
languageSelect.value = language;
languageSelect.addEventListener("change", () => {
  language = normalizeLanguage(languageSelect.value);
  languageSelect.value = language;
  saveLanguage(window.localStorage, language);
});

document.querySelectorAll("[data-example]").forEach((button) => {
  button.addEventListener("click", () => {
    // An example is one claim, so check it as one claim. In
    // Several claims mode a short example like "Vaccines work"
    // would be dropped by the batch splitting and the form
    // would answer "Type at least one claim first", even though
    // the claim is right there on the button.
    setMode(false);
    input.value = button.dataset.example;
    form.requestSubmit();
    input.focus();
  });
});

// Ctrl+Enter (Cmd+Enter on a Mac) runs the check from the
// keyboard, so pasting claim after claim does not mean reaching
// for the button each time. The box is one textarea in both
// modes, so one listener covers single and batch. Plain Enter
// is left alone: in batch mode it adds a newline. The form
// submit does the work, so the shortcut and the button can
// never drift apart.
input.addEventListener("keydown", (event) => {
  if (!isRunShortcut(event)) return;
  event.preventDefault();
  form.requestSubmit();
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const claims = claimsToCheck(input.value, batchMode);
  if (claims.length === 0) {
    setStatus(
      batchMode ? "Type at least one claim first." : "Type a claim first.",
      true
    );
    input.focus();
    return;
  }
  if (claims.length === 1) {
    await checkClaim(claims[0]);
  } else {
    await checkBatch(claims);
  }
});

// The recent checks list. Each row shows the claim, the verdict
// it got, coloured so you can see at a glance what you found, and
// when you checked it, so a verdict from days ago reads as old
// news next to one from five minutes ago. A re-check runs the live
// check again from the claim text, it never trusts the stored
// verdict. An old entry saved before verdicts were stored has no
// label, so it just shows the claim on its own. An entry with no
// saved time shows no age, never a wrong one.
function renderHistory() {
  const history = loadHistory(window.localStorage);
  downloadHistoryButton.disabled = history.length === 0;
  if (!history.length) {
    historySection.hidden = true;
    historyList.innerHTML = "";
    return;
  }
  historySection.hidden = false;
  historyList.innerHTML = history
    .map((item, i) => {
      const age = checkedAgo(item.checkedAt);
      return `
      <li>
        <span class="history-claim">${escapeHtml(item.claim)}</span>
        ${item.label ? `<span class="history-label tone-${verdictTone(item.label)}">${escapeHtml(item.label)}</span>` : ""}
        ${age ? `<span class="history-time" data-checked-at="${item.checkedAt}">${escapeHtml(age)}</span>` : ""}
        <button type="button" data-history-index="${i}">Check again</button>
      </li>`;
    })
    .join("");
}

function recordHistory(claim, label) {
  const history = addToHistory(loadHistory(window.localStorage), {
    claim,
    label,
    checkedAt: Date.now(),
  });
  saveHistory(window.localStorage, history);
  renderHistory();
}

// The ages under recent checks go stale while the page sits open,
// so this refreshes just the age text once a minute. It works out
// the age again from the time saved on each row, nothing is
// re-checked and nothing is fetched. The timer stops when the page
// goes away.
function refreshHistoryAges() {
  updateHistoryAges(historyList.querySelectorAll(".history-time"));
}

const historyAgeTimer = setInterval(refreshHistoryAges, 60 * 1000);
window.addEventListener("pagehide", () => clearInterval(historyAgeTimer));

historyList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-history-index]");
  if (!button) return;
  const history = loadHistory(window.localStorage);
  const item = history[parseInt(button.dataset.historyIndex, 10)];
  if (!item) return;
  // A saved check is one claim, so check it again as one claim.
  // In Several claims mode a short saved claim like "Vaccines
  // work" would be dropped by the batch splitting and the form
  // would answer "Type at least one claim first", even though
  // the claim is right there in the list.
  setMode(false);
  input.value = item.claim;
  form.requestSubmit();
  input.focus();
});

clearHistoryButton.addEventListener("click", () => {
  saveHistory(window.localStorage, []);
  renderHistory();
});

// Download the recent checks as a plain text file, so you can
// keep a copy or send it to someone without the page. The button
// is greyed out when there is nothing to download, and the file
// carries today's date in its name.
downloadHistoryButton.addEventListener("click", () => {
  const lines = historyExportLines(loadHistory(window.localStorage));
  if (lines.length === 0) return;
  const blob = new Blob([lines.join("\n")], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = historyExportFilename();
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
});

renderHistory();

// If the link carried claims, they win over whatever is typed in.
// A batch link fills the box and runs the batch straight away;
// a single claim fills it and runs the single check, as before.
const sharedClaims = decodeClaimsFromHash(window.location.hash);
if (sharedClaims.length > 1) {
  setMode(true);
  input.value = sharedClaims.join("\n");
  checkBatch(sharedClaims);
} else if (sharedClaims.length === 1) {
  input.value = sharedClaims[0];
  checkClaim(sharedClaims[0]);
} else {
  const sharedClaim = decodeClaimFromHash(window.location.hash);
  if (sharedClaim) {
    input.value = sharedClaim;
    checkClaim(sharedClaim);
  }
}

function setStatus(message, isError = false) {
  statusEl.textContent = message;
  statusEl.classList.toggle("error", isError);
  statusEl.hidden = !message;
}

function setLoading(loading) {
  submitButton.disabled = loading;
  submitButton.textContent = loading
    ? "Checking…"
    : batchMode
      ? "Check the claims"
      : "Check the claim";
}

// Turn fetched pages into classified sources: drop the
// disambiguation pages, then sort each one against the claim.
// The full extract decides the sorting, the short quote is what
// the reader sees. A missing quote just leaves the reason line
// on its own, never an error. The last revision time says how
// fresh the article is, and a missing one just leaves the date
// out. A page with a thumbnail picture carries its address, so
// the card can show it next to the source, and a page without
// one renders exactly as before. classifyEvidenceForClaim works out from the claim itself
// whether it says "not", and flips the reading when it does,
// so a debunking article supports "The moon landings were not
// faked" instead of counting against it. Single checks and batch
// checks both come through here, and the copied verdict reads
// the same flipped reasons, because they travel with each
// classified source. The first page and the "show more" pages
// use this same sorting, so a later page can never be judged
// by different rules.
function classifyPages(pages, keywords, claim) {
  return pages
    .filter((page) => !isDisambiguationPage(page.title, page.extract))
    .map((page) => ({
      title: page.title,
      url: page.fullurl,
      extract: page.extract,
      snippet: shortenExtract(page.extract),
      updatedAt: pageUpdatedAt(page),
      thumbnail: sourceThumbnail(page),
      ...classifyEvidenceForClaim(page.extract, keywords, page.title, claim),
    }));
}

// Search Wikipedia for one claim and sort what comes back.
// Throws when Wikipedia cannot be reached, so the caller
// decides what to show. The paging that comes back remembers
// which query found anything, so the "show more" button can ask
// for the next page of the same search instead of starting over.
async function fetchAndClassify(claim) {
  const keywords = extractKeywords(claim);
  let searchResults = [];
  let usedQuery = "";
  let totalHits = null;
  // Try the full query first, then shorter ones, stopping at the
  // first that finds anything. A narrow query often misses, and a
  // shorter one finds the article.
  for (const query of searchQueryFallbacks(claim)) {
    const page = await searchWikipedia(query);
    searchResults = page.results;
    totalHits = page.totalHits;
    if (searchResults.length > 0) {
      usedQuery = query;
      break;
    }
  }

  if (searchResults.length === 0) {
    return { verdict: summarizeVerdict([]), classified: [], paging: null };
  }

  const titles = searchResults.map((r) => r.title);
  const pages = await fetchExtracts(titles);
  const classified = classifyPages(pages, keywords, claim);

  return {
    verdict: summarizeVerdict(classified),
    classified,
    paging: {
      query: usedQuery,
      offset: 0,
      pageSize: SEARCH_PAGE_SIZE,
      totalHits,
      claim,
      keywords,
    },
  };
}

async function checkClaim(claim) {
  setLoading(true);
  resultsEl.innerHTML = "";
  // A fresh check starts the filter back on All.
  filterByGroup.clear();
  setStatus("Searching Wikipedia for evidence…");

  // Put the claim in the address bar so the link can be shared.
  // replaceState keeps it out of the back button history.
  history.replaceState(null, "", encodeClaimInHash(claim));

  try {
    const { verdict, classified, paging } = await fetchAndClassify(claim);
    setStatus("");
    renderVerdict(claim, verdict, classified, paging);
    recordHistory(claim, verdict.label);
  } catch (error) {
    setStatus(
      "Could not reach Wikipedia right now. Check your connection and try again.",
      true
    );
    console.error(error);
  } finally {
    setLoading(false);
  }
}

// Check several claims, one after another, in the order pasted.
// A claim Wikipedia will not answer for gets a plain "could not
// check" note instead of stopping the whole batch.
async function checkBatch(claims) {
  setLoading(true);
  resultsEl.innerHTML = "";
  // A fresh batch starts the filters back on All and with just
  // the first row open.
  filterByGroup.clear();
  openBatchItems.clear();
  openBatchItems.add(0);

  // Put the whole batch in the address bar so the link can be
  // shared, the same as a single claim. replaceState keeps it
  // out of the back button history.
  history.replaceState(
    null,
    "",
    encodeClaimsInHash(claims) || window.location.pathname
  );

  const results = [];
  try {
    for (let i = 0; i < claims.length; i += 1) {
      setStatus(`Checking claim ${i + 1} of ${claims.length}…`);
      try {
        const { verdict, classified, paging } = await fetchAndClassify(claims[i]);
        results.push({ claim: claims[i], verdict, classified, paging });
      } catch (error) {
        console.error(error);
        results.push({
          claim: claims[i],
          verdict: {
            label: "Could not check this one",
            detail:
              "Wikipedia did not answer for this claim. Check your connection and try it on its own.",
          },
          classified: [],
          paging: null,
        });
      }
    }
    setStatus("");
    renderBatch(results);
    // Record last claim first, so the first claim pasted ends up
    // at the top of the recent checks list.
    for (let i = results.length - 1; i >= 0; i -= 1) {
      recordHistory(results[i].claim, results[i].verdict.label);
    }
  } finally {
    setLoading(false);
  }
}

// Search Wikipedia for a query, one page at a time. The first
// page starts at offset 0, the next page starts where the last
// one ended, so the "show more" button can ask for the next five
// without seeing the same articles again. The total match count
// comes back with the page, so the button knows when there is
// nothing left to ask for. A missing total gives back null, and
// the button stays hidden rather than fetching blind.
async function searchWikipedia(query, offset = 0) {
  const from = Math.max(0, Number(offset) || 0);
  const url =
    `${apiBase()}&action=query&list=search` +
    `&srsearch=${encodeURIComponent(query)}&srlimit=${SEARCH_PAGE_SIZE}` +
    (from > 0 ? `&sroffset=${from}` : "");
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error(`Wikipedia search failed (${response.status})`);
  const data = await response.json();
  const searchinfo = (data.query && data.query.searchinfo) || {};
  const total = Number(searchinfo.totalhits);
  return {
    results: (data.query && data.query.search) || [],
    totalHits: Number.isFinite(total) ? total : null,
  };
}

async function fetchExtracts(titles) {
  // revisions rides along on the same call, so the last edit time
  // costs no extra request. rvlimit=1 keeps just the latest one.
  // pageimages rides along too, so each article can carry a small
  // thumbnail picture, pithumbsize=200 keeps it small.
  const url =
    `${apiBase()}&action=query&prop=extracts|info|revisions|pageimages&exintro&explaintext&inprop=url&rvprop=timestamp&rvlimit=1&pithumbsize=200` +
    `&titles=${encodeURIComponent(titles.join("|"))}`;
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error(`Wikipedia lookup failed (${response.status})`);
  const data = await response.json();
  const pages = (data.query && data.query.pages) || {};
  // Wikipedia hands the pages back keyed by page id, which sorts
  // by id, not by how well each article matches the search. Put
  // them back in search order, so the closest match is shown
  // first. A page Wikipedia says is missing is dropped, but a
  // real article with no extract stays in the list: the reason
  // line stands on its own, the way the README says it does.
  const usable = Object.values(pages).filter((p) => !("missing" in p));
  return orderPagesByTitles(usable, titles);
}

const STANCE_LABEL = {
  supports: "Lines up with the claim",
  questions: "Pushes back on the claim",
  related: "Related background",
};

function escapeHtml(text) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// The source cards, shared by the single check and the batch.
// Same verdict labels, same reason lines, same links. The short
// quote from the article sits under the reason line, in small
// muted text, so the reader sees the article's own words. When
// there is no quote, the reason line stands on its own. Under the
// quote, the date the article was last updated, when Wikipedia
// gives one, so the reader can tell fresh evidence from a page
// nobody has touched in years. A small picture sits on the left
// of each source when Wikipedia has one, loaded lazily, and a
// broken picture just disappears instead of showing a broken
// icon. A source with no picture looks exactly as it did before.
// The stance filter only changes which cards show, it never
// changes the cards themselves.
function evidenceCards(classified, stance = "all") {
  const shown = filterSourcesByStance(classified, stance);
  if (shown.length === 0) {
    return `<p class="no-sources">No sources in this group.</p>`;
  }
  return shown
    .map((item) => {
      const updated = updatedLine(item.updatedAt);
      const thumb = item.thumbnail
        ? `<img class="thumb" src="${escapeHtml(item.thumbnail)}" alt="${escapeHtml(item.title)}" loading="lazy" onerror="this.remove()">`
        : "";
      return `
      <article class="evidence ${item.stance}">
        ${thumb}
        <header>
          <h3>${escapeHtml(item.title)}</h3>
          <span class="stance">${STANCE_LABEL[item.stance]}</span>
        </header>
        <p class="why">${escapeHtml(explainStance(item))}</p>
        ${item.snippet ? `<p class="quote">“${escapeHtml(item.snippet)}”</p>` : ""}
        ${updated ? `<p class="updated">${escapeHtml(updated)}</p>` : ""}
        <a href="${item.url}" target="_blank" rel="noopener">Read on Wikipedia →</a>
      </article>`;
    })
    .join("");
}

// The filter buttons above a set of sources: All, Supporting,
// Questioning, Background, each with how many sources it holds.
// A stance with no sources in it is greyed out, so clicking it
// can never leave an empty list. Each set of sources gets its
// own buttons, so a batch result filters on its own. A fresh
// check starts the filter back on All, but loading more sources
// keeps the filter the reader already picked. The copy button
// reads the full list, never the filtered one, so what you copy
// is not affected by the filter.
const SOURCE_FILTERS = [
  { stance: "all", label: "All" },
  { stance: "supports", label: "Supporting" },
  { stance: "questions", label: "Questioning" },
  { stance: "related", label: "Background" },
];

// The full source list behind each filter group, keyed by the
// group id the buttons carry, so a click can re-render just
// that group's cards from the unfiltered list.
const evidenceGroups = new Map();

// The stance filter each group of sources is showing right now,
// keyed by the same group id, so loading more sources can
// rebuild the buttons and cards without dropping the reader
// back to All. A fresh check clears it, so a new check always
// starts on All.
const filterByGroup = new Map();

// Which batch rows are open right now, by their position in
// the batch, so loading more sources for one claim does not
// snap the rows back to only the first one open. A fresh batch
// starts with just the first row open.
const openBatchItems = new Set();

// The paging state behind each "Show more sources" button,
// keyed by the same group id, so the button can ask for the
// next page of the same search. A batch keeps one per claim.
const pagingByGroup = new Map();

// The batch results on the page right now, so loading more
// sources for one claim can refresh that claim's verdict and
// the batch summary from the longer list.
let currentBatchResults = [];

// The button under a set of sources that fetches the next page
// of Wikipedia results for the same claim. It only shows when
// Wikipedia says there are more matches to ask for, and it goes
// away once the last page is in.
function moreSourcesButton(groupId, paging) {
  if (
    !paging ||
    !hasMoreSearchResults(paging.offset, paging.pageSize, paging.totalHits)
  ) {
    return "";
  }
  return `<p class="more-sources"><button type="button" data-more-sources="${groupId}">Show more sources</button></p>`;
}

function evidenceGroup(classified, groupId) {
  if (classified.length === 0) return "";
  evidenceGroups.set(groupId, classified);
  const present = stancesPresent(classified);
  // Keep the filter the reader already picked for this group,
  // if it still has sources in it. A group with no saved filter
  // starts on All, as before.
  let stance = filterByGroup.get(groupId) || "all";
  if (stance !== "all" && !present.includes(stance)) stance = "all";
  const buttons = SOURCE_FILTERS.map(({ stance: filterStance, label }) => {
    const count = filterSourcesByStance(classified, filterStance).length;
    const disabled = filterStance !== "all" && !present.includes(filterStance);
    return `<button type="button" data-filter-group="${groupId}" data-stance="${filterStance}" aria-pressed="${filterStance === stance}" ${disabled ? "disabled" : ""}>${label} (${count})</button>`;
  }).join("");
  return `
    <div class="source-filters" role="group" aria-label="Show only some sources">
      ${buttons}
    </div>
    <div class="evidence-list" data-evidence-group="${groupId}">
      ${evidenceCards(classified, stance)}
    </div>`;
}

// One listener for every filter button on the page, old and new.
// The buttons are rebuilt with each render, so listening on the
// results container catches them all without rewiring.
resultsEl.addEventListener("click", (event) => {
  const button = event.target.closest("[data-stance]");
  if (!button || button.disabled) return;
  const groupId = button.dataset.filterGroup;
  const list = resultsEl.querySelector(
    `[data-evidence-group="${groupId}"]`
  );
  const classified = evidenceGroups.get(groupId);
  if (!list || !classified) return;
  resultsEl
    .querySelectorAll(`[data-filter-group="${groupId}"]`)
    .forEach((other) => {
      other.setAttribute("aria-pressed", String(other === button));
    });
  filterByGroup.set(groupId, button.dataset.stance);
  list.innerHTML = evidenceCards(classified, button.dataset.stance);
});

// One listener for every batch row heading on the page. The
// page remembers which rows are open, so loading more sources
// for one claim does not snap the rows back to the first one
// open. The click runs before the browser flips the row, so
// the new state is the opposite of the one the row has now.
resultsEl.addEventListener("click", (event) => {
  const summary = event.target.closest("summary");
  if (!summary) return;
  const details = summary.closest("details.batch-item");
  if (!details) return;
  const index = parseInt(details.dataset.batchIndex, 10);
  if (Number.isNaN(index)) return;
  if (details.open) {
    openBatchItems.delete(index);
  } else {
    openBatchItems.add(index);
  }
});

// One listener for every "Show more sources" button on the page,
// old and new. The button asks Wikipedia for the next page of
// results for the same claim, sorts them the same way as the
// first page, and adds the new ones to the list, so the reader
// can keep going when the first few are thin. The verdict, the
// counts and the copy text are worked out again from the longer
// list, and the button goes away once there is nothing left to
// fetch. A failed page leaves the list as it was, the button
// just stops spinning so the reader can try again.
resultsEl.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-more-sources]");
  if (!button || button.disabled) return;
  const groupId = button.dataset.moreSources;
  const paging = pagingByGroup.get(groupId);
  const classified = evidenceGroups.get(groupId);
  if (!paging || !classified) return;
  button.disabled = true;
  button.textContent = "Loading more sources…";
  try {
    const offset = nextSearchOffset(paging.offset, paging.pageSize);
    const page = await searchWikipedia(paging.query, offset);
    const shown = new Set(
      classified.map((item) => (item.title || "").trim().toLowerCase())
    );
    const freshTitles = page.results
      .map((result) => result.title)
      .filter((title) => title && !shown.has(title.trim().toLowerCase()));
    let fresh = [];
    if (freshTitles.length > 0) {
      const pages = await fetchExtracts(freshTitles);
      fresh = classifyPages(pages, paging.keywords, paging.claim);
    }
    const merged = mergeSources(classified, fresh);
    paging.offset = offset;
    paging.totalHits = page.totalHits;
    if (groupId === "single") {
      renderVerdict(paging.claim, summarizeVerdict(merged), merged, paging);
    } else {
      const index = parseInt(groupId.slice("batch-".length), 10);
      const result = currentBatchResults[index];
      if (!result) return;
      result.classified = merged;
      result.verdict = summarizeVerdict(merged);
      renderBatch(currentBatchResults);
    }
  } catch (error) {
    console.error(error);
    button.disabled = false;
    button.textContent = "Show more sources";
  }
});

function wireCopyButton(button, lines, idleLabel) {
  if (!button) return;
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      button.textContent = "Copied";
      setTimeout(() => {
        button.textContent = idleLabel;
      }, 2000);
    } catch {
      button.textContent = "Copy did not work, select the text instead";
    }
  });
}

// The button that copies the shareable link for the check on the
// page. The address bar already holds the claim, or the whole
// batch, in the hash, so this just copies the full address as it
// stands. It stays greyed out when there is no link to copy,
// which only happens when no check has put a claim in the address
// bar yet. Same clipboard approach as the verdict copy button,
// with the same kind of fallback when the clipboard is
// unavailable.
function wireCopyLinkButton(button) {
  if (!button) return;
  button.disabled = !window.location.hash;
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      button.textContent = "Copied";
      setTimeout(() => {
        button.textContent = "Copy link";
      }, 2000);
    } catch {
      button.textContent =
        "Copy did not work, copy the link from the address bar instead";
    }
  });
}

// The verdict box for one claim: the claim, the verdict, the
// thin-evidence note when the sources are thin, and the counts.
// It is kept apart from the rest of the render so the page can
// refresh it from a longer source list without rebuilding
// anything else by hand.
function verdictSection(claim, verdict, classified) {
  const supports = classified.filter((r) => r.stance === "supports").length;
  const questions = classified.filter((r) => r.stance === "questions").length;
  const thinNote = thinEvidenceNote(classified);
  return `
    <section class="verdict" aria-live="polite">
      <p class="verdict-claim">“${escapeHtml(claim)}”</p>
      <h2>${escapeHtml(verdict.label)}</h2>
      <p>${escapeHtml(verdict.detail)}</p>
      ${thinNote ? `<p class="thin-evidence">${escapeHtml(thinNote)}</p>` : ""}
      <p class="counts">${supports} source${supports === 1 ? "" : "s"} line up · ${questions} push back · ${classified.length} checked</p>
    </section>`;
}

function renderVerdict(claim, verdict, classified, paging) {
  evidenceGroups.clear();
  pagingByGroup.clear();
  currentBatchResults = [];
  if (paging) pagingByGroup.set("single", paging);

  resultsEl.innerHTML = `
    ${verdictSection(claim, verdict, classified)}
    ${evidenceGroup(classified, "single")}
    ${moreSourcesButton("single", paging)}
    <p class="disclaimer">Wikipedia is a starting point, not a judge. The verdict above is just a guide, the sources are the real answer. Read them before you share the claim.</p>
    <p class="share-hint">Want to send this check to someone? The Copy link button below copies the address, and it already holds the claim.</p>
    <p><button type="button" id="copy-verdict">Copy the verdict</button> <button type="button" id="copy-link">Copy link</button></p>`;

  wireCopyButton(
    document.getElementById("copy-verdict"),
    verdictCopyLines(claim, verdict, classified),
    "Copy the verdict"
  );
  wireCopyLinkButton(document.getElementById("copy-link"));
}

// The batch results: a compact list, one row per claim, with the
// verdict next to it. Open a row to see the same verdict detail
// and source cards as a single check. The first row starts open.
function renderBatch(results) {
  const totalSupports = results.reduce(
    (n, r) => n + r.classified.filter((c) => c.stance === "supports").length,
    0
  );
  const totalQuestions = results.reduce(
    (n, r) => n + r.classified.filter((c) => c.stance === "questions").length,
    0
  );
  evidenceGroups.clear();
  pagingByGroup.clear();
  currentBatchResults = results;
  results.forEach((result, i) => {
    if (result.paging) pagingByGroup.set(`batch-${i}`, result.paging);
  });

  const items = results
    .map((result, i) => {
      const thinNote = thinEvidenceNote(result.classified);
      return `
      <details class="batch-item" data-batch-index="${i}" ${openBatchItems.has(i) ? "open" : ""}>
        <summary>
          <span class="batch-claim">“${escapeHtml(result.claim)}”</span>
          <span class="batch-verdict">${escapeHtml(result.verdict.label)}</span>
        </summary>
        <p>${escapeHtml(result.verdict.detail)}</p>
        ${thinNote ? `<p class="thin-evidence">${escapeHtml(thinNote)}</p>` : ""}
        ${evidenceGroup(result.classified, `batch-${i}`)}
        ${moreSourcesButton(`batch-${i}`, result.paging)}
      </details>`;
    })
    .join("");

  resultsEl.innerHTML = `
    <section class="verdict" aria-live="polite">
      <h2>${results.length} claims checked</h2>
      <p class="batch-summary">${escapeHtml(batchSummary(results))}</p>
      <p class="counts">${totalSupports} source${totalSupports === 1 ? "" : "s"} line up · ${totalQuestions} push back · open a claim to see its sources</p>
    </section>
    ${items}
    <p class="disclaimer">Wikipedia is a starting point, not a judge. The verdicts above are just a guide, the sources are the real answer. Read them before you share the claims.</p>
    <p class="share-hint">Want to send these checks to someone? The Copy link button below copies the address, and it already holds the whole batch.</p>
    <p><button type="button" id="copy-verdict">Copy all the verdicts</button> <button type="button" id="copy-link">Copy link</button></p>`;

  const lines = batchCopyLines(results);
  wireCopyButton(
    document.getElementById("copy-verdict"),
    lines,
    "Copy all the verdicts"
  );
  wireCopyLinkButton(document.getElementById("copy-link"));
}
