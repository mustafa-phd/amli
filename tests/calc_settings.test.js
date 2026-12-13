import { loadAppSources } from "./helpers/app_sources.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import PrayerTiming from "../src/prayer-timing.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const ADHAN_PATH = path.join(ROOT, "adhan.umd.min.js");
const SW_PATH = path.join(ROOT, "sw.js");

function loadCalcHelpersFromIndexHtml(initialCoords = { lat: 31.8356, lng: 47.1449 }) {
  const html = loadAppSources().combined;
  const adhanSrc = fs.readFileSync(ADHAN_PATH, "utf8");

  const start = html.indexOf("const CALC_SETTINGS_KEY = ");
  const end = html.indexOf("function getPrayerPeriodBucket(");
  assert.ok(start !== -1 && end > start, "Could not locate prayer calculation helpers in index.html");

  const storageMap = new Map();
  const localStorage = {
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: (k) => storageMap.delete(k),
    clear: () => storageMap.clear(),
  };

  const sandbox = {
    window: {},
    self: {},
    PrayerTiming,
    Date,
    Math,
    Array,
    Number,
    String,
    Boolean,
    Object,
    Set,
    Map,
    JSON,
    localStorage,
    state: {
      coords: { ...initialCoords },
      calcSettings: null,
    },
    moduleExports: null,
  };
  sandbox.globalThis = sandbox;

  const code = `
    ${adhanSrc}
    const adhan = globalThis.adhan || window.adhan || self.adhan;
    ${html.slice(start, end)}
    moduleExports = {
      adhan,
      CALC_SETTINGS_KEY,
      CALC_SETTINGS_VERSION,
      CALC_METHODS,
      HIGH_LATITUDE_RULES,
      ASR_MADHABS,
      PRAYER_ADJUSTMENT_FIELDS,
      DEFAULT_CALC_SETTINGS,
      cloneDefaultCalcSettings,
      parseCalcNumber,
      clampAngle,
      clampOffset,
      normalizeCalcSettings,
      readCalcSettings,
      persistCalcSettings,
      getCalcSettingsKey,
      isCalcDraftDirty,
      buildAdhanParameters,
      getBaseTimes,
      getCachedBaseTimes,
      invalidateWorshipCache,
      state,
      localStorage,
    };
  `;
  vm.runInNewContext(code, sandbox);
  return sandbox.moduleExports;
}

test("default Jafari calculation matches legacy hardcoded Tehran(16, 4.5, 14) prayer times identically", () => {
  const mod = loadCalcHelpersFromIndexHtml({ lat: 31.8356, lng: 47.1449 });
  const probe = new Date(2026, 5, 12, 12, 0, 0);

  const legacyCoords = new mod.adhan.Coordinates(31.8356, 47.1449);
  const legacyParams = mod.adhan.CalculationMethod.Tehran();
  legacyParams.fajrAngle = 16;
  legacyParams.maghribAngle = 4.5;
  legacyParams.ishaAngle = 14;
  legacyParams.rounding = mod.adhan.Rounding.None;
  const legacyPt = new mod.adhan.PrayerTimes(legacyCoords, probe, legacyParams);

  const { pt } = mod.getBaseTimes(probe);
  for (const key of ["fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"]) {
    assert.equal(pt[key].getTime(), legacyPt[key].getTime(), `Mismatch for ${key}`);
  }
});

test("all 12 named adhan presets, Jafari, and Other produce valid ordered prayer times", () => {
  const mod = loadCalcHelpersFromIndexHtml({ lat: 33.3152, lng: 44.3661 });
  const expectedMethods = [
    "Jafari",
    "MuslimWorldLeague",
    "Egyptian",
    "Karachi",
    "UmmAlQura",
    "Dubai",
    "MoonsightingCommittee",
    "NorthAmerica",
    "Kuwait",
    "Qatar",
    "Singapore",
    "Tehran",
    "Turkey",
    "Other",
  ];
  const actualIds = mod.CALC_METHODS.map((m) => m.id);
  for (const id of expectedMethods) {
    assert.ok(actualIds.includes(id), `Missing method preset: ${id}`);
  }
  assert.equal(actualIds.length, 14);

  const probe = new Date(2026, 2, 20, 12, 0, 0);
  for (const id of expectedMethods) {
    const settings = {
      ...mod.cloneDefaultCalcSettings(),
      method: id,
      customAngles: { fajr: 17, maghrib: 4, isha: 15 },
    };
    const { pt, sunnah } = mod.getBaseTimes(probe, settings);
    for (const key of ["fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"]) {
      assert.ok(pt[key] instanceof Date && !isNaN(pt[key].getTime()), `Invalid ${key} for ${id}`);
    }
    assert.ok(pt.fajr < pt.sunrise && pt.sunrise < pt.dhuhr && pt.dhuhr < pt.asr && pt.asr < pt.maghrib && pt.maghrib < pt.isha, `Ordering failed for ${id}`);
    assert.ok(sunnah.middleOfTheNight instanceof Date && !isNaN(sunnah.middleOfTheNight.getTime()));
  }
});

