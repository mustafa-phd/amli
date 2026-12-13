import { loadAppSources } from "./helpers/app_sources.js";
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import indexDataset from "../data/mafatih_index.json" with { type: "json" };

const SOURCES = loadAppSources();
const INDEX_HTML = SOURCES.combined;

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
    oninput: null,
    get innerHTML() {
      return htmlVal;
    },
    set innerHTML(v) {
      htmlVal = String(v);
      this.children = [];
    },
    setAttribute(k, v) {
      this.attrs[k] = String(v);
    },
    getAttribute(k) {
      return this.attrs[k];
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
  };
  return el;
}

function loadSearchRuntime(items) {
  const predStart = INDEX_HTML.indexOf("function isPublishablePractice(");
  const predEnd = INDEX_HTML.indexOf("function resolveAnchorTime(");
  const searchStart = INDEX_HTML.indexOf("function normAr(");
  const searchEnd = INDEX_HTML.indexOf("function renderDataPending(");
  const calStart = INDEX_HTML.indexOf("function renderDayOccasions(");
  const calEnd = INDEX_HTML.indexOf('$("#calPrev").onclick =');
  const otherStart = INDEX_HTML.indexOf("function getOtherTags(");
  const otherEnd = INDEX_HTML.indexOf("function buildNiyyahText(");

  assert.ok(predStart !== -1 && predEnd > predStart);
  assert.ok(searchStart !== -1 && searchEnd > searchStart);
  assert.ok(calStart !== -1 && calEnd > calStart);
  assert.ok(otherStart !== -1 && otherEnd > otherStart);

  const domMap = {
    "#dayOccTitle": makeEl("h2"),
    "#dayOccList": makeEl("div"),
    "#loadMoreCalBtn": Object.assign(makeEl("button"), { hidden: true }),
    "#calSearchInput": makeEl("input"),
    "#clearCalSearch": Object.assign(makeEl("button"), { hidden: true }),
    "#otherFilterBar": makeEl("div"),
    "#otherFilterCountBadge": Object.assign(makeEl("span"), { hidden: true }),
    "#otherActivePills": makeEl("div"),
    "#otherScopeToggle": Object.assign(makeEl("button"), { hidden: true }),
    "#otherGrid": makeEl("div"),
    "#otherResultCount": makeEl("span"),
    "#loadMoreOtherBtn": Object.assign(makeEl("button"), { hidden: true }),
    "#otherSearchInput": makeEl("input"),
    "#clearOtherSearch": Object.assign(makeEl("button"), { hidden: true }),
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
  const sandbox = {
    domMap,
    announcements,
    FAVORITES_TAG: "المفضلة",
    HIJRI_MONTHS: [
      "محرم", "صفر", "ربيع الأول", "ربيع الثاني",
      "جمادى الأولى", "جمادى الآخرة", "رجب", "شعبان",
      "رمضان", "شوال", "ذو القعدة", "ذو الحجة",
    ],
    state: {
      data: items,
      dataLoaded: true,
      hijri: { year: 1448, month: 7, day: 1 },
      selectedDay: { year: 1448, month: 7, day: 1 },
      calSearch: "",
      calSearchLimit: 20,
      otherTag: "الكل",
      otherType: "الكل",
      otherSearch: "",
      otherSearchAllCatalog: true,
      otherLimit: 40,
      bookmarks: [],
      timingWindows: null,
    },
    $: (sel) => domMap[sel] || makeEl("div"),
    document: { createElement: makeEl },
    getDayMatches: () => ({ items: [], occIds: new Set() }),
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
      domMap["#catModalRoot"].hidden = true;
    },
    hideAndMoveFocus: (el) => {
      if (el) el.hidden = true;
    },
    toast: () => {},
    announceStatus: (msg) => announcements.push(msg),
    setTimeout: (fn) => {
      fn();
      return 1;
    },
    clearTimeout: () => {},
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
    ${INDEX_HTML.slice(calStart, calEnd)}
    ${INDEX_HTML.slice(otherStart, otherEnd)}
    moduleExports = {
      state,
      domMap,
      announcements,
      precomputeSearchFields,
      isOtherDeedsItem,
      isOtherCatalogSearchActive,
      getTemporalBadgeLabel,
      renderDayOccasions,
      renderOtherDeeds,
      renderOtherCategories,
      clearOtherSearchOnly,
      resetOtherDeedsFilters,
      createLibCard,
    };
  `;
  vm.runInNewContext(code, sandbox);
  sandbox.moduleExports.precomputeSearchFields(items);
  return sandbox.moduleExports;
}

test("Other Deeds search spans all publishable practices by default and renders temporal badges", () => {
  const items = indexDataset.map((it) => ({ ...it }));
  const rt = loadSearchRuntime(items);

  // Empty query preserves default undated browsing and keeps scope chip hidden
  rt.renderOtherDeeds();
  const undatedCount = items.filter((it) => rt.isOtherDeedsItem(it)).length;
  assert.equal(rt.domMap["#otherResultCount"].textContent, `${undatedCount} عمل`);
  assert.equal(rt.domMap["#otherScopeToggle"].hidden, true);

  // Searching timed/seasonal practices returns them with expected temporal badges
  const cases = [
    { query: "دعاء كميل", expectedTitle: /دعاء كميل/, expectedBadge: "أسبوعي" },
    { query: "زيارة عاشوراء", expectedTitle: /عاشوراء/, expectedBadge: "سنوي" },
    { query: "دعاء العهد", expectedTitle: /دعاء العهد/, expectedBadge: "يومي" },
  ];

  for (const { query, expectedTitle, expectedBadge } of cases) {
    rt.domMap["#otherSearchInput"].oninput({ target: { value: query } });
    assert.equal(rt.state.otherSearchAllCatalog, true);
    assert.equal(rt.domMap["#otherScopeToggle"].hidden, false);
    assert.equal(rt.domMap["#otherScopeToggle"].textContent, "كل مفاتيح الجنان");
    assert.equal(rt.domMap["#otherScopeToggle"].getAttribute("aria-pressed"), "true");

    const cards = rt.domMap["#otherGrid"].children;
    assert.ok(cards.length >= 1, `Expected matches for ${query}`);
    const firstHtml = cards[0].children[0].innerHTML;
    assert.match(firstHtml, expectedTitle, `Expected primary match for ${query}`);
    assert.match(firstHtml, new RegExp(`temporal-pill">${expectedBadge}<`), `Expected ${expectedBadge} badge for ${query}`);
  }
});

