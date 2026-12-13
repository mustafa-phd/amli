import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { loadAppSources, readSwJs } from "./helpers/app_sources.js";
import fullDataset from "../data/mafatih_full.json" with { type: "json" };
import calendarSchedule from "../data/calendar_schedule.json" with { type: "json" };
import WorshipSchedule, {
  classifyNocturnalPractice,
  partitionNocturnalItems,
  resolveClassifiedWindow,
} from "../src/worship-schedule.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const ADHAN_PATH = path.join(ROOT, "adhan.umd.min.js");

function loadOccasionScheduleRuntime(items, initialHijri = { year: 1447, month: 9, day: 1 }) {
  const html = loadAppSources().combined;
  const adhanSrc = fs.readFileSync(ADHAN_PATH, "utf8");

  const configStart = html.indexOf("const HIJRI_CONFIG = {");
  const configEnd = html.indexOf("const DOW_NAMES =");
  const utilStart = html.indexOf("/* Hijri Date Utilities */");
  const utilEnd = html.indexOf("/* Unified Progress & Completion Store */");
  const baseStart = html.indexOf("function addMins(");
  const baseEnd = html.indexOf("/* Persistent Hero Clock");
  const matchStart = html.indexOf("function matchesCalendarRule(");
  const matchEnd = html.indexOf("function renderCalendar(");
  const renderOccStart = html.indexOf("function renderDayOccasions(");
  const renderOccEnd = html.indexOf("const debouncedRenderDayOccasions");

  assert.ok(configStart !== -1 && configEnd > configStart, "Could not locate HIJRI_CONFIG");
  assert.ok(utilStart !== -1 && utilEnd > utilStart, "Could not locate Hijri utilities");
  assert.ok(baseStart !== -1 && baseEnd > baseStart, "Could not locate worship scheduler");
  assert.ok(matchStart !== -1 && matchEnd > matchStart, "Could not locate calendar matchers");
  assert.ok(renderOccStart !== -1 && renderOccEnd > renderOccStart, "Could not locate renderDayOccasions");

  function makeEl(tag = "div") {
    const el = {
      tagName: tag.toUpperCase(),
      className: "",
      dataset: {},
      attrs: {},
      children: [],
      textContent: "",
      _innerHTML: "",
      get innerHTML() {
        return this._innerHTML;
      },
      set innerHTML(v) {
        this._innerHTML = String(v);
        if (v === "") this.children = [];
      },
      setAttribute(k, v) {
        this.attrs[k] = String(v);
      },
      getAttribute(k) {
        return this.attrs[k] ?? null;
      },
      appendChild(child) {
        this.children.push(child);
        return child;
      },
    };
    return el;
  }

  const dayOccTitle = makeEl("h3");
  const dayOccList = makeEl("div");
  const domMap = {
    "#dayOccTitle": dayOccTitle,
    "#dayOccList": dayOccList,
  };

  const sandbox = {
    window: {},
    self: {},
    WorshipSchedule,
    Date,
    Math,
    Array,
    Number,
    String,
    Boolean,
    Object,
    Set,
    Map,
    Intl,
    HIJRI_MONTHS: [
      "محرم", "صفر", "ربيع الأول", "ربيع الثاني",
      "جمادى الأولى", "جمادى الثانية", "رجب", "شعبان",
      "رمضان", "شوال", "ذو القعدة", "ذو الحجة",
    ],
    DOW_NAMES: ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"],
    dayMatchCache: new Map(),
    dayOccTitle,
    dayOccList,
    document: { createElement: (tag) => makeEl(tag) },
    $: (sel) => domMap[sel] || null,
    normArSearch: (s) => String(s || "").trim(),
    renderDataPending: () => {},
    announceStatus: () => {},
    createLibCard: (it) => {
      const card = makeEl("div");
      card.className = "lib-card-wrap";
      card.dataset.itemId = String(it.id);
      card.dataset.title = it.title;
      return card;
    },
    state: {
      coords: { lat: 31.8359, lng: 47.1448 },
      showShuruq: true,
      showAsrFadila: true,
      showIshaOpt: true,
      hijriOffset: 0,
      hijri: { ...initialHijri },
      selectedDay: { ...initialHijri },
      calSearch: "",
      dataLoaded: true,
      data: items,
      calendarSchedule,
    },
    moduleExports: null,
  };
  sandbox.globalThis = sandbox;

  const code = `
    ${adhanSrc}
    const adhan = globalThis.adhan || window.adhan || self.adhan;
    ${html.slice(configStart, configEnd)}
    ${html.slice(utilStart, utilEnd)}
    ${html.slice(baseStart, baseEnd)}
    ${html.slice(matchStart, matchEnd)}
    ${html.slice(renderOccStart, renderOccEnd)}
    moduleExports = {
      getBaseTimes,
      getWorshipCacheKey,
      resolveExecutionWindow,
      resolveClassifiedWindow,
      classifyNocturnalPractice,
      partitionNocturnalItems,
      buildWorshipStations,
      getGroupedWorshipSchedule,
      invalidateWorshipCache,
      matchDayItems,
      getDayMatches,
      renderDayOccasions,
      addHijriDays,
      worshipCache,
      state,
      dayOccTitle,
      dayOccList,
    };
  `;
  vm.runInNewContext(code, sandbox);
  return sandbox.moduleExports;
}

