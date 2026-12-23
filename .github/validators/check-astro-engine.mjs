import { runCli } from "./lib/load-data.mjs";
import { BAGHDAD_COORDS, BAGHDAD_TZ } from "./lib/mocks.mjs";
import AstroEngine from "../../assets/js/astro-engine.js";
const PrayerTiming = AstroEngine;
const SunsetBoundary = AstroEngine;
import TzDate from "../../assets/js/state.js";
import WorshipSchedule from "../../assets/js/worship-engine.js";

const MS_MIN = 60000;

function isFiniteDate(d) {
  return d instanceof Date && Number.isFinite(d.getTime());
}

export function validateAstroEngine() {
  const errors = [];
  let checks = 0;

  // 1. High-latitude solstices across Oslo, Reykjavik, Tromso, Ushuaia, London
  const highLatCities = [
    { name: "Oslo", lat: 59.9139, lng: 10.7522, tz: "Europe/Oslo" },
    { name: "Reykjavik", lat: 64.1466, lng: -21.9426, tz: "Atlantic/Reykjavik" },
    { name: "Tromso", lat: 69.6492, lng: 18.9553, tz: "Europe/Oslo" },
    { name: "Ushuaia", lat: -54.8019, lng: -68.303, tz: "America/Argentina/Ushuaia" },
    { name: "London", lat: 51.5074, lng: -0.1278, tz: "Europe/London" }
  ];
  const highLatDates = [
    { year: 2026, month: 6, day: 21 },
    { year: 2026, month: 12, day: 21 }
  ];
  const rules = [
    AstroEngine.HighLatitudeRule.MiddleOfTheNight,
    AstroEngine.HighLatitudeRule.SeventhOfTheNight,
    AstroEngine.HighLatitudeRule.TwilightAngle
  ];
  const methods = ["Jafari", "MuslimWorldLeague", "UmmAlQura", "Qatar"];

  for (const city of highLatCities) {
    for (const civil of highLatDates) {
      for (const rule of rules) {
        for (const method of methods) {
          checks++;
          const schedule = AstroEngine.computeDaySchedule(
            { lat: city.lat, lng: city.lng },
            civil,
            { method, highLatitudeRule: rule },
            { timeZone: city.tz }
          );
          const { pt, sunnah, nextFajr } = schedule;
          const label = `${city.name} ${civil.year}-${civil.month}-${civil.day} ${method}/${rule}`;
          const required = [
            pt.fajr, pt.sunrise, pt.dhuhr, pt.asr, pt.sunset, pt.maghrib, pt.isha,
            sunnah.start, sunnah.end, sunnah.middleOfTheNight, sunnah.lastThirdOfTheNight, nextFajr
          ];
          if (!required.every(isFiniteDate)) {
            errors.push(`${label}: non-finite date in schedule`);
            continue;
          }
          if (!(pt.fajr <= pt.sunrise && pt.sunrise < pt.dhuhr && pt.dhuhr < pt.asr && pt.asr < pt.sunset)) {
            errors.push(`${label}: daytime chronological order violated`);
          }
          if (!(pt.sunset <= pt.maghrib && pt.maghrib <= pt.isha && pt.isha < sunnah.middleOfTheNight)) {
            errors.push(
              `${label}: nocturnal order violated (sunset=${pt.sunset.toISOString()}, maghrib=${pt.maghrib.toISOString()}, isha=${pt.isha.toISOString()}, mid=${sunnah.middleOfTheNight.toISOString()})`
            );
          }
          // Verify PrayerTiming bucket 7 is reachable between pt.isha and sunnah.middleOfTheNight
          const probeMs = Math.floor((pt.isha.getTime() + sunnah.middleOfTheNight.getTime()) / 2);
          const bucket = PrayerTiming.getPrayerPeriodBucket(new Date(probeMs), schedule, { showIshaOpt: true });
          if (bucket !== 7) {
            errors.push(`${label}: expected bucket 7 between isha and middleOfTheNight, got ${bucket}`);
          }
        }
      }
    }
  }

  // 2. Smooth day-to-day twilight transitions (no overnight +146.6m jump in London/Oslo/Reykjavik/Ushuaia)
  const smoothWindows = [
    { name: "London", lat: 51.5074, lng: -0.1278, tz: "Europe/London", start: [2026, 5, 1], days: 90 },
    { name: "Oslo", lat: 59.9139, lng: 10.7522, tz: "Europe/Oslo", start: [2026, 4, 15], days: 90 },
    { name: "Reykjavik", lat: 64.1466, lng: -21.9426, tz: "Atlantic/Reykjavik", start: [2026, 4, 15], days: 90 },
    { name: "Ushuaia", lat: -54.8019, lng: -68.303, tz: "America/Argentina/Ushuaia", start: [2026, 11, 1], days: 75 }
  ];
  for (const w of smoothWindows) {
    let prevFajrTod = null;
    let prevIshaTod = null;
    for (let i = 0; i < w.days; i++) {
      checks++;
      const d = new Date(Date.UTC(w.start[0], w.start[1] - 1, w.start[2] + i));
      const civil = { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
      const s = AstroEngine.computeDaySchedule(
        { lat: w.lat, lng: w.lng },
        civil,
        { method: "Jafari", highLatitudeRule: "recommended" },
        { timeZone: w.tz }
      );
      const dayBase = Date.UTC(civil.year, civil.month - 1, civil.day);
      const fajrTod = (s.pt.fajr.getTime() - dayBase) / MS_MIN;
      const ishaTod = (s.pt.isha.getTime() - dayBase) / MS_MIN;
      // Under MiddleOfTheNight, finite astronomical twilight is preserved until cosH reaches -1,
      // which has a natural ~16-35m acos slope on the single white-night onset/end day, while
      // guarding against any discontinuous >40m (e.g. +146.6m) fallback jump.
      if (prevFajrTod !== null && Math.abs(fajrTod - prevFajrTod) > 40) {
        errors.push(`${w.name} ${civil.year}-${civil.month}-${civil.day}: Fajr jumped ${(fajrTod - prevFajrTod).toFixed(1)} min overnight`);
      }
      if (prevIshaTod !== null && Math.abs(ishaTod - prevIshaTod) > 40) {
        errors.push(`${w.name} ${civil.year}-${civil.month}-${civil.day}: Isha jumped ${(ishaTod - prevIshaTod).toFixed(1)} min overnight`);
      }
      prevFajrTod = fajrTod;
      prevIshaTod = ishaTod;
    }
  }

  // 3. Date-line timezone civil date anchoring (UTC+13 / UTC+14 negative-longitude + standard Pacific controls)
  const datelineZones = [
    { name: "Apia", lat: -13.8333, lng: -171.7518, tz: "Pacific/Apia" },
    { name: "Kiritimati", lat: 1.8721, lng: -157.4278, tz: "Pacific/Kiritimati" },
    { name: "Auckland", lat: -36.8485, lng: 174.7633, tz: "Pacific/Auckland" },
    { name: "Honolulu", lat: 21.3069, lng: -157.8583, tz: "Pacific/Honolulu" }
  ];
  const datelineDates = [
    { year: 2026, month: 1, day: 1 },
    { year: 2026, month: 6, day: 21 },
    { year: 2026, month: 12, day: 21 }
  ];
  for (const loc of datelineZones) {
    for (const civil of datelineDates) {
      checks++;
      const expectedKey = TzDate.formatCivilDateKey(civil.year, civil.month, civil.day);
      const s = AstroEngine.computeDaySchedule(
        { lat: loc.lat, lng: loc.lng },
        civil,
        { method: "Jafari" },
        { timeZone: loc.tz }
      );
      for (const field of ["sunrise", "dhuhr", "asr", "sunset"]) {
        const actualKey = TzDate.getCivilDateKey(s.pt[field], loc.tz);
        if (actualKey !== expectedKey) {
          errors.push(`${loc.name} (${loc.tz}) ${expectedKey}: ${field} landed on ${actualKey} instead of ${expectedKey}`);
        }
      }
    }
  }

  // 4. User minute adjustments & ishaInterval presets (UmmAlQura, Qatar)
  checks++;
  const meccaBase = AstroEngine.computeDaySchedule(
    { lat: 21.4225241, lng: 39.8261818 },
    { year: 2026, month: 6, day: 21 },
    { method: "Jafari" },
    { timeZone: "Asia/Riyadh" }
  );
  const meccaAdj = AstroEngine.computeDaySchedule(
    { lat: 21.4225241, lng: 39.8261818 },
    { year: 2026, month: 6, day: 21 },
    { method: "Jafari", adjustments: { fajr: -2, sunrise: 1, dhuhr: 3, asr: -1, maghrib: 2, isha: 4 } },
    { timeZone: "Asia/Riyadh" }
  );
  const expectedShifts = { fajr: -2, sunrise: 1, dhuhr: 3, asr: -1, maghrib: 2, isha: 4 };
  for (const [k, mins] of Object.entries(expectedShifts)) {
    const diff = (meccaAdj.pt[k].getTime() - meccaBase.pt[k].getTime()) / MS_MIN;
    if (diff !== mins) {
      errors.push(`Mecca adjustment ${k}: expected ${mins} min shift, got ${diff}`);
    }
  }

  for (const preset of ["UmmAlQura", "Qatar"]) {
    checks++;
    const s = AstroEngine.computeDaySchedule(
      { lat: 21.4225241, lng: 39.8261818 },
      { year: 2026, month: 6, day: 21 },
      { method: preset },
      { timeZone: "Asia/Riyadh" }
    );
    const intervalMin = (s.pt.isha.getTime() - s.pt.maghrib.getTime()) / MS_MIN;
    if (intervalMin !== 90) {
      errors.push(`${preset} ishaInterval: expected 90 min after maghrib, got ${intervalMin}`);
    }
  }

  // 5. Ja'fari sunset-to-next-Fajr computeNightBoundaries & computeQibla
  checks++;
  const expectedMid = Math.trunc(meccaBase.pt.sunset.getTime() + (meccaBase.nextFajr.getTime() - meccaBase.pt.sunset.getTime()) / 2);
  const expectedLastThird = Math.trunc(meccaBase.nextFajr.getTime() - (meccaBase.nextFajr.getTime() - meccaBase.pt.sunset.getTime()) / 3);
  if (
    meccaBase.sunnah.start.getTime() !== meccaBase.pt.sunset.getTime() ||
    meccaBase.sunnah.end.getTime() !== meccaBase.nextFajr.getTime() ||
    meccaBase.sunnah.middleOfTheNight.getTime() !== expectedMid ||
    meccaBase.sunnah.lastThirdOfTheNight.getTime() !== expectedLastThird
  ) {
    errors.push("Ja'fari computeNightBoundaries (sunset-to-next-Fajr) contract violated");
  }

  checks++;
  const qiblaLondon = AstroEngine.computeQibla(51.5074, -0.1278);
  if (!(qiblaLondon > 118 && qiblaLondon < 120)) {
    errors.push(`computeQibla(London) out of expected range: ${qiblaLondon}`);
  }

  // 6. Mid-latitude 0.0-second Meeus precision parity (reference epochs)
  const midLatRefs = [
    {
      name: "Mecca 2026-06-21 Jafari",
      lat: 21.4225241, lng: 39.8261818, tz: "Asia/Riyadh",
      civil: { year: 2026, month: 6, day: 21 }, method: "Jafari",
      expected: {
        fajr: 1782005059474, sunrise: 1782009557950, dhuhr: 1782033749974,
        asr: 1782045741478, sunset: 1782057941975, maghrib: 1782058998423, isha: 1782061824131
      }
    },
    {
      name: "Najaf 2026-03-20 Jafari",
      lat: 32.0, lng: 44.33, tz: "Asia/Baghdad",
      civil: { year: 2026, month: 3, day: 20 }, method: "Jafari",
      expected: {
        fajr: 1773971696710, sunrise: 1773976007386, dhuhr: 1773997810310,
        asr: 1774010250429, sunset: 1774019643162, maghrib: 1774020681858, isha: 1774023387283
      }
    },
    {
      name: "Tehran 2026-12-21 Tehran",
      lat: 35.6892, lng: 51.389, tz: "Asia/Tehran",
      civil: { year: 2026, month: 12, day: 21 }, method: "Tehran",
      expected: {
        fajr: 1797819007538, sunrise: 1797824412734, dhuhr: 1797841946323,
        asr: 1797851210520, sunset: 1797859479569, maghrib: 1797860698250, isha: 1797863736154
      }
    }
  ];
  for (const ref of midLatRefs) {
    checks++;
    const s = AstroEngine.computeDaySchedule(
      { lat: ref.lat, lng: ref.lng },
      ref.civil,
      { method: ref.method },
      { timeZone: ref.tz }
    );
    for (const [k, expectedMs] of Object.entries(ref.expected)) {
      const actualMs = s.pt[k].getTime();
      if (Math.abs(actualMs - expectedMs) > 0) {
        errors.push(`${ref.name} ${k}: expected ${expectedMs}ms, got ${actualMs}ms (delta ${actualMs - expectedMs}ms)`);
      }
    }
  }

  // 7. Summer Isha astronomical parity in mid-latitude cities (MiddleOfTheNight 0.5 portion)
  const summerIshaCities = [
    { name: "Zurich", lat: 47.3769, lng: 8.5417, tz: "Europe/Zurich" },
    { name: "Seattle", lat: 47.6062, lng: -122.3321, tz: "America/Los_Angeles" },
    { name: "Toronto", lat: 43.6532, lng: -79.3832, tz: "America/Toronto" },
    { name: "Milan", lat: 45.4642, lng: 9.19, tz: "Europe/Rome" }
  ];
  const summerSolstice = { year: 2026, month: 6, day: 21 };
  const solsticeDayStartMs = Date.UTC(2026, 5, 21);
  for (const city of summerIshaCities) {
    checks++;
    const s = AstroEngine.computeDaySchedule(
      { lat: city.lat, lng: city.lng },
      summerSolstice,
      { method: "Jafari", highLatitudeRule: "recommended" },
      { timeZone: city.tz }
    );
    const expectedIshaH = AstroEngine.solveAltitudeUtcHours(2026, 6, 21, city.lat, city.lng, -14, false);
    const expectedIshaMs = Math.trunc(solsticeDayStartMs + expectedIshaH * 3600000);
    const actualIshaMs = s.pt.isha.getTime();
    if (!Number.isFinite(expectedIshaH) || Math.abs(actualIshaMs - expectedIshaMs) > 1000) {
      errors.push(
        `${city.name} 2026-06-21 Jafari Isha parity failed: expected ${expectedIshaMs}ms, got ${actualIshaMs}ms (delta ${actualIshaMs - expectedIshaMs}ms)`
      );
    }
  }

  // 8. London 4.5-degree Maghrib astronomical parity on summer solstice
  checks++;
  const londonSummer = AstroEngine.computeDaySchedule(
    { lat: 51.5074, lng: -0.1278 },
    summerSolstice,
    { method: "Jafari", highLatitudeRule: "recommended" },
    { timeZone: "Europe/London" }
  );
  const expectedLondonMaghribH = AstroEngine.solveAltitudeUtcHours(2026, 6, 21, 51.5074, -0.1278, -4.5, false);
  const expectedLondonMaghribMs = Math.trunc(solsticeDayStartMs + expectedLondonMaghribH * 3600000);
  const actualLondonMaghribMs = londonSummer.pt.maghrib.getTime();
  if (!Number.isFinite(expectedLondonMaghribH) || Math.abs(actualLondonMaghribMs - expectedLondonMaghribMs) > 1000) {
    errors.push(
      `London 2026-06-21 Jafari 4.5-deg Maghrib parity failed: expected ${expectedLondonMaghribMs}ms, got ${actualLondonMaghribMs}ms (delta ${actualLondonMaghribMs - expectedLondonMaghribMs}ms)`
    );
  }

  // 9. Svalbard monotonic chronological order under MoonsightingCommittee offsets and extreme adjustments
  const svalbardDates = [
    { year: 2026, month: 6, day: 21 },
    { year: 2026, month: 12, day: 21 }
  ];
  for (const civil of svalbardDates) {
    checks++;
    const s = AstroEngine.computeDaySchedule(
      { lat: 78.2232, lng: 15.6267 },
      civil,
      { method: "MoonsightingCommittee", highLatitudeRule: "recommended" },
      { timeZone: "Arctic/Longyearbyen" }
    );
    const { pt } = s;
    const ordered =
      pt.fajr <= pt.sunrise &&
      pt.sunrise <= pt.dhuhr &&
      pt.dhuhr <= pt.asr &&
      pt.asr <= pt.sunset &&
      pt.sunset <= pt.maghrib &&
      pt.maghrib <= pt.isha;
    if (!ordered) {
      errors.push(
        `Svalbard ${civil.year}-${civil.month}-${civil.day} MoonsightingCommittee monotonic order violated: dhuhr=${pt.dhuhr.toISOString()}, asr=${pt.asr.toISOString()}, sunset=${pt.sunset.toISOString()}`
      );
    }
  }

  // 10. Active nafila_maghrib and ghufayla windows on short summer nights (Reykjavik & Tromso) + equal boundary
  const shortNightCities = [
    { name: "Reykjavik", lat: 64.1466, lng: -21.9426, tz: "Atlantic/Reykjavik" },
    { name: "Tromso", lat: 69.6492, lng: 18.9553, tz: "Europe/Oslo" }
  ];
  for (const city of shortNightCities) {
    checks++;
    const s = AstroEngine.computeDaySchedule(
      { lat: city.lat, lng: city.lng },
      summerSolstice,
      { method: "Jafari", highLatitudeRule: "recommended" },
      { timeZone: city.tz }
    );
    const stations = WorshipSchedule.buildCoreWorshipStations({
      dayPt: s.pt,
      eveningPt: s.pt,
      eveningSunnah: s.sunnah,
      nextFajr: s.nextFajr,
      prevSunset: s.prevSunset,
      ongoingSunnah: s.ongoingNight,
      isAfterSunset: true
    });
    const nafilaMaghrib = stations.find(st => st.id === "nafila_maghrib");
    const ghufayla = stations.find(st => st.id === "ghufayla");
    if (!nafilaMaghrib || !ghufayla) {
      errors.push(`${city.name} 2026-06-21: missing nafila_maghrib or ghufayla station`);
      continue;
    }
    if (nafilaMaghrib.time.getTime() > nafilaMaghrib.endTime.getTime() || ghufayla.time.getTime() > ghufayla.endTime.getTime()) {
      errors.push(`${city.name} 2026-06-21: inverted nafila_maghrib or ghufayla window`);
      continue;
    }
    const probeMs = Math.floor((ghufayla.time.getTime() + ghufayla.endTime.getTime()) / 2);
    const { activeNow } = WorshipSchedule.partitionStations(new Date(probeMs), stations);
    const activeIds = new Set(activeNow.map(st => st.id));
    if (!activeIds.has("nafila_maghrib") || !activeIds.has("ghufayla")) {
      errors.push(`${city.name} 2026-06-21: expected nafila_maghrib and ghufayla in activeNow at ${new Date(probeMs).toISOString()}`);
    }
  }

  checks++;
  const equalPt = { ...meccaBase.pt, isha: new Date(meccaBase.pt.maghrib.getTime()) };
  const equalStations = WorshipSchedule.buildCoreWorshipStations({
    dayPt: equalPt,
    eveningPt: equalPt,
    eveningSunnah: meccaBase.sunnah,
    nextFajr: meccaBase.nextFajr,
    prevSunset: meccaBase.prevSunset,
    ongoingSunnah: meccaBase.ongoingNight,
    isAfterSunset: true
  });
  for (const id of ["nafila_maghrib", "ghufayla"]) {
    const st = equalStations.find(item => item.id === id);
    if (!st || st.time.getTime() !== equalPt.isha.getTime() || st.time.getTime() > st.endTime.getTime()) {
      errors.push(`Equal maghrib===isha boundary: ${id} failed non-negative clamp`);
    }
  }

  // 11. Oslo summer solstice under default Jafari + recommended: sunset < maghrib < isha < middleOfTheNight & active nawafil
  checks++;
  const osloSummer = AstroEngine.computeDaySchedule(
    { lat: 59.9139, lng: 10.7522 },
    summerSolstice,
    { method: "Jafari", highLatitudeRule: "recommended" },
    { timeZone: "Europe/Oslo" }
  );
  if (!(osloSummer.pt.sunset < osloSummer.pt.maghrib && osloSummer.pt.maghrib < osloSummer.pt.isha && osloSummer.pt.isha < osloSummer.sunnah.middleOfTheNight)) {
    errors.push(
      `Oslo 2026-06-21 Jafari/recommended strict nocturnal order violated: sunset=${osloSummer.pt.sunset.toISOString()}, maghrib=${osloSummer.pt.maghrib.toISOString()}, isha=${osloSummer.pt.isha.toISOString()}, mid=${osloSummer.sunnah.middleOfTheNight.toISOString()}`
    );
  } else {
    const osloStations = WorshipSchedule.buildCoreWorshipStations({
      dayPt: osloSummer.pt,
      eveningPt: osloSummer.pt,
      eveningSunnah: osloSummer.sunnah,
      nextFajr: osloSummer.nextFajr,
      prevSunset: osloSummer.prevSunset,
      ongoingSunnah: osloSummer.ongoingNight,
      isAfterSunset: true
    });
    const gh = osloStations.find(st => st.id === "ghufayla");
    const osloProbeMs = Math.floor((gh.time.getTime() + gh.endTime.getTime()) / 2);
    const { activeNow: osloActive } = WorshipSchedule.partitionStations(new Date(osloProbeMs), osloStations);
    const osloActiveIds = new Set(osloActive.map(st => st.id));
    if (!osloActiveIds.has("nafila_maghrib") || !osloActiveIds.has("ghufayla")) {
      errors.push("Oslo 2026-06-21 Jafari/recommended: expected nafila_maghrib and ghufayla in activeNow");
    }
  }

  // 12. Every core station satisfies time <= endTime across high-lat cities, solstices, rules, and showIshaOpt states
  for (const city of highLatCities) {
    for (const civil of highLatDates) {
      for (const rule of rules) {
        const s = AstroEngine.computeDaySchedule(
          { lat: city.lat, lng: city.lng },
          civil,
          { method: "Jafari", highLatitudeRule: rule },
          { timeZone: city.tz }
        );
        for (const showIshaOpt of [false, true]) {
          checks++;
          const core = WorshipSchedule.buildCoreWorshipStations({
            dayPt: s.pt,
            eveningPt: s.pt,
            eveningSunnah: s.sunnah,
            nextFajr: s.nextFajr,
            prevSunset: s.prevSunset,
            ongoingSunnah: s.ongoingNight,
            showShuruq: true,
            showIshaOpt
          });
          for (const st of core) {
            if (!isFiniteDate(st.time) || !isFiniteDate(st.endTime) || st.time.getTime() > st.endTime.getTime()) {
              errors.push(`${city.name} ${civil.year}-${civil.month}-${civil.day} ${rule} showIshaOpt=${showIshaOpt}: station ${st.id} inverted (${st.time?.toISOString()} > ${st.endTime?.toISOString()})`);
            }
          }
        }
      }
    }
  }

  // 13. Reykjavik post-midnight sunset: stays in day phase (rollover=-1, isPreFajr=false) until prevPt.sunset passes
  checks++;
  const reykCoords = { lat: 64.1466, lng: -21.9426 };
  const reykJune21 = AstroEngine.computeDaySchedule(reykCoords, { year: 2026, month: 6, day: 21 }, { method: "Jafari" }, { timeZone: "Atlantic/Reykjavik" });
  const reykJune22 = AstroEngine.computeDaySchedule(reykCoords, { year: 2026, month: 6, day: 22 }, { method: "Jafari" }, { timeZone: "Atlantic/Reykjavik" });
  const beforePostMidSunset = new Date("2026-06-22T00:02:00Z");
  const afterPostMidSunset = new Date(reykJune21.pt.sunset.getTime() + 5000);
  const ctxBeforeSunset = WorshipSchedule.resolveIslamicDayContext({
    now: beforePostMidSunset,
    pt: reykJune22.pt,
    prevPt: reykJune21.pt,
    timeZone: "Atlantic/Reykjavik"
  });
  if (ctxBeforeSunset.solarPhase !== "day" || ctxBeforeSunset.isPreFajr !== false || ctxBeforeSunset.rollover !== -1) {
    errors.push(`Reykjavik 2026-06-22T00:02:00Z: expected day/isPreFajr=false/rollover=-1, got ${JSON.stringify({ solarPhase: ctxBeforeSunset.solarPhase, isPreFajr: ctxBeforeSunset.isPreFajr, rollover: ctxBeforeSunset.rollover })}`);
  }
  const ctxAfterSunset = WorshipSchedule.resolveIslamicDayContext({
    now: afterPostMidSunset,
    pt: reykJune22.pt,
    prevPt: reykJune21.pt,
    timeZone: "Atlantic/Reykjavik"
  });
  if (ctxAfterSunset.solarPhase !== "night" || ctxAfterSunset.isPreFajr !== true || ctxAfterSunset.rollover !== 0) {
    errors.push(`Reykjavik after post-midnight sunset: expected night/isPreFajr=true/rollover=0, got ${JSON.stringify({ solarPhase: ctxAfterSunset.solarPhase, isPreFajr: ctxAfterSunset.isPreFajr, rollover: ctxAfterSunset.rollover })}`);
  }

  // 13b. High-latitude summer solstice with uncapped negative manual Fajr offset placing nextPt.fajr before civil midnight
  checks++;
  const londonCoords = { lat: 51.5074, lng: -0.1278 };
  const londonNegFajrSettings = { method: "Jafari", adjustments: { fajr: -180 } };
  const londonJune20 = AstroEngine.computeDaySchedule(londonCoords, { year: 2026, month: 6, day: 20 }, londonNegFajrSettings, { timeZone: "Europe/London" });
  const londonJune21 = AstroEngine.computeDaySchedule(londonCoords, { year: 2026, month: 6, day: 21 }, londonNegFajrSettings, { timeZone: "Europe/London" });
  const londonMidnight = new Date("2026-06-21T00:00:00+01:00");
  if (!(londonJune21.pt.fajr > londonJune20.pt.sunset && londonJune21.pt.fajr < londonMidnight)) {
    errors.push(`London solstice -180m Fajr setup expected nextPt.fajr between sunset and civil midnight, got sunset=${londonJune20.pt.sunset?.toISOString()} nextFajr=${londonJune21.pt.fajr?.toISOString()}`);
  }
  const londonMidNight = new Date(Math.floor((londonJune20.pt.sunset.getTime() + londonJune21.pt.fajr.getTime()) / 2));
  const ctxLondonNight = WorshipSchedule.resolveIslamicDayContext({
    now: londonMidNight,
    pt: londonJune20.pt,
    nextPt: londonJune21.pt,
    timeZone: "Europe/London"
  });
  if (ctxLondonNight.solarPhase !== "night" || ctxLondonNight.sunsetRolled !== true || ctxLondonNight.rollover !== 1) {
    errors.push(`London solstice between sunset and nightEnd: expected solarPhase=night/sunsetRolled=true/rollover=1, got ${JSON.stringify({ solarPhase: ctxLondonNight.solarPhase, sunsetRolled: ctxLondonNight.sunsetRolled, rollover: ctxLondonNight.rollover })}`);
  }
  for (const [label, probe] of [
    ["at nightEnd", londonJune21.pt.fajr],
    ["after nightEnd before midnight", new Date(Math.min(londonJune21.pt.fajr.getTime() + 5 * 60000, londonMidnight.getTime() - 60000))]
  ]) {
    const ctxLondonDay = WorshipSchedule.resolveIslamicDayContext({
      now: probe,
      pt: londonJune20.pt,
      nextPt: londonJune21.pt,
      timeZone: "Europe/London"
    });
    if (ctxLondonDay.solarPhase !== "day" || ctxLondonDay.sunsetRolled !== true || ctxLondonDay.isAfterSunset !== true || ctxLondonDay.rollover !== 1) {
      errors.push(`London solstice ${label}: expected solarPhase=day/sunsetRolled=true/rollover=1, got ${JSON.stringify({ solarPhase: ctxLondonDay.solarPhase, sunsetRolled: ctxLondonDay.sunsetRolled, rollover: ctxLondonDay.rollover })}`);
    }
  }
  const ctxMissingNightEnd = WorshipSchedule.resolveIslamicDayContext({
    now: new Date(londonJune20.pt.sunset.getTime() + 60000),
    pt: { sunset: londonJune20.pt.sunset },
    nextPt: null,
    timeZone: "Europe/London"
  });
  if (ctxMissingNightEnd.solarPhase !== "night" || ctxMissingNightEnd.nightEnd !== null || ctxMissingNightEnd.sunsetRolled !== true) {
    errors.push(`Post-sunset with missing nightEnd fallback: expected solarPhase=night/nightEnd=null/sunsetRolled=true, got ${JSON.stringify({ solarPhase: ctxMissingNightEnd.solarPhase, nightEnd: ctxMissingNightEnd.nightEnd, sunsetRolled: ctxMissingNightEnd.sunsetRolled })}`);
  }

  // 14. Omitted timeZone parity with runtime local timezone in AstroEngine.computeDaySchedule
  checks++;
  const runtimeTz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  if (TzDate.isValidTimeZone(runtimeTz)) {
    const omitted = AstroEngine.computeDaySchedule({ lat: -13.8333, lng: -171.7518 }, { year: 2026, month: 6, day: 21 }, { method: "Jafari" });
    const explicit = AstroEngine.computeDaySchedule({ lat: -13.8333, lng: -171.7518 }, { year: 2026, month: 6, day: 21 }, { method: "Jafari" }, { timeZone: runtimeTz });
    if (omitted.pt.dhuhr.getTime() !== explicit.pt.dhuhr.getTime()) {
      errors.push(`Omitted timeZone dhuhr (${omitted.pt.dhuhr.toISOString()}) differed from explicit runtime tz ${runtimeTz} (${explicit.pt.dhuhr.toISOString()})`);
    }
  }

  // 15. Chronological night invariants under extreme unbounded manual offsets
  checks++;
  const najafDec = { year: 2026, month: 12, day: 15 };
  const najafLoc = { lat: 32.0, lng: 44.336 };
  const negNight = AstroEngine.computeDaySchedule(najafLoc, najafDec, { method: "Jafari", adjustments: { nightPrayer: -600 } }, { timeZone: "Asia/Baghdad" });
  if (negNight.pt.nightPrayer.getTime() !== negNight.pt.sunset.getTime()) {
    errors.push(`nightPrayer=-600 must clamp to sunset (${negNight.pt.sunset.toISOString()}), got ${negNight.pt.nightPrayer.toISOString()}`);
  }
  const posNight = AstroEngine.computeDaySchedule(najafLoc, najafDec, { method: "Jafari", adjustments: { nightPrayer: 600 } }, { timeZone: "Asia/Baghdad" });
  if (posNight.pt.nightPrayer.getTime() !== posNight.nextFajr.getTime()) {
    errors.push(`nightPrayer=+600 must clamp to nextFajr (${posNight.nextFajr.toISOString()}), got ${posNight.pt.nightPrayer.toISOString()}`);
  }
  const posNightCore = WorshipSchedule.buildCoreWorshipStations({
    ...WorshipSchedule.resolveScheduleTimeContext({ now: new Date("2026-12-15T18:00:00Z"), baseTimes: posNight })
  });
  const saharPos = posNightCore.find(s => s.id === "sahar");
  if (!saharPos || Math.round((saharPos.endTime.getTime() - saharPos.time.getTime()) / 60000) !== 45) {
    errors.push("nightPrayer=+600 must preserve 45-minute Sahar window");
  }
  const extremeFajr = AstroEngine.computeDaySchedule(najafLoc, najafDec, { method: "Jafari", adjustments: { fajr: -800, maghrib: 600, isha: 600 } }, { timeZone: "Asia/Baghdad" });
  if (
    !(extremeFajr.pt.sunset < extremeFajr.sunnah.middleOfTheNight &&
      extremeFajr.sunnah.middleOfTheNight < extremeFajr.sunnah.lastThirdOfTheNight &&
      extremeFajr.sunnah.lastThirdOfTheNight < extremeFajr.nextFajr) ||
    !(extremeFajr.pt.sunset <= extremeFajr.pt.maghrib && extremeFajr.pt.maghrib <= extremeFajr.pt.isha && extremeFajr.pt.isha < extremeFajr.sunnah.middleOfTheNight)
  ) {
    errors.push("Extreme fajr=-800 + maghrib/isha=+600 violated chronological night invariants");
  }
  const collapsedBounds = PrayerTiming.computeNightBoundaries(new Date("2026-12-15T14:00:00Z"), new Date("2026-12-15T12:00:00Z"));
  if (Number.isNaN(collapsedBounds.middleOfTheNight.getTime()) || collapsedBounds.middleOfTheNight.getTime() !== Date.parse("2026-12-15T14:00:00Z")) {
    errors.push("PrayerTiming.computeNightBoundaries must return valid collapsed Date at sunset for inverted valid Dates");
  }

  // 16. Nordic summer Maghrib 4.5-deg preservation & finite astronomical Fajr preservation above 48 deg
  const nordicMaghribCities = [
    { name: "Stockholm", lat: 59.3293, lng: 18.0686, tz: "Europe/Stockholm" },
    { name: "Oslo", lat: 59.9139, lng: 10.7522, tz: "Europe/Oslo" },
    { name: "Helsinki", lat: 60.1699, lng: 24.9384, tz: "Europe/Helsinki" }
  ];
  for (const city of nordicMaghribCities) {
    checks++;
    const s = AstroEngine.computeDaySchedule(
      { lat: city.lat, lng: city.lng },
      summerSolstice,
      { method: "Jafari", highLatitudeRule: "recommended" },
      { timeZone: city.tz }
    );
    const expectedMagH = AstroEngine.solveAltitudeUtcHours(2026, 6, 21, city.lat, city.lng, -4.5, false);
    const expectedMagMs = Math.trunc(solsticeDayStartMs + expectedMagH * 3600000);
    if (!Number.isFinite(expectedMagH) || Math.abs(s.pt.maghrib.getTime() - expectedMagMs) > 1000) {
      errors.push(`${city.name} 2026-06-21 Jafari 4.5-deg Maghrib not preserved: expected ${expectedMagMs}ms, got ${s.pt.maghrib.getTime()}ms`);
    }
  }
  const springFiniteCities = [
    { name: "Paris", lat: 48.8566, lng: 2.3522, tz: "Europe/Paris" },
    { name: "London", lat: 51.5074, lng: -0.1278, tz: "Europe/London" },
    { name: "Berlin", lat: 52.52, lng: 13.405, tz: "Europe/Berlin" }
  ];
  const may15StartMs = Date.UTC(2026, 4, 15);
  for (const city of springFiniteCities) {
    checks++;
    const s = AstroEngine.computeDaySchedule(
      { lat: city.lat, lng: city.lng },
      { year: 2026, month: 5, day: 15 },
      { method: "Jafari", highLatitudeRule: "recommended" },
      { timeZone: city.tz }
    );
    const expectedFajrH = AstroEngine.solveAltitudeUtcHours(2026, 5, 15, city.lat, city.lng, -16, true);
    const expectedFajrMs = Math.trunc(may15StartMs + expectedFajrH * 3600000);
    if (!Number.isFinite(expectedFajrH) || Math.abs(s.pt.fajr.getTime() - expectedFajrMs) > 1000) {
      errors.push(`${city.name} 2026-05-15 finite 16-deg Fajr overridden: expected ${expectedFajrMs}ms, got ${s.pt.fajr.getTime()}ms`);
    }
  }

  // 17. Polar-circle (Tromso) and 55-deg MoonsightingCommittee continuity (no >60m jump)
  checks++;
  let prevTromso = null;
  for (let d = 0; d < 365; d++) {
    const dt = new Date(Date.UTC(2026, 0, 1 + d));
    const civil = { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1, day: dt.getUTCDate() };
    const s = AstroEngine.computeDaySchedule({ lat: 69.6492, lng: 18.9553 }, civil, { method: "Jafari" }, { timeZone: "Europe/Oslo" });
    const base = Date.UTC(civil.year, civil.month - 1, civil.day);
    const cur = ["fajr", "sunrise", "dhuhr", "asr", "sunset", "maghrib", "isha"].map(k => (s.pt[k].getTime() - base) / MS_MIN);
    if (prevTromso) {
      for (let idx = 0; idx < cur.length; idx++) {
        if (Math.abs(cur[idx] - prevTromso[idx]) > 60) {
          errors.push(`Tromso ${civil.year}-${civil.month}-${civil.day}: prayer[${idx}] jumped ${(cur[idx] - prevTromso[idx]).toFixed(1)} min`);
        }
      }
    }
    prevTromso = cur;
  }
  checks++;
  const ms54 = AstroEngine.computeDaySchedule({ lat: 54.99, lng: 0 }, summerSolstice, { method: "MoonsightingCommittee" }, { timeZone: "Europe/London" });
  const ms55 = AstroEngine.computeDaySchedule({ lat: 55.01, lng: 0 }, summerSolstice, { method: "MoonsightingCommittee" }, { timeZone: "Europe/London" });
  if (Math.abs(ms55.pt.fajr.getTime() - ms54.pt.fajr.getTime()) > MS_MIN || Math.abs(ms55.pt.isha.getTime() - ms54.pt.isha.getTime()) > MS_MIN) {
    errors.push(`MoonsightingCommittee 55-deg boundary jump: fajrDiff=${((ms55.pt.fajr - ms54.pt.fajr) / MS_MIN).toFixed(2)}m ishaDiff=${((ms55.pt.isha - ms54.pt.isha) / MS_MIN).toFixed(2)}m`);
  }

  // 18. Post-midnight sunset getNextSunsetBoundary returns imminent prevSunset instead of skipping 24h
  checks++;
  const nextReykSunset = SunsetBoundary.getNextSunsetBoundary(beforePostMidSunset, reykCoords, null, "Atlantic/Reykjavik");
  if (!nextReykSunset || Math.abs(nextReykSunset.getTime() - reykJune21.pt.sunset.getTime()) > 1000) {
    errors.push(`Reykjavik getNextSunsetBoundary at 00:02Z must return imminent prevSunset (${reykJune21.pt.sunset.toISOString()}), got ${nextReykSunset?.toISOString()}`);
  }

  // 19. Post-midnight sunset resolveScheduleTimeContext nextFajr, getPrayerPeriodBucket, and polar winter sunrise clamp (v179)
  checks++;
  const reykCtx = WorshipSchedule.resolveScheduleTimeContext({
    now: beforePostMidSunset,
    baseTimes: reykJune22,
    prevBaseTimes: reykJune21
  });
  if (!reykCtx.nextFajr || reykCtx.nextFajr.getTime() !== reykJune22.pt.fajr.getTime()) {
    errors.push(`Reykjavik pre-prevSunset nextFajr must equal June 22 Fajr (${reykJune22.pt.fajr.toISOString()}), got ${reykCtx.nextFajr?.toISOString()}`);
  }
  const reykBucket = PrayerTiming.getPrayerPeriodBucket(beforePostMidSunset, reykJune22);
  if (reykBucket !== 4.5 && reykBucket !== 4) {
    errors.push(`Reykjavik pre-prevSunset getPrayerPeriodBucket must classify as daytime (4/4.5), got ${reykBucket}`);
  }
  const tromsoWinter = AstroEngine.computeDaySchedule({ lat: 69.6492, lng: 18.9553 }, { year: 2026, month: 12, day: 21 }, { method: "Jafari" }, { timeZone: "Europe/Oslo" });
  const polarSunriseWin = WorshipSchedule.resolveClassifiedWindow("sunrise", {
    pt: tromsoWinter.pt,
    sunnah: tromsoWinter.sunnah,
    nextFajr: tromsoWinter.nextFajr,
    now: tromsoWinter.pt.sunrise,
    isAfterSunset: false,
    isPreFajr: false
  });
  if (!polarSunriseWin || polarSunriseWin.end.getTime() > tromsoWinter.pt.dhuhr.getTime()) {
    errors.push(`Polar winter sunrise window must clamp to Dhuhr (${tromsoWinter.pt.dhuhr.toISOString()}), got ${polarSunriseWin?.end?.toISOString()}`);
  }

  // 20. SeventhOfTheNight mid-latitude parity & smooth polar Asr / TwilightAngle Maghrib transitions (v179)
  for (const midCity of [
    { name: "Baghdad", ...BAGHDAD_COORDS, tz: BAGHDAD_TZ },
    { name: "NewYork", lat: 40.7128, lng: -74.006, tz: "America/New_York" }
  ]) {
    checks++;
    const mSched = AstroEngine.computeDaySchedule({ lat: midCity.lat, lng: midCity.lng }, summerSolstice, { method: "Jafari", highLatitudeRule: "MiddleOfTheNight" }, { timeZone: midCity.tz });
    const sSched = AstroEngine.computeDaySchedule({ lat: midCity.lat, lng: midCity.lng }, summerSolstice, { method: "Jafari", highLatitudeRule: "SeventhOfTheNight" }, { timeZone: midCity.tz });
    if (mSched.pt.fajr.getTime() !== sSched.pt.fajr.getTime() || mSched.pt.isha.getTime() !== sSched.pt.isha.getTime()) {
      errors.push(`${midCity.name} June 21 SeventhOfTheNight altered finite mid-latitude Fajr/Isha`);
    }
  }
  checks++;
  let prevAsrHanafi = null;
  let prevMagTwilightSpan = null;
  for (let d = 0; d < 365; d++) {
    const dt = new Date(Date.UTC(2026, 0, 1 + d));
    const civil = { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1, day: dt.getUTCDate() };
    const base = Date.UTC(civil.year, civil.month - 1, civil.day);
    const sHanafi = AstroEngine.computeDaySchedule({ lat: 69.6492, lng: 18.9553 }, civil, { method: "Jafari", madhab: "Hanafi" }, { timeZone: "Europe/Oslo" });
    const sTw = AstroEngine.computeDaySchedule({ lat: 69.6492, lng: 18.9553 }, civil, { method: "Jafari", highLatitudeRule: "TwilightAngle" }, { timeZone: "Europe/Oslo" });
    const asrTod = (sHanafi.pt.asr.getTime() - base) / MS_MIN;
    const magSpan = (sTw.pt.maghrib.getTime() - sTw.pt.sunset.getTime()) / MS_MIN;
    if (prevAsrHanafi !== null && Math.abs(asrTod - prevAsrHanafi) > 20) {
      errors.push(`Tromso Hanafi Asr jumped ${(asrTod - prevAsrHanafi).toFixed(1)}m on ${civil.year}-${civil.month}-${civil.day}`);
    }
    if (prevMagTwilightSpan !== null && Math.abs(magSpan - prevMagTwilightSpan) > 15) {
      errors.push(`Tromso TwilightAngle Maghrib span jumped ${(magSpan - prevMagTwilightSpan).toFixed(1)}m on ${civil.year}-${civil.month}-${civil.day}`);
    }
    prevAsrHanafi = asrTod;
    prevMagTwilightSpan = magSpan;
  }

  // 21. Wave 9 Batch 24 (v186): Maghrib invariant under negative Isha offset / 0-deg Isha angle, high-lat Sahar >= midnight, MoonsightingCommittee 18-deg & seasonal Isha
  checks++;
  const najafBaseMag = AstroEngine.computeDaySchedule(najafLoc, najafDec, { method: "Jafari" }, { timeZone: "Asia/Baghdad" });
  const najafNegIsha = AstroEngine.computeDaySchedule(najafLoc, najafDec, { method: "Jafari", adjustments: { isha: -120 } }, { timeZone: "Asia/Baghdad" });
  if (najafNegIsha.pt.maghrib.getTime() !== najafBaseMag.pt.maghrib.getTime()) {
    errors.push(`Negative Isha offset (-120m) shifted Maghrib earlier: expected ${najafBaseMag.pt.maghrib.toISOString()}, got ${najafNegIsha.pt.maghrib.toISOString()}`);
  }
  const najafZeroIshaAngle = AstroEngine.computeDaySchedule(najafLoc, najafDec, { method: "Other", customAngles: { fajr: 16, maghrib: 4.5, isha: 0 } }, { timeZone: "Asia/Baghdad" });
  if (najafZeroIshaAngle.pt.maghrib.getTime() !== najafBaseMag.pt.maghrib.getTime()) {
    errors.push(`Custom 0-deg Isha angle shifted Maghrib earlier: expected ${najafBaseMag.pt.maghrib.toISOString()}, got ${najafZeroIshaAngle.pt.maghrib.toISOString()}`);
  }
  checks++;
  for (const city of shortNightCities) {
    const s = AstroEngine.computeDaySchedule({ lat: city.lat, lng: city.lng }, summerSolstice, { method: "Jafari" }, { timeZone: city.tz });
    const core = WorshipSchedule.buildCoreWorshipStations({
      dayPt: s.pt,
      eveningPt: s.pt,
      eveningSunnah: s.sunnah,
      nextFajr: s.nextFajr,
      prevSunset: s.prevSunset,
      ongoingSunnah: s.ongoingNight,
      isAfterSunset: true
    });
    const sahar = core.find(st => st.id === "sahar");
    if (!sahar || sahar.time.getTime() < s.sunnah.middleOfTheNight.getTime()) {
      errors.push(`${city.name} summer Sahar started before legal midnight: sahar=${sahar?.time?.toISOString()} mid=${s.sunnah.middleOfTheNight.toISOString()}`);
    }
  }
  checks++;
  const meccaMsWinter = AstroEngine.computeDaySchedule(
    { lat: 21.4225241, lng: 39.8261818 },
    { year: 2026, month: 12, day: 21 },
    { method: "MoonsightingCommittee" },
    { timeZone: "Asia/Riyadh" }
  );
  const mecca18IshaH = AstroEngine.solveAltitudeUtcHours(2026, 12, 21, 21.4225241, 39.8261818, -18, false);
  const mecca18IshaMs = Math.trunc(Date.UTC(2026, 11, 21) + mecca18IshaH * 3600000);
  if (Math.abs(meccaMsWinter.pt.isha.getTime() - mecca18IshaMs) > 1000) {
    errors.push(`Mecca winter MoonsightingCommittee Isha must use 18-deg twilight (${new Date(mecca18IshaMs).toISOString()}), got ${meccaMsWinter.pt.isha.toISOString()}`);
  }
  const londonMsSummer = AstroEngine.computeDaySchedule(
    { lat: 51.5074, lng: -0.1278 },
    summerSolstice,
    { method: "MoonsightingCommittee" },
    { timeZone: "Europe/London" }
  );
  const londonMsIshaSpanMin = (londonMsSummer.pt.isha.getTime() - londonMsSummer.pt.sunset.getTime()) / MS_MIN;
  if (!(londonMsIshaSpanMin > 78 && londonMsIshaSpanMin < 84)) {
    errors.push(`London summer MoonsightingCommittee seasonal Isha span expected ~80.8m (d=75+6.14*lat/55), got ${londonMsIshaSpanMin.toFixed(2)}m`);
  }

  // 22. TwilightAngle Isha solar-depression margin blend & uniform 2.5-deg polar blend band continuity
  const ishaExactCases = [
    { name: "London 2026-05-25", lat: 51.5074, lng: -0.1278, tz: "Europe/London", civil: { year: 2026, month: 5, day: 25 } },
    { name: "Frankfurt 2026-06-10", lat: 50.1109, lng: 8.6821, tz: "Europe/Berlin", civil: { year: 2026, month: 6, day: 10 } },
    { name: "Falklands 2026-11-25", lat: -51.6977, lng: -57.8517, tz: "Atlantic/Stanley", civil: { year: 2026, month: 11, day: 25 } }
  ];
  for (const tc of ishaExactCases) {
    checks++;
    const s = AstroEngine.computeDaySchedule(
      { lat: tc.lat, lng: tc.lng },
      tc.civil,
      { method: "Jafari", highLatitudeRule: "recommended" },
      { timeZone: tc.tz }
    );
    const dayStart = Date.UTC(tc.civil.year, tc.civil.month - 1, tc.civil.day);
    const astroIshaH = AstroEngine.solveAltitudeUtcHours(tc.civil.year, tc.civil.month, tc.civil.day, tc.lat, tc.lng, -14, false);
    const astroIshaMs = Math.trunc(dayStart + astroIshaH * 3600000);
    if (!Number.isFinite(astroIshaH) || Math.abs(s.pt.isha.getTime() - astroIshaMs) > 1000) {
      errors.push(`${tc.name} Jafari 14-deg Isha prematurely clamped: expected ${new Date(astroIshaMs).toISOString()}, got ${s.pt.isha.toISOString()}`);
    }
  }
  checks++;
  {
    const londonJun20 = AstroEngine.computeDaySchedule(
      { lat: 51.5074, lng: -0.1278 },
      { year: 2026, month: 6, day: 20 },
      { method: "Jafari", highLatitudeRule: "recommended" },
      { timeZone: "Europe/London" }
    );
    const astroH = AstroEngine.solveAltitudeUtcHours(2026, 6, 20, 51.5074, -0.1278, -14, false);
    const astroMs = Math.trunc(Date.UTC(2026, 5, 20) + astroH * 3600000);
    const diffMin = (astroMs - londonJun20.pt.isha.getTime()) / MS_MIN;
    if (!(diffMin >= 0 && diffMin < 40)) {
      errors.push(`London 2026-06-20 Jafari Isha must blend smoothly and eliminate 60.37m early clamp (diff=${diffMin.toFixed(2)}m)`);
    }
  }

  const polarContinuityCities = [
    { name: "Reykjavik", lat: 64.1466, lng: -21.9426, tz: "Atlantic/Reykjavik", maxFajrJump: 15, maxIshaJump: 20, maxMidJump: 15 },
    { name: "Oulu", lat: 65.0121, lng: 25.4651, tz: "Europe/Helsinki", maxFajrJump: 15, maxIshaJump: 20, maxMidJump: 15 },
    { name: "Tromso", lat: 69.6492, lng: 18.9553, tz: "Europe/Oslo", maxFajrJump: 25, maxIshaJump: 25, maxMidJump: 20 },
    { name: "Copenhagen", lat: 55.6761, lng: 12.5683, tz: "Europe/Copenhagen", maxFajrJump: 10, maxIshaJump: 12, maxMidJump: 10 },
    { name: "Stockholm", lat: 59.3293, lng: 18.0686, tz: "Europe/Stockholm", maxFajrJump: 12, maxIshaJump: 15, maxMidJump: 12 }
  ];
  for (const city of polarContinuityCities) {
    checks++;
    let prevFajr = null;
    let prevIsha = null;
    let prevMid = null;
    let maxFajrDelta = 0;
    let maxIshaDelta = 0;
    let maxMidDelta = 0;
    for (let d = 0; d < 365; d++) {
      const dt = new Date(Date.UTC(2026, 0, 1 + d));
      const civil = { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1, day: dt.getUTCDate() };
      const base = Date.UTC(civil.year, civil.month - 1, civil.day);
      const s = AstroEngine.computeDaySchedule(
        { lat: city.lat, lng: city.lng },
        civil,
        { method: "Jafari", highLatitudeRule: "recommended" },
        { timeZone: city.tz }
      );
      if (!(s.pt.sunset <= s.pt.maghrib && s.pt.maghrib <= s.pt.isha && s.pt.isha < s.sunnah.middleOfTheNight)) {
        errors.push(`${city.name} ${civil.year}-${civil.month}-${civil.day}: invalid sunset<=maghrib<=isha<midnight order`);
      }
      const fajrTod = (s.pt.fajr.getTime() - base) / MS_MIN;
      const ishaTod = (s.pt.isha.getTime() - base) / MS_MIN;
      const midTod = (s.sunnah.middleOfTheNight.getTime() - base) / MS_MIN;
      if (prevFajr !== null) {
        maxFajrDelta = Math.max(maxFajrDelta, Math.abs(fajrTod - prevFajr));
        maxIshaDelta = Math.max(maxIshaDelta, Math.abs(ishaTod - prevIsha));
        maxMidDelta = Math.max(maxMidDelta, Math.abs(midTod - prevMid));
      }
      prevFajr = fajrTod;
      prevIsha = ishaTod;
      prevMid = midTod;
    }
    if (maxFajrDelta >= city.maxFajrJump) {
      errors.push(`${city.name} 2026 max 1-day Fajr jump ${maxFajrDelta.toFixed(2)}m >= ${city.maxFajrJump}m`);
    }
    if (maxIshaDelta >= city.maxIshaJump) {
      errors.push(`${city.name} 2026 max 1-day Isha jump ${maxIshaDelta.toFixed(2)}m >= ${city.maxIshaJump}m`);
    }
    if (maxMidDelta >= city.maxMidJump) {
      errors.push(`${city.name} 2026 max 1-day midnight jump ${maxMidDelta.toFixed(2)}m >= ${city.maxMidJump}m`);
    }
  }

  for (const method of Object.keys(AstroEngine.METHOD_PRESETS)) {
    checks++;
    for (const tc of [
      { lat: 51.5074, lng: -0.1278, tz: "Europe/London" },
      { lat: 65.0121, lng: 25.4651, tz: "Europe/Helsinki" }
    ]) {
      const s = AstroEngine.computeDaySchedule(
        { lat: tc.lat, lng: tc.lng },
        summerSolstice,
        { method, highLatitudeRule: "recommended" },
        { timeZone: tc.tz }
      );
      if (!(s.pt.sunset <= s.pt.maghrib && s.pt.maghrib <= s.pt.isha && s.pt.isha < s.sunnah.middleOfTheNight)) {
        errors.push(`Preset ${method} at lat ${tc.lat} solstice violated sunset<=maghrib<=isha<midnight`);
      }
    }
  }

  // 18. Negative manual Maghrib offsets honored with Asr floor while preserving sea-level sunset & interval Isha shifts
  {
    const testDate = { year: 2026, month: 3, day: 15 };
    const baghdad = { ...BAGHDAD_COORDS };
    const tzOpt = { timeZone: "Asia/Baghdad" };
    const zeroAnglePresets = ["MuslimWorldLeague", "Egyptian", "Karachi", "UmmAlQura", "Qatar", "Singapore", "NorthAmerica", "Kuwait"];
    const posOffsetPresets = ["Dubai", "MoonsightingCommittee", "Turkey"];

    for (const method of [...zeroAnglePresets, ...posOffsetPresets]) {
      checks++;
      const base = AstroEngine.computeDaySchedule(baghdad, testDate, { method }, tzOpt);
      const neg10 = AstroEngine.computeDaySchedule(baghdad, testDate, { method, adjustments: { maghrib: -10 } }, tzOpt);
      const magDeltaMin = Math.round((neg10.pt.maghrib.getTime() - base.pt.maghrib.getTime()) / MS_MIN);
      if (magDeltaMin !== -10) {
        errors.push(`Preset ${method} maghrib=-10m expected -10m shift, got ${magDeltaMin}m`);
      }
      if (neg10.pt.sunset.getTime() !== base.pt.sunset.getTime()) {
        errors.push(`Preset ${method} maghrib=-10m must keep sea-level pt.sunset unchanged`);
      }
      if (neg10.sunnah.middleOfTheNight.getTime() !== base.sunnah.middleOfTheNight.getTime()) {
        errors.push(`Preset ${method} maghrib=-10m must keep sunnah.middleOfTheNight unchanged`);
      }
      if (!(neg10.pt.asr <= neg10.pt.maghrib && neg10.pt.maghrib <= neg10.pt.isha && neg10.pt.isha < neg10.sunnah.middleOfTheNight)) {
        errors.push(`Preset ${method} maghrib=-10m violated asr<=maghrib<=isha<middleOfTheNight`);
      }
      if (method === "UmmAlQura" || method === "Qatar") {
        const ishaDeltaMin = Math.round((neg10.pt.isha.getTime() - base.pt.isha.getTime()) / MS_MIN);
        const intervalMin = Math.round((neg10.pt.isha.getTime() - neg10.pt.maghrib.getTime()) / MS_MIN);
        if (ishaDeltaMin !== -10 || intervalMin !== 90) {
          errors.push(`Interval preset ${method} maghrib=-10m expected isha shift -10m & 90m interval, got shift=${ishaDeltaMin}m interval=${intervalMin}m`);
        }
      }
    }

    // Other preset at 0-degree maghribAngle
    checks++;
    const otherBase = AstroEngine.computeDaySchedule(baghdad, testDate, { method: "Other", customAngles: { fajr: 18, maghrib: 0, isha: 17 } }, tzOpt);
    const otherNeg10 = AstroEngine.computeDaySchedule(baghdad, testDate, { method: "Other", customAngles: { fajr: 18, maghrib: 0, isha: 17 }, adjustments: { maghrib: -10 } }, tzOpt);
    if (Math.round((otherNeg10.pt.maghrib.getTime() - otherBase.pt.maghrib.getTime()) / MS_MIN) !== -10) {
      errors.push("Other (maghribAngle=0) maghrib=-10m must shift Maghrib earlier by 10 minutes");
    }
    if (otherNeg10.pt.sunset.getTime() !== otherBase.pt.sunset.getTime()) {
      errors.push("Other (maghribAngle=0) maghrib=-10m must preserve sea-level sunset");
    }

    // Extreme -600m offset clamps safely to Asr without inverting chronological order
    checks++;
    const extremeNeg = AstroEngine.computeDaySchedule(baghdad, testDate, { method: "UmmAlQura", adjustments: { maghrib: -600 } }, tzOpt);
    if (extremeNeg.pt.maghrib.getTime() !== extremeNeg.pt.asr.getTime()) {
      errors.push(`Extreme maghrib=-600m must clamp to Asr (${extremeNeg.pt.asr.toISOString()}), got ${extremeNeg.pt.maghrib.toISOString()}`);
    }
    if (!(extremeNeg.pt.asr <= extremeNeg.pt.maghrib && extremeNeg.pt.maghrib <= extremeNeg.pt.isha && extremeNeg.pt.isha < extremeNeg.sunnah.middleOfTheNight)) {
      errors.push("Extreme maghrib=-600m violated asr<=maghrib<=isha<middleOfTheNight");
    }
  }

  return {
    name: "astro-engine",
    ok: errors.length === 0,
    errors,
    summary: `${checks} astronomical checks passed (high-lat twilight clamping, midnight order, date-line anchoring, mid-lat 0.0s parity)`
  };
}

await runCli(import.meta.url, validateAstroEngine);