test("high-latitude rule recommended applies adhan.HighLatitudeRule.recommended(coords) and avoids NaN above 48 deg", () => {
  const mod = loadCalcHelpersFromIndexHtml({ lat: 59.3293, lng: 18.0686 }); // Stockholm
  const summerSolstice = new Date(2026, 5, 21, 12, 0, 0);
  const coords = new mod.adhan.Coordinates(59.3293, 18.0686);

  const paramsRec = mod.buildAdhanParameters(coords, {
    ...mod.cloneDefaultCalcSettings(),
    highLatitudeRule: "recommended",
  });
  assert.equal(paramsRec.highLatitudeRule, mod.adhan.HighLatitudeRule.recommended(coords));
  assert.equal(paramsRec.highLatitudeRule, mod.adhan.HighLatitudeRule.SeventhOfTheNight);

  for (const rule of ["recommended", "MiddleOfTheNight", "SeventhOfTheNight", "TwilightAngle"]) {
    const { pt } = mod.getBaseTimes(summerSolstice, {
      ...mod.cloneDefaultCalcSettings(),
      highLatitudeRule: rule,
    });
    for (const key of ["fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"]) {
      assert.ok(pt[key] instanceof Date && !isNaN(pt[key].getTime()), `NaN ${key} for rule ${rule}`);
    }
  }
});

test("Asr madhab switches between Shafi and Hanafi with later Asr for Hanafi", () => {
  const mod = loadCalcHelpersFromIndexHtml({ lat: 31.8356, lng: 47.1449 });
  const probe = new Date(2026, 4, 15, 12, 0, 0);

  const shafi = mod.getBaseTimes(probe, { ...mod.cloneDefaultCalcSettings(), madhab: "Shafi" }).pt;
  const hanafi = mod.getBaseTimes(probe, { ...mod.cloneDefaultCalcSettings(), madhab: "Hanafi" }).pt;

  assert.ok(hanafi.asr.getTime() > shafi.asr.getTime(), "Expected Hanafi Asr to be later than Shafi Asr");
  assert.equal(hanafi.fajr.getTime(), shafi.fajr.getTime());
  assert.equal(hanafi.maghrib.getTime(), shafi.maghrib.getTime());
});

test("minute offsets shift prayer times accurately and clamp to [-60, +60]", () => {
  const mod = loadCalcHelpersFromIndexHtml({ lat: 31.8356, lng: 47.1449 });
  const probe = new Date(2026, 4, 15, 12, 0, 0);

  const base = mod.getBaseTimes(probe, mod.cloneDefaultCalcSettings()).pt;
  const adjusted = mod.getBaseTimes(probe, {
    ...mod.cloneDefaultCalcSettings(),
    adjustments: { fajr: -2, sunrise: 5, dhuhr: -1, asr: 4, maghrib: 3, isha: -10 },
  }).pt;

  assert.equal((adjusted.fajr - base.fajr) / 60000, -2);
  assert.equal((adjusted.sunrise - base.sunrise) / 60000, 5);
  assert.equal((adjusted.dhuhr - base.dhuhr) / 60000, -1);
  assert.equal((adjusted.asr - base.asr) / 60000, 4);
  assert.equal((adjusted.maghrib - base.maghrib) / 60000, 3);
  assert.equal((adjusted.isha - base.isha) / 60000, -10);

  const clamped = mod.normalizeCalcSettings({
    customAngles: { fajr: -5, maghrib: 99, isha: "١٥.٥" },
    adjustments: { fajr: -999, sunrise: 120.7, dhuhr: "−٤", asr: "abc", maghrib: 60, isha: -60 },
  });
  assert.deepEqual({ ...clamped.customAngles }, { fajr: 0, maghrib: 30, isha: 15.5 });
  assert.deepEqual({ ...clamped.adjustments }, { fajr: -60, sunrise: 60, dhuhr: -4, asr: 0, maghrib: 60, isha: -60 });
});

