import vm from "node:vm";
import { runCli, readJson, readText } from "./lib/load-data.mjs";
import {
  normAr,
  normArSearch,
  getCanonicalShelf,
  getItemTemporalLabel,
  getItemSearchFields,
  precomputeSearchFields
} from "../../assets/js/core-app.js";
import { classifyWorshipItem } from "../../assets/js/worship-engine.js";
import { lookupDayBucketIds } from "../../assets/js/day-buckets.js";
import { normalizeTimerFilters } from "../../assets/js/state.js";
import WorshipSchedule from "../../assets/js/worship-schedule.js";

function loadWorshipScheduleInVm() {
  const src = readText("assets/js/worship-schedule.js")
    .replace(/^\s*import\s+[\s\S]*?from\s+["'][^"']+["'];?\s*$/gm, "")
    .replace(/^\s*export\s+(?:default\s+WorshipSchedule|\{[^}]*\});?\s*$/gm, "");

  const compiledPatterns = [];
  const NativeRegExp = RegExp;
  function TrackedRegExp(pattern, flags) {
    compiledPatterns.push({ pattern: String(pattern), flags: flags || "" });
    return new NativeRegExp(pattern, flags);
  }
  TrackedRegExp.prototype = NativeRegExp.prototype;
  Object.setPrototypeOf(TrackedRegExp, NativeRegExp);

  const sandbox = {
    RegExp: TrackedRegExp,
    Map,
    Set,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    Boolean,
    Intl,
    console,
    TzDate: null,
    SunsetBoundary: null,
    lookupDayBucketIds,
    normAr,
    normalizeTimerFilters
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;

  const ctx = vm.createContext(sandbox);
  const exportsObj = vm.runInContext(`${src}\n;WorshipSchedule;`, ctx, {
    filename: "assets/js/worship-schedule.js"
  });
  return { WorshipScheduleVm: exportsObj, compiledPatterns };
}

