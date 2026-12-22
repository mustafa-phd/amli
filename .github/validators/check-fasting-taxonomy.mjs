import vm from "node:vm";
import { runCli, readJson, readText, createAssert } from "./lib/load-data.mjs";
import { createMockDocument } from "./lib/mock-dom.mjs";
import { withMockEnv, withWorshipEnv, BAGHDAD_COORDS, BAGHDAD_TZ } from "./lib/mock-env.mjs";
import { createMockStorage } from "./lib/mock-storage.mjs";
import PrayerTiming from "../../assets/js/prayer-timing.js";
import WorshipSchedule from "../../assets/js/worship-schedule.js";
import {
  state,
  coreHooks,
  CANONICAL_SHELF_ORDER,
  TIMER_FILTER_DEFS,
  normalizeTimerFilters
} from "../../assets/js/state.js";
import "../../assets/js/core-app.js";
import {
  countFastedDays,
  getWorshipDayFastingStatus,
  setWorshipDayFastingStatus
} from "../../assets/js/worship-history.js";
import { renderTrackerChecklist } from "../../assets/js/tracker-tasbih.js";
import { getCanonicalShelf } from "../../assets/js/search-helpers.js";
import { buildWorshipStations, worshipCache } from "../../assets/js/worship-engine.js";
import { CORE_STATION_GUIDES } from "../../assets/js/worship-station-guides.js";
import {
  TASBIH_PRESETS,
  TASBIH_PRESET_ORDER,
  TASBIH_PRESET_GROUPS,
  TASBIH_GROUP_DEFS,
  DEED_TASBIH_PRESETS,
  TASBIH_PRESET_GUIDE,
  getTasbihPresetGuide,
  getContextualTasbihPresetIds
} from "../../assets/js/tasbih-state.js";

const TAQIB_IDS = [131, 132, 133, 134, 416, 418, 419, 420, 421, 423, 424, 429, 430, 431, 432, 433, 434, 574, 575];
const OFF_TIMES_PAGE_IDS = [405, 406, 407, 480, 505];