test("classifyNocturnalPractice detects flags, anchors, Arabic title patterns, and known exception ID 51", () => {
  // Known exception ID 51 (دعاء كميل) lacks 'ليلة' in title, works even without execution_window
  const id51Bare = classifyNocturnalPractice({ id: 51, title: "دعاء كميل" });
  assert.equal(id51Bare.isNocturnal, true);
  assert.equal(id51Bare.isEveEligible, true);
  assert.equal(id51Bare.reason, "known_id");

  // execution_window flags: is_eve & include_eve
  const eveFlag = classifyNocturnalPractice({
    id: 9001,
    title: "عمل أسبوعي",
    execution_window: { recurrence: "weekly", is_eve: true, start_anchor: "sunset", end_anchor: "next_fajr" },
  });
  assert.equal(eveFlag.isNocturnal, true);
  assert.equal(eveFlag.isEveOnly, true);

  const includeEveFlag = classifyNocturnalPractice({
    id: 9002,
    title: "فضيلة سورة الجمعة",
    execution_window: { recurrence: "weekly", include_eve: true, start_anchor: "fajr", end_anchor: "sunset" },
  });
  assert.equal(includeEveFlag.isNocturnal, true);
  assert.equal(includeEveFlag.isEveEligible, true);
  assert.equal(includeEveFlag.isDualDayNight, true);
  assert.equal(includeEveFlag.isEveOnly, false);

  // Nocturnal anchors: maghrib, isha, midnight, last_third
  for (const anchor of ["maghrib", "isha", "midnight", "last_third"]) {
    const res = classifyNocturnalPractice({
      id: 9010,
      title: "سورة العنكبوت",
      execution_window: { recurrence: "annual", start_anchor: anchor, end_anchor: "next_fajr" },
    });
    assert.equal(res.isNocturnal, true, `Anchor '${anchor}' should be classified nocturnal`);
  }

  // Arabic title patterns: ليلة / ليالي
  const laylaTitle = classifyNocturnalPractice({ id: 9020, title: "أعمال ليلة النصف من شعبان" });
  assert.equal(laylaTitle.isNocturnal, true);
  assert.equal(laylaTitle.isEveOnly, true);

  const layaliTitle = classifyNocturnalPractice({ id: 9021, title: "الأعمال المشتركة لليالي القدر" });
  assert.equal(layaliTitle.isNocturnal, true);

  const dualTitle = classifyNocturnalPractice({ id: 9022, title: "أعمال ليلة ويوم عيد الغدير" });
  assert.equal(dualTitle.isNocturnal, true);
  assert.equal(dualTitle.isDualDayNight, true);
  assert.equal(dualTitle.isEveOnly, false);

  // Daytime-only item
  const dayOnly = classifyNocturnalPractice({
    id: 9030,
    title: "دعاء اليوم الأول من شهر رمضان",
    execution_window: { recurrence: "annual" },
  });
  assert.equal(dayOnly.isNocturnal, false);
  assert.equal(dayOnly.isEveEligible, false);
});

