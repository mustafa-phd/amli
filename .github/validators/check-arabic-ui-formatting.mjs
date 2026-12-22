import { runCli, readText, createAssert } from "./lib/load-data.mjs";
import { formatArCount, normalizeUiDigits, isolateLtr } from "../../assets/js/state.js";
import { formatCoordFallbackLabel } from "../../assets/js/location-ip.js";

export async function validateArabicUiFormatting() {
  const { errors, assert } = createAssert();

  // 1. Unit tests for formatArCount across 0, 1, 2, 3-10, 11-99, 100+, compound mod100, negative, non-finite
  const deedForms = {
    one: "عمل واحد",
    two: "عملان",
    few: "أعمال",
    many: "عملاً",
    other: "عمل"
  };

  const cases = [
    [0, "0 عمل"],
    [1, "عمل واحد"],
    [2, "عملان"],
    [3, "3 أعمال"],
    [10, "10 أعمال"],
    [11, "11 عملاً"],
    [15, "15 عملاً"],
    [99, "99 عملاً"],
    [100, "100 عمل"],
    [101, "101 عمل"],
    [102, "102 عمل"],
    [103, "103 أعمال"],
    [110, "110 أعمال"],
    [111, "111 عملاً"],
    [199, "199 عملاً"],
    [-5, "0 عمل"],
    [Number.NaN, "0 عمل"],
    [Number.POSITIVE_INFINITY, "0 عمل"]
  ];

  for (const [input, expected] of cases) {
    const actual = formatArCount(input, deedForms);
    assert(actual === expected, `formatArCount(${input}) expected "${expected}", got "${actual}"`);
  }

  // 2. Unit tests for normalizeUiDigits
  assert(normalizeUiDigits("١٢٣٤٥٦٧٨٩٠") === "1234567890", "normalizeUiDigits must map Eastern Arabic digits ٠-٩ to 0-9");
  assert(normalizeUiDigits("ليلة ٢٣ رمضان — الساعة ١٢:٣٠") === "ليلة 23 رمضان — الساعة 12:30", "normalizeUiDigits must preserve Arabic letters while converting digits");
  assert(normalizeUiDigits("۰۱۲۳۴۵۶۷۸۹") === "0123456789", "normalizeUiDigits must map extended Arabic-Indic digits ۰-۹ to 0-9");
  assert(normalizeUiDigits(null) === "" && normalizeUiDigits(undefined) === "", "normalizeUiDigits must safely return empty string for nullish inputs");

  // 3. Tanwin orthography guards
  const fileCache = new Map();
  const readCached = rel => {
    if (!fileCache.has(rel)) fileCache.set(rel, readText(rel));
    return fileCache.get(rel);
  };
  const libraryJs = readCached("assets/js/pages/library.js");
  assert(libraryJs.includes("متبقٍ"), "assets/js/pages/library.js must use tanwin 'متبقٍ'");
  assert(!/\bمتبقي\b|\(\$\{remaining\}\s+متبقي\)/.test(libraryJs), "assets/js/pages/library.js must not contain un-tanwined 'متبقي'");

  const coreAppJs = readCached("assets/js/core-app.js");
  const provenanceJs = readCached("assets/js/provenance-popover.js");
  assert(provenanceJs.includes("جارٍ العمل على توثيق"), "assets/js/provenance-popover.js must use tanwin 'جارٍ العمل على توثيق'");
  assert(!provenanceJs.includes("جاري العمل على توثيق") && !coreAppJs.includes("جاري العمل على توثيق"), "provenance-popover.js and core-app.js must not contain un-tanwined 'جاري العمل على توثيق'");

  // 4. Timing badge & rendered field digit normalization wiring
  const readerJs = readCached("assets/js/reader.js");
  assert(
    readerJs.includes("normalizeUiDigits") && /const mainLabel = normalizeUiDigits\(/.test(readerJs),
    "assets/js/reader.js must wrap rendered execution_window.label_ar with normalizeUiDigits"
  );
  assert(
    !readerJs.includes("(٣٤ الله أكبر، ٣٣ الحمد لله، ٣٣ سبحان الله)") &&
    readerJs.includes("BOILERPLATE_GUIDE_PERFORMANCES.has(normalizeUiDigits(text).trim())"),
    "assets/js/reader.js BOILERPLATE_GUIDE_PERFORMANCES must use Western digits and normalize incoming guide.performance"
  );
  const timesInteractionsJs = readCached("assets/js/pages/times-interactions.js");
  assert(
    timesInteractionsJs.includes("normalizeUiDigits") && timesInteractionsJs.includes("normalizeUiDigits(label)"),
    "assets/js/pages/times-interactions.js must wrap rendered execution_window.label_ar with normalizeUiDigits"
  );
  for (const normPath of [
    "assets/js/reader.js",
    "assets/js/pages/calendar.js",
    "assets/js/pages/library.js",
    "assets/js/provenance-popover.js"
  ]) {
    const src = readCached(normPath);
    assert(src.includes("normalizeUiDigits("), `${normPath} must import and apply normalizeUiDigits() to rendered fields`);
  }

  // 5. Verify formatArCount adoption across all 9 UI modules and zero hardcoded count regressions
  for (const modPath of [
    "assets/js/core-app.js",
    "assets/js/hijri-modal.js",
    "assets/js/pages/times.js",
    "assets/js/pages/calendar.js",
    "assets/js/pages/library.js",
    "assets/js/pages/settings.js",
    "assets/js/reader.js",
    "assets/js/backup.js",
    "assets/js/tracker-tasbih.js"
  ]) {
    const src = readCached(modPath);
    assert(src.includes("formatArCount("), `${modPath} must use shared formatArCount() helper`);
  }
  const calendarJs = readCached("assets/js/pages/calendar.js");
  const hijriModalJs = readCached("assets/js/hijri-modal.js");
  const tasbihJs = readCached("assets/js/tracker-tasbih.js");
  assert(
    !calendarJs.includes("${publishableCount} نصاً") && !calendarJs.includes("${progress.total} نصاً"),
    "assets/js/pages/calendar.js must not hardcode 'نصاً' for dynamic counts"
  );
  assert(
    !coreAppJs.includes("${formatHijriOffsetTag(state.hijriOffset)} يوم") &&
    !hijriModalJs.includes("${coreHooks.formatHijriOffsetTag(draftOffset)} يوم"),
    "core-app.js and hijri-modal.js must not hardcode 'يوم' for dynamic Hijri offset counts"
  );
  assert(
    !tasbihJs.includes("(${nextStage.target} مرة)"),
    "assets/js/tracker-tasbih.js must not hardcode 'مرة' for dynamic tasbih stage target counts"
  );

  // 6. RTL bidi isolation (isolateLtr) unit tests and module adoption
  assert(isolateLtr(null) === "" && isolateLtr(undefined) === "" && isolateLtr("") === "", "isolateLtr must return empty string for nullish or empty inputs");
  assert(isolateLtr("-74.01") === "\u2066-74.01\u2069", "isolateLtr must wrap signed strings in LRI/PDI");
  assert(isolateLtr("+1") === "\u2066+1\u2069", "isolateLtr must wrap positive signed strings in LRI/PDI");
  assert(isolateLtr("\u2066-90\u2069") === "\u2066-90\u2069", "isolateLtr must be idempotent for already-isolated strings");
  assert(
    formatCoordFallbackLabel(40.7128, -74.0060) === "إحداثيات (\u206640.71، -74.01\u2069)",
    `formatCoordFallbackLabel must isolate signed lat/lng pair with LRI/PDI (got "${formatCoordFallbackLabel(40.7128, -74.0060)}")`
  );
  assert(
    formatCoordFallbackLabel(Number.NaN, 0) === "موقعك الحالي",
    "formatCoordFallbackLabel must preserve 'موقعك الحالي' for invalid coordinates"
  );
  const locationIpJs = readCached("assets/js/location-ip.js");
  const locationHubJs = readCached("assets/js/location-hub.js");
  assert(
    locationIpJs.includes("isolateLtr") && /formatCoordFallbackLabel[\s\S]*isolateLtr\(/.test(locationIpJs),
    "assets/js/location-ip.js must import and apply isolateLtr in formatCoordFallbackLabel"
  );
  assert(
    locationHubJs.includes("isolateLtr") &&
    locationHubJs.includes('isolateLtr("-90")') &&
    locationHubJs.includes('isolateLtr("-180")'),
    "assets/js/location-hub.js must isolate -90 and -180 bounds with isolateLtr in validateManualCoords"
  );
  assert(
    coreAppJs.includes("isolateLtr") &&
    coreAppJs.includes("isolateLtr(formatHijriOffsetTag(nextOffset))"),
    "assets/js/core-app.js must isolate formatHijriOffsetTag(nextOffset) with isolateLtr in setHijriOffset toast"
  );
  const deedModalJs = readCached("assets/js/deed-modal.js");
  assert(
    deedModalJs.includes("isolateLtr") &&
    deedModalJs.includes('isolateLtr(`${i + 1}.`)'),
    "assets/js/deed-modal.js must import isolateLtr and wrap step prefixes (`${i + 1}.`) in buildAccordionHtml"
  );
  const anglesHintMatch = locationHubJs.match(/const\s+CALC_METHOD_ANGLES_HINT\s*=\s*Object\.freeze\(\{([\s\S]*?)\}\);/);
  assert(Boolean(anglesHintMatch), "assets/js/location-hub.js must define CALC_METHOD_ANGLES_HINT");
  if (anglesHintMatch) {
    const anglesHintBody = anglesHintMatch[1];
    const isolatedDegrees = anglesHintBody.match(/isolateLtr\(["']\d+(?:\.\d+)?°["']\)/g) || [];
    const allDegrees = anglesHintBody.match(/\d+(?:\.\d+)?°/g) || [];
    assert(
      allDegrees.length === 26 && isolatedDegrees.length === allDegrees.length,
      `CALC_METHOD_ANGLES_HINT must wrap all 26 degree tokens with isolateLtr (found ${isolatedDegrees.length}/${allDegrees.length})`
    );
    const otherLineMatch = anglesHintBody.match(/Other:\s*([^\n,]+)/);
    assert(
      Boolean(otherLineMatch) && !otherLineMatch[1].includes("isolateLtr") && !otherLineMatch[1].includes("\u2066"),
      "CALC_METHOD_ANGLES_HINT.Other must remain plain Arabic text without isolateLtr"
    );
  }

  return {
    name: "arabic-ui-formatting",
    ok: errors.length === 0,
    errors,
    summary: "formatArCount (18 edge cases), normalizeUiDigits, isolateLtr LRI/PDI isolation, tanwin ('متبقٍ'/'جارٍ'), timing badge normalization, and 9-module adoption verified"
  };
}

await runCli(import.meta.url, validateArabicUiFormatting);
