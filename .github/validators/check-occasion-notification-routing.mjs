import { runCli, readJson, readText, createAssert } from "./lib/load-data.mjs";
import { withWorshipEnv } from "./lib/mock-env.mjs";
import PrayerTiming from "../../assets/js/prayer-timing.js";
import { state } from "../../assets/js/state.js";
import { buildWorshipStations, worshipCache } from "../../assets/js/worship-engine.js";
import {
  MAJOR_HIJRI_OCCASION_MAP,
  buildHijriOccasionFocusUrl,
  buildSwSchedulePayload
} from "../../assets/js/alert-sync.js";

const EVE_OCCASION_KEYS = new Set(["8-15", "9-1", "9-19", "9-21", "9-23"]);
const MIXED_DAY_OCCASION_KEYS = new Set(["1-10", "7-27", "10-1", "12-9", "12-10", "12-18"]);
const UNTIMED_DAY_OCCASION_KEYS = new Set(["2-20", "3-17", "6-20", "7-13", "11-25", "12-24"]);

export function validateOccasionNotificationRouting(datasets) {
  const { errors, assert } = createAssert();

  const full = datasets?.full ?? readJson("data/mafatih_full.json");
  const buckets = datasets?.buckets ?? readJson("data/hijri_day_buckets.json");
  const schedule = datasets?.schedule ?? readJson("data/calendar_schedule.json");
  const alertSyncJs = readText("assets/js/alert-sync.js");
  const swJs = readText("sw.js");
  const timesJs = readText("assets/js/pages/times.js");
  const timesInteractionsJs = readText("assets/js/pages/times-interactions.js");

  // 1. Verify MAJOR_HIJRI_OCCASION_MAP completeness (18 occasions: 5 eve + 13 day)
  assert(
    MAJOR_HIJRI_OCCASION_MAP.size === 18,
    `MAJOR_HIJRI_OCCASION_MAP must contain 18 major occasions, got ${MAJOR_HIJRI_OCCASION_MAP.size}`
  );
  for (const [key, occ] of MAJOR_HIJRI_OCCASION_MAP.entries()) {
    const url = buildHijriOccasionFocusUrl(key, occ.phase);
    const expectedUrl = `/?focus=occasion&occ=${encodeURIComponent(key)}&phase=${encodeURIComponent(occ.phase)}`;
    assert(
      url === expectedUrl,
      `buildHijriOccasionFocusUrl(${key}, ${occ.phase}) must return ${expectedUrl}, got ${url}`
    );
  }
  assert(
    buildHijriOccasionFocusUrl("", "") === "/?focus=daily-deeds",
    "buildHijriOccasionFocusUrl('', '') must preserve backward-compatible fallback '/?focus=daily-deeds'"
  );

  // 2. Verify alert-sync.js, sw.js, and times.js wiring
  assert(
    alertSyncJs.includes("occasionKey") &&
    alertSyncJs.includes("occasionPhase") &&
    alertSyncJs.includes("buildHijriOccasionFocusUrl("),
    "assets/js/alert-sync.js must attach occasionKey, occasionPhase, and phase-aware focus URL to Hijri occasion alerts"
  );
  assert(
    swJs.includes("notifData.occasionKey = st.occasionKey") &&
    swJs.includes("notifData.occasionPhase = st.occasionPhase") &&
    swJs.includes("type: 'FOCUS_OCCASION'") &&
    swJs.includes("type: 'FOCUS_DAILY_DEEDS'"),
    "sw.js must forward occasionKey/occasionPhase and post FOCUS_OCCASION while keeping FOCUS_DAILY_DEEDS fallback"
  );
  assert(
    timesJs.includes('focusVal === "occasion"') &&
    timesJs.includes('params.delete("occ")') &&
    timesJs.includes('params.delete("phase")') &&
    timesJs.includes('e?.data?.type === "FOCUS_OCCASION"') &&
    timesJs.includes('e?.data?.type === "FOCUS_DAILY_DEEDS"') &&
    timesInteractionsJs.includes("findOccasionTimedStationWrap(") &&
    timesInteractionsJs.includes("openAndScrollStationDrawer("),
    "assets/js/pages/times.js and times-interactions.js must consume FOCUS_OCCASION / ?focus=occasion&occ&phase, clean URL params, and route to timed stations or untimed shelf"
  );

  // 3. Verify buildSwSchedulePayload preserves occasionKey, occasionPhase, and URL
  const sampleFire = new Date("2026-07-01T04:00:00Z");
  const sampleNow = new Date("2026-07-01T03:00:00Z");
  let payloadChecked = false;
  withWorshipEnv(
    {
      calcSettings: { ...PrayerTiming.DEFAULT_TIMING_SETTINGS },
      data: full,
      dailyItems: [],
      hijriDayBuckets: buckets,
      calendarSchedule: schedule,
      stateOverrides: {
        previewDate: null
      },
      stateKeys: ["hijri"]
    },
    () => {
      const payload = buildSwSchedulePayload(sampleNow, [], [
        {
          id: "hijri_occ_9_23",
          isHijriOccasion: true,
          occasionKey: "9-23",
          occasionPhase: "eve",
          name: "ليلة القدر الثالثة",
          title: "مفاتيح الجنان — تذكير بمناسبة هجرية",
          body: "ليلة القدر الثالثة",
          url: buildHijriOccasionFocusUrl("9-23", "eve"),
          time: sampleFire
        }
      ]);
      const st = payload?.stations?.find(x => x.id === "hijri_occ_9_23");
      assert(
        Boolean(st) &&
        st.occasionKey === "9-23" &&
        st.occasionPhase === "eve" &&
        st.url === "/?focus=occasion&occ=9-23&phase=eve",
        "buildSwSchedulePayload must serialize occasionKey, occasionPhase, and phase-aware URL"
      );
      payloadChecked = true;

      // 4. Simulate all 18 major occasions through buildWorshipStations
      let routedCount = 0;
      for (const [key, occ] of MAJOR_HIJRI_OCCASION_MAP.entries()) {
        const isEve = occ.phase === "eve";
        // For eve occasions: evaluate at 19:30+03:00 (16:30 UTC, after Maghrib in Baghdad)
        // For day occasions: evaluate at 10:00+03:00 (07:00 UTC, daytime after Sunrise)
        const now = isEve
          ? new Date("2026-07-01T16:30:00Z")
          : new Date("2026-07-01T07:00:00Z");

        state.hijri = { year: 1448, month: occ.month, day: occ.day };
        worshipCache.key = "";
        buildWorshipStations(now);

        const grouped = worshipCache.groupedMafatih || new Map();
        const standaloneTimed = Array.isArray(worshipCache.standaloneTimedDeeds) ? worshipCache.standaloneTimedDeeds : [];
        const anytime = Array.isArray(worshipCache.anytimeDeeds) ? worshipCache.anytimeDeeds : [];

        // Collect timed occasion deeds per station (grouped + standalone timed cards) and verify zero duplication in anytimeDeeds
        const timedIds = new Set();
        const timedOccasionStations = [];
        for (const [stationId, list] of grouped.entries()) {
          if (!Array.isArray(list)) continue;
          let hasOcc = false;
          for (const d of list) {
            const rawId = d?.rawItem?.id != null ? Number(d.rawItem.id) : null;
            if (rawId != null) timedIds.add(rawId);
            if (d && d.isOccasion === true) hasOcc = true;
          }
          if (hasOcc) timedOccasionStations.push(stationId);
        }
        let hasStandaloneOcc = false;
        for (const d of standaloneTimed) {
          const rawId = d?.rawItem?.id != null ? Number(d.rawItem.id) : null;
          if (rawId != null) timedIds.add(rawId);
          if (d && d.isOccasion === true) hasStandaloneOcc = true;
        }
        if (hasStandaloneOcc) timedOccasionStations.push("standalone_timed");

        const untimedOccasionDeeds = [];
        for (const d of anytime) {
          const rawId = d?.rawItem?.id != null ? Number(d.rawItem.id) : null;
          assert(
            rawId == null || !timedIds.has(rawId),
            `Occasion ${key}: timed deed #${rawId} must not be duplicated in anytimeDeeds (#dailyUntimedWrap)`
          );
          if (d && d.isOccasion === true) untimedOccasionDeeds.push(d);
        }

        if (EVE_OCCASION_KEYS.has(key)) {
          const hasEveTimed = timedOccasionStations.includes("eve_deeds") || timedOccasionStations.includes("sahar");
          assert(
            hasEveTimed,
            `Eve occasion ${key} (${occ.name}) must route to eve_deeds or sahar timed station (found: [${timedOccasionStations.join(", ")}])`
          );
          routedCount++;
        } else if (key === "1-1") {
          const hasDeed195 = Array.from(grouped.values()).some(
            list => Array.isArray(list) && list.some(d => Number(d?.rawItem?.id) === 195 && d.isOccasion === true)
          );
          assert(
            timedOccasionStations.length > 0 && hasDeed195,
            `1 Muharram (1-1) must route to a timed station containing deed #195 (stations: [${timedOccasionStations.join(", ")}])`
          );
          routedCount++;
        } else if (MIXED_DAY_OCCASION_KEYS.has(key)) {
          assert(
            timedOccasionStations.length > 0,
            `Mixed daytime occasion ${key} (${occ.name}) must surface primary timed occasion deeds in a timed station`
          );
          routedCount++;
        } else if (UNTIMED_DAY_OCCASION_KEYS.has(key)) {
          assert(
            untimedOccasionDeeds.length > 0,
            `Untimed daytime occasion ${key} (${occ.name}) must surface occasion deeds in #dailyUntimedWrap`
          );
          routedCount++;
        } else {
          assert(
            timedOccasionStations.length > 0 || untimedOccasionDeeds.length > 0,
            `Occasion ${key} (${occ.name}) must resolve to at least one visible Home container`
          );
          routedCount++;
        }
      }

      assert(routedCount === 18, `Expected 18 verified occasions, got ${routedCount}`);
    }
  );

  assert(payloadChecked, "SW schedule payload serialization check must execute");

  return {
    name: "occasion-notification-routing",
    ok: errors.length === 0,
    summary: `All 18 major Hijri occasions verified (5 eve + 1-1 + 6 mixed timed + 6 untimed daytime), phase-aware SW/URL routing active, and zero duplication in #dailyUntimedWrap`,
    errors
  };
}

await runCli(import.meta.url, validateOccasionNotificationRouting);