test("toggling #otherScopeToggle switches back to undated-only filtering and resets to all-catalog when cleared", () => {
  const items = indexDataset.map((it) => ({ ...it }));
  const rt = loadSearchRuntime(items);

  rt.domMap["#otherSearchInput"].oninput({ target: { value: "دعاء كميل" } });
  assert.equal(rt.domMap["#otherResultCount"].textContent, "1 عمل");

  // Toggle to undated-only
  rt.domMap["#otherScopeToggle"].onclick();
  assert.equal(rt.state.otherSearchAllCatalog, false);
  assert.equal(rt.domMap["#otherScopeToggle"].textContent, "الأعمال المطلقة فقط");
  assert.equal(rt.domMap["#otherScopeToggle"].getAttribute("aria-pressed"), "false");
  assert.equal(rt.domMap["#otherResultCount"].textContent, "0 عمل");

  // Toggle back to all-catalog
  rt.domMap["#otherScopeToggle"].onclick();
  assert.equal(rt.state.otherSearchAllCatalog, true);
  assert.equal(rt.domMap["#otherResultCount"].textContent, "1 عمل");

  // Toggle off again, then clear search -> resets scope back to true for next query
  rt.domMap["#otherScopeToggle"].onclick();
  assert.equal(rt.state.otherSearchAllCatalog, false);
  rt.domMap["#clearOtherSearch"].onclick();
  assert.equal(rt.state.otherSearchAllCatalog, true);
  assert.equal(rt.domMap["#otherScopeToggle"].hidden, true);
});

test("Calendar search paginates beyond 20 items via #loadMoreCalBtn, announces uncapped total, and resets on input/clear", () => {
  const items = indexDataset.map((it) => ({ ...it }));
  const rt = loadSearchRuntime(items);

  rt.domMap["#calSearchInput"].oninput({ target: { value: "دعاء التوسل" } });
  const initialCards = rt.domMap["#dayOccList"].children.length;
  assert.equal(initialCards, 20, "Calendar search should render 20 non-day matches initially");
  assert.equal(rt.domMap["#loadMoreCalBtn"].hidden, false, "Expected #loadMoreCalBtn to be visible");

  const lastAnnouncement = rt.announcements[rt.announcements.length - 1];
  const match = lastAnnouncement.match(/(\d+)/);
  assert.ok(match, `Expected numeric count in announcement: ${lastAnnouncement}`);
  const totalMatches = Number(match[1]);
  assert.ok(totalMatches > 20, `Expected >20 matches for دعاء التوسل, got ${totalMatches}`);
  assert.equal(rt.domMap["#dayOccTitle"].textContent, `نتائج البحث (${totalMatches})`);

  // Click load more until all matches are shown
  let clicks = 0;
  while (!rt.domMap["#loadMoreCalBtn"].hidden && clicks < 10) {
    rt.domMap["#loadMoreCalBtn"].onclick();
    clicks++;
  }
  assert.ok(clicks >= 1);
  assert.equal(rt.domMap["#loadMoreCalBtn"].hidden, true);
  assert.equal(rt.domMap["#dayOccList"].children.length, totalMatches);

  // Clearing search resets calSearchLimit to 20 and hides button
  rt.domMap["#clearCalSearch"].onclick();
  assert.equal(rt.state.calSearchLimit, 20);
  assert.equal(rt.domMap["#loadMoreCalBtn"].hidden, true);

  // Typing a new query also resets calSearchLimit to 20
  rt.state.calSearchLimit = 60;
  rt.domMap["#calSearchInput"].oninput({ target: { value: "دعاء التوسل" } });
  assert.equal(rt.state.calSearchLimit, 20);
  assert.equal(rt.domMap["#dayOccList"].children.length, 20);
});
