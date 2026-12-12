import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import indexDataset from "../data/mafatih_index.json" with { type: "json" };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const INDEX_HTML = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const SW_JS = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");

function loadOtherDeedsRuntime(items) {
  const predStart = INDEX_HTML.indexOf("function isPublishablePractice(");
  const predEnd = INDEX_HTML.indexOf("function resolveAnchorTime(");
  const searchStart = INDEX_HTML.indexOf("function normAr(");
  const searchEnd = INDEX_HTML.indexOf("function renderDataPending(");
  const tagsStart = INDEX_HTML.indexOf("function getOtherTags(");
  const tagsEnd = INDEX_HTML.indexOf("const debouncedRenderOtherDeeds =");
  const cardStart = INDEX_HTML.indexOf("function createLibCard(");
  const cardEnd = INDEX_HTML.indexOf("function buildNiyyahText(");

  assert.ok(predStart !== -1 && predEnd > predStart);
  assert.ok(searchStart !== -1 && searchEnd > searchStart);
  assert.ok(tagsStart !== -1 && tagsEnd > tagsStart);
  assert.ok(cardStart !== -1 && cardEnd > cardStart);

  function makeEl(tag) {
    let htmlVal = "";
    const el = {
      tagName: tag.toUpperCase(),
      id: "",
      className: "",
      type: "",
      value: "",
      textContent: "",
      hidden: false,
      focused: false,
      dataset: {},
      attrs: {},
      children: [],
      onclick: null,
      get innerHTML() {
        return htmlVal;
      },
      set innerHTML(v) {
        htmlVal = String(v);
        this.children = [];
      },
      setAttribute(k, v) {
        this.attrs[k] = v;
      },
      appendChild(child) {
        this.children.push(child);
        return child;
      },
      focus() {
        this.focused = true;
      },
      querySelectorById(targetId) {
        if (this.id === targetId) return this;
        for (const child of this.children) {
          if (child && typeof child.querySelectorById === "function") {
            const found = child.querySelectorById(targetId);
            if (found) return found;
          }
        }
        return null;
      },
    };
    return el;
  }

  const domMap = {
    "#otherTagChips": makeEl("div"),
    "#otherGrid": makeEl("div"),
    "#otherResultCount": makeEl("span"),
    "#loadMoreOtherBtn": makeEl("button"),
    "#otherSearchInput": makeEl("input"),
    "#clearOtherSearch": makeEl("button"),
    "#desktopCatList": makeEl("div"),
    "#desktopCatsTotal": makeEl("span"),
    "#mobileCatList": makeEl("div"),
    "#otherActiveTag": makeEl("span"),
    "#otherResetTagBtn": makeEl("button"),
    "#openCatsBtn": makeEl("button"),
  };

  const announcements = [];
  const sandbox = {
    domMap,
    announcements,
    FAVORITES_TAG: "المفضلة",
    state: {
      data: items,
      dataLoaded: true,
      otherTag: "الكل",
      otherSearch: "",
      otherLimit: 40,
      bookmarks: [],
      hijri: { year: 1448, month: 7, day: 1 },
      timingWindows: null,
    },
    $: (sel) => domMap[sel] || makeEl("div"),
    document: { createElement: makeEl },
    getHijriDateKey: () => "1448-07-01",
    getItemAccordionCount: () => 1,
    getItemProgress: () => ({ done: false, steps: [] }),
    renderVerificationBadgeHtml: () => "",
    renderProgressBadgeHtml: () => "",
    renderDataPending: () => {},
    getCompletionAriaLabel: (t) => t,
    ic: (name) => `<svg data-ic="${name}"></svg>`,
    openItemModal: () => {},
    toggleItemCompleteAll: () => ({ done: false }),
    syncProgressViews: () => {},
    closeCatModal: () => {},
    hideAndMoveFocus: (el) => {
      if (el) el.hidden = true;
    },
    toast: () => {},
    announceStatus: (msg) => announcements.push(msg),
    debounce: (fn) => {
      const wrapped = (...args) => fn(...args);
      wrapped.cancel = () => {};
      return wrapped;
    },
    moduleExports: null,
  };

  const code = `
    ${INDEX_HTML.slice(predStart, predEnd)}
    ${INDEX_HTML.slice(searchStart, searchEnd)}
    ${INDEX_HTML.slice(tagsStart, tagsEnd)}
    ${INDEX_HTML.slice(cardStart, cardEnd)}
    moduleExports = {
      state,
      domMap,
      announcements,
      MAX_OTHER_TAG_CHIPS,
      precomputeSearchFields,
      getOtherTags,
      getOtherTagsWithFavorites,
      getVisibleOtherTagChips,
      renderOtherTagChips,
      renderOtherCategories,
      renderOtherDeeds,
      resetOtherDeedsFilters,
    };
  `;
  vm.runInNewContext(code, sandbox);
  sandbox.moduleExports.precomputeSearchFields(items);
  return sandbox.moduleExports;
}

