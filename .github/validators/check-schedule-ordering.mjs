import { runCli, readJson, createAssert } from "./lib/load-data.mjs";
import { withMockEnv } from "./lib/mock-env.mjs";
import AstroEngine from "../../assets/js/astro-engine.js";
import PrayerTiming from "../../assets/js/prayer-timing.js";
import WorshipSchedule from "../../assets/js/worship-schedule.js";
import { lookupDayBucketIds } from "../../assets/js/day-buckets.js";
import { state } from "../../assets/js/state.js";
import {
  buildWorshipStations,
  worshipCache
} from "../../assets/js/worship-engine.js";

const BAGHDAD_COORDS = { lat: 33.3152, lng: 44.3661 };
const BAGHDAD_TZ = "Asia/Baghdad";

function indexOfId(list, id) {
  return list.findIndex(st => st && st.id === id);
}

export function validateScheduleOrdering(datasets) {
  const { errors, assert } = createAssert();

  const full = datasets?.full ?? readJson("data/mafatih_full.json");
  const buckets = datasets?.buckets ?? readJson("data/hijri_day_buckets.json");
  const schedule = datasets?.schedule ?? readJson("data/calendar_schedule.json");

  withMockEnv(
    {
      state: {
        coords: { ...BAGHDAD_COORDS },
        location: { ...BAGHDAD_COORDS, cityAr: "بغداد", countryAr: "العراق", tz: BAGHDAD_TZ, source: "manual" },
        calcSettings: { ...PrayerTiming.DEFAULT_TIMING_SETTINGS },
        data: full,
        dataById: new Map(full.map(item => [item.id, item])),
        dailyItems: [],
        hijriDayBuckets: buckets,
        calendarSchedule: schedule,
        previewDate: null,
        showAsrFadila: false,
        showIshaOpt: false
      },
      stateKeys: ["hijri"],
      cleanup() {
        worshipCache.key = "";
      }
    },
    () => {

    // 1. Default Ja'fari liturgical tartib on Baghdad 2026-12-17:
    //    dhuhr before asr, maghrib before isha in activeNow and upcoming
    const morningNow = new Date("2026-12-17T06:00:00Z"); // 09:00+03:00
    state.hijri = { year: 1448, month: 7, day: 7 };
    worshipCache.key = "";
    const morningStations = buildWorshipStations(morningNow);
    const morningPart = WorshipSchedule.partitionStations(morningNow, morningStations);
    const upDhuhr = indexOfId(morningPart.upcoming, "dhuhr");
    const upAsr = indexOfId(morningPart.upcoming, "asr");
    const upMaghrib = indexOfId(morningPart.upcoming, "maghrib");
    const upIsha = indexOfId(morningPart.upcoming, "isha");
    assert(upDhuhr !== -1 && upAsr !== -1 && upDhuhr < upAsr, `Morning upcoming must place dhuhr (${upDhuhr}) before asr (${upAsr})`);
    assert(upMaghrib !== -1 && upIsha !== -1 && upMaghrib < upIsha, `Morning upcoming must place maghrib (${upMaghrib}) before isha (${upIsha})`);

    const afternoonNow = new Date("2026-12-17T10:00:00Z"); // 13:00+03:00 (after Dhuhr)
    worshipCache.key = "";
    const afternoonStations = buildWorshipStations(afternoonNow);
    const afternoonPart = WorshipSchedule.partitionStations(afternoonNow, afternoonStations);
    const actDhuhr = indexOfId(afternoonPart.activeNow, "dhuhr");
    const actAsr = indexOfId(afternoonPart.activeNow, "asr");
    assert(actDhuhr !== -1 && actAsr !== -1 && actDhuhr < actAsr, `Afternoon activeNow must place dhuhr (${actDhuhr}) before asr (${actAsr})`);
    const aftUpMaghrib = indexOfId(afternoonPart.upcoming, "maghrib");
    const aftUpIsha = indexOfId(afternoonPart.upcoming, "isha");
    assert(aftUpMaghrib !== -1 && aftUpIsha !== -1 && aftUpMaghrib < aftUpIsha, `Afternoon upcoming must place maghrib (${aftUpMaghrib}) before isha (${aftUpIsha})`);

    // 2. Friday Eve (2026-12-17 after sunset -> Islamic Friday Eve, Rajab 1448)
    const fridayEveNow = new Date("2026-12-17T15:30:00Z"); // 18:30+03:00 (after Maghrib)
    state.hijri = { year: 1448, month: 7, day: 8 };
    worshipCache.key = "";
    const fridayEveStations = buildWorshipStations(fridayEveNow);
    const fridayEvePart = WorshipSchedule.partitionStations(fridayEveNow, fridayEveStations);
    const actMaghrib = indexOfId(fridayEvePart.activeNow, "maghrib");
    const actIsha = indexOfId(fridayEvePart.activeNow, "isha");
    assert(actMaghrib !== -1 && actIsha !== -1 && actMaghrib < actIsha, `Evening activeNow must place maghrib (${actMaghrib}) before isha (${actIsha})`);

    const eveAnytime = worshipCache.anytimeDeeds || [];
    assert(eveAnytime.length > 0, "Friday Eve anytimeDeeds must be non-empty");
    if (eveAnytime.length > 0) {
      let prevTier = 0;
      for (const st of eveAnytime) {
        const t = WorshipSchedule.getDeedSpecificityTier(st);
        assert(t >= prevTier, `Friday Eve anytimeDeeds tier ordering broken at ${st.id} (tier ${t} < prev ${prevTier})`);
        prevTier = t;
      }
    }

    // Friday Eve eve_deeds drawer ordering: weekly practice deeds (m-18, m-51) ahead of all-Rajab (m-105), numeric ID order (reference_notes m-17, m-394 excluded)
    const eveDeedsOnFri = fridayEveStations.filter(st => st.rawItem && st.parentStationId === "eve_deeds");
    const sortedFriEve = WorshipSchedule.sortDrawerDeeds(fridayEveNow, eveDeedsOnFri);
    const idx17 = indexOfId(sortedFriEve, "m-17");
    const idx18 = indexOfId(sortedFriEve, "m-18");
    const idx51 = indexOfId(sortedFriEve, "m-51");
    const idx394 = indexOfId(sortedFriEve, "m-394");
    const idx105 = indexOfId(sortedFriEve, "m-105");
    assert(idx17 === -1 && idx394 === -1, `Friday Eve eve_deeds must exclude reference_note virtue essays m-17 (${idx17}) and m-394 (${idx394})`);
    assert(idx18 !== -1 && idx51 !== -1, `Friday Eve eve_deeds should contain m-18 (${idx18}) and m-51 (${idx51})`);
    assert(idx105 !== -1, `Friday Eve in Rajab eve_deeds should contain all-Rajab m-105 (${idx105})`);
    if (idx18 !== -1 && idx51 !== -1 && idx105 !== -1) {
      assert(idx18 < idx51, `Friday Eve eve_deeds should order numeric IDs m-18 (${idx18}) < m-51 (${idx51})`);
      assert(idx51 < idx105, `Friday Eve eve_deeds should order weekly m-51 (${idx51}) ahead of all-Rajab m-105 (${idx105})`);
    }

    // 3. Friday daytime (2026-12-18): newly active weekly/occasion deeds at index 0 of anytimeDeeds
    const fridayDayNow = new Date("2026-12-18T07:00:00Z"); // 10:00+03:00
    state.hijri = { year: 1448, month: 7, day: 8 };
    worshipCache.key = "";
    buildWorshipStations(fridayDayNow);
    const fridayAnytime = worshipCache.anytimeDeeds || [];
    assert(fridayAnytime.length > 0, "Friday daytime anytimeDeeds must be non-empty");
    if (fridayAnytime.length > 0) {
      const firstTier = WorshipSchedule.getDeedSpecificityTier(fridayAnytime[0]);
      assert(firstTier < 5, `Friday daytime anytimeDeeds[0] (${fridayAnytime[0].id}) must be occasion/weekly (tier < 5), got tier=${firstTier}`);
    }

    // 4. 23 Ramadan (1448-09-23) eve_deeds drawer ordering: Laylat al-Qadr (m-164, m-173) ahead of all-Ramadan (m-130..m-139)
    const qadrEveNow = new Date("2027-03-01T16:30:00Z"); // 19:30+03:00 (after sunset)
    state.hijri = { year: 1448, month: 9, day: 23 };
    worshipCache.key = "";
    const qadrStations = buildWorshipStations(qadrEveNow);
    const qadrEveDeeds = WorshipSchedule.sortDrawerDeeds(
      qadrEveNow,
      qadrStations.filter(st => st.rawItem && st.parentStationId === "eve_deeds")
    );
    const idx164 = indexOfId(qadrEveDeeds, "m-164");
    const idx173 = indexOfId(qadrEveDeeds, "m-173");
    assert(idx164 !== -1 && idx173 !== -1, `23 Ramadan eve_deeds must include Laylat al-Qadr m-164 (${idx164}) and m-173 (${idx173})`);
    const allRamadanIndices = [];
    for (let id = 130; id <= 139; id++) {
      const idx = indexOfId(qadrEveDeeds, `m-${id}`);
      if (idx !== -1) allRamadanIndices.push({ id: `m-${id}`, idx });
    }
    assert(allRamadanIndices.length > 0, "23 Ramadan eve_deeds should include all-Ramadan deeds (m-130..m-139)");
    if (idx164 !== -1 && idx173 !== -1 && allRamadanIndices.length > 0) {
      const firstRamadan = allRamadanIndices.reduce((a, b) => (a.idx < b.idx ? a : b));
      assert(idx164 < firstRamadan.idx && idx173 < firstRamadan.idx,
        `23 Ramadan eve_deeds must place m-164 (${idx164}) and m-173 (${idx173}) ahead of ${firstRamadan.id} (${firstRamadan.idx})`);
    }

    // 5. Pre-Fajr ongoingNight.nightPrayer preservation across 23:59 -> 00:00 local time
    const najafCoords = { lat: 32.0, lng: 44.336 };
    for (const off of [60, 210, -30, 0]) {
      const prev2359 = new Date("2026-12-15T20:59:00Z"); // 23:59 Baghdad
      const next0000 = new Date("2026-12-15T21:00:00Z"); // 00:00 Baghdad (2026-12-16)
      const prevSched = AstroEngine.computeDaySchedule(najafCoords, prev2359, { method: "Jafari", adjustments: { nightPrayer: off } }, { timeZone: "Asia/Baghdad" });
      const nextSched = AstroEngine.computeDaySchedule(najafCoords, next0000, { method: "Jafari", adjustments: { nightPrayer: off } }, { timeZone: "Asia/Baghdad" });
      const ctx2359 = WorshipSchedule.resolveScheduleTimeContext({ now: prev2359, baseTimes: prevSched, nextBaseTimes: nextSched });
      const ctx0000 = WorshipSchedule.resolveScheduleTimeContext({ now: next0000, baseTimes: nextSched, prevBaseTimes: prevSched, ongoingSunnah: { middleOfTheNight: nextSched.ongoingNight.middleOfTheNight } });
      const layl2359 = WorshipSchedule.buildCoreWorshipStations({ ...ctx2359 }).find(s => s.id === "layl");
      const layl0000 = WorshipSchedule.buildCoreWorshipStations({ ...ctx0000 }).find(s => s.id === "layl");
      assert(layl2359 && layl0000 && layl2359.time.getTime() === layl0000.time.getTime(),
        `Pre-Fajr nightPrayer offset=${off}: layl jumped across 00:00 (${layl2359?.time?.toISOString()} -> ${layl0000?.time?.toISOString()})`);
    }

    // 6. Shuruq opt-in visibility under default filters (nawafil=false) & Dhuhr clamp in buildAlertSpecialStations
    const shuruqCore = WorshipSchedule.buildCoreWorshipStations({
      ...WorshipSchedule.resolveScheduleTimeContext({ now: fridayDayNow, baseTimes: AstroEngine.computeDaySchedule(najafCoords, fridayDayNow, { method: "Jafari" }, { timeZone: "Asia/Baghdad" }) }),
      showShuruq: true
    });
    const filteredShuruq = WorshipSchedule.filterWorshipSchedule(shuruqCore, null, [], WorshipSchedule.DEFAULT_TIMER_FILTERS);
    assert(filteredShuruq.coreStations.some(s => s.id === "shuruq"), "shuruq must stay visible under DEFAULT_TIMER_FILTERS when showShuruq=true");
    const tightSunrise = new Date("2026-12-15T06:50:00Z");
    const tightDhuhr = new Date("2026-12-15T06:55:00Z");
    const specialsClamped = WorshipSchedule.buildAlertSpecialStations(
      { fajr: new Date("2026-12-15T05:00:00Z"), sunrise: tightSunrise, dhuhr: tightDhuhr },
      { middleOfTheNight: new Date("2026-12-15T20:00:00Z") }
    );
    assert(specialsClamped.shuruq.time.getTime() === tightDhuhr.getTime(), "buildAlertSpecialStations must clamp shuruq to dayPt.dhuhr");

    // 7. Backward-compatible solar_range runtime matching & tier-4 specificity
    const synthBuckets = { solar_range: [{ start_month: 12, start_day: 25, end_month: 1, end_day: 5, daytime: [999], eve_after_sunset: [999] }] };
    assert(lookupDayBucketIds(synthBuckets, 7, 1, 30, 1, 1, 2).dayIds.includes(999), "lookupDayBucketIds must match year-wrapping solar_range");
    assert(!lookupDayBucketIds(synthBuckets, 7, 1, 30, 1, 2, 2).dayIds.includes(999), "lookupDayBucketIds must not match outside solar_range");
    const rangeTier = WorshipSchedule.getDeedSpecificityTier({ rawItem: { id: 999, execution_window: { recurrence: "annual", solar_range: { start_month: 3, start_day: 21, end_month: 4, end_day: 20 } } } });
    assert(rangeTier === 4, `solar_range deed must have specificity tier 4 (got ${rangeTier})`);
    // 8. 15 Sha'ban eve (1448-08-15, Baghdad 2027-01-22T15:30:00Z) vs non-15 Sha'ban eve:
    //    ID 120 (Shaban Salawat) appears in eve_deeds on 15 Sha'ban eve and stays absent on other Sha'ban eves
    const shaban15EveNow = new Date("2027-01-22T15:30:00Z"); // 18:30+03:00 (after sunset on 14 Sha'ban -> 15 Sha'ban eve)
    state.hijri = { year: 1448, month: 8, day: 15 };
    worshipCache.key = "";
    const shaban15Stations = buildWorshipStations(shaban15EveNow);
    const shaban15EveDeeds = shaban15Stations.filter(st => st.rawItem && st.parentStationId === "eve_deeds");
    assert(
      indexOfId(shaban15EveDeeds, "m-120") !== -1,
      "15 Sha'ban eve (1448-08-15) eve_deeds must include ID 120 (m-120 Shaban Salawat)"
    );

    const shaban14EveNow = new Date("2027-01-21T15:30:00Z"); // 18:30+03:00 (after sunset on 13 Sha'ban -> 14 Sha'ban eve)
    state.hijri = { year: 1448, month: 8, day: 14 };
    worshipCache.key = "";
    const shaban14Stations = buildWorshipStations(shaban14EveNow);
    const shaban14EveDeeds = shaban14Stations.filter(st => st.rawItem && st.parentStationId === "eve_deeds");
    assert(
      indexOfId(shaban14EveDeeds, "m-120") === -1,
      "Non-15 Sha'ban eve (1448-08-14) eve_deeds must not include ID 120 (m-120 Shaban Salawat)"
    );
    }
  );

  return {
    name: "schedule-ordering",
    ok: errors.length === 0,
    errors,
    summary: "Default Ja'fari tartib (dhuhr<asr, maghrib<isha), Friday/occasion anytimeDeeds priority, and 23 Ramadan / Friday Eve eve_deeds specificity ordering verified"
  };
}

await runCli(import.meta.url, validateScheduleOrdering);
