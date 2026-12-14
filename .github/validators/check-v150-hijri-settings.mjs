import { isDirectExecution, readText } from "./lib/load-data.mjs";
import { state, coreHooks, HIJRI_OFFSET_KEY, normalizeTimerFilters as normalizeStateTimerFilters } from "../../assets/js/state.js";
import WorshipSchedule from "../../assets/js/worship-schedule.js";
import {
  normalizeHijriOffset,
  openHijriAdjustModal,
  setHijriOffset,
  dismissToast
} from "../../assets/js/core-app.js";

function createMockElement(id = "", tagName = "DIV") {
  const attrs = new Map();
  const classes = new Set();
  const dataset = {};
  return {
    id,
    tagName,
    hidden: false,
    disabled: false,
    textContent: "",
    innerHTML: "",
    value: "",
    title: "",
    className: "",
    dataset,
    style: {},
    classList: {
      add(...ns) { ns.forEach(n => classes.add(n)); },
      remove(...ns) { ns.forEach(n => classes.delete(n)); },
      toggle(n, force) {
        if (force === undefined) {
          if (classes.has(n)) classes.delete(n);
          else classes.add(n);
        } else if (force) {
          classes.add(n);
        } else {
          classes.delete(n);
        }
      },
      contains(n) { return classes.has(n); }
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    removeAttribute(k) { attrs.delete(k); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    contains() { return false; },
    focus() {},
    blur() {},
    select() {}
  };
}

function createMockStorage() {
  const store = new Map();
  return {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(k, String(v)); },
    removeItem(k) { store.delete(k); },
    clear() { store.clear(); }
  };
}

export async function validateV150HijriSettings() {
  const errors = [];
  const assert = (cond, msg) => {
    if (!cond) errors.push(msg);
  };

  const htmlFiles = ["index.html", "calendar.html", "library.html", "tracker.html", "settings.html"];
  const coreAppSrc = readText("assets/js/core-app.js");
  const locationHubSrc = readText("assets/js/location-hub.js");
  const baseCss = readText("assets/css/base.css");
  const indexHtml = readText("index.html");
  const timesJs = readText("assets/js/pages/times.js");
  const timesCss = readText("assets/css/times.css");
  const settingsHtml = readText("settings.html");
  const settingsJs = readText("assets/js/pages/settings.js");
  const settingsCss = readText("assets/css/settings.css");

  // 1. Static checks for all 5 Hijri date settings UI requirements
  assert(
    coreAppSrc.includes('$("#dlgTitle").textContent = "التاريخ الهجري";') &&
    !coreAppSrc.includes("تعديل التاريخ الهجري (رؤية الهلال)"),
    "Hijri settings modal heading must be renamed to 'التاريخ الهجري' and old heading removed"
  );
  assert(
    !coreAppSrc.includes("التاريخ الافتراضي") &&
    !coreAppSrc.includes("بدون إزاحة") &&
    !coreAppSrc.includes("الإزاحة المفعّلة حالياً") &&
    !coreAppSrc.includes("hijriDlgAutoDate") &&
    !coreAppSrc.includes("hijriDlgCurrentOffset") &&
    !coreAppSrc.includes("hijri-dlg-meta") &&
    !settingsHtml.includes("التاريخ الافتراضي") &&
    !settingsJs.includes("التاريخ الافتراضي") &&
    !baseCss.includes(".hijri-dlg-meta") &&
    !baseCss.includes(".hijri-dlg-row") &&
    !settingsCss.includes(".hijri-dlg-meta"),
    "Hijri default/current-offset summary section ('التاريخ الافتراضي (بدون إزاحة)', 'الإزاحة المفعّلة حالياً', #hijriDlgAutoDate, #hijriDlgCurrentOffset, and .hijri-dlg-meta/.hijri-dlg-row* CSS) must be removed completely"
  );
  assert(
    !coreAppSrc.includes("ضبط سريع لرؤية الهلال") &&
    !coreAppSrc.includes("hijri-preset-grid") &&
    !coreAppSrc.includes("hijri-preset-btn") &&
    !coreAppSrc.includes("data-hijri-preset") &&
    !settingsHtml.includes("ضبط سريع لرؤية الهلال") &&
    !settingsJs.includes("ضبط سريع لرؤية الهلال") &&
    !baseCss.includes(".hijri-dlg-sec-title") &&
    !baseCss.includes(".hijri-preset-grid") &&
    !baseCss.includes(".hijri-preset-btn") &&
    !baseCss.includes(".hijri-preset-tag") &&
    !baseCss.includes(".hijri-preset-lbl"),
    "Entire quick-adjust preset section ('ضبط سريع لرؤية الهلال', .hijri-preset-grid, data-hijri-preset, and dead .hijri-preset-* CSS) must be removed"
  );
  assert(
    !coreAppSrc.includes("إزاحة مخصصة بالأيام") &&
    !settingsHtml.includes("إزاحة مخصصة بالأيام") &&
    !settingsJs.includes("إزاحة مخصصة بالأيام") &&
    coreAppSrc.includes('<label for="hijriCustomOffsetInput">تعديل التاريخ بالأيام</label>'),
    "Custom day offset label must be renamed from 'إزاحة مخصصة بالأيام' to 'تعديل التاريخ بالأيام'"
  );
  assert(
    !coreAppSrc.includes("hijri-dlg-note") &&
    !baseCss.includes(".hijri-dlg-note") &&
    !settingsCss.includes(".hijri-dlg-note") &&
    !coreAppSrc.includes("hijri-custom-hint") &&
    !baseCss.includes(".hijri-custom-hint"),
    "Note banner (.hijri-dlg-note) and range hint (.hijri-custom-hint) below/beside custom offset must be removed along with dead CSS"
  );
  assert(
    coreAppSrc.includes('id="hijriCustomOffsetInput"') &&
    !/id="hijriCustomOffsetInput"[^>]*\b(?:min|max)=/.test(coreAppSrc),
    "#hijriCustomOffsetInput must not have min/max HTML attributes clamping day offsets"
  );
  assert(
    coreAppSrc.includes('id="hijriDlgResetBtn"') &&
    /id="hijriDlgResetBtn"[\s\S]{0,160}<span>إعادة ضبط<\/span>/.test(coreAppSrc) &&
    !coreAppSrc.includes("إعادة ضبط سريع") &&
    !coreAppSrc.includes("إعادة الضبط للافتراضي") &&
    !settingsHtml.includes("إعادة ضبط سريع") &&
    !settingsJs.includes("إعادة ضبط سريع"),
    "#hijriDlgResetBtn label must be 'إعادة ضبط' only (no 'إعادة ضبط سريع' or 'إعادة الضبط للافتراضي')"
  );
  assert(
    !indexHtml.includes("locUnconfirmedBanner") &&
    !indexHtml.includes("locBannerBrandBtn") &&
    !indexHtml.includes("locBannerPickBtn") &&
    !indexHtml.includes("تفعيل GPS") &&
    !indexHtml.includes("موقع تقريبي") &&
    !indexHtml.includes("الموقع التقريبي") &&
    !settingsHtml.includes("الموقع التقريبي") &&
    !settingsJs.includes("الموقع التقريبي") &&
    !timesJs.includes("locBannerBrandBtn") &&
    !timesJs.includes("locBannerPickBtn") &&
    !timesJs.includes("تفعيل GPS") &&
    !timesCss.includes(".loc-unconfirmed-banner") &&
    !coreAppSrc.includes("locUnconfirmedBanner") &&
    !coreAppSrc.includes("syncUnconfirmedLocationBanner") &&
    !coreAppSrc.includes("تفعيل GPS") &&
    !baseCss.includes(".loc-unconfirmed-banner") &&
    !baseCss.includes(".loc-banner-head") &&
    !baseCss.includes(".loc-banner-btn") &&
    !baseCss.includes(".loc-banner-text"),
    "Approximate location / 'تفعيل GPS' banner (#locUnconfirmedBanner / 'موقع تقريبي (العمارة)') and all dead handlers/CSS must be removed completely"
  );
  assert(
    locationHubSrc.includes('id="locGpsBtn"') &&
    locationHubSrc.includes("autoDetectLocationByIpIfUnset") &&
    locationHubSrc.includes("detectLocationByIp") &&
    locationHubSrc.includes("handleGpsUnavailableWithIpFallback") &&
    locationHubSrc.includes("formatApproxCoords(loc.lat, loc.lng)"),
    "GPS button in location modal, automatic IP geolocation lookup, and approximate 2-decimal coords beside fetch method must be preserved in location-hub.js"
  );

  // 1b. v155 static & runtime checks:
  // - Top-bar Hijri reset button (#hijriBarResetBtn / .hijri-reset-inline) removed across all pages/CSS/JS
  for (const htmlFile of htmlFiles) {
    const htmlSrc = readText(htmlFile);
    assert(
      !htmlSrc.includes("hijriBarResetBtn") && !htmlSrc.includes("hijri-reset-inline"),
      `${htmlFile} must not include removed top-bar #hijriBarResetBtn / .hijri-reset-inline`
    );
  }
  assert(
    !coreAppSrc.includes("hijriBarResetBtn") &&
    !baseCss.includes("hijriBarResetBtn") &&
    !baseCss.includes(".hijri-reset-inline"),
    "core-app.js and base.css must not retain dead #hijriBarResetBtn / .hijri-reset-inline code or styles"
  );

  // - Rename 'أعمال ومناسبات اليوم' -> 'أعمال اليوم'
  assert(
    !timesJs.includes("أعمال ومناسبات اليوم") &&
    !indexHtml.includes("أعمال ومناسبات اليوم") &&
    !coreAppSrc.includes("أعمال ومناسبات اليوم") &&
    timesJs.includes('<div class="anytime-shelf-title">أعمال اليوم</div>') &&
    timesJs.includes('shelf.setAttribute("aria-label", "أعمال اليوم بدون وقت محدد")'),
    "'أعمال ومناسبات اليوم' must be renamed to 'أعمال اليوم' everywhere in the UI"
  );

  // - Default timer filters: Nawafil & Salat al-Layl OFF by default, toggleable on/off
  const baseStateFilters = normalizeStateTimerFilters(null);
  const baseSchedFilters = WorshipSchedule.normalizeTimerFilters(null);
  for (const [label, f] of [["state.js", baseStateFilters], ["worship-schedule.js", baseSchedFilters], ["DEFAULT_TIMER_FILTERS", WorshipSchedule.DEFAULT_TIMER_FILTERS]]) {
    assert(
      f.obligatory === true &&
      f.nawafil === false &&
      f.nightPrayer === false &&
      f.taqibat === true &&
      f.adhkar === true &&
      f.nightPrayerBeforeNawafil === false,
      `${label} base timer filters must have nawafil=false, nightPrayer=false, obligatory=true, taqibat=true, adhkar=true`
    );
  }
  const toggledLaylOn = WorshipSchedule.toggleTimerFilterState(baseSchedFilters, "nightPrayer");
  assert(
    toggledLaylOn.nightPrayer === true && toggledLaylOn.nawafil === false,
    "Users must still be able to toggle صلاة الليل on independently when Nawafil is off"
  );
  const toggledNawafilOn = WorshipSchedule.toggleTimerFilterState(baseSchedFilters, "nawafil");
  assert(
    toggledNawafilOn.nawafil === true && toggledNawafilOn.nightPrayer === true && toggledNawafilOn.nightPrayerBeforeNawafil === false,
    "Toggling نوافل on must enable both نوافل and صلاة الليل and remember prior صلاة الليل=false"
  );
  const toggledNawafilOff = WorshipSchedule.toggleTimerFilterState(toggledNawafilOn, "nawafil");
  assert(
    toggledNawafilOff.nawafil === false && toggledNawafilOff.nightPrayer === false,
    "Toggling نوافل back off must restore صلاة الليل=false"
  );

  // - First-load hydration: non-blocking manifest fetch, IDB read timeout, early boot catalog load, and guaranteed hydration render
  assert(
    !coreAppSrc.includes("const manifest = await manifestPromise;") &&
    coreAppSrc.includes("IDB_READ_TIMEOUT_MS") &&
    timesJs.includes("worshipRenderState.sectionsSignature = null;") &&
    timesJs.includes("untimedNeedsSync"),
    "First-load catalog hydration must not block on catalog_manifest.json, must guard IDB reads with a timeout, and must force-sync worship sections & #dailyUntimedWrap on hydration"
  );

  // 2. Runtime tests: normalizeHijriOffset + openHijriAdjustModal interactions
  const origDoc = globalThis.document;
  const origLS = globalThis.localStorage;
  const origHijriOffset = state.hijriOffset;
  const origHijri = state.hijri ? { ...state.hijri } : state.hijri;
  const origViewHijri = state.viewHijri ? { ...state.viewHijri } : state.viewHijri;
  const origSelectedDay = state.selectedDay ? { ...state.selectedDay } : state.selectedDay;
  const origModalOpen = state.hijriDialogOpen;
  const origRenderHooks = {
    renderWorshipTimes: coreHooks.renderWorshipTimes,
    renderCalendar: coreHooks.renderCalendar,
    renderDayOccasions: coreHooks.renderDayOccasions,
    renderTrackerTab: coreHooks.renderTrackerTab,
    renderLibraryTab: coreHooks.renderLibraryTab
  };

  try {
    coreHooks.renderWorshipTimes = undefined;
    coreHooks.renderCalendar = undefined;
    coreHooks.renderDayOccasions = undefined;
    coreHooks.renderTrackerTab = undefined;
    coreHooks.renderLibraryTab = undefined;
    // 2a. Free integer day offsets in normalizeHijriOffset
    for (const val of [-365, -30, -5, -2, -1, 0, 1, 2, 5, 14, 365]) {
      assert(
        normalizeHijriOffset(val) === val && normalizeHijriOffset(String(val)) === val,
        `normalizeHijriOffset must accept arbitrary integer day offset ${val}`
      );
    }
    assert(normalizeHijriOffset("abc") === 0, "normalizeHijriOffset must reject non-integer strings");
    assert(normalizeHijriOffset(1.5) === 0, "normalizeHijriOffset must reject non-integer floats");

    // 2b. Mount mock DOM and invoke openHijriAdjustModal
    const mockLS = createMockStorage();
    globalThis.localStorage = mockLS;

    const elMap = new Map();
    const makeEl = (id, tag = "DIV") => {
      const el = createMockElement(id, tag);
      elMap.set(`#${id}`, el);
      return el;
    };
    const dlgTitle = makeEl("dlgTitle", "H2");
    const dlgBody = makeEl("dlgBody", "DIV");
    const modalRoot = makeEl("modalRoot", "DIV");
    makeEl("snack", "DIV");
    makeEl("snackMsg", "SPAN");
    makeEl("snackIcon", "SVG");
    makeEl("snackActionBtn", "BUTTON");
    makeEl("a11yStatus", "DIV");
    makeEl("hijriOffsetBtn", "BUTTON");
    makeEl("hijriDateLabel", "SPAN");
    makeEl("hijriOffsetBadge", "SPAN");
    const previewDateEl = makeEl("hijriDlgPreviewDate", "DIV");
    makeEl("hijriDlgPreviewGreg", "DIV");
    const previewBadgeEl = makeEl("hijriDlgPreviewBadge", "SPAN");
    const decBtn = makeEl("hijriCustomDecBtn", "BUTTON");
    const incBtn = makeEl("hijriCustomIncBtn", "BUTTON");
    const inputEl = makeEl("hijriCustomOffsetInput", "INPUT");
    const resetBtn = makeEl("hijriDlgResetBtn", "BUTTON");
    const applyBtn = makeEl("hijriDlgApplyBtn", "BUTTON");

    globalThis.document = {
      activeElement: null,
      body: createMockElement("body", "BODY"),
      querySelector(sel) {
        return elMap.get(sel) || null;
      },
      querySelectorAll() {
        return [];
      }
    };

    state.hijriOffset = 0;
    openHijriAdjustModal(elMap.get("#hijriOffsetBtn"));

    assert(dlgTitle.textContent === "التاريخ الهجري", `Modal title must be 'التاريخ الهجري' (got '${dlgTitle.textContent}')`);
    assert(!dlgBody.innerHTML.includes("التاريخ الافتراضي"), "Rendered modal must not include 'التاريخ الافتراضي'");
    assert(!dlgBody.innerHTML.includes("بدون إزاحة"), "Rendered modal must not include 'بدون إزاحة'");
    assert(!dlgBody.innerHTML.includes("الإزاحة المفعّلة حالياً"), "Rendered modal must not include 'الإزاحة المفعّلة حالياً'");
    assert(!dlgBody.innerHTML.includes("hijriDlgAutoDate") && !dlgBody.innerHTML.includes("hijriDlgCurrentOffset"), "Rendered modal must not include removed offset summary DOM IDs");
    assert(!dlgBody.innerHTML.includes("hijri-dlg-meta"), "Rendered modal must not include .hijri-dlg-meta section");
    assert(!dlgBody.innerHTML.includes("ضبط سريع لرؤية الهلال"), "Rendered modal must not include 'ضبط سريع لرؤية الهلال'");
    assert(!dlgBody.innerHTML.includes("hijri-preset-grid") && !dlgBody.innerHTML.includes("data-hijri-preset"), "Rendered modal must not include quick preset buttons row");
    assert(!dlgBody.innerHTML.includes("hijri-dlg-note"), "Rendered modal must not include .hijri-dlg-note banner");
    assert(dlgBody.innerHTML.includes("تعديل التاريخ بالأيام"), "Rendered modal must include 'تعديل التاريخ بالأيام'");
    assert(
      dlgBody.innerHTML.includes("<span>إعادة ضبط</span>") &&
      !dlgBody.innerHTML.includes("إعادة ضبط سريع") &&
      !dlgBody.innerHTML.includes("إعادة الضبط للافتراضي"),
      "Rendered modal reset button must be labeled 'إعادة ضبط' only"
    );
    assert(previewBadgeEl.textContent === "افتراضي", "Preview badge must show 'افتراضي' at offset 0");

    // Step freely beyond ±2 via decBtn / incBtn
    for (let i = 0; i < 5; i++) decBtn.onclick();
    assert(inputEl.value === "-5", `Stepping down 5 times from 0 must reach -5 (got '${inputEl.value}')`);
    assert(!decBtn.disabled, "Decrement button must remain enabled at -5");

    // Typing arbitrary positive offset (+14)
    inputEl.value = "14";
    inputEl.oninput();
    assert(previewBadgeEl.textContent === "+14 يوم", `Preview badge must reflect +14 يوم (got '${previewBadgeEl.textContent}')`);

    // Apply custom offset +14 and verify persistence
    applyBtn.onclick();
    assert(state.hijriOffset === 14, `Applying +14 must set state.hijriOffset=14 (got ${state.hijriOffset})`);
    assert(mockLS.getItem(HIJRI_OFFSET_KEY) === "14", `localStorage ${HIJRI_OFFSET_KEY} must persist '14'`);
    assert(previewDateEl.textContent.length > 0, "Preview date must be populated");

    // Re-open modal at offset +14 and click 'إعادة ضبط': must reset in place WITHOUT closing modal or focusing input
    let inputFocusCalls = 0;
    let inputSelectCalls = 0;
    let inputBlurCalls = 0;
    inputEl.focus = () => { inputFocusCalls += 1; globalThis.document.activeElement = inputEl; };
    inputEl.select = () => { inputSelectCalls += 1; };
    inputEl.blur = () => {
      inputBlurCalls += 1;
      if (globalThis.document.activeElement === inputEl) globalThis.document.activeElement = null;
      if (typeof inputEl.onblur === "function") inputEl.onblur();
    };

    openHijriAdjustModal(elMap.get("#hijriOffsetBtn"));
    assert(state.hijriDialogOpen === true && modalRoot.hidden === false, "Re-opened Hijri modal must be open");
    assert(inputEl.value === "14" && previewBadgeEl.textContent === "+14 يوم", "Re-opened modal must reflect persisted +14 offset");
    globalThis.document.activeElement = resetBtn;
    resetBtn.onclick();
    assert(state.hijriOffset === 0 && mockLS.getItem(HIJRI_OFFSET_KEY) === "0", "Resetting Hijri offset via #hijriDlgResetBtn must restore 0");
    assert(inputEl.value === "0", `Clicking #hijriDlgResetBtn must update #hijriCustomOffsetInput to '0' in place (got '${inputEl.value}')`);
    assert(previewBadgeEl.textContent === "افتراضي", `Clicking #hijriDlgResetBtn must update preview badge to 'افتراضي' in place (got '${previewBadgeEl.textContent}')`);
    assert(resetBtn.disabled === true, "#hijriDlgResetBtn must become disabled once offset and draft are both 0");
    assert(state.hijriDialogOpen === true && modalRoot.hidden === false, "Clicking #hijriDlgResetBtn must NOT close the Hijri modal");
    assert(inputFocusCalls === 0 && inputSelectCalls === 0, "Clicking #hijriDlgResetBtn must NOT call focus() or select() on #hijriCustomOffsetInput");

    // Step draft to -3 without applying, focus inputEl (simulating open mobile keyboard), then click 'إعادة ضبط': must blur inputEl and keep modal open
    for (let i = 0; i < 3; i++) decBtn.onclick();
    assert(inputEl.value === "-3" && previewBadgeEl.textContent === "-3 يوم", "Stepping draft to -3 before reset must update input and preview");
    globalThis.document.activeElement = inputEl;
    resetBtn.onclick();
    assert(inputBlurCalls === 1, `Clicking #hijriDlgResetBtn while #hijriCustomOffsetInput is focused must blur it (got ${inputBlurCalls})`);
    assert(inputFocusCalls === 0 && inputSelectCalls === 0, "Resetting while input is focused must NOT re-focus or select #hijriCustomOffsetInput");
    assert(globalThis.document.activeElement !== inputEl, "#hijriCustomOffsetInput must not remain focused after clicking #hijriDlgResetBtn");
    assert(inputEl.value === "0" && previewBadgeEl.textContent === "افتراضي", "Resetting uncommitted draft via #hijriDlgResetBtn must restore 0 and 'افتراضي' in place");
    assert(state.hijriDialogOpen === true && modalRoot.hidden === false, "Resetting uncommitted draft must keep the Hijri modal open");
  } finally {
    dismissToast();
    if (origDoc === undefined) delete globalThis.document;
    else globalThis.document = origDoc;
    if (origLS === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = origLS;
    state.hijriOffset = origHijriOffset;
    state.hijri = origHijri;
    state.viewHijri = origViewHijri;
    state.selectedDay = origSelectedDay;
    state.hijriDialogOpen = origModalOpen;
    Object.assign(coreHooks, origRenderHooks);
  }

  // 3. Cache version lockstep v155+
  const swSrc = readText("sw.js");
  const swMatch = swSrc.match(/CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  const cacheVer = swMatch ? Number(swMatch[1]) : 0;
  assert(cacheVer >= 155, `sw.js CACHE_NAME must be mafatih-m3-v155 or newer (got ${cacheVer})`);
  assert(!swSrc.includes("?v=154") && !swSrc.includes("?v=153") && !swSrc.includes("?v=152") && !swSrc.includes("?v=151") && !swSrc.includes("?v=149"), "sw.js must not contain stale ?v=154, ?v=153, ?v=152, ?v=151, or ?v=149");
  const expectedQuery = `?v=${cacheVer}`;
  for (const htmlFile of htmlFiles) {
    const htmlSrc = readText(htmlFile);
    assert(htmlSrc.includes(`theme-boot.js${expectedQuery}`), `${htmlFile} missing theme-boot.js${expectedQuery}`);
    assert(htmlSrc.includes(`base.css${expectedQuery}`), `${htmlFile} missing base.css${expectedQuery}`);
    assert(!htmlSrc.includes("?v=154") && !htmlSrc.includes("?v=153") && !htmlSrc.includes("?v=152") && !htmlSrc.includes("?v=151") && !htmlSrc.includes("?v=149"), `${htmlFile} must not contain stale ?v=154, ?v=153, ?v=152, ?v=151, or ?v=149`);
  }

  return {
    name: "v150-hijri-settings",
    ok: errors.length === 0,
    errors,
    summary: `Hijri modal ('التاريخ الهجري', 'إعادة ضبط' in-place), top-bar #hijriBarResetBtn removed, 'أعمال اليوم' rename, Nawafil/Layl OFF defaults, first-load hydration, and v${cacheVer} lockstep verified`
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = await validateV150HijriSettings();
  if (res.ok) {
    console.log(`[PASS] ${res.name}: ${res.summary}`);
  } else {
    console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
    process.exit(1);
  }
}