export async function validateFastingTaxonomy(datasets) {
  const { errors, assert } = createAssert();
  const full = datasets?.full ?? readJson("data/mafatih_full.json");
  const buckets = datasets?.buckets ?? readJson("data/hijri_day_buckets.json");
  const schedule = datasets?.schedule ?? readJson("data/calendar_schedule.json");
  const byId = new Map(full.map(it => [it.id, it]));

  // 1. التصنيفات (تقسيم عام): كل عمل في تصنيف معروف، وكل تصنيف غير فارغ، و«تعلم» و«التعقيبات والأذكار» مضبوطان
  const shelfCounts = new Map();
  for (const it of full) {
    const shelf = getCanonicalShelf(it);
    assert(CANONICAL_SHELF_ORDER.includes(shelf), `ID ${it.id}: shelf "${shelf}" missing from CANONICAL_SHELF_ORDER`);
    shelfCounts.set(shelf, (shelfCounts.get(shelf) || 0) + 1);
  }
  for (const shelf of CANONICAL_SHELF_ORDER) {
    assert(shelfCounts.has(shelf), `Category "${shelf}" must contain at least one deed`);
  }
  assert(CANONICAL_SHELF_ORDER.includes("تعلم"), "A «تعلم» category must exist");
  for (const id of [405, 406, 407, 675]) {
    assert(getCanonicalShelf(byId.get(id)) === "تعلم", `ID ${id} must be in the «تعلم» category`);
  }
  for (const id of TAQIB_IDS) {
    assert(byId.get(id)?.type === "تعقيبات", `ID ${id} must be typed «تعقيبات»`);
    assert(getCanonicalShelf(byId.get(id)) === "التعقيبات والأذكار", `ID ${id} must be in the «التعقيبات والأذكار» category`);
  }

  // أعمال لها يوم معلوم بلا وقت محدد فيه تُعرض في «أعمال اليوم» لا في «الأعمال القادمة»
  for (const id of [209, 179]) {
    assert(byId.get(id)?.schedule_mode === "anytime", `ID ${id} (known day, any time) must be schedule_mode 'anytime'`);
  }

  // 3. تصنيف الصيام والأحكام الشرعية الموحّدة
  const ruling = WorshipSchedule.getFastingDayRuling;
  assert(typeof ruling === "function", "WorshipSchedule.getFastingDayRuling must be exported");
  assert(ruling({ month: 10, day: 1 }) === "prohibited" && ruling("1447-10-01") === "prohibited", "1 Shawwal (Eid al-Fitr) must have ruling 'prohibited'");
  assert(ruling({ month: 12, day: 10 }) === "prohibited" && ruling("1447-12-10") === "prohibited", "10 Dhu al-Hijja (Eid al-Adha) must have ruling 'prohibited'");
  assert(ruling({ month: 1, day: 10 }) === "discouraged" && ruling("1448-01-10") === "discouraged", "10 Muharram (Ashura) must have ruling 'discouraged'");
  assert(ruling({ month: 9, day: 15 }) === "obligatory" && ruling("1447-09-15") === "obligatory", "Ramadan days must have ruling 'obligatory'");
  assert(ruling({ month: 4, day: 6 }) === "allowed" && ruling("1447-04-06") === "allowed", "Ordinary Hijri dates must have ruling 'allowed'");

  const fast = WorshipSchedule.getFastingDayInfo;
  assert(fast({ month: 9, day: 15, dow: 2 })?.type === "obligatory", "Ramadan days must be obligatory fasting");
  assert(fast({ month: 10, day: 1, dow: 1 }) === null, "1 Shawwal (Eid al-Fitr) must not be a fasting day");
  assert(fast({ month: 12, day: 10, dow: 1 }) === null, "10 Dhu al-Hijja (Eid al-Adha) must not be a fasting day");
  assert(fast({ month: 1, day: 10, dow: 4 }) === null, "Ashura must not be marked as a fasting day");
  assert(fast({ month: 4, day: 6, dow: 1 })?.type === "recommended" && fast({ month: 4, day: 6, dow: 1 }).isWeekly, "Mondays must be recommended (weekly) fasting");
  assert(fast({ month: 4, day: 6, dow: 4 })?.type === "recommended", "Thursdays must be recommended fasting");
  assert(fast({ month: 4, day: 6, dow: 2 }) === null, "An ordinary Tuesday must not be a fasting day");
  assert(fast({ month: 7, day: 13, dow: 2 })?.reasons?.includes("الأيام البيض"), "13 of the month must be an Ayyam al-Bid recommended day");

  // 3b. حراسة سجل الصيام وواجهة المتابعة لأيام العيدين وعاشوراء
  {
    const storage = createMockStorage();
    const toasts = [];
    const { byId: trackerEls, doc: trackerDoc } = createMockDocument({
      elements: [
        ["trackerChecklistCard", "section"],
        ["trackerChecklistTitleText", "span"],
        ["trackerSelectedDateLabel", "span"],
        ["trackerPastDayBadge", "span", { hidden: true }],
        ["trackerPrevDayBtn", "button"],
        ["trackerNextDayBtn", "button"],
        ["trackerReturnTodayBtn", "button", { hidden: true }],
        ["trackerExcusedBanner", "div", { hidden: true }],
        ["trackerExcusedGuidance", "div", { hidden: true }],
        ["trackerObligatoryGrid", "div"],
        ["trackerTodayObligatoryBadge", "span"],
        ["trackerFastingBox", "button"],
        ["trackerFastingCountVal", "span"],
        ["trackerFastingRow", "div"],
        ["trackerFastingTitle", "strong"],
        ["trackerFastingSub", "span"],
        ["trackerFastingActions", "div"],
        ["trackerFastingToggleBtn", "button"],
        ["trackerFastingMissedBtn", "button", { hidden: true }],
        ["trackerFastingQadaBtn", "button", { hidden: true }]
      ]
    });
    withMockEnv(
      {
        globals: {
          localStorage: storage,
          document: trackerDoc,
          setTimeout: () => 1,
          clearTimeout: () => {}
        },
        state: {
          worshipHistory: {},
          trackerSelectedDateKey: null,
          hijriOffset: 0
        },
        stateKeys: ["hijri", "coords", "location", "cityTimeZone", "calcSettings"],
        coreHooks: {
          toast: msg => toasts.push(String(msg || "")),
          announceStatus: () => {}
        }
      },
      () => {
        const refNow = new Date("2026-07-01T09:00:00Z");

        // Blocked Eid writes in setWorshipDayFastingStatus + allowed clear of legacy Eid entries
        assert(setWorshipDayFastingStatus("1447-10-01", "fasted", refNow) === "", "setWorshipDayFastingStatus must reject 'fasted' on 1 Shawwal (Eid al-Fitr)");
        assert(getWorshipDayFastingStatus(state.worshipHistory, "1447-10-01") === "", "1 Shawwal must not be persisted as fasted");
        assert(setWorshipDayFastingStatus("1447-12-10", "fasted", refNow) === "", "setWorshipDayFastingStatus must reject 'fasted' on 10 Dhu al-Hijja (Eid al-Adha)");
        assert(getWorshipDayFastingStatus(state.worshipHistory, "1447-12-10") === "", "10 Dhu al-Hijja must not be persisted as fasted");

        // Pre-existing legacy Eid entries can still be cleared via empty status
        state.worshipHistory["1447-10-01"] = { stations: {}, dhikrTotal: 0, tasbihSessions: 0, fasting: "fasted" };
        assert(setWorshipDayFastingStatus("1447-10-01", "", refNow) === "", "Clearing legacy Eid fasting status must succeed");
        assert(getWorshipDayFastingStatus(state.worshipHistory, "1447-10-01") === "", "Legacy Eid fasting entry must be cleared");

        // Valid obligatory and voluntary fasting writes still succeed
        assert(setWorshipDayFastingStatus("1447-09-15", "fasted", refNow) === "fasted", "Ramadan fasting write must succeed");
        assert(setWorshipDayFastingStatus("1447-07-13", "fasted", refNow) === "fasted", "Voluntary fasting write must succeed");

        // countFastedDays skips prohibited Eid keys while counting valid obligatory & voluntary fasts
        const mixedHistory = {
          "1447-09-15": { stations: {}, dhikrTotal: 0, tasbihSessions: 0, fasting: "fasted" },
          "1447-07-13": { stations: {}, dhikrTotal: 0, tasbihSessions: 0, fasting: "fasted" },
          "1447-10-01": { stations: {}, dhikrTotal: 0, tasbihSessions: 0, fasting: "fasted" },
          "1447-12-10": { stations: {}, dhikrTotal: 0, tasbihSessions: 0, fasting: "fasted" },
          "1448-01-10": { stations: {}, dhikrTotal: 0, tasbihSessions: 0, fasting: "fasted" }
        };
        assert(countFastedDays(mixedHistory) === 3, `countFastedDays must skip prohibited Eid dates and count valid days (expected 3, got ${countFastedDays(mixedHistory)})`);

        // Tracker UI on Eid al-Fitr (1447-10-01) and Eid al-Adha (1447-12-10), even with legacy 'fasted' in storage
        state.worshipHistory = {
          "1447-09-15": { stations: {}, dhikrTotal: 0, tasbihSessions: 0, fasting: "fasted" },
          "1447-07-13": { stations: {}, dhikrTotal: 0, tasbihSessions: 0, fasting: "fasted" },
          "1447-10-01": { stations: {}, dhikrTotal: 0, tasbihSessions: 0, fasting: "fasted" },
          "1447-12-10": { stations: {}, dhikrTotal: 0, tasbihSessions: 0, fasting: "fasted" }
        };
        for (const [eidKey, eidHijri, eidNow, label] of [
          ["1447-10-01", { year: 1447, month: 10, day: 1 }, new Date("2026-03-21T09:00:00Z"), "1 Shawwal (Eid al-Fitr)"],
          ["1447-12-10", { year: 1447, month: 12, day: 10 }, new Date("2026-05-28T09:00:00Z"), "10 Dhu al-Hijja (Eid al-Adha)"]
        ]) {
          state.hijri = eidHijri;
          state.trackerSelectedDateKey = eidKey;
          renderTrackerChecklist(eidNow);
          assert(trackerEls.get("trackerFastingSub").textContent === "يوم عيد — يحرم صيامه شرعاً", `${label}: #trackerFastingSub must show prohibited Eid copy`);
          assert(trackerEls.get("trackerFastingToggleBtn").hidden === true, `${label}: #trackerFastingToggleBtn must be hidden`);
          assert(trackerEls.get("trackerFastingMissedBtn").hidden === true, `${label}: #trackerFastingMissedBtn must be hidden`);
          assert(trackerEls.get("trackerFastingQadaBtn").hidden === true, `${label}: #trackerFastingQadaBtn must be hidden`);
          assert(trackerEls.get("trackerFastingActions").hidden === true, `${label}: #trackerFastingActions must be hidden`);
          assert(trackerEls.get("trackerFastingBox").onclick === null, `${label}: #trackerFastingBox.onclick must be disabled (null)`);
          assert(!trackerEls.get("trackerFastingBox").classList.contains("is-fasted"), `${label}: #trackerFastingBox must not be marked is-fasted even with legacy entry`);
          assert(trackerEls.get("trackerFastingBox").getAttribute("aria-pressed") === "false", `${label}: #trackerFastingBox aria-pressed must be 'false'`);
          assert(trackerEls.get("trackerFastingCountVal").textContent === "2", `${label}: #trackerFastingCountVal must show filtered valid count (2)`);
        }

        // Tracker UI on Ashura (1448-01-10): non-recommended copy and no recommended fasting toast
        state.hijri = { year: 1448, month: 1, day: 10 };
        state.trackerSelectedDateKey = "1448-01-10";
        toasts.length = 0;
        renderTrackerChecklist(refNow);
        const ashuraSub = trackerEls.get("trackerFastingSub").textContent;
        assert(
          ashuraSub.includes("غير مستحب") && !ashuraSub.includes("صيام مستحب"),
          `Ashura #trackerFastingSub must show non-recommended notice (got "${ashuraSub}")`
        );
        assert(trackerEls.get("trackerFastingToggleBtn").hidden === false, "Ashura #trackerFastingToggleBtn must remain available");
        assert(typeof trackerEls.get("trackerFastingBox").onclick === "function", "Ashura #trackerFastingBox.onclick must remain active");
        trackerEls.get("trackerFastingToggleBtn").onclick();
        assert(
          toasts.length > 0 && !toasts.some(t => t.includes("مستحب")),
          `Ashura fasting toggle toast must avoid recommended fasting copy (got ${JSON.stringify(toasts)})`
        );
        assert(
          !trackerEls.get("trackerFastingSub").textContent.includes("مستحب"),
          `Ashura fasted #trackerFastingSub must avoid recommended copy (got "${trackerEls.get("trackerFastingSub").textContent}")`
        );
      }
    );
  }

  // 4. الفلاتر
  const defKeys = TIMER_FILTER_DEFS.map(d => d.key);
  assert(defKeys.includes("fastObligatory") && defKeys.includes("fastRecommended"), "TIMER_FILTER_DEFS must expose the two fasting filters");
  assert(defKeys[0] === "obligatory" && defKeys[1] === "fastObligatory", "TIMER_FILTER_DEFS must place fastObligatory directly beside obligatory");
  const normDefault = normalizeTimerFilters(undefined);
  assert(normDefault.fastObligatory === true && normDefault.fastRecommended === false, "Default fasting filters: obligatory ON, recommended OFF");
  assert(WorshipSchedule.isTimerFilterLocked(normDefault, "fastObligatory") === true, "fastObligatory must be locked in the filter menu");
  const toggledOblig = WorshipSchedule.toggleTimerFilterState(normDefault, "fastObligatory");
  assert(toggledOblig.fastObligatory === true, "toggleTimerFilterState must keep fastObligatory locked ON");
  const toggled = WorshipSchedule.toggleTimerFilterState(normDefault, "fastRecommended");
  assert(toggled.fastRecommended === true, "toggleTimerFilterState must flip fastRecommended");

  // 4b. المسبحة: «رب اغفر لي 75» منفصلة وبسيطة، وكل ما ليس تسبيحاً أو مركّباً له إشعار تعليمي ورابط لصفحة العمل
  for (const gone of ["rabb_ighfir", "safar_dua10", "nisan70"]) {
    assert(!Object.hasOwn(TASBIH_PRESETS, gone), `Tasbih preset "${gone}" must be removed (complex or not a tasbih)`);
  }
  const rabb = TASBIH_PRESETS.rabb_ighfir75;
  assert(Boolean(rabb) && rabb.name === "رب اغفر لي 75" && rabb.stages.length === 1 && rabb.stages[0].target === 75, "rabb_ighfir75 must be a single-stage 75 counter");
  assert(byId.get(703)?.type === "تسبيحات وتهليلات واستغفار" && byId.get(703)?.execution_window?.recurrence === "anytime", "Deed 703 (general istighfar page) must exist as an anytime dhikr");
  assert(DEED_TASBIH_PRESETS[703]?.includes("rabb_ighfir75") && DEED_TASBIH_PRESETS[504]?.includes("rabb_ighfir75"), "Deeds 703 and 504 must link to rabb_ighfir75");
  const groupKeys = new Set(TASBIH_GROUP_DEFS.map(g => g.key));
  const orderSet = new Set(TASBIH_PRESET_ORDER);
  assert(orderSet.size === TASBIH_PRESET_ORDER.length, "TASBIH_PRESET_ORDER must not repeat presets");
  for (const pid of Object.keys(TASBIH_PRESETS)) {
    if (pid === "custom") continue;
    assert(orderSet.has(pid), `Preset ${pid} missing from TASBIH_PRESET_ORDER`);
    assert(groupKeys.has(TASBIH_PRESET_GROUPS[pid]), `Preset ${pid} must belong to a defined group`);
    if (TASBIH_PRESET_GROUPS[pid] !== "dhikr") {
      const guide = getTasbihPresetGuide(pid);
      assert(Boolean(guide) && typeof guide.note === "string" && guide.note.length >= 20, `Preset ${pid} (non-dhikr) needs an educational note`);
      assert(Boolean(guide) && byId.has(guide.deedId) && (DEED_TASBIH_PRESETS[guide.deedId] || []).includes(pid), `Preset ${pid}: guide deed ${guide?.deedId} must exist and link back to the preset`);
    }
  }
  for (const [pid, guide] of Object.entries(TASBIH_PRESET_GUIDE)) {
    const deed = byId.get(guide.deedId);
    assert(Boolean(deed), `TASBIH_PRESET_GUIDE.${pid}: deedId ${guide.deedId} must exist in catalog`);
    if (deed) {
      assert(deed.canonical_id == null, `TASBIH_PRESET_GUIDE.${pid}: deedId ${guide.deedId} must be canonical (canonical_id == null, got ${deed.canonical_id})`);
      assert(deed.schedule_mode !== "excluded", `TASBIH_PRESET_GUIDE.${pid}: deedId ${guide.deedId} must not have schedule_mode="excluded"`);
    }
  }
  assert(TASBIH_PRESET_GUIDE.jafar_tasbihat?.deedId === 35, `TASBIH_PRESET_GUIDE.jafar_tasbihat.deedId must be 35 (got ${TASBIH_PRESET_GUIDE.jafar_tasbihat?.deedId})`);

  // Regression: aml.js canonical_id resolution (#20 -> #35, missing target fallback, cycle guard)
  const amlJs = readText("assets/js/pages/aml.js");
  assert(
    amlJs.includes("async function resolveCanonicalDeed(") &&
    amlJs.includes("syncDeedUrlId(") &&
    amlJs.includes("visited.has(canonicalId)"),
    "assets/js/pages/aml.js must define resolveCanonicalDeed with visited-ID cycle guard and syncDeedUrlId URL normalization"
  );
  const fnMatch = amlJs.match(/async function resolveCanonicalDeed\([\s\S]*?\n\}/);
  assert(Boolean(fnMatch), "Could not locate resolveCanonicalDeed in assets/js/pages/aml.js");
  if (fnMatch) {
    const resolveCanonicalDeed = vm.runInNewContext(`(${fnMatch[0]})`, { fetchPerDeedBundle: async () => null });
    const deed20 = readJson("data/deeds/20.json");
    const deed35 = readJson("data/deeds/35.json");
    const realMap = new Map([[20, deed20], [35, deed35]]);
    const resolvedReal = await resolveCanonicalDeed(deed20, async id => realMap.get(id) ?? null);
    assert(resolvedReal?.id === 35 && resolvedReal?.canonical_id == null, `resolveCanonicalDeed must resolve deed #20 to canonical deed #35 (got #${resolvedReal?.id})`);

    const missingStart = { id: 901, canonical_id: 999999 };
    const resolvedMissing = await resolveCanonicalDeed(missingStart, async () => null);
    assert(resolvedMissing?.id === 901, `resolveCanonicalDeed must fall back to last valid bundle on missing target (got #${resolvedMissing?.id})`);

    let cycleFetches = 0;
    const cycleMap = new Map([
      [902, { id: 902, canonical_id: 903 }],
      [903, { id: 903, canonical_id: 902 }]
    ]);
    const resolvedCycle = await resolveCanonicalDeed(cycleMap.get(902), async id => {
      cycleFetches += 1;
      return cycleMap.get(id) ?? null;
    });
    assert(resolvedCycle?.id === 903 && cycleFetches === 1, `resolveCanonicalDeed must break cycles cleanly after 1 fetch (got id=${resolvedCycle?.id}, fetches=${cycleFetches})`);
  }

  for (const gid of Object.keys(TASBIH_PRESET_GROUPS)) assert(Object.hasOwn(TASBIH_PRESETS, gid), `Group map references unknown preset ${gid}`);
  const ctx = (month, day, dow, phase) => ({ hijriDate: { year: 1448, month, day }, shiftedGreg: new Date(Date.UTC(2027, 4, 15)), islamicDow: dow, solarPhase: phase });
  assert(getContextualTasbihPresetIds(buckets, ctx(12, 9, 5, "night"), 30).includes("arafah_eve_tasbihat1000"), "Night of Arafa must surface the Arafa-eve tasbih");
  const arafaDay = getContextualTasbihPresetIds(buckets, ctx(12, 9, 5, "day"), 30);
  assert(arafaDay.includes("arafah_tasbihat") && arafaDay.includes("dhulhijjah_tahlil10") && !arafaDay.includes("arafah_eve_tasbihat1000"), "Day of Arafa must surface the Arafa-day tasbih only");
  assert(getContextualTasbihPresetIds(buckets, ctx(9, 10, 2, "day"), 30).includes("ramadan_tasbihat10"), "Ramadan days must surface the daily Ramadan tasbihat");
  assert(getContextualTasbihPresetIds(buckets, ctx(9, 10, 2, "night"), 30).includes("ramadan_sahar"), "Ramadan nights must surface the sahar tasbihat");
  assert(getContextualTasbihPresetIds(buckets, ctx(9, 23, 2, "night"), 30).includes("qadr1000"), "The 23rd night of Ramadan must surface the Qadr counter");
  assert(getContextualTasbihPresetIds(buckets, ctx(4, 10, 2, "day"), 30).length === 0, "An ordinary day must not surface any contextual tasbih");

  const settings = { ...PrayerTiming.DEFAULT_TIMING_SETTINGS };
  withWorshipEnv(
    {
      calcSettings: settings,
      data: full,
      dataById: byId,
      dailyItems: full.filter(it => it.execution_window?.recurrence === "daily"),
      hijriDayBuckets: buckets,
      calendarSchedule: schedule,
      stateOverrides: {
        previewDate: null,
        showAsrFadila: false,
        showIshaOpt: false
      },
      stateKeys: ["hijri"]
    },
    () => {
      const idsOf = list => new Set(list.map(s => s.id));

      // 5. يوم صيام واجب (رمضان): محطتا الإمساك والإفطار بوقتيهما الصحيحين، وتتحكم بهما الفلاتر
      const ramadanNow = new Date("2027-02-15T09:00:00Z");
      state.hijri = { year: 1448, month: 9, day: 8 };
      worshipCache.key = "";
      const ramadanStations = buildWorshipStations(ramadanNow);
      const imsak = ramadanStations.find(s => s.id === "imsak");
      const iftar = ramadanStations.find(s => s.id === "iftar");
      assert(Boolean(imsak && iftar), "A Ramadan day must expose both imsak and iftar stations");
      if (imsak && iftar) {
        const pt = PrayerTiming.computePrayerTimes(BAGHDAD_COORDS, ramadanNow, settings, { timeZone: BAGHDAD_TZ }).pt;
        assert(imsak.fastingType === "obligatory" && iftar.fastingType === "obligatory", "Ramadan stations must be obligatory fasting");
        assert(imsak.time.getTime() === pt.fajr.getTime() - 10 * 60000 && imsak.endTime.getTime() === pt.fajr.getTime(), "Imsak must run from Fajr-10min to Fajr");
        assert(iftar.time.getTime() === pt.maghrib.getTime(), "Iftar must start at Maghrib");
      }
      // بين الغروب والمغرب: اليوم الهجري الجديد بدأ لكن صيام اليوم المنصرم لم ينتهِ، فيبقى إفطاره (لا إفطار الغد) حتى يمرّ المغرب
      {
        const ptR = PrayerTiming.computePrayerTimes(BAGHDAD_COORDS, ramadanNow, settings, { timeZone: BAGHDAD_TZ }).pt;
        const betweenNow = new Date(ptR.sunset.getTime() + 60000);
        assert(betweenNow.getTime() < ptR.maghrib.getTime(), "Test premise: Ja'fari Maghrib follows sunset");
        state.hijri = { year: 1448, month: 9, day: 9 };
        worshipCache.key = "";
        const between = buildWorshipStations(betweenNow);
        const iftarBetween = between.find(s => s.id === "iftar");
        assert(Boolean(iftarBetween) && Math.abs(iftarBetween.time.getTime() - ptR.maghrib.getTime()) < 1000, "Between sunset and Maghrib the pending iftar of the finishing day must stay on the page");
        assert(!between.some(s => s.id === "imsak"), "Between sunset and Maghrib tomorrow's imsak must not replace the pending iftar yet");
        const afterNow = new Date(ptR.maghrib.getTime() + 30 * 60000);
        worshipCache.key = "";
        const afterStations = buildWorshipStations(afterNow);
        const imsakAfter = afterStations.find(s => s.id === "imsak");
        const iftarAfter = afterStations.find(s => s.id === "iftar");
        assert(Boolean(imsakAfter && iftarAfter) && imsakAfter.time.getTime() > afterNow.getTime() && iftarAfter.time.getTime() > afterNow.getTime(), "After Maghrib the page must show tomorrow's imsak and iftar");
        state.hijri = { year: 1448, month: 9, day: 8 };
        worshipCache.key = "";
      }
      const visibleDefault = idsOf(WorshipSchedule.filterWorshipSchedule(ramadanStations, null, [], normalizeTimerFilters(undefined)).coreStations);
      assert(visibleDefault.has("imsak") && visibleDefault.has("iftar"), "Default filters must show obligatory fasting stations");
      const visibleLocked = idsOf(WorshipSchedule.filterWorshipSchedule(ramadanStations, null, [], { ...normalizeTimerFilters(undefined), fastObligatory: false }).coreStations);
      assert(visibleLocked.has("imsak") && visibleLocked.has("iftar"), "fastObligatory is locked ON and must keep obligatory fasting stations visible");

      // 6. يوم صيام مستحب (الاثنين) يظهر عند تفعيل «الصيام المستحب» فقط، ويوم عادي بلا محطات صيام
      const mondayNow = new Date("2026-12-14T09:00:00Z");
      state.hijri = { year: 1448, month: 7, day: 3 };
      worshipCache.key = "";
      const mondayStations = buildWorshipStations(mondayNow);
      assert(mondayStations.some(s => s.id === "iftar" && s.fastingType === "recommended"), "A Monday must expose recommended fasting stations");
      const monDefault = idsOf(WorshipSchedule.filterWorshipSchedule(mondayStations, null, [], normalizeTimerFilters(undefined)).coreStations);
      assert(!monDefault.has("imsak") && !monDefault.has("iftar"), "Recommended fasting stays hidden under default filters");
      const monOn = idsOf(WorshipSchedule.filterWorshipSchedule(mondayStations, null, [], { ...normalizeTimerFilters(undefined), fastRecommended: true }).coreStations);
      assert(monOn.has("imsak") && monOn.has("iftar"), "fastRecommended=true must show recommended fasting stations");
      const tuesdayNow = new Date("2026-12-15T09:00:00Z");
      state.hijri = { year: 1448, month: 7, day: 4 };
      worshipCache.key = "";
      assert(!buildWorshipStations(tuesdayNow).some(s => s.id === "imsak" || s.id === "iftar"), "An ordinary day must not expose fasting stations");

      // 7. ساعات النهار الاثنتا عشرة بطاقات منفردة بوقت كل ساعة، ونافلة الصبح في محطة نافلة الفجر، وأعمال السحر والصباح مخفية عند خلوها
      const hoursNow = new Date("2026-12-16T02:50:00Z"); // 05:50 بغداد
      state.hijri = { year: 1448, month: 4, day: 10 };
      worshipCache.key = "";
      const dayStations = buildWorshipStations(hoursNow);
      const byDeed = new Map();
      for (const s of dayStations) if (s.rawItem) byDeed.set(s.rawItem.id, s);
      let prevStart = 0;
      for (let id = 449; id <= 460; id++) {
        const e = byDeed.get(id);
        assert(Boolean(e) && e.parentStationId === "standalone_timed" && e.isStandaloneTimed === true, `Day-hour deed ${id} must be a standalone_timed card (got ${JSON.stringify(e?.parentStationId)})`);
        if (e?.time) {
          assert(e.time.getTime() > prevStart, `Day-hour deed ${id} must start after the previous hour`);
          prevStart = e.time.getTime();
        }
      }
      const filteredOrd = WorshipSchedule.filterWorshipSchedule(
        worshipCache.coreStations,
        worshipCache.groupedMafatih,
        worshipCache.anytimeDeeds,
        WorshipSchedule.DEFAULT_TIMER_FILTERS
      );
      assert(!filteredOrd.coreStations.some(s => s.id === "sahar"), "Non-Ramadan ordinary day must hide empty sahar station");
      assert(!(worshipCache.coreStations || []).some(s => s.id === "morning_deeds"), "Unused morning_deeds station must be removed from coreStations");
      assert(!filteredOrd.coreStations.some(s => s.id === "morning_deeds"), "Unused morning_deeds station must not appear in filtered coreStations");
      assert(!Object.hasOwn(WorshipSchedule.CORE_STATION_ORDER, "morning_deeds"), "CORE_STATION_ORDER must not contain morning_deeds");
      assert(!Object.hasOwn(CORE_STATION_GUIDES, "morning_deeds"), "CORE_STATION_GUIDES must not contain morning_deeds");
      const alertSyncSrc = readText("assets/js/alert-sync.js");
      assert(!alertSyncSrc.includes("\"morning_deeds\""), "alert-sync.js must not reference morning_deeds");

      // 7b. الأعمال الشهرية (#207، #209) تحمل isMonthly: true مع إبقاء isOccasion: true وتعرض شارة «شهري» قبل «مناسبة اليوم»
      const hijriDay1Now = new Date("2026-10-12T07:00:00Z"); // 10:00 بغداد
      state.hijri = { year: 1448, month: 5, day: 1 };
      worshipCache.key = "";
      const day1Stations = buildWorshipStations(hijriDay1Now);
      for (const monthlyId of [207, 209]) {
        const entry = day1Stations.find(s => s.rawItem && s.rawItem.id === monthlyId);
        assert(Boolean(entry) && entry.untimed === true, `Hijri day 1 monthly deed #${monthlyId} must appear as an untimed entry`);
        assert(entry?.isMonthly === true, `Hijri day 1 monthly deed #${monthlyId} must emit isMonthly: true`);
        assert(entry?.isOccasion === true, `Hijri day 1 monthly deed #${monthlyId} must preserve isOccasion: true`);
      }
      const timesPageSrc = readText("assets/js/pages/times.js");
      assert(
        /const pillStr\s*=\s*deed\.isMonthly\s*\?\s*"شهري"\s*:\s*\(\s*deed\.isOccasion\s*\?\s*"مناسبة اليوم"/.test(timesPageSrc),
        "times.js pillStr must check deed.isMonthly ('شهري') before deed.isOccasion ('مناسبة اليوم')"
      );
      state.hijri = { year: 1448, month: 4, day: 10 };
      worshipCache.key = "";
      assert(
        WorshipSchedule.DAILY_UNTIMED_SECTIONS.length === 3 &&
        WorshipSchedule.DAILY_UNTIMED_SECTIONS[0]?.key === "today" &&
        WorshipSchedule.DAILY_UNTIMED_SECTIONS[0]?.label === "اليوم",
        "DAILY_UNTIMED_SECTIONS must merge daily/weekly/monthly/annual into a single 'اليوم' section"
      );
      assert(
        !WorshipSchedule.DAILY_UNTIMED_SECTIONS.some(s => ["annual", "monthly", "weekday", "daily_general", "occasions"].includes(s.key)),
        "DAILY_UNTIMED_SECTIONS must not include separate annual/monthly/weekly/daily_general/occasions subsections"
      );
      assert(WorshipSchedule.DAILY_UNTIMED_SECTIONS.some(s => s.key === "purpose_specific" && s.label === "أدعية لحاجات وأغراض محددة"), "DAILY_UNTIMED_SECTIONS must include أدعية لحاجات وأغراض محددة");
      assert(WorshipSchedule.DAILY_UNTIMED_SECTIONS.some(s => s.key === "bedtime" && s.label === "قبل النوم"), "DAILY_UNTIMED_SECTIONS must include قبل النوم");
      assert(WorshipSchedule.getDailyUntimedSection({ id: "occ-1", isOccasion: true, name: "عمل مناسبة" }) === "today", "Occasion untimed deed must categorize under today section");
      assert(WorshipSchedule.getDailyUntimedSection({ id: "wk-1", isWeekly: true, name: "عمل أسبوعي" }) === "today", "Weekly untimed deed must categorize under today section");
      assert(WorshipSchedule.getDailyUntimedSection({ id: "mo-1", isMonthly: true, name: "عمل شهري" }) === "today", "Monthly untimed deed must categorize under today section");
      assert(WorshipSchedule.getDailyUntimedSection(byDeed.get(558)) === "bedtime", "Bedtime deed 558 must categorize under bedtime section");
      assert(WorshipSchedule.getDailyUntimedSection(byDeed.get(542)) === "purpose_specific", "Purpose-specific deed 542 must categorize under purpose_specific section");
      assert(byDeed.get(446)?.parentStationId === "nafila_fajr", `Deed 446 (نافلة صلاة الصبح) must attach to nafila_fajr (got ${JSON.stringify(byDeed.get(446)?.parentStationId)})`);
      for (const id of OFF_TIMES_PAGE_IDS) {
        assert(!byDeed.has(id), `Deed ${id} must not appear on the times page`);
      }

      // 8. نهايات المحطات: لكل محطة بداية ونهاية معروفتان، والظهر تنتهي قبل العصر والمغرب قبل العشاء (مع فضيلة العصر والعشاء وبدونها)
      for (const [fad, ish] of [[false, false], [true, true]]) {
        state.showAsrFadila = fad;
        state.showIshaOpt = ish;
        worshipCache.key = "";
        const coreNow = buildWorshipStations(new Date("2026-12-16T09:00:00Z")).filter(s => s.isCore);
        for (const s of coreNow) {
          const ok = s.time instanceof Date && !Number.isNaN(s.time.getTime()) && s.endTime instanceof Date && !Number.isNaN(s.endTime.getTime()) && s.endTime.getTime() > s.time.getTime();
          assert(ok, `Station ${s.id}: start and end must be valid dates with the end after the start (asrFadila=${fad})`);
        }
        const st = id => coreNow.find(s => s.id === id);
        assert(st("dhuhr") && st("asr") && st("dhuhr").endTime.getTime() < st("asr").endTime.getTime(), `Dhuhr must end before Asr (asrFadila=${fad})`);
        assert(st("maghrib") && st("isha") && st("maghrib").endTime.getTime() < st("isha").endTime.getTime(), `Maghrib must end before Isha (ishaOpt=${ish})`);
        if (!fad) assert(st("dhuhr").time.getTime() === st("asr").time.getTime(), "Without the Asr virtue option Dhuhr and Asr start together");
      }
      state.showAsrFadila = false;
      state.showIshaOpt = false;
      worshipCache.key = "";

      // 9. أقسام الأعمال داخل الصلوات: قبل / أثناء / بعد / أعمال هذا الوقت
      assert(WorshipSchedule.isPrayerPhaseStation("subh") && WorshipSchedule.isPrayerPhaseStation("nafila_dhuhr") && WorshipSchedule.isPrayerPhaseStation("layl"), "Obligatory and recommended prayer stations must use before/during/after sections");
      assert(!WorshipSchedule.isPrayerPhaseStation("shuruq") && !WorshipSchedule.isPrayerPhaseStation("morning_deeds") && !WorshipSchedule.isPrayerPhaseStation("eve_deeds") && !WorshipSchedule.isPrayerPhaseStation("iftar"), "Non-prayer stations (including shuruq) must not use prayer sections");
      assert(WorshipSchedule.PRAYER_PHASES.some(p => p.key === "general" && p.label === "أعمال هذا الوقت"), "PRAYER_PHASES must include the neutral general phase");
      const phaseOf = id => WorshipSchedule.getDeedPrayerPhase(byId.get(id));
      for (const id of [36, 408, 571, 572]) assert(phaseOf(id) === "before", `Deed ${id} must be a before-prayer deed (got ${phaseOf(id)})`);
      for (const id of [364, 439, 440, 442, 443, 446, 577, 578]) assert(phaseOf(id) === "during", `Deed ${id} must be a during-prayer deed (got ${phaseOf(id)})`);
      for (const id of [3, 8, 365, 413, 438]) assert(phaseOf(id) === "after", `Deed ${id} must be an after-prayer deed (got ${phaseOf(id)})`);
      for (const id of [444, 558, 559, 560, 561, 562, 672, 674, 675, 696]) assert(phaseOf(id) === "general", `Bedtime/wake-up deed ${id} must default to the general phase (got ${phaseOf(id)})`);
    }
  );

  return {
    name: "fasting-taxonomy",
    ok: errors.length === 0,
    errors,
    summary: `${CANONICAL_SHELF_ORDER.length} categories (incl. تعلم), fasting classification + imsak/iftar stations + filters, 12 standalone day-hour deeds, isMonthly badges (#207/#209), morning_deeds removal, and نافلة الصبح attachment verified`
  };
}

await runCli(import.meta.url, validateFastingTaxonomy);
