import { isDirectExecution, readText } from "./lib/load-data.mjs";
import { formatArCount, normalizeUiDigits } from "../../assets/js/state.js";

export async function validateArabicUiFormatting() {
  const errors = [];
  const assert = (cond, msg) => {
    if (!cond) errors.push(msg);
  };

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
  const libraryJs = readText("assets/js/pages/library.js");
  assert(libraryJs.includes("متبقٍ"), "assets/js/pages/library.js must use tanwin 'متبقٍ'");
  assert(!/\bمتبقي\b|\(\$\{remaining\}\s+متبقي\)/.test(libraryJs), "assets/js/pages/library.js must not contain un-tanwined 'متبقي'");

  const coreAppJs = readText("assets/js/core-app.js");
  const provenanceJs = readText("assets/js/provenance-popover.js");
  assert(provenanceJs.includes("جارٍ العمل على توثيق"), "assets/js/provenance-popover.js must use tanwin 'جارٍ العمل على توثيق'");
  assert(!provenanceJs.includes("جاري العمل على توثيق") && !coreAppJs.includes("جاري العمل على توثيق"), "provenance-popover.js and core-app.js must not contain un-tanwined 'جاري العمل على توثيق'");

  // 4. Timing badge & rendered field digit normalization wiring
  assert(
    coreAppJs.includes("normalizeUiDigits") && /const mainLabel = normalizeUiDigits\(/.test(coreAppJs),
    "assets/js/core-app.js must wrap rendered execution_window.label_ar with normalizeUiDigits"
  );
  assert(
    !coreAppJs.includes("(٣٤ الله أكبر، ٣٣ الحمد لله، ٣٣ سبحان الله)") &&
    coreAppJs.includes("BOILERPLATE_GUIDE_PERFORMANCES.has(normalizeUiDigits(text).trim())"),
    "assets/js/core-app.js BOILERPLATE_GUIDE_PERFORMANCES must use Western digits and normalize incoming guide.performance"
  );
  const timesJs = readText("assets/js/pages/times.js");
  assert(
    timesJs.includes("normalizeUiDigits") && timesJs.includes("normalizeUiDigits(label)"),
    "assets/js/pages/times.js must wrap rendered execution_window.label_ar with normalizeUiDigits"
  );
  for (const normPath of [
    "assets/js/reader.js",
    "assets/js/pages/calendar.js",
    "assets/js/pages/library.js",
    "assets/js/provenance-popover.js"
  ]) {
    const src = readText(normPath);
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
    const src = readText(modPath);
    assert(src.includes("formatArCount("), `${modPath} must use shared formatArCount() helper`);
  }
  const calendarJs = readText("assets/js/pages/calendar.js");
  const hijriModalJs = readText("assets/js/hijri-modal.js");
  const tasbihJs = readText("assets/js/tracker-tasbih.js");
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

  // 6. Verify lockstep sw.js & 5 HTML pages cache versioning (>= v158)
  const swSrc = readText("sw.js");
  const swMatch = swSrc.match(/CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  const cacheVer = swMatch ? Number(swMatch[1]) : 0;
  assert(cacheVer >= 158, `sw.js CACHE_NAME must be mafatih-m3-v158 or newer (got ${cacheVer})`);
  const expectedQuery = `?v=${cacheVer}`;
  const prevQuery = `?v=${cacheVer - 1}`;
  assert(!swSrc.includes(prevQuery), `sw.js must not contain stale ${prevQuery}`);
  for (const htmlFile of ["index.html", "calendar.html", "library.html", "tracker.html", "settings.html"]) {
    const htmlSrc = readText(htmlFile);
    assert(htmlSrc.includes(expectedQuery), `${htmlFile} must reference ${expectedQuery}`);
    assert(!htmlSrc.includes(prevQuery), `${htmlFile} must not contain stale ${prevQuery}`);
  }

  return {
    name: "arabic-ui-formatting",
    ok: errors.length === 0,
    errors,
    summary: `formatArCount (18 edge cases), normalizeUiDigits, tanwin ('متبقٍ'/'جارٍ'), timing badge normalization, 7-module adoption, and v${cacheVer} lockstep verified`
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = await validateArabicUiFormatting();
  if (res.ok) {
    console.log(`[PASS] ${res.name}: ${res.summary}`);
  } else {
    console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
    process.exit(1);
  }
}