export function validateHydrationPerf(datasets) {
  const errors = [];
  const index = datasets?.index ?? readJson("data/mafatih_index.json");
  const homeIndex = datasets?.homeIndex ?? readJson("data/mafatih_home_index.json");

  if (!Array.isArray(index) || index.length === 0) {
    errors.push("data/mafatih_index.json must be a non-empty array");
    return { name: "hydration-perf", ok: false, errors, summary: "empty catalog" };
  }
  if (!Array.isArray(homeIndex) || homeIndex.length === 0) {
    errors.push("data/mafatih_home_index.json must be a non-empty array");
    return { name: "hydration-perf", ok: false, errors, summary: "empty home catalog" };
  }

  // 1. Verify single-pass precomputeSearchFields byte-for-byte parity across all items
  const hydrated = index.map(it => ({ ...it }));
  precomputeSearchFields(hydrated);

  for (let i = 0; i < index.length; i++) {
    const raw = index[i];
    const h = hydrated[i];

    const expTitle = normArSearch(raw.title);
    const expCal = normArSearch(`${raw.title || ""} ${raw.about || ""} ${raw.main || ""}`);
    const expOther = normArSearch(`${raw.title || ""} ${raw.about || ""} ${raw.main || ""} ${getCanonicalShelf(raw)}`);
    const expTemporal = `${getItemTemporalLabel(raw)} ${raw.temporal || ""}`;
    const expGlobal = normArSearch(`${raw.title || ""} ${raw.about || ""} ${raw.main || ""} ${getCanonicalShelf(raw)} ${expTemporal}`);

    const sf = getItemSearchFields(h);
    if (!sf || sf._normTitle !== normAr(raw.title) || sf._normMain !== normAr(raw.main)) {
      if (errors.length < 25) errors.push(`item ${raw.id}: _normTitle/_normMain mismatch`);
    }
    if (!sf || sf._sTitle !== expTitle || sf._sCal !== expCal || sf._sOther !== expOther || sf._sGlobal !== expGlobal) {
      if (errors.length < 25) {
        errors.push(`item ${raw.id}: search field mismatch (_sTitle/_sCal/_sOther/_sGlobal)`);
      }
    }
    if ("_sTitle" in h || "_sCal" in h || "_sOther" in h || "_sGlobal" in h || "_normTitle" in h || "_normMain" in h) {
      if (errors.length < 25) {
        errors.push(`item ${raw.id}: derived search fields must stay in WeakMap instead of mutating raw item`);
      }
    }
  }

  // 2. Verify worship classifier parity between hydrated items and plain unhydrated objects (on mafatih_home_index.json)
  const hydratedHome = homeIndex.map(it => ({ ...it }));
  precomputeSearchFields(hydratedHome);
  for (let i = 0; i < homeIndex.length; i++) {
    const raw = homeIndex[i];
    const h = hydratedHome[i];
    const plain = { ...raw };
    const clsHydrated = classifyWorshipItem(h);
    const clsPlain = classifyWorshipItem(plain);
    if (JSON.stringify(clsHydrated) !== JSON.stringify(clsPlain)) {
      if (errors.length < 25) errors.push(`item ${raw.id}: classifyWorshipItem parity mismatch`);
    }

    const nocHydrated = WorshipSchedule.classifyNocturnalPractice(h);
    const nocPlain = WorshipSchedule.classifyNocturnalPractice(plain);
    if (JSON.stringify(nocHydrated) !== JSON.stringify(nocPlain)) {
      if (errors.length < 25) errors.push(`item ${raw.id}: classifyNocturnalPractice parity mismatch`);
    }

    const parentHydrated = WorshipSchedule.resolveParentStationId(h, clsHydrated.mode, clsHydrated.anchor, clsHydrated, true, false);
    const parentPlain = WorshipSchedule.resolveParentStationId(plain, clsPlain.mode, clsPlain.anchor, clsPlain, true, false);
    if (parentHydrated !== parentPlain) {
      if (errors.length < 25) errors.push(`item ${raw.id}: resolveParentStationId parity mismatch`);
    }
  }

  // 3. Edge cases: empty, null, whitespace-only fields must join without leading/trailing/double spaces
  const edgeItems = [
    { id: -1, title: "", about: "", main: "", temporal: "" },
    { id: -2, title: null, about: undefined, main: "   ", temporal: "   " },
    { id: -3, title: "  دعاء   الصباح  ", about: "   ", main: "  تعقيبات  ", temporal: "" },
    { id: -4, title: "", about: "شرح   مختصر", main: "", temporal: "يومي" }
  ];
  precomputeSearchFields(edgeItems);
  for (const it of edgeItems) {
    const sf = getItemSearchFields(it) || {};
    for (const key of ["_sTitle", "_sCal", "_sOther", "_sGlobal"]) {
      const v = sf[key];
      if (typeof v !== "string" || v !== v.trim() || /\s{2,}/.test(v)) {
        errors.push(`edge item ${it.id} ${key} has malformed whitespace: ${JSON.stringify(v)}`);
      }
    }
  }

  // 4. Verify hasArWord RegExp caching and edge cases inside an isolated VM context
  const { WorshipScheduleVm, compiledPatterns } = loadWorshipScheduleInVm();
  if (
    WorshipScheduleVm.hasArWord("", "فجر") !== false ||
    WorshipScheduleVm.hasArWord(null, "فجر") !== false ||
    WorshipScheduleVm.hasArWord(undefined, "فجر") !== false
  ) {
    errors.push("hasArWord must return false for empty/falsy text");
  }
  if (compiledPatterns.length !== 0) {
    errors.push(`hasArWord compiled ${compiledPatterns.length} RegExp(s) on falsy text`);
  }

  const testStems = ["فجر", "صباح", "عهد", "ليله", "ليالي", "يوم", "غفيله", "مخصص_اختبار"];
  for (let round = 0; round < 3; round++) {
    for (const stem of testStems) {
      WorshipScheduleVm.hasArWord(`دعاء ${stem} المبارك`, stem);
    }
  }
  for (let i = 0; i < hydrated.length; i++) {
    WorshipScheduleVm.classifyNocturnalPractice(hydrated[i]);
    WorshipScheduleVm.resolveParentStationId(hydrated[i], "timed", "fajr", null, true, false);
  }

  const uniquePatterns = new Set(compiledPatterns.map(p => p.pattern));
  if (compiledPatterns.length !== uniquePatterns.size) {
    errors.push(
      `hasArWord RegExp cache miss: compiled ${compiledPatterns.length} RegExps for ${uniquePatterns.size} unique stems`
    );
  }
  for (const entry of compiledPatterns) {
    if (entry.flags.includes("g") || entry.flags.includes("y")) {
      errors.push(`hasArWord cached stateful RegExp flags: ${entry.flags}`);
    }
  }
  if (!WorshipScheduleVm.hasArWord("عمل مخصص_اختبار اليوم", "مخصص_اختبار")) {
    errors.push("hasArWord failed to match non-standard stem");
  }

  // 5. Verify classifyWorshipItem WeakMap memoization, zero extra RegExp.prototype.test calls, non-mutation, and invalidation on field mutation
  {
    const memoSample = { ...homeIndex[0] };
    const keysBefore = Object.keys(memoSample).sort().join(",");
    const firstCls = classifyWorshipItem(memoSample);
    const keysAfter = Object.keys(memoSample).sort().join(",");
    if (keysBefore !== keysAfter) {
      errors.push("classifyWorshipItem must not mutate raw item keys when caching");
    }

    const origRegExpTest = RegExp.prototype.test;
    let regexCallsOnHit = 0;
    try {
      RegExp.prototype.test = function (...args) {
        regexCallsOnHit++;
        return origRegExpTest.apply(this, args);
      };
      for (let i = 0; i < 5; i++) {
        const hitCls = classifyWorshipItem(memoSample);
        if (hitCls !== firstCls) {
          errors.push("classifyWorshipItem cache hit must return identical memoized result object");
          break;
        }
      }
    } finally {
      RegExp.prototype.test = origRegExpTest;
    }
    if (regexCallsOnHit !== 0) {
      errors.push(`classifyWorshipItem repeated calls executed ${regexCallsOnHit} RegExp.prototype.test calls (expected 0)`);
    }

    const mutableItem = { id: -101, title: "عمل عام", main: "أعمال عامة", type: "دعاء" };
    const clsInitial = classifyWorshipItem(mutableItem);
    if (clsInitial.mode !== "anytime") {
      errors.push(`mutableItem initial mode expected 'anytime', got ${clsInitial.mode}`);
    }
    mutableItem.title = "دعاء الصباح";
    const clsAfterTitle = classifyWorshipItem(mutableItem);
    if (clsAfterTitle.mode !== "timed" || clsAfterTitle.anchor !== "fajr") {
      errors.push(`mutableItem title mutation did not invalidate cache (got ${JSON.stringify(clsAfterTitle)})`);
    }
    mutableItem.title = "عمل عام";
    mutableItem.main = "أعمال المساء";
    const clsAfterMain = classifyWorshipItem(mutableItem);
    if (clsAfterMain.mode !== "timed" || clsAfterMain.anchor !== "sunset") {
      errors.push(`mutableItem main mutation did not invalidate cache (got ${JSON.stringify(clsAfterMain)})`);
    }
    mutableItem.type = "أحراز وعوذات";
    const clsAfterType = classifyWorshipItem(mutableItem);
    if (!clsAfterType.isTalisman || clsAfterType.heroEligible !== false) {
      errors.push(`mutableItem type mutation did not invalidate cache (got ${JSON.stringify(clsAfterType)})`);
    }

    for (const nonObj of [null, undefined, "plain-string"]) {
      const fallbackCls = classifyWorshipItem(nonObj);
      if (!fallbackCls || fallbackCls.mode !== "anytime") {
        errors.push(`classifyWorshipItem(${String(nonObj)}) fallback failed`);
      }
    }
  }

  return {
    name: "hydration-perf",
    ok: errors.length === 0,
    errors,
    summary: `${index.length} items verified (0 search/classifier diffs, ${compiledPatterns.length} RegExps compiled for ${uniquePatterns.size} unique stems)`
  };
}

await runCli(import.meta.url, validateHydrationPerf);
