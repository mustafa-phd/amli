import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {
  readHtmlPage,
  readAllHtmlPages,
  readAppJs,
  readStylesCss,
  readSwJs,
  STATIC_HTML_PAGES,
} from "./helpers/app_sources.js";
import WorshipSchedule, {
  DEFAULT_TIMER_FILTERS,
  normalizeTimerFilters,
  isTimerFilterLocked,
  toggleTimerFilterState,
  getStationFilterCategory,
  isTaqibatDeed,
  filterWorshipSchedule,
  groupSectionStations,
  buildCoreWorshipStations,
  partitionStations,
} from "../src/worship-schedule.js";
import citationsById from "../data/citations_by_id.json" with { type: "json" };
import sourcesCatalog from "../data/sources_catalog.json" with { type: "json" };
import fullDataset from "../data/mafatih_full.json" with { type: "json" };

function loadSourcePopoverHelpers() {
  const appJs = readAppJs();
  const start = appJs.indexOf("function indexSourcesCatalog(");
  const end = appJs.indexOf("const RECURRENCE_LABELS_AR =");
  assert.ok(start !== -1 && end > start, "Could not locate citation/source popover helpers in app.js");

  const sandbox = {
    Map,
    Array,
    Object,
    String,
    Boolean,
    Number,
    escapeHtml: (s) =>
      String(s ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;"),
    ic: (name, cls = "") => `<svg class="ms ${cls}"><use href="#ic-${name}"/></svg>`,
    state: {
      sourcesCatalog,
      sourcesById: new Map(),
      citationsById,
    },
    exports: null,
  };
  const code = `
    ${appJs.slice(start, end)}
    state.sourcesById = indexSourcesCatalog(state.sourcesCatalog);
    exports = { indexSourcesCatalog, resolveItemCitations, renderActSourcePopoverHtml };
  `;
  vm.runInNewContext(code, sandbox);
  return sandbox.exports;
}

function loadTimerFilterStorageRuntime(initialStorage = {}) {
  const appJs = readAppJs();
  const start = appJs.indexOf("const TIMER_FILTERS_STORAGE_KEY");
  const end = appJs.indexOf("const WORSHIP_TOGGLES =");
  assert.ok(start !== -1 && end > start, "Could not locate timer filter storage helpers in app.js");

  const store = new Map(Object.entries(initialStorage));
  const sandbox = {
    WorshipSchedule,
    JSON,
    Boolean,
    Object,
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
    exports: null,
  };
  const code = `
    ${appJs.slice(start, end)}
    exports = { TIMER_FILTERS_STORAGE_KEY, TIMER_FILTER_DEFS, loadTimerFilters, saveTimerFilters };
  `;
  vm.runInNewContext(code, sandbox);
  return { ...sandbox.exports, store };
}

test("Obligatory acts (أعمال فريضة) filter is always enabled and locked and cannot be disabled", () => {
  const base = normalizeTimerFilters({ obligatory: false, nawafil: false, nightPrayer: false });
  assert.equal(base.obligatory, true, "normalizeTimerFilters must force obligatory: true");
  assert.equal(isTimerFilterLocked(base, "obligatory"), true, "obligatory filter must always be locked");

  const afterToggle = toggleTimerFilterState(base, "obligatory");
  assert.equal(afterToggle.obligatory, true, "toggling obligatory must never disable it");
});

test("Nawafil ↔ Night Prayer transition 1: Night Prayer OFF → enable Nawafil → auto-ON & locked → attempt toggle stays ON → disable Nawafil → auto-OFF & unlocked", () => {
  let f = normalizeTimerFilters({
    nightPrayer: false,
    nawafil: false,
    taqibat: true,
    adhkar: true,
    nightPrayerBeforeNawafil: false,
  });
  assert.equal(f.nightPrayer, false);
  assert.equal(f.nawafil, false);
  assert.equal(isTimerFilterLocked(f, "nightPrayer"), false);

  // Enable Nawafil
  f = toggleTimerFilterState(f, "nawafil");
  assert.equal(f.nawafil, true);
  assert.equal(f.nightPrayer, true, "Night Prayer must auto-enable when Nawafil is enabled");
  assert.equal(f.nightPrayerBeforeNawafil, false, "Must record nightPrayerBeforeNawafil === false");
  assert.equal(isTimerFilterLocked(f, "nightPrayer"), true, "Night Prayer must be locked while Nawafil is enabled");

  // Attempt to toggle Night Prayer while locked
  const attempted = toggleTimerFilterState(f, "nightPrayer");
  assert.equal(attempted.nightPrayer, true, "Night Prayer must stay ON when toggled while locked");
  assert.equal(isTimerFilterLocked(attempted, "nightPrayer"), true);

  // Disable Nawafil
  f = toggleTimerFilterState(attempted, "nawafil");
  assert.equal(f.nawafil, false);
  assert.equal(f.nightPrayer, false, "Night Prayer must auto-disable because it was OFF before Nawafil");
  assert.equal(isTimerFilterLocked(f, "nightPrayer"), false, "Night Prayer lock must be removed");
});

test("Nawafil ↔ Night Prayer transition 2: Night Prayer ON → enable Nawafil → stays ON & locked → attempt toggle stays ON → disable Nawafil → stays ON & unlocked", () => {
  let f = normalizeTimerFilters({
    nightPrayer: true,
    nawafil: false,
    taqibat: true,
    adhkar: true,
    nightPrayerBeforeNawafil: false,
  });
  assert.equal(f.nightPrayer, true);
  assert.equal(f.nawafil, false);
  assert.equal(isTimerFilterLocked(f, "nightPrayer"), false);

  // Enable Nawafil
  f = toggleTimerFilterState(f, "nawafil");
  assert.equal(f.nawafil, true);
  assert.equal(f.nightPrayer, true);
  assert.equal(f.nightPrayerBeforeNawafil, true, "Must record nightPrayerBeforeNawafil === true");
  assert.equal(isTimerFilterLocked(f, "nightPrayer"), true, "Night Prayer must be locked while Nawafil is enabled");

  // Attempt to toggle Night Prayer while locked
  const attempted = toggleTimerFilterState(f, "nightPrayer");
  assert.equal(attempted.nightPrayer, true, "Night Prayer must stay ON when toggled while locked");

  // Disable Nawafil
  f = toggleTimerFilterState(attempted, "nawafil");
  assert.equal(f.nawafil, false);
  assert.equal(f.nightPrayer, true, "Night Prayer must stay ON because it was already ON before Nawafil");
  assert.equal(isTimerFilterLocked(f, "nightPrayer"), false, "Night Prayer lock must be removed");

  // Now user can freely turn Night Prayer off
  f = toggleTimerFilterState(f, "nightPrayer");
  assert.equal(f.nightPrayer, false, "Unlocked Night Prayer must be toggleable off");
});

test("Timer filters and nightPrayerBeforeNawafil persist across reload/re-init in localStorage", () => {
  // Start with Night Prayer OFF, enable Nawafil, persist
  let f = normalizeTimerFilters({ nightPrayer: false, nawafil: false, taqibat: false, adhkar: true });
  f = toggleTimerFilterState(f, "nawafil");
  assert.equal(f.nightPrayer, true);
  assert.equal(f.nawafil, true);
  assert.equal(f.nightPrayerBeforeNawafil, false);

  const rt1 = loadTimerFilterStorageRuntime();
  rt1.saveTimerFilters(f);

  // Simulate page reload with persisted localStorage
  const persistedRaw = Object.fromEntries(rt1.store.entries());
  const rt2 = loadTimerFilterStorageRuntime(persistedRaw);
  const reloaded = rt2.loadTimerFilters();
  assert.equal(reloaded.obligatory, true);
  assert.equal(reloaded.nawafil, true);
  assert.equal(reloaded.nightPrayer, true);
  assert.equal(reloaded.taqibat, false);
  assert.equal(reloaded.adhkar, true);
  assert.equal(reloaded.nightPrayerBeforeNawafil, false);
  assert.equal(isTimerFilterLocked(reloaded, "nightPrayer"), true);

  // Disabling Nawafil after reload still remembers nightPrayerBeforeNawafil === false
  const afterDisable = toggleTimerFilterState(reloaded, "nawafil");
  assert.equal(afterDisable.nawafil, false);
  assert.equal(afterDisable.nightPrayer, false);
  assert.equal(isTimerFilterLocked(afterDisable, "nightPrayer"), false);
});

test("filterWorshipSchedule filters optional categories while always keeping obligatory prayers", () => {
  const baseDate = new Date(2026, 5, 12, 12, 0, 0);
  const mk = (h, m) => new Date(2026, 5, 12, h, m, 0);
  const pt = {
    fajr: mk(3, 30),
    sunrise: mk(5, 0),
    dhuhr: mk(12, 0),
    asr: mk(15, 30),
    sunset: mk(19, 0),
    maghrib: mk(19, 15),
    isha: mk(20, 30),
  };
  const sunnah = { middleOfTheNight: mk(23, 30), lastThirdOfTheNight: new Date(2026, 5, 13, 1, 0, 0) };
  const coreStations = buildCoreWorshipStations({
    pt,
    sunnah,
    nextFajr: new Date(2026, 5, 13, 3, 30, 0),
    now: baseDate,
    showShuruq: true,
  });

  const groupedMafatih = new Map([
    [
      "subh",
      [
        { id: "m-1", name: "تعقيب صلاة الصبح", kind: "تعقيبات", rawItem: { type: "تعقيبات", title: "تعقيب صلاة الصبح" } },
        { id: "m-2", name: "دعاء العهد", kind: "أدعية", rawItem: { type: "أدعية", title: "دعاء العهد" } },
      ],
    ],
  ]);
  const anytimeDeeds = [
    { id: "m-3", name: "دعاء عام", kind: "أدعية", rawItem: { type: "أدعية", title: "دعاء عام" } },
  ];

  // Disable all optional categories
  const onlyObligatory = filterWorshipSchedule(coreStations, groupedMafatih, anytimeDeeds, {
    obligatory: true,
    nightPrayer: false,
    nawafil: false,
    taqibat: false,
    adhkar: false,
    nightPrayerBeforeNawafil: false,
  });
  assert.deepEqual(
    onlyObligatory.coreStations.map((s) => s.id),
    ["subh", "dhuhr", "asr", "maghrib", "isha"],
    "Only the 5 obligatory prayers should remain when all optional filters are off"
  );
  assert.equal(onlyObligatory.groupedMafatih.size, 0, "Both Ta'qibat and Adhkar deeds should be filtered out");
  assert.equal(onlyObligatory.anytimeDeeds.length, 0, "Anytime deeds should be filtered out when adhkar is off");

  // Enable Ta'qibat only
  const withTaqibat = filterWorshipSchedule(coreStations, groupedMafatih, anytimeDeeds, {
    nightPrayer: false,
    nawafil: false,
    taqibat: true,
    adhkar: false,
  });
  assert.deepEqual(
    (withTaqibat.groupedMafatih.get("subh") || []).map((d) => d.id),
    ["m-1"],
    "Only Ta'qibat items should appear when taqibat is on and adhkar is off"
  );

  // Verify category helpers
  assert.equal(getStationFilterCategory({ id: "subh", category: "prayer" }), "obligatory");
  assert.equal(getStationFilterCategory({ id: "layl", category: "deed" }), "nightPrayer");
  assert.equal(getStationFilterCategory({ id: "nafila_dhuhr", category: "deed" }), "nawafil");
  assert.equal(getStationFilterCategory({ id: "bayn", category: "deed" }), "adhkar");
  assert.equal(isTaqibatDeed({ kind: "تعقيبات", name: "تعقيب الظهر" }), true);
  assert.equal(isTaqibatDeed({ kind: "أدعية", name: "دعاء الصباح" }), false);
});

test("groupSectionStations groups obligatory prayers with associated acts underneath and separates standalone acts across Active, Upcoming, and Completed", () => {
  const mk = (h, m) => new Date(2026, 5, 12, h, m, 0);
  const pt = {
    fajr: mk(3, 30),
    sunrise: mk(5, 0),
    dhuhr: mk(12, 0),
    asr: mk(15, 30),
    sunset: mk(19, 0),
    maghrib: mk(19, 15),
    isha: mk(20, 30),
  };
  const sunnah = { middleOfTheNight: mk(23, 30), lastThirdOfTheNight: new Date(2026, 5, 13, 1, 0, 0) };
  const coreStations = buildCoreWorshipStations({
    pt,
    sunnah,
    nextFajr: new Date(2026, 5, 13, 3, 30, 0),
    now: mk(12, 30),
    showShuruq: true,
    showAsrFadila: false,
    showIshaOpt: false,
  });

  // At 12:30: subh + nafila_fajr + fajr + bayn + shuruq are in endedFixed;
  // dhuhr + nafila_dhuhr + asr + nafila_asr are in activeNow;
  // ghuroob + maghrib + nafila_maghrib + ghufayla + isha + watira + layl + sahar are in upcoming.
  const { activeNow, upcoming, endedFixed } = partitionStations(mk(12, 30), coreStations);

  // Active section
  const activeBlocks = groupSectionStations(activeNow);
  const activeDhuhr = activeBlocks.find((b) => b.type === "prayer-group" && b.prayer.id === "dhuhr");
  const activeAsr = activeBlocks.find((b) => b.type === "prayer-group" && b.prayer.id === "asr");
  assert.ok(activeDhuhr, "Active section must have a prayer-group for dhuhr");
  assert.deepEqual(activeDhuhr.associated.map((s) => s.id), ["nafila_dhuhr"]);
  assert.ok(activeAsr, "Active section must have a prayer-group for asr");
  assert.deepEqual(activeAsr.associated.map((s) => s.id), ["nafila_asr"]);

  // Upcoming section
  const upcomingBlocks = groupSectionStations(upcoming);
  const upMaghrib = upcomingBlocks.find((b) => b.type === "prayer-group" && b.prayer.id === "maghrib");
  const upIsha = upcomingBlocks.find((b) => b.type === "prayer-group" && b.prayer.id === "isha");
  assert.ok(upMaghrib, "Upcoming section must have a prayer-group for maghrib");
  assert.deepEqual(upMaghrib.associated.map((s) => s.id), ["nafila_maghrib", "ghufayla"]);
  assert.ok(upIsha, "Upcoming section must have a prayer-group for isha");
  assert.deepEqual(upIsha.associated.map((s) => s.id), ["watira"]);
  const upStandaloneIds = upcomingBlocks
    .filter((b) => b.type === "standalone")
    .flatMap((b) => b.items.map((s) => s.id));
  assert.ok(upStandaloneIds.includes("ghuroob"), "ghuroob should remain in standalone block");
  assert.ok(upStandaloneIds.includes("layl"), "layl should remain in standalone block");
  assert.ok(upStandaloneIds.includes("sahar"), "sahar should remain in standalone block");

  // Completed (endedFixed) section
  const endedBlocks = groupSectionStations(endedFixed);
  const endedSubh = endedBlocks.find((b) => b.type === "prayer-group" && b.prayer.id === "subh");
  assert.ok(endedSubh, "Completed section must have a prayer-group for subh");
  assert.deepEqual(endedSubh.associated.map((s) => s.id), ["nafila_fajr"]);
  const endedStandaloneIds = endedBlocks
    .filter((b) => b.type === "standalone")
    .flatMap((b) => b.items.map((s) => s.id));
  assert.ok(endedStandaloneIds.includes("fajr"), "fajr adhkar should remain standalone");
  assert.ok(endedStandaloneIds.includes("bayn"), "bayn should remain standalone");
});

test("Act source ! icon button and popover render verified citations, multiple citations, and honest fallback", () => {
  const { renderActSourcePopoverHtml } = loadSourcePopoverHelpers();

  // 1. Item with verified citation(s) from citations_by_id.json + sources_catalog.json
  const verifiedId = Object.keys(citationsById).find(
    (k) => Array.isArray(citationsById[k].citations) && citationsById[k].citations.length > 0
  );
  assert.ok(verifiedId, "Expected at least one verified citation in citations_by_id.json");
  const verifiedItem = fullDataset.find((it) => String(it.id) === String(verifiedId));
  assert.ok(verifiedItem, "Expected verified item in fullDataset");
  const verifiedHtml = renderActSourcePopoverHtml(verifiedItem);
  assert.match(verifiedHtml, /مصدر العمل/);
  assert.match(verifiedHtml, /source-pop-list/);
  assert.doesNotMatch(verifiedHtml, /المصدر غير محدد/);

  // 2. Item with multiple citations
  const multiHtml = renderActSourcePopoverHtml({
    id: 999991,
    citations: [
      { primary_book: "مصباح المتهجد", author: "الشيخ الطوسي", volume_page: "ص 100" },
      { primary_book: "إقبال الأعمال", author: "السيد ابن طاووس", volume_page: "ج 1 ص 50" },
    ],
  });
  assert.match(multiHtml, /مصباح المتهجد/);
  assert.match(multiHtml, /إقبال الأعمال/);
  assert.equal((multiHtml.match(/class="source-pop-item"/g) || []).length, 2);

  // 3. Item with no recorded source metadata → honest fallback
  const emptyHtml = renderActSourcePopoverHtml({ id: "subh", name: "صلاة الصبح" });
  assert.match(emptyHtml, /المصدر غير محدد/);
});

test("HTML, CSS, and sw.js include Phase 4 filter bar, full-width prayer grouping, ! source buttons, and synchronized v56 cache", () => {
  const indexHtml = readHtmlPage("index.html");
  const css = readStylesCss();
  const sw = readSwJs();
  const pages = readAllHtmlPages();

  // Timer filter bar directly under #heroClockWrap
  assert.match(indexHtml, /id="heroClockWrap"[\s\S]*?id="timerFilterBar"/);
  assert.match(indexHtml, /id="ic-lock"/);

  // ! source button next to close button in #modalRoot on all 6 pages
  for (const file of STATIC_HTML_PAGES) {
    assert.match(
      pages[file],
      /id="dlgSourceBtn"[^>]*aria-label="مصدر العمل"[\s\S]*?id="dlgCloseBtn"/,
      `${file} must place #dlgSourceBtn next to #dlgCloseBtn`
    );
    assert.match(pages[file], /id="dlgSourcePopover"/, `${file} missing #dlgSourcePopover`);
  }

  // ! source button in #readerView on pages that include #readerView
  for (const file of ["index.html", "calendar.html", "other.html", "library.html"]) {
    assert.match(pages[file], /id="readerSourceBtn"[^>]*aria-label="مصدر العمل"/, `${file} missing #readerSourceBtn`);
    assert.match(pages[file], /id="readerSourcePopover"/, `${file} missing #readerSourcePopover`);
  }

  // Full-width obligatory prayer grouping and divider CSS
  assert.match(css, /\.prayer-group\{[^}]*grid-column:1 \/ -1/);
  assert.match(css, /\.worship-group-divider\{[^}]*grid-column:1 \/ -1/);
  assert.match(css, /\.timer-filter-bar\b/);
  assert.match(css, /\.source-popover\b/);

  // sw.js cache version >= 56
  const m = sw.match(/const\s+CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(m && Number(m[1]) >= 56, `Expected sw.js CACHE_NAME >= v56, got ${m ? m[0] : "none"}`);
});