test("renderDayOccasions separates nocturnal deeds ahead of daytime deeds for 1 Ramadan, 21 Ramadan, 27 Rajab, and Friday", () => {
  const rt = loadOccasionScheduleRuntime(fullDataset);

  const scenarios = [
    { name: "1 Ramadan", date: { year: 1447, month: 9, day: 1 }, expectNightIds: [149, 208], expectDayIds: [153, 209] },
    { name: "21 Ramadan", date: { year: 1447, month: 9, day: 21 }, expectNightIds: [159, 161, 162, 172, 260], expectDayIds: [146] },
    { name: "27 Rajab", date: { year: 1447, month: 7, day: 27 }, expectNightIds: [115, 238], expectDayIds: [116] },
    // 1447-09-04 is a Friday in Umm al-Qura (or verify via hijriToGregorian below)
  ];

  // Find a Thursday (Friday eve: ids 18, 51, 499) and Friday (ids 17, 394 vs 15, 19, 53) in Shawwal 1447
  let thursdayHijri = null;
  let fridayHijri = null;
  for (let d = 5; d <= 15; d++) {
    const { items } = rt.getDayMatches(1447, 10, d);
    if (!thursdayHijri && items.some((x) => x.id === 51) && items.some((x) => x.id === 18)) {
      thursdayHijri = { year: 1447, month: 10, day: d };
    }
    if (!fridayHijri && items.some((x) => x.id === 17) && items.some((x) => x.id === 15)) {
      fridayHijri = { year: 1447, month: 10, day: d };
    }
  }
  assert.ok(thursdayHijri, "Expected to find a Thursday (Friday eve) in Shawwal 1447");
  assert.ok(fridayHijri, "Expected to find a Friday in Shawwal 1447");
  scenarios.push(
    {
      name: "Thursday (Eve of Friday)",
      date: thursdayHijri,
      expectNightIds: [18, 51, 499],
      expectDayIds: [14],
    },
    {
      name: "Friday",
      date: fridayHijri,
      expectNightIds: [17, 394],
      expectDayIds: [15, 19, 53],
    }
  );

  for (const sc of scenarios) {
    rt.state.selectedDay = { ...sc.date };
    rt.renderDayOccasions();

    const children = rt.dayOccList.children;
    const nightHeadIdx = children.findIndex((c) => c.dataset.occGroup === "night");
    const dayHeadIdx = children.findIndex((c) => c.dataset.occGroup === "day");

    assert.ok(nightHeadIdx !== -1, `${sc.name}: expected night group header in #dayOccList`);
    assert.ok(dayHeadIdx !== -1, `${sc.name}: expected day group header in #dayOccList`);
    assert.ok(nightHeadIdx < dayHeadIdx, `${sc.name}: night section must render ahead of day section`);

    const nightSectionIds = children
      .slice(nightHeadIdx + 1, dayHeadIdx)
      .map((c) => Number(c.dataset.itemId));
    const daySectionIds = children
      .slice(dayHeadIdx + 1)
      .map((c) => Number(c.dataset.itemId));

    for (const nid of sc.expectNightIds) {
      assert.ok(nightSectionIds.includes(nid), `${sc.name}: expected id ${nid} in night section, got [${nightSectionIds}]`);
    }
    for (const did of sc.expectDayIds) {
      assert.ok(daySectionIds.includes(did), `${sc.name}: expected id ${did} in day section, got [${daySectionIds}]`);
    }
  }
});

test("resolveExecutionWindow and resolveClassifiedWindow anchor eve-matched nocturnal deeds at pt.sunset", () => {
  const rt = loadOccasionScheduleRuntime(fullDataset);
  const evening = new Date(2026, 2, 10, 19, 0, 0);
  const { pt, sunnah } = rt.getBaseTimes(evening);
  const nextPt = rt.getBaseTimes(new Date(2026, 2, 11, 12, 0, 0)).pt;
  const ctx = {
    pt,
    sunnah,
    asrStart: pt.asr,
    ishaStart: pt.isha,
    endOfNight: sunnah.middleOfTheNight,
    nextFajr: nextPt.fajr,
    eveSunset: pt.sunset,
    now: evening,
    hourStepMs: 3600000,
    isAfterSunset: true,
  };

  // Annual eve item with maghrib anchor matched as eve must start at pt.sunset (not isha+30m)
  const ewMaghrib = { recurrence: "annual", start_anchor: "maghrib", end_anchor: "next_fajr" };
  const resolvedEw = rt.resolveExecutionWindow(ewMaghrib, ctx, true);
  assert.equal(resolvedEw.start.getTime(), pt.sunset.getTime(), "Eve-matched annual deed must start at pt.sunset");
  assert.equal(resolvedEw.end.getTime(), nextPt.fajr.getTime());

  // Item with is_eve: true starts at pt.sunset even without explicit isMatchedAsEve=true
  const ewIsEve = { recurrence: "weekly", is_eve: true, start_anchor: "maghrib", end_anchor: "next_fajr" };
  const resolvedIsEve = rt.resolveExecutionWindow(ewIsEve, ctx, false);
  assert.equal(resolvedIsEve.start.getTime(), pt.sunset.getTime(), "is_eve deed must start at pt.sunset");

  // resolveClassifiedWindow with isMatchedAsEve=true anchors at pt.sunset
  const resolvedCls = resolveClassifiedWindow("layl", ctx, true);
  assert.equal(resolvedCls.start.getTime(), pt.sunset.getTime(), "resolveClassifiedWindow eve must start at pt.sunset");
  assert.equal(resolvedCls.end.getTime(), nextPt.fajr.getTime());
});

