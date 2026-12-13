import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { loadAppSources } from "./helpers/app_sources.js";
import indexDataset from "../data/mafatih_index.json" with { type: "json" };

const { html: RAW_HTML, js: APP_JS } = loadAppSources();

function loadGlobalSearchRuntime(items) {
  const predStart = APP_JS.indexOf("function isPublishablePractice(");
  const predEnd = APP_JS.indexOf("function resolveAnchorTime(");
  const searchStart = APP_JS.indexOf("function normAr(");
  const searchEnd = APP_JS.indexOf("function renderDataPending(");
  const dayStart = APP_JS.indexOf("function renderDayOccasions(");
  const dayEnd = APP_JS.indexOf("const debouncedRenderDayOccasions =");

  assert.ok(predStart !== -1 && predEnd > predStart, "Expected predicate block");
  assert.ok(searchStart !== -1 && searchEnd > searchStart, "Expected search block");
  assert.ok(dayStart !== -1 && dayEnd > dayStart, "Expected renderDayOccasions block");

  function makeEl(tag) {
    let htmlVal = "";
    return {
      tagName: tag.toUpperCase(),
      id: "",
      className: "",
      textContent: "",
      hidden: false,
      children: [],
      get innerHTML() {
        return htmlVal;
      },
      set innerHTML(v) {
        htmlVal = String(v);
        this.children = [];
      },
      appendChild(child) {
        this.children.push(child);
        return child;
      },
    };
  }

  const domMap = {
    "#dayOccTitle": makeEl("h2"),
    "#dayOccList": makeEl("div"),
    "#calSearchMeta": makeEl("span"),
    "#loadMoreCalBtn": makeEl("button"),
    "#calSearchInput": makeEl("input"),
  };
  const announcements = [];

  const sandbox = {
    domMap,
    announcements,
    HIJRI_MONTHS: [
      "محرم", "صفر", "ربيع الأول", "ربيع الآخر",
      "جمادى الأولى", "جمادى الآخرة", "رجب", "شعبان",
      "رمضان", "شوال", "ذو القعدة", "ذو الحجة",
    ],
    state: {
      data: items.map((it) => ({ ...it })),
      dataLoaded: true,
      hijri: { year: 1448, month: 7, day: 1 },
      selectedDay: { year: 1448, month: 7, day: 1 },
      calSearch: "",
      calSearchLimit: 25,
      globalSearch: "",
      globalSearchTemporal: "all",
      globalSearchLimit: 25,
    },
    $: (sel) => domMap[sel] || makeEl("div"),
    document: { createElement: makeEl },
    getDayMatches: () => ({ items: [], occIds: new Set() }),
    createLibCard: (it, halfFocus) => ({ id: it.id, title: it.title, halfFocus }),
    renderDataPending: () => {},
    announceStatus: (msg) => announcements.push(msg),
    hideAndMoveFocus: (ctrl) => {
      if (ctrl) ctrl.hidden = true;
    },
  };

  vm.createContext(sandbox);
  vm.runInContext(APP_JS.slice(predStart, predEnd), sandbox);
  vm.runInContext(APP_JS.slice(searchStart, searchEnd), sandbox);
  vm.runInContext(APP_JS.slice(dayStart, dayEnd), sandbox);
  sandbox.precomputeSearchFields(sandbox.state.data);
  return sandbox;
}

test("index.html wires #globalSearchBtn and #globalSearchModalRoot with required ARIA attributes and temporal chips", () => {
  assert.match(
    RAW_HTML,
    /id="globalSearchBtn"[^>]*aria-haspopup="dialog"[^>]*aria-controls="globalSearchModalRoot"/,
    "Expected #globalSearchBtn in #appBar with aria-haspopup='dialog' and aria-controls='globalSearchModalRoot'"
  );
  assert.match(RAW_HTML, /id="globalSearchModalRoot"[^>]*hidden/, "Expected #globalSearchModalRoot hidden by default");
  assert.match(RAW_HTML, /id="globalSearchDialog"[^>]*role="dialog"[^>]*aria-modal="true"/);
  assert.match(RAW_HTML, /id="globalSearchInput"/);
  assert.match(RAW_HTML, /id="globalSearchLoadMoreBtn"/);
  assert.match(RAW_HTML, /id="loadMoreCalBtn"/);
  for (const chip of ["الكل", "يومي", "أسبوعي", "سنوي", "مطلق"]) {
    assert.ok(RAW_HTML.includes(`>${chip}</button>`), `Expected temporal filter chip '${chip}'`);
  }
});

test("app.js registers #globalSearchModalRoot in isAnyOverlayOpen and launches openItemReader from result cards", () => {
  const overlayIdx = APP_JS.indexOf("function isAnyOverlayOpen()");
  const overlayBlock = APP_JS.slice(overlayIdx, overlayIdx + 450);
  assert.match(overlayBlock, /globalSearchModalRoot/, "isAnyOverlayOpen must check #globalSearchModalRoot");
  assert.match(APP_JS, /openItemReader\(it, \{ dateObj: state\.hijri, triggerEl: btn \}\)/);
  assert.doesNotMatch(APP_JS, /notInDay\s*=\s*matches\.filter\([^)]+\)\.slice\(0,\s*20\)/, "Silent .slice(0, 20) cap must be removed");
});

