import { loadAppSources } from "./helpers/app_sources.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import indexDataset from "../data/mafatih_index.json" with { type: "json" };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const INDEX_HTML = loadAppSources().combined;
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
      disabled: false,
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
      querySelector(sel) {
        if (sel === ".ofb-pill") {
          return this.children.find((c) => c.className && c.className.includes("ofb-pill")) || null;
        }
        return null;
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
    "#otherFilterBar": makeEl("div"),
    "#otherFilterCountBadge": makeEl("span"),
    "#otherActivePills": makeEl("div"),
    "#otherGrid": makeEl("div"),
    "#otherResultCount": makeEl("span"),
    "#loadMoreOtherBtn": makeEl("button"),
    "#otherSearchInput": makeEl("input"),
    "#clearOtherSearch": makeEl("button"),
    "#desktopCatList": makeEl("div"),
    "#desktopCatsTotal": makeEl("span"),
    "#filterTypeList": makeEl("div"),
    "#mobileCatList": makeEl("div"),
    "#filterApplyBtn": makeEl("button"),
    "#filterResetBtn": makeEl("button"),
    "#catModalRoot": Object.assign(makeEl("div"), { hidden: true }),
    "#openCatsBtn": makeEl("button"),
  };

  const announcements = [];
  let closedModalCount = 0;
  const sandbox = {
    domMap,
    announcements,
    FAVORITES_TAG: "المفضلة",
    state: {
      data: items,
      dataLoaded: true,
      otherTag: "الكل",
      otherType: "الكل",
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
    closeCatModal: () => {
      closedModalCount++;
      domMap["#catModalRoot"].hidden = true;
    },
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
      getClosedModalCount: () => closedModalCount,
      setDraft: (type, tag) => { filterSheetDraft = { type, tag }; },
      precomputeSearchFields,
      getOtherTags,
      getOtherTypes,
      getOtherTagsWithLiveCounts,
      renderFilterSheetOptions,
      applyFilterSheet,
      renderOtherFilterToolbar,
      renderOtherCategories,
      renderOtherDeeds,
      clearOtherActiveFilters,
      clearOtherSearchOnly,
      resetOtherDeedsFilters,
      isOtherDeedsItem,
    };
  `;
  vm.runInNewContext(code, sandbox);
  sandbox.moduleExports.precomputeSearchFields(items);
  return sandbox.moduleExports;
}

test("isOtherDeedsItem excludes id 387 and any entry whose execution_window.recurrence is not anytime", () => {
  const items = indexDataset.map((it) => ({ ...it }));
  const rt = loadOtherDeedsRuntime(items);
  const it387 = items.find((x) => x.id === 387);
  assert.ok(it387, "Expected id=387 in index");
  assert.equal(rt.isOtherDeedsItem(it387), false, "id=387 (23 Ramadan) must be excluded from Other Deeds");

  // Even if an entry had legacy undated temporal text, non-anytime execution_window.recurrence excludes it
  const legacyTimed = {
    id: 9998,
    title: "عمل مؤقت",
    type: "دعاء",
    temporal: "بدون تاريخ أو وقت محدد",
    entry_kind: "practice",
    content_status: "complete",
    execution_window: { recurrence: "annual", hijri_month: 9, hijri_day: 23, label_ar: "سنوي • ٢٣ رمضان" },
  };
  assert.equal(rt.isOtherDeedsItem(legacyTimed), false);
});

test("filter sheet computes live cross-faceted counts against search query and disables 0-match options", () => {
  const items = indexDataset.map((it) => ({ ...it }));
  const rt = loadOtherDeedsRuntime(items);

  rt.setDraft("أحراز وعوذات", "الكل");
  rt.renderFilterSheetOptions();

  const typeBtns = rt.domMap["#filterTypeList"].children;
  const occBtns = rt.domMap["#mobileCatList"].children;
  assert.ok(typeBtns.length > 1, "Expected Deed Type options in filter sheet");
  assert.ok(occBtns.length > 2, "Expected Occasion options in filter sheet");

  const activeTypeBtn = typeBtns.find((b) => b.dataset.value === "أحراز وعوذات");
  assert.ok(activeTypeBtn);
  assert.equal(activeTypeBtn.attrs["aria-pressed"], "true");

  // Occasions with 0 matches for 'أحراز وعوذات' must be disabled
  const liveTags = rt.getOtherTagsWithLiveCounts("", "أحراز وعوذات");
  const zeroTag = liveTags.find((t) => t.tag !== "الكل" && !t.isFavorites && t.count === 0);
  assert.ok(zeroTag, "Expected at least one occasion with 0 matches for أحراز وعوذات");
  const zeroBtn = occBtns.find((b) => b.dataset.value === zeroTag.tag);
  assert.equal(zeroBtn.disabled, true);
  assert.equal(zeroBtn.attrs["aria-disabled"], "true");

  // Live counts also respond to state.otherSearch
  rt.state.otherSearch = "الرزق";
  rt.setDraft("الكل", "الكل");
  rt.renderFilterSheetOptions();
  const searchTypes = rt.getOtherTypes("الرزق", "الكل");
  assert.ok(searchTypes[0].count > 0 && searchTypes[0].count < items.length);
  assert.equal(rt.domMap["#filterApplyBtn"].textContent, `عرض النتائج (${searchTypes[0].count})`);
});

test("applying type and occasion filters updates toolbar pills, badge count, and allows pill removal", () => {
  const items = indexDataset.map((it) => ({ ...it }));
  const rt = loadOtherDeedsRuntime(items);

  rt.setDraft("أحراز وعوذات", "الأحراز والعوذات");
  rt.applyFilterSheet();

  assert.equal(rt.state.otherType, "أحراز وعوذات");
  assert.equal(rt.state.otherTag, "الأحراز والعوذات");
  assert.equal(rt.domMap["#otherFilterCountBadge"].hidden, false);
  assert.equal(rt.domMap["#otherFilterCountBadge"].textContent, "2");

  const pills = rt.domMap["#otherActivePills"].children;
  assert.equal(pills.length, 2);
  assert.equal(pills[0].dataset.facet, "type");
  assert.equal(pills[1].dataset.facet, "tag");
  assert.ok(rt.domMap["#otherGrid"].children.length > 0);

  // Removing the type pill keeps the occasion filter active and updates badge to 1
  pills[0].onclick();
  assert.equal(rt.state.otherType, "الكل");
  assert.equal(rt.state.otherTag, "الأحراز والعوذات");
  assert.equal(rt.domMap["#otherFilterCountBadge"].textContent, "1");
  assert.equal(rt.domMap["#otherActivePills"].children.length, 1);

  // Removing the remaining pill hides the badge and shows default label
  rt.domMap["#otherActivePills"].children[0].onclick();
  assert.equal(rt.state.otherTag, "الكل");
  assert.equal(rt.domMap["#otherFilterCountBadge"].hidden, true);
  assert.equal(rt.domMap["#otherActivePills"].children[0].className, "ofb-empty-label");
});

test("renderOtherDeeds renders contextual Arabic empty-state with separate clear-filters, clear-search, and reset-all buttons", () => {
  const items = indexDataset.map((it) => ({ ...it }));
  const rt = loadOtherDeedsRuntime(items);

  rt.state.otherType = "أحراز وعوذات";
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

  const clearFiltersBtn = emptyCard.querySelectorById("otherEmptyClearFiltersBtn");
  const clearSearchBtn = emptyCard.querySelectorById("otherEmptyClearSearchBtn");
  const resetBtn = emptyCard.querySelectorById("otherEmptyResetBtn");
  assert.ok(clearFiltersBtn, "Expected #otherEmptyClearFiltersBtn");
  assert.ok(clearSearchBtn, "Expected #otherEmptyClearSearchBtn");
  assert.ok(resetBtn, "Expected #otherEmptyResetBtn");

  // Clear filters keeps search query intact
  clearFiltersBtn.onclick();
  assert.equal(rt.state.otherType, "الكل");
  assert.equal(rt.state.otherTag, "الكل");
  assert.equal(rt.state.otherSearch, "كلمةغيرموجودةإطلاقاً");

  // Re-apply a filter and test full reset
  rt.state.otherType = "أدعية";
  rt.renderOtherDeeds();
  const resetBtn2 = rt.domMap["#otherGrid"].children[0].querySelectorById("otherEmptyResetBtn");
  resetBtn2.onclick();
  assert.equal(rt.state.otherSearch, "");
  assert.equal(rt.state.otherType, "الكل");
  assert.equal(rt.state.otherTag, "الكل");
  assert.equal(rt.domMap["#otherSearchInput"].value, "");
  assert.equal(rt.domMap["#clearOtherSearch"].hidden, true);
  assert.ok(rt.domMap["#otherGrid"].children.length > 0);
});

test("other deeds surfaces pending_text practices sorted after complete entries with Arabic status badge and excludes structural_note entries", () => {
  const completeItem = {
    ...indexDataset.find((it) => it.entry_kind === "practice" && it.temporal === "بدون تاريخ أو وقت محدد"),
    id: 9101,
    title: "دعاء التوسل المكتمل للاختبار",
    content_status: "complete",
  };
  const pendingItem = {
    ...completeItem,
    id: 9102,
    title: "دعاء التوسل قيد التحقيق للاختبار",
    content_status: "pending_text",
  };
  const structuralItems = indexDataset
    .filter((it) => it.entry_kind === "structural_note")
    .map((it) => ({ ...it, temporal: "بدون تاريخ أو وقت محدد" }));

  // Put pending before complete and mix in all 4 structural_note entries
  const items = [pendingItem, ...structuralItems, completeItem];
  const rt = loadOtherDeedsRuntime(items);

  // Default listing: structural_note excluded, complete sorted before pending
  rt.renderOtherDeeds();
  assert.equal(rt.domMap["#otherResultCount"].textContent, "2 عمل");
  const cards = rt.domMap["#otherGrid"].children;
  assert.equal(cards.length, 2);
  assert.match(cards[0].children[0].innerHTML, /دعاء التوسل المكتمل للاختبار/);
  assert.doesNotMatch(cards[0].children[0].innerHTML, /النص قيد التحقيق/);
  assert.match(cards[1].children[0].innerHTML, /دعاء التوسل قيد التحقيق للاختبار/);
  assert.match(cards[1].children[0].innerHTML, /النص قيد التحقيق/);

  // Searching for a pending-only term returns it with badge instead of false empty state
  rt.state.otherSearch = "قيد التحقيق للاختبار";
  rt.renderOtherDeeds();
  assert.equal(rt.domMap["#otherResultCount"].textContent, "1 عمل");
  const searchCards = rt.domMap["#otherGrid"].children;
  assert.equal(searchCards.length, 1);
  assert.match(searchCards[0].children[0].innerHTML, /دعاء التوسل قيد التحقيق للاختبار/);
  assert.match(searchCards[0].children[0].innerHTML, /النص قيد التحقيق/);

  // Searching across both keeps complete ahead of pending
  rt.state.otherSearch = "دعاء التوسل";
  rt.renderOtherDeeds();
  assert.equal(rt.domMap["#otherResultCount"].textContent, "2 عمل");
  assert.match(rt.domMap["#otherGrid"].children[0].children[0].innerHTML, /المكتمل/);
  assert.match(rt.domMap["#otherGrid"].children[1].children[0].innerHTML, /النص قيد التحقيق/);

  // Tag and type counts reflect both displayable practices and exclude structural_note entries
  assert.equal(rt.getOtherTags()[0].count, 2);
  assert.equal(rt.getOtherTypes("", "الكل")[0].count, 2);
});

test("sw.js bumps CACHE_NAME to mafatih-m3-v33 or newer", () => {
  const m = SW_JS.match(/const\s+CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(m, "Could not parse CACHE_NAME in sw.js");
  assert.ok(Number(m[1]) >= 33, `Expected CACHE_NAME >= v33, got v${m[1]}`);
});