test("buildWorshipStations surfaces 1 Ramadan annual/monthly deeds and 21 Ramadan eve deeds at pt.sunset after sunset on 20 Ramadan", () => {
  const rt = loadOccasionScheduleRuntime(fullDataset, { year: 1447, month: 9, day: 1 });

  // 1. Daytime on 1 Ramadan: anchorless annual deeds go to anytime shelf, sunrise prayer (209) goes to core drawer
  const midday = new Date(2026, 5, 12, 12, 0, 0);
  const ramadan1 = rt.getGroupedWorshipSchedule(midday);
  const anytimeIds1 = new Set(ramadan1.anytimeDeeds.map((d) => d.rawItem.id));
  const drawerIds1 = new Map();
  for (const [stId, deeds] of ramadan1.groupedMafatih.entries()) {
    for (const d of deeds) drawerIds1.set(d.rawItem.id, { stId, deed: d });
  }
  assert.ok(anytimeIds1.has(153), "1 Ramadan anchorless deed (id=153) must appear on anytime shelf");
  assert.ok(anytimeIds1.has(154), "1 Ramadan anchorless deed (id=154) must appear on anytime shelf");
  assert.ok(anytimeIds1.has(207), "Monthly 1st-of-month anchorless deed (id=207) must appear on anytime shelf");
  assert.ok(drawerIds1.has(209), "Monthly sunrise prayer (id=209) must appear in a core station drawer");
  assert.equal(drawerIds1.get(209).stId, "shuruq");

  // 2. After sunset on 20 Ramadan (state.hijri = 20 Ramadan): adapter queries addHijriDays(state.hijri, 1) -> 21 Ramadan eve deeds at pt.sunset
  rt.state.hijri = { year: 1447, month: 9, day: 20 };
  const eveningProbeBase = new Date(2026, 5, 12, 12, 0, 0);
  const { pt } = rt.getBaseTimes(eveningProbeBase);
  const afterSunset = new Date(pt.sunset.getTime() + 15 * 60000);

  const eve21 = rt.getGroupedWorshipSchedule(afterSunset);
  const laylDeeds = eve21.groupedMafatih.get("layl") || [];
  const laylById = new Map(laylDeeds.map((d) => [d.rawItem.id, d]));

  for (const qadrId of [159, 161, 162, 172, 260]) {
    assert.ok(laylById.has(qadrId), `21 Ramadan eve deed (id=${qadrId}) must attach to layl drawer after sunset on 20 Ramadan`);
    assert.equal(
      laylById.get(qadrId).time.getTime(),
      pt.sunset.getTime(),
      `21 Ramadan eve deed (id=${qadrId}) must start at pt.sunset`
    );
  }

  // Verify zero duplicate station IDs
  const allIds = eve21.stations.map((s) => s.id);
  assert.equal(allIds.length, new Set(allIds).size, "buildWorshipStations must not emit duplicate station IDs");
});

test("getWorshipCacheKey invalidates worshipCache when state.hijri or state.hijriOffset changes", () => {
  const rt = loadOccasionScheduleRuntime(fullDataset, { year: 1447, month: 9, day: 1 });
  const probe = new Date(2026, 5, 12, 12, 30, 0);

  const key1 = rt.getWorshipCacheKey(probe);
  const sched1 = rt.getGroupedWorshipSchedule(probe);

  // Changing hijriOffset changes cache key and rebuilds schedule
  rt.state.hijriOffset = 1;
  const key2 = rt.getWorshipCacheKey(probe);
  assert.notEqual(key1, key2, "getWorshipCacheKey must change when state.hijriOffset changes");
  const sched2 = rt.getGroupedWorshipSchedule(probe);
  assert.notStrictEqual(sched1.coreStations, sched2.coreStations);

  // Changing state.hijri changes cache key and rebuilds schedule
  rt.state.hijri = { year: 1447, month: 7, day: 27 };
  const key3 = rt.getWorshipCacheKey(probe);
  assert.notEqual(key2, key3, "getWorshipCacheKey must change when state.hijri changes");
  const sched3 = rt.getGroupedWorshipSchedule(probe);
  assert.notStrictEqual(sched2.anytimeDeeds, sched3.anytimeDeeds);
  assert.ok(
    sched3.anytimeDeeds.some((d) => d.rawItem.id === 116),
    "Switching state.hijri to 27 Rajab must surface 27 Rajab occasion deeds"
  );
});

test("sw.js bumps CACHE_NAME to mafatih-m3-v52 or newer", () => {
  const sw = readSwJs();
  const match = sw.match(/const\s+CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(match, "Could not parse CACHE_NAME in sw.js");
  assert.ok(Number(match[1]) >= 52, `Expected CACHE_NAME >= v52, got v${match[1]}`);
});