test("#otherTagChips caps visible chips at 10 and preserves active shelf selection from full category list", () => {
  const items = indexDataset.map((it) => ({ ...it }));
  const rt = loadOtherDeedsRuntime(items);

  rt.renderOtherCategories();
  const chips = rt.domMap["#otherTagChips"].children;
  assert.ok(chips.length <= 10, `Expected <= 10 chips, got ${chips.length}`);
  assert.equal(chips.length, 10);
  assert.equal(chips[0].dataset.tag, "الكل");
  assert.equal(chips[0].attrs["aria-pressed"], "true");

  // Full desktop and mobile category lists still include all categories
  const allTags = rt.getOtherTagsWithFavorites();
  assert.equal(rt.domMap["#desktopCatList"].children.length, allTags.length);
  assert.equal(rt.domMap["#mobileCatList"].children.length, allTags.length);

  // Selecting a shelf beyond the first 10 swaps it into the visible chip rail
  const tailTag = allTags[allTags.length - 1].tag;
  rt.state.otherTag = tailTag;
  rt.renderOtherCategories();
  const updatedChips = rt.domMap["#otherTagChips"].children;
  assert.equal(updatedChips.length, 10);
  const activeChip = updatedChips.find((c) => c.dataset.tag === tailTag);
  assert.ok(activeChip, `Expected active shelf '${tailTag}' to appear in #otherTagChips`);
  assert.equal(activeChip.attrs["aria-pressed"], "true");
});

test("renderOtherDeeds renders Arabic empty-state card with one-tap reset button that restores default list", () => {
  const items = indexDataset.map((it) => ({ ...it }));
  const rt = loadOtherDeedsRuntime(items);

  rt.state.otherTag = "الزيارات";
  rt.state.otherSearch = "كلمةغيرموجودةإطلاقاً";
  rt.domMap["#otherSearchInput"].value = rt.state.otherSearch;
  rt.domMap["#clearOtherSearch"].hidden = false;

  rt.renderOtherDeeds();
  assert.equal(rt.domMap["#otherResultCount"].textContent, "0 عمل");
  assert.equal(rt.domMap["#otherGrid"].children.length, 1);

  const emptyCard = rt.domMap["#otherGrid"].children[0];
  assert.equal(emptyCard.className, "other-empty");
  assert.equal(emptyCard.attrs.role, "status");

  const resetBtn = emptyCard.querySelectorById("otherEmptyResetBtn");
  assert.ok(resetBtn, "Expected #otherEmptyResetBtn inside empty-state card");
  assert.equal(typeof resetBtn.onclick, "function");

  // One-tap reset restores search, tag, input, focus, and deed cards
  resetBtn.onclick();
  assert.equal(rt.state.otherSearch, "");
  assert.equal(rt.state.otherTag, "الكل");
  assert.equal(rt.domMap["#otherSearchInput"].value, "");
  assert.equal(rt.domMap["#clearOtherSearch"].hidden, true);
  assert.equal(rt.domMap["#otherSearchInput"].focused, true);
  assert.ok(rt.domMap["#otherGrid"].children.length > 0, "Expected deeds to render after reset");
  assert.ok(rt.announcements.some((m) => m.includes("إعادة ضبط")));
});

test("sw.js bumps CACHE_NAME to mafatih-m3-v32 or newer", () => {
  const m = SW_JS.match(/const\s+CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(m, "Could not parse CACHE_NAME in sw.js");
  assert.ok(Number(m[1]) >= 32, `Expected CACHE_NAME >= v32, got v${m[1]}`);
});
