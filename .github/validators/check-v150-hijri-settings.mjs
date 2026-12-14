import { isDirectExecution, readText } from "./lib/load-data.mjs";
import { state, coreHooks, HIJRI_OFFSET_KEY } from "../../assets/js/state.js";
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
    focus() {}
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
  const baseCss = readText("assets/css/base.css");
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
    !coreAppSrc.includes("ضبط سريع لرؤية الهلال") &&
    !settingsHtml.includes("ضبط سريع لرؤية الهلال") &&
    !settingsJs.includes("ضبط سريع لرؤية الهلال") &&
    !baseCss.includes(".hijri-dlg-sec-title"),
    "Quick-adjust subtext 'ضبط سريع لرؤية الهلال' and dead .hijri-dlg-sec-title CSS must be removed"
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
    makeEl("modalRoot", "DIV");
    makeEl("snack", "DIV");
    makeEl("snackMsg", "SPAN");
    makeEl("snackIcon", "SVG");
    makeEl("snackActionBtn", "BUTTON");
    makeEl("a11yStatus", "DIV");
    makeEl("hijriOffsetBtn", "BUTTON");
    makeEl("hijriDateLabel", "SPAN");
    makeEl("hijriOffsetBadge", "SPAN");
    makeEl("hijriBarResetBtn", "BUTTON");
    makeEl("hijriDlgAutoDate", "SPAN");
    const curOffsetEl = makeEl("hijriDlgCurrentOffset", "SPAN");
    const previewDateEl = makeEl("hijriDlgPreviewDate", "DIV");
    makeEl("hijriDlgPreviewGreg", "DIV");
    const previewBadgeEl = makeEl("hijriDlgPreviewBadge", "SPAN");
    const decBtn = makeEl("hijriCustomDecBtn", "BUTTON");
    const incBtn = makeEl("hijriCustomIncBtn", "BUTTON");
    const inputEl = makeEl("hijriCustomOffsetInput", "INPUT");
    const resetBtn = makeEl("hijriDlgResetBtn", "BUTTON");
    const applyBtn = makeEl("hijriDlgApplyBtn", "BUTTON");

    let presetBtns = [];
    const parsePresetsFromHtml = html => {
      const btns = [];
      const re = /<button[^>]*data-hijri-preset="([^"]+)"[^>]*>([\s\S]*?)<\/button>/g;
      let m;
      while ((m = re.exec(html)) !== null) {
        const btn = createMockElement("", "BUTTON");
        btn.dataset.hijriPreset = m[1];
        btn.innerHTML = m[2];
        const pressedMatch = m[0].match(/aria-pressed="([^"]+)"/);
        if (pressedMatch) btn.setAttribute("aria-pressed", pressedMatch[1]);
        btns.push(btn);
      }
      return btns;
    };

    Object.defineProperty(dlgBody, "innerHTML", {
      get() { return this._html || ""; },
      set(val) {
        this._html = String(val);
        presetBtns = parsePresetsFromHtml(this._html);
      }
    });

    globalThis.document = {
      activeElement: null,
      body: createMockElement("body", "BODY"),
      querySelector(sel) {
        return elMap.get(sel) || null;
      },
      querySelectorAll(sel) {
        if (sel === "#hijriAdjustDialog [data-hijri-preset]") return presetBtns;
        return [];
      }
    };

    state.hijriOffset = 0;
    openHijriAdjustModal(elMap.get("#hijriOffsetBtn"));

    assert(dlgTitle.textContent === "التاريخ الهجري", `Modal title must be 'التاريخ الهجري' (got '${dlgTitle.textContent}')`);
    assert(!dlgBody.innerHTML.includes("ضبط سريع لرؤية الهلال"), "Rendered modal must not include 'ضبط سريع لرؤية الهلال'");
    assert(!dlgBody.innerHTML.includes("hijri-dlg-note"), "Rendered modal must not include .hijri-dlg-note banner");
    assert(dlgBody.innerHTML.includes("تعديل التاريخ بالأيام"), "Rendered modal must include 'تعديل التاريخ بالأيام'");

    // Presets must strictly be -1, 0, +1 (no -2 or +2)
    const presetValues = presetBtns.map(b => Number.parseInt(b.dataset.hijriPreset, 10));
    assert(
      presetValues.length === 3 &&
      presetValues[0] === -1 &&
      presetValues[1] === 0 &&
      presetValues[2] === 1,
      `Quick offset presets must be strictly [-1, 0, 1] (got ${JSON.stringify(presetValues)})`
    );

    // Center preset button must say "افتراضي" with no "0" and no "تلقائي"
    const centerBtn = presetBtns.find(b => b.dataset.hijriPreset === "0");
    assert(
      centerBtn &&
      centerBtn.innerHTML.includes("افتراضي") &&
      !centerBtn.innerHTML.includes("تلقائي") &&
      !centerBtn.innerHTML.includes("hijri-preset-tag") &&
      !/>0</.test(centerBtn.innerHTML),
      "Center preset button must show 'افتراضي' with no '0' or 'تلقائي'"
    );
    assert(centerBtn?.getAttribute("aria-pressed") === "true", "Center preset button must be pressed when offset is 0");
    assert(previewBadgeEl.textContent === "افتراضي" && curOffsetEl.textContent === "افتراضي", "Status badges must show 'افتراضي' at offset 0");

    // Step freely beyond ±2 via decBtn / incBtn
    for (let i = 0; i < 5; i++) decBtn.onclick();
    assert(inputEl.value === "-5", `Stepping down 5 times from 0 must reach -5 (got '${inputEl.value}')`);
    assert(!decBtn.disabled, "Decrement button must remain enabled at -5");
    assert(
      presetBtns.every(b => b.getAttribute("aria-pressed") === "false"),
      "All quick preset buttons must be deselected when custom offset is -5"
    );

    // Typing arbitrary positive offset (+14)
    inputEl.value = "14";
    inputEl.oninput();
    assert(previewBadgeEl.textContent === "+14 يوم", `Preview badge must reflect +14 يوم (got '${previewBadgeEl.textContent}')`);
    assert(
      presetBtns.every(b => b.getAttribute("aria-pressed") === "false"),
      "All quick preset buttons must be deselected when custom offset is +14"
    );

    // Apply custom offset +14 and verify persistence
    applyBtn.onclick();
    assert(state.hijriOffset === 14, `Applying +14 must set state.hijriOffset=14 (got ${state.hijriOffset})`);
    assert(mockLS.getItem(HIJRI_OFFSET_KEY) === "14", `localStorage ${HIJRI_OFFSET_KEY} must persist '14'`);
    assert(previewDateEl.textContent.length > 0, "Preview date must be populated");

    // Re-selecting a preset (+1) highlights +1 and persists 1
    const plusOneBtn = presetBtns.find(b => b.dataset.hijriPreset === "1");
    plusOneBtn.onclick();
    assert(state.hijriOffset === 1, `Clicking +1 preset must set state.hijriOffset=1 (got ${state.hijriOffset})`);
    assert(plusOneBtn.getAttribute("aria-pressed") === "true", "+1 preset must be pressed after clicking it");

    // Resetting to 0 via setHijriOffset
    setHijriOffset(0);
    assert(state.hijriOffset === 0 && mockLS.getItem(HIJRI_OFFSET_KEY) === "0", "Resetting Hijri offset must restore 0");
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

  // 3. Cache version lockstep v150+
  const swSrc = readText("sw.js");
  const swMatch = swSrc.match(/CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  const cacheVer = swMatch ? Number(swMatch[1]) : 0;
  assert(cacheVer >= 150, `sw.js CACHE_NAME must be mafatih-m3-v150 or newer (got ${cacheVer})`);
  assert(!swSrc.includes("?v=149"), "sw.js must not contain stale ?v=149");
  const expectedQuery = `?v=${cacheVer}`;
  for (const htmlFile of htmlFiles) {
    const htmlSrc = readText(htmlFile);
    assert(htmlSrc.includes(`theme-boot.js${expectedQuery}`), `${htmlFile} missing theme-boot.js${expectedQuery}`);
    assert(htmlSrc.includes(`base.css${expectedQuery}`), `${htmlFile} missing base.css${expectedQuery}`);
    assert(!htmlSrc.includes("?v=149"), `${htmlFile} must not contain stale ?v=149`);
  }

  return {
    name: "v150-hijri-settings",
    ok: errors.length === 0,
    errors,
    summary: `Hijri modal heading 'التاريخ الهجري', removed quick-adjust subtext & note banner, [-1, افتراضي, +1] presets (no '0'), free integer day offsets ('تعديل التاريخ بالأيام'), and v${cacheVer} lockstep verified`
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