test("corrupted or invalid localStorage values for mafatih_calc_settings fall back cleanly to defaults", () => {
  const mod = loadCalcHelpersFromIndexHtml();
  const def = JSON.parse(JSON.stringify(mod.cloneDefaultCalcSettings()));

  for (const badVal of ["{broken json", "null", "[]", "123", JSON.stringify({ method: "Unknown", highLatitudeRule: "Bad", madhab: "Bad", customAngles: null, adjustments: "nope" })]) {
    mod.localStorage.setItem(mod.CALC_SETTINGS_KEY, badVal);
    assert.deepEqual(JSON.parse(JSON.stringify(mod.readCalcSettings())), def);
  }
});

test("sw.js bumps CACHE_NAME to mafatih-m3-v19 or newer", () => {
  const sw = fs.readFileSync(SW_PATH, "utf8");
  const match = sw.match(/const\s+CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(match, "Could not find CACHE_NAME in sw.js");
  assert.ok(Number(match[1]) >= 19, `Expected CACHE_NAME >= v19, got v${match[1]}`);
});

test("TIME_FMT and getTimeFormatter use ar-IQ-u-nu-latn and emit Western numerals only", () => {
  const html = loadAppSources().combined;
  const start = html.indexOf("const TIME_FMT = new Intl.DateTimeFormat(");
  const end = html.indexOf("function fmtCountdown(");
  assert.ok(start !== -1 && end > start, "Could not locate TIME_FMT slice in index.html");

  const slice = html.slice(start, end);
  assert.ok(slice.includes('"ar-IQ-u-nu-latn"'), "Expected inline ar-IQ-u-nu-latn locale in TIME_FMT/getTimeFormatter");

  const sandbox = { state: { location: { tz: "Asia/Baghdad" } }, moduleExports: null };
  vm.runInNewContext(slice + "\nmoduleExports = { fmtTime };", sandbox);
  const { fmtTime } = sandbox.moduleExports;

  const probe = new Date("2026-12-12T12:00:00Z");
  for (const tz of ["Asia/Baghdad", "Europe/London", "America/Detroit", ""]) {
    const out = fmtTime(probe, tz);
    assert.match(out, /[0-9]/, `Expected Western digits for tz='${tz}', got '${out}'`);
    assert.doesNotMatch(out, /[\u0660-\u0669\u06f0-\u06f9]/, `Unexpected Eastern digits for tz='${tz}', got '${out}'`);
  }
});

test("openCalcSettingsModal renders concise labelAr-only #calcMethodSelect options and links #calcMethodAnglesHint", () => {
  const html = loadAppSources().combined;
  const start = html.indexOf("function openCalcSettingsModal(");
  const end = html.indexOf("function bindCalcSettingsHeaderTrigger(", start);
  const fnSrc = end > start ? html.slice(start, end) : html.slice(start, start + 7000);

  assert.ok(
    fnSrc.includes('>${escapeHtml(m.labelAr)}</option>'),
    "Expected #calcMethodSelect options to render only m.labelAr without anglesHint concatenation"
  );
  assert.ok(
    !fnSrc.includes('${escapeHtml(m.labelAr)} — ${escapeHtml(m.anglesHint)}'),
    "#calcMethodSelect must not concatenate anglesHint into option text"
  );
  assert.ok(
    fnSrc.includes('id="calcMethodSelect" aria-describedby="calcMethodAnglesHint"'),
    "Expected #calcMethodSelect to reference #calcMethodAnglesHint via aria-describedby"
  );
  assert.ok(
    fnSrc.includes('id="calcMethodAnglesHint" aria-live="polite"'),
    "Expected #calcMethodAnglesHint helper element with aria-live=\"polite\""
  );
});

test("isCalcDraftDirty detects changes across method, custom angles, high-lat rule, madhab, and offsets via normalizeCalcSettings", () => {
  const mod = loadCalcHelpersFromIndexHtml();
  const saved = mod.cloneDefaultCalcSettings();

  assert.equal(mod.isCalcDraftDirty(saved, saved), false);
  assert.equal(
    mod.isCalcDraftDirty({ ...saved, adjustments: { ...saved.adjustments, fajr: "0" } }, saved),
    false
  );
  assert.equal(
    mod.isCalcDraftDirty({ ...saved, method: "NorthAmerica" }, saved),
    true
  );
  assert.equal(
    mod.isCalcDraftDirty({ ...saved, highLatitudeRule: "SeventhOfTheNight" }, saved),
    true
  );
  assert.equal(
    mod.isCalcDraftDirty({ ...saved, madhab: "Hanafi" }, saved),
    true
  );
  assert.equal(
    mod.isCalcDraftDirty({ ...saved, customAngles: { ...saved.customAngles, fajr: 17.5 } }, saved),
    true
  );
  assert.equal(
    mod.isCalcDraftDirty({ ...saved, adjustments: { ...saved.adjustments, maghrib: 3 } }, saved),
    true
  );
});

test("shared PrayerTiming enforces Rounding.None and exact Jafari sunset-to-next-Fajr midnight across Najaf, Tehran, and London on all four 2026 equinox/solstice dates", () => {
  const cities = [
    { name: "Najaf", lat: 32.0259, lng: 44.3462 },
    { name: "Tehran", lat: 35.6892, lng: 51.3890 },
    { name: "London", lat: 51.5074, lng: -0.1278 },
  ];
  const seasonalDates = [
    new Date(2026, 2, 20, 12, 0, 0),  // Vernal equinox
    new Date(2026, 5, 21, 12, 0, 0),  // Summer solstice
    new Date(2026, 8, 22, 12, 0, 0),  // Autumnal equinox
    new Date(2026, 11, 21, 12, 0, 0), // Winter solstice
  ];

  let nonZeroPrayerSeconds = 0;
  let nonZeroMidnightSeconds = 0;

  for (const city of cities) {
    const mod = loadCalcHelpersFromIndexHtml({ lat: city.lat, lng: city.lng });
    const coords = new mod.adhan.Coordinates(city.lat, city.lng);
    const params = mod.buildAdhanParameters(coords, null);
    assert.equal(params.rounding, mod.adhan.Rounding.None, `${city.name}: Rounding.None must be enabled`);

    for (const day of seasonalDates) {
      const { pt, sunnah, prevSunnah } = mod.getBaseTimes(day);
      const nextDay = PrayerTiming.shiftCalendarDate(day, 1);
      const prevDay = PrayerTiming.shiftCalendarDate(day, -1);
      const refPt = new mod.adhan.PrayerTimes(coords, day, params);
      const nextPt = new mod.adhan.PrayerTimes(coords, nextDay, params);
      const prevPt = new mod.adhan.PrayerTimes(coords, prevDay, params);

      // 0 seconds of minute-rounding truncation across all prayer timestamps
      for (const key of ["fajr", "sunrise", "dhuhr", "asr", "sunset", "maghrib", "isha"]) {
        assert.equal(pt[key].getTime(), refPt[key].getTime(), `${city.name} ${day.toDateString()}: ${key} mismatch`);
        if (pt[key].getSeconds() !== 0) nonZeroPrayerSeconds++;
      }

      // Tonight's legal midnight and last third match exact sunset-to-next-Fajr span
      const spanMs = nextPt.fajr.getTime() - pt.sunset.getTime();
      const expectedMidMs = pt.sunset.getTime() + Math.round(spanMs / 2);
      const expectedLastThirdMs = pt.sunset.getTime() + Math.round((spanMs * 2) / 3);
      assert.equal(
        sunnah.middleOfTheNight.getTime(),
        expectedMidMs,
        `${city.name} ${day.toDateString()}: middleOfTheNight must match exact sunset-to-next-Fajr midpoint`
      );
      assert.equal(
        sunnah.lastThirdOfTheNight.getTime(),
        expectedLastThirdMs,
        `${city.name} ${day.toDateString()}: lastThirdOfTheNight must match exact sunset-to-next-Fajr 2/3 point`
      );

      // Verify exact Jafari midnight is strictly earlier than Maghrib-anchored adhan.SunnahTimes
      const legacyMaghribSunnah = new mod.adhan.SunnahTimes(pt);
      assert.ok(
        sunnah.middleOfTheNight.getTime() < legacyMaghribSunnah.middleOfTheNight.getTime(),
        `${city.name} ${day.toDateString()}: sunset-anchored Jafari midnight must precede Maghrib-anchored adhan.SunnahTimes`
      );

      // Verify ongoing night (yesterday's sunset to today's Fajr) via both prevSunnah and computeOngoingNightTimes
      const prevSpanMs = pt.fajr.getTime() - prevPt.sunset.getTime();
      const expectedOngoingMidMs = prevPt.sunset.getTime() + Math.round(prevSpanMs / 2);
      const expectedOngoingLastThirdMs = prevPt.sunset.getTime() + Math.round((prevSpanMs * 2) / 3);
      assert.equal(prevSunnah.middleOfTheNight.getTime(), expectedOngoingMidMs);
      assert.equal(prevSunnah.lastThirdOfTheNight.getTime(), expectedOngoingLastThirdMs);

      const ongoing = PrayerTiming.computeOngoingNightTimes(coords, day, null, { adhan: mod.adhan, params, todayPt: pt, prevPt });
      assert.equal(ongoing.middleOfTheNight.getTime(), expectedOngoingMidMs);
      assert.equal(ongoing.lastThirdOfTheNight.getTime(), expectedOngoingLastThirdMs);

      if (sunnah.middleOfTheNight.getSeconds() !== 0) nonZeroMidnightSeconds++;
    }
  }

  assert.ok(nonZeroPrayerSeconds > 0, "Expected unrounded prayer timestamps with non-zero seconds");
  assert.ok(nonZeroMidnightSeconds > 0, "Expected unrounded nocturnal boundaries with non-zero seconds");
});

test("getBaseTimes is deterministic and ordered across all 14 methods, 4 high-latitude rules, and both madhabs", () => {
  const mod = loadCalcHelpersFromIndexHtml({ lat: 51.5074, lng: -0.1278 }); // London
  const probe = new Date(2026, 2, 20, 12, 0, 0);
  const methods = mod.CALC_METHODS.map((m) => m.id);
  const rules = ["recommended", "MiddleOfTheNight", "SeventhOfTheNight", "TwilightAngle"];
  const madhabs = ["Shafi", "Hanafi"];

  assert.equal(methods.length, 14);
  for (const method of methods) {
    for (const highLatitudeRule of rules) {
      for (const madhab of madhabs) {
        const settings = {
          ...mod.cloneDefaultCalcSettings(),
          method,
          highLatitudeRule,
          madhab,
          customAngles: { fajr: 17, maghrib: 4, isha: 15 },
        };
        const a = mod.getBaseTimes(probe, settings);
        const b = mod.getBaseTimes(probe, settings);
        assert.equal(a.sunnah.middleOfTheNight.getTime(), b.sunnah.middleOfTheNight.getTime());
        assert.equal(a.sunnah.lastThirdOfTheNight.getTime(), b.sunnah.lastThirdOfTheNight.getTime());
        assert.equal(a.prevSunnah.middleOfTheNight.getTime(), b.prevSunnah.middleOfTheNight.getTime());
        assert.ok(
          a.pt.fajr < a.pt.sunrise &&
          a.pt.sunrise < a.pt.dhuhr &&
          a.pt.dhuhr < a.pt.asr &&
          a.pt.asr < a.pt.sunset &&
          a.pt.sunset <= a.pt.maghrib &&
          a.pt.maghrib <= a.pt.isha &&
          a.pt.sunset < a.sunnah.middleOfTheNight &&
          a.sunnah.middleOfTheNight < a.sunnah.lastThirdOfTheNight &&
          a.sunnah.lastThirdOfTheNight < a.nextFajr,
          `Ordering failed for ${method}/${highLatitudeRule}/${madhab}`
        );
        assert.ok(
          a.prevSunset < a.prevSunnah.middleOfTheNight &&
          a.prevSunnah.middleOfTheNight < a.prevSunnah.lastThirdOfTheNight &&
          a.prevSunnah.lastThirdOfTheNight < a.pt.fajr,
          `Ongoing-night ordering failed for ${method}/${highLatitudeRule}/${madhab}`
        );
      }
    }
  }
});