test("precomputeSearchFields populates _sGlobal and global search finds primary publishable practices with accurate temporal badges", () => {
  const rt = loadGlobalSearchRuntime(indexDataset);
  const publishableCount = indexDataset.filter((it) => rt.isPublishablePractice(it)).length;
  assert.ok(publishableCount >= 446, `Expected at least 446 publishable practices, got ${publishableCount}`);
  assert.equal(rt.getGlobalSearchMatches("", "all").length, publishableCount);

  for (const it of rt.state.data) {
    assert.equal(typeof it._sGlobal, "string");
    assert.ok(it._sGlobal.length > 0, `Expected non-empty _sGlobal for item ${it.id}`);
  }

  const kumayl = rt.getGlobalSearchMatches("دعاء كميل", "all");
  assert.ok(kumayl.length >= 1, "Expected matches for دعاء كميل");
  assert.equal(kumayl[0].title, "دعاء كميل");
  assert.equal(rt.getItemTemporalCategory(kumayl[0]), "weekly");
  assert.equal(rt.getItemTemporalLabel(kumayl[0]), "أسبوعي");

  const ashura = rt.getGlobalSearchMatches("زيارة عاشوراء", "all");
  assert.ok(ashura.length >= 1, "Expected matches for زيارة عاشوراء");
  assert.equal(ashura[0].id, 263);
  assert.equal(rt.getItemTemporalCategory(ashura[0]), "annual");
  assert.equal(rt.getItemTemporalLabel(ashura[0]), "سنوي");

  const ahd = rt.getGlobalSearchMatches("دعاء العهد", "all");
  assert.ok(ahd.length >= 1, "Expected matches for دعاء العهد");
  assert.equal(ahd[0].id, 433);
  assert.equal(rt.getItemTemporalCategory(ahd[0]), "daily");
  assert.equal(rt.getItemTemporalLabel(ahd[0]), "يومي");
});

test("temporal filter chips partition publishable practices accurately and broad queries execute within 150ms without truncation", () => {
  const rt = loadGlobalSearchRuntime(indexDataset);

  const t0 = performance.now();
  const tawassul = rt.getGlobalSearchMatches("دعاء التوسل", "all");
  const elapsedMs = performance.now() - t0;

  assert.ok(tawassul.length >= 29, `Expected >=29 publishable matches for دعاء التوسل, got ${tawassul.length}`);
  assert.ok(elapsedMs < 150, `Expected global search to complete within 150ms, took ${elapsedMs.toFixed(2)}ms`);

  const ziyaraAll = rt.getGlobalSearchMatches("زيارة", "all");
  const ziyaraAnytime = rt.getGlobalSearchMatches("زيارة", "anytime");
  assert.ok(ziyaraAnytime.length > 0 && ziyaraAnytime.length < ziyaraAll.length);
  for (const it of ziyaraAnytime) {
    assert.equal(rt.getItemTemporalCategory(it), "anytime");
  }

  for (const cat of ["daily", "weekly", "annual", "anytime"]) {
    const subset = rt.getGlobalSearchMatches("", cat);
    assert.ok(subset.length > 0, `Expected items for temporal filter '${cat}'`);
    for (const it of subset) {
      assert.equal(rt.getItemTemporalCategory(it), cat);
    }
  }
});

test("Calendar renderDayOccasions paginates non-day matches with state.calSearchLimit instead of silently truncating at 20", () => {
  const rt = loadGlobalSearchRuntime(indexDataset);
  rt.state.calSearch = "دعاء التوسل";
  rt.state.calSearchLimit = 25;

  rt.renderDayOccasions();
  const firstBatchCount = rt.domMap["#dayOccList"].children.length;
  assert.equal(firstBatchCount, 25, "Expected first batch of 25 cards in Calendar search");
  assert.equal(rt.domMap["#loadMoreCalBtn"].hidden, false, "Expected #loadMoreCalBtn visible when more matches exist");
  assert.match(rt.domMap["#calSearchMeta"].textContent, /عرض 25 من \d+ نتيجة/);

  const totalMatch = rt.domMap["#calSearchMeta"].textContent.match(/عرض 25 من (\d+) نتيجة/);
  assert.ok(totalMatch, "Expected total count in #calSearchMeta");
  const totalExpected = Number(totalMatch[1]);
  assert.ok(totalExpected >= 29, `Expected >=29 total Calendar matches, got ${totalExpected}`);

  while (!rt.domMap["#loadMoreCalBtn"].hidden) {
    rt.state.calSearchLimit += 25;
    rt.renderDayOccasions();
  }
  assert.equal(rt.domMap["#dayOccList"].children.length, totalExpected, "Expected all Calendar matches loaded via pagination");
  assert.equal(rt.domMap["#calSearchMeta"].textContent, `${totalExpected} نتيجة`);
  assert.equal(rt.announcements[rt.announcements.length - 1], `تم العثور على ${totalExpected} نتيجة في التقويم`);
});
