import { runCli, readText, createAssert } from "./lib/load-data.mjs";
import { createMockDocument } from "./lib/mock-dom.mjs";
import { withMockEnv } from "./lib/mock-env.mjs";
import { createMockStorage } from "./lib/mock-storage.mjs";
import {
  state,
  QADA_LEDGER_KEY,
  OBLIGATORY_PRAYER_IDS
} from "../../assets/js/state.js";
import {
  addHijriDays,
  computeAutoHijriDate,
  dismissToast,
  getHijriDateKey
} from "../../assets/js/core-app.js";
import {
  QADA_IMPORT_MAX_BYTES,
  loadQadaLedger,
  renderTrackerQada,
  openQadaModal,
  resetQadaLedger,
  applyQadaDurationCalculation,
  setQadaDailyPace,
  switchQadaTab,
  importQadaLedgerJson,
  validateQadaCategoryMapStrict,
  validateQadaLedgerImport
} from "../../assets/js/tracker-tasbih.js";

function createMockQadaDom() {
  return createMockDocument({
    elements: [
      ["trackerQadaCard", "section"],
      ["qadaSummaryPill", "span"],
      ["qadaOverviewRow", "div"],
      ["qadaTotalRemainingVal", "span"],
      ["qadaOverallPercentVal", "span"],
      ["qadaAccrualBanner", "div", { hidden: true }],
      ["qadaAccrualSummary", "p"],
      ["qadaAutoAccrualToggle", "input"],
      ["qadaTabs", "div"],
      ["qadaTabManual", "button"],
      ["qadaTabCustom", "button"],
      ["qadaPanelManual", "div"],
      ["qadaPanelCustom", "div", { hidden: true }],
      ["qadaActionsRow", "div"],
      ["qadaLogDayBtn", "button"],
      ["qadaUndoBtn", "button"],
      ["qadaLedgerCategoryList", "div"],
      ["qadaCustomTypeGroup", "div"],
      ["qadaCustomTypePrayer", "button"],
      ["qadaCustomTypeFasting", "button"],
      ["qadaCalcYears", "input", { value: "0" }],
      ["qadaCalcMonths", "input", { value: "0" }],
      ["qadaCalcDays", "input", { value: "0" }],
      ["qadaPaceWrap", "div"],
      ["qadaPaceInput", "input", { value: "1" }],
      ["qadaCalcError", "div", { hidden: true }],
      ["qadaCalcSubmitBtn", "button"],
      ["qadaCalcSubmitLabel", "span"],
      ["qadaProjectionBox", "div"],
      ["qadaProjectedDateVal", "span"],
      ["qadaProjectedDaysSub", "span"],
      ["qadaBackupRow", "div"],
      ["qadaImportBtn", "button"],
      ["qadaImportInput", "input"],
      ["qadaImportConfirmBox", "div", { hidden: true }],
      ["qadaImportError", "div", { hidden: true }],
      ["trackerQadaResetAskBtn", "button"],
      ["snack", "div", { hidden: true }],
      ["snackIcon", "svg"],
      ["snackMsg", "span"],
      ["snackActionBtn", "button", { hidden: true }],
      ["a11yStatus", "div"]
    ]
  });
}

function makeValidBackup(overrides = {}) {
  return {
    version: 1,
    exportedAt: "2026-12-14T00:00:00.000Z",
    counts: { subh: 2, dhuhr: 2, asr: 2, maghrib: 2, isha: 2, ayat: 0, fasting: 1 },
    baselines: { subh: 2, dhuhr: 2, asr: 2, maghrib: 2, isha: 2, ayat: 0, fasting: 1 },
    dailyPace: 1,
    recentLog: [],
    autoAccrualEnabled: false,
    lastReconciledDate: "",
    reconciledDates: [],
    ...overrides
  };
}

export async function validateTrackerQadaZeroState() {
  const { errors, assert } = createAssert();

  // 1. Static checks: tracker.html card order, naming, and zero-state markup
  const trackerHtml = readText("tracker.html");
  assert(trackerHtml.includes("<title>مفاتيح الجنان — عملي</title>"), "tracker.html must remain named 'عملي'");
  const idxHistory = trackerHtml.indexOf('id="trackerHistoryCard"');
  const idxChecklist = trackerHtml.indexOf('id="trackerChecklistCard"');
  const idxQada = trackerHtml.indexOf('id="trackerQadaCard"');
  assert(!trackerHtml.includes('id="trackerTasbihCard"'), "tracker.html must not render inline #trackerTasbihCard");
  assert(
    idxHistory > 0 && idxHistory < idxChecklist && idxChecklist < idxQada,
    "tracker.html must keep #trackerHistoryCard first above #trackerChecklistCard and #trackerQadaCard"
  );

  for (const id of [
    "qadaOverviewRow",
    "qadaTabs",
    "qadaTabManual",
    "qadaTabCustom",
    "qadaPanelManual",
    "qadaPanelCustom",
    "qadaActionsRow",
    "qadaCustomTypeGroup",
    "qadaCustomTypePrayer",
    "qadaCustomTypeFasting",
    "qadaEstGrid",
    "qadaCalcYears",
    "qadaCalcMonths",
    "qadaCalcDays",
    "qadaPaceWrap",
    "qadaPaceInput",
    "qadaCalcSubmitBtn",
    "qadaProjectionBox",
    "qadaProjectedDateVal",
    "qadaProjectedDaysSub",
    "qadaBackupRow"
  ]) {
    assert(trackerHtml.includes(`id="${id}"`), `tracker.html must include #${id}`);
  }

  // 1a. v202 Qada 2-tab layout order & removed legacy controls/strings
  const idxQadaEnd = trackerHtml.indexOf("</section>", idxQada);
  const qadaSectionHtml = idxQada >= 0 && idxQadaEnd > idxQada ? trackerHtml.slice(idxQada, idxQadaEnd) : "";
  assert(!qadaSectionHtml.includes("حاسبة"), "#trackerQadaCard must remove 'حاسبة' wording/buttons");
  assert(!qadaSectionHtml.includes("إدخال يدوي"), "#trackerQadaCard must remove 'إدخال يدوي' button");
  assert(!qadaSectionHtml.includes("إضافة إلى الرصيد الحالي"), "#trackerQadaCard must remove 'إضافة إلى الرصيد الحالي' mode button");
  assert(!qadaSectionHtml.includes("استبدال الرصيد الحالي"), "#trackerQadaCard must remove 'استبدال الرصيد الحالي' mode button");
  assert(!qadaSectionHtml.includes("أدخل المدة الفائتة لمعاينة التعديل على سجل القضاء."), "#trackerQadaCard must remove legacy preview note");
  assert(!qadaSectionHtml.includes('id="qadaCalculatorDetails"'), "#trackerQadaCard must remove #qadaCalculatorDetails");
  assert(!qadaSectionHtml.includes('id="qadaCalcFastingDays"'), "#trackerQadaCard must remove standalone #qadaCalcFastingDays");
  assert(!qadaSectionHtml.includes('id="qadaCalcAyatCount"'), "#trackerQadaCard must remove standalone #qadaCalcAyatCount");
  assert(qadaSectionHtml.includes("إضافة مخصصة"), "#trackerQadaCard Tab 2 must be labeled 'إضافة مخصصة'");
  assert(qadaSectionHtml.includes("إضافة إلى السجل"), "#trackerQadaCard Tab 2 submit button must be labeled 'إضافة إلى السجل'");
  assert(qadaSectionHtml.includes("وتيرة السداد"), "#trackerQadaCard Tab 2 must include 'وتيرة السداد' input");
  assert(
    qadaSectionHtml.includes('role="tablist"') &&
    qadaSectionHtml.includes('role="tab"') &&
    qadaSectionHtml.includes('role="tabpanel"'),
    "#trackerQadaCard must expose accessible ARIA tablist/tab/tabpanel roles"
  );

  const idxOverview = qadaSectionHtml.indexOf('id="qadaOverviewRow"');
  const idxTabs = qadaSectionHtml.indexOf('id="qadaTabs"');
  const idxPanelManual = qadaSectionHtml.indexOf('id="qadaPanelManual"');
  const idxActions = qadaSectionHtml.indexOf('id="qadaActionsRow"');
  const idxPanelCustom = qadaSectionHtml.indexOf('id="qadaPanelCustom"');
  const idxProjection = qadaSectionHtml.indexOf('id="qadaProjectionBox"');
  assert(
    idxOverview >= 0 &&
    idxTabs > idxOverview &&
    idxPanelManual > idxTabs &&
    idxActions > idxPanelManual &&
    idxPanelCustom > idxActions &&
    idxProjection > idxPanelCustom,
    "#trackerQadaCard order must be: Stats (#qadaOverviewRow) -> 2-Tab Switcher (#qadaTabs) -> Tab 1 (#qadaPanelManual with #qadaActionsRow) -> Tab 2 (#qadaPanelCustom) -> Bottom Projection Box (#qadaProjectionBox)"
  );

  // 1b. v198/v199 tracker regression guards: no export buttons in reset/Qada, backup reminders, moved auto-accrual toggle, .amli-only Qada import (no JSON)
  assert(!trackerHtml.includes('id="trackerResetExportBtn"'), "tracker.html must remove #trackerResetExportBtn from reset confirmation");
  assert(!trackerHtml.includes('id="trackerResetBackupBtn"'), "tracker.html must remove #trackerResetBackupBtn from reset confirmation");
  assert(!trackerHtml.includes('id="qadaExportBtn"'), "tracker.html must remove #qadaExportBtn from Qada toolbar");
  const trackerBody = trackerHtml.slice(trackerHtml.indexOf("<body"));
  assert(!trackerBody.includes("JSON") && !trackerBody.includes("application/json") && !trackerBody.includes(".json"), "tracker.html must not contain JSON or .json in Qada import UI");
  assert(trackerHtml.includes('id="qadaImportInput" accept=".amli"'), "tracker.html #qadaImportInput must strictly accept .amli");
  const resetBoxStart = trackerHtml.indexOf('id="trackerResetConfirmBox"');
  const resetBoxEnd = trackerHtml.indexOf("</section>", resetBoxStart);
  const resetBoxHtml = resetBoxStart >= 0 && resetBoxEnd > resetBoxStart ? trackerHtml.slice(resetBoxStart, resetBoxEnd) : "";
  assert(resetBoxHtml.includes("تأكد من نسخ اعمالك احتياطيا"), "#trackerResetConfirmBox must show reminder 'تأكد من نسخ اعمالك احتياطيا'");
  const qadaResetBoxStart = trackerHtml.indexOf('id="trackerQadaResetConfirmBox"');
  const qadaResetBoxEnd = trackerHtml.indexOf("</div>\n          <div class=\"history-reset-confirm qada-overwrite-confirm\"", qadaResetBoxStart);
  const qadaResetBoxHtml = qadaResetBoxStart >= 0 && qadaResetBoxEnd > qadaResetBoxStart ? trackerHtml.slice(qadaResetBoxStart, qadaResetBoxEnd) : "";
  assert(qadaResetBoxHtml.includes("تأكد من نسخ اعمالك احتياطيا"), "#trackerQadaResetConfirmBox must show reminder 'تأكد من نسخ اعمالك احتياطيا'");

  const idxObligatoryGrid = trackerHtml.indexOf('id="trackerObligatoryGrid"');
  const idxExcusedRow = trackerHtml.indexOf('id="trackerExcusedPauseRow"');
  const idxExcusedToggle = trackerHtml.indexOf('id="trackerExcusedPauseToggle"');
  const idxAutoAccrual = trackerHtml.indexOf('id="qadaAutoAccrualToggle"');
  const idxChecklistEnd = trackerHtml.indexOf("</section>", idxChecklist);
  assert(
    idxObligatoryGrid > idxChecklist &&
    idxExcusedRow > idxObligatoryGrid &&
    idxExcusedToggle > idxExcusedRow &&
    idxAutoAccrual > idxExcusedToggle &&
    idxAutoAccrual < idxChecklistEnd &&
    idxChecklistEnd < idxQada,
    "tracker.html must place both #trackerExcusedPauseToggle (#trackerExcusedPauseRow) and #qadaAutoAccrualToggle at the end of #trackerChecklistCard after #trackerObligatoryGrid"
  );

  // 2. CSS checks: 2-tab switcher, single-row 3-col duration grid, 44px touch targets, and bottom projection box
  const trackerCss = readText("assets/css/tracker.css");
  assert(trackerCss.includes(".qada-tabs{"), "assets/css/tracker.css must define .qada-tabs");
  assert(/\.qada-tab\{[^}]*min-height:44px/.test(trackerCss), ".qada-tab must enforce 44px minimum touch target");
  assert(/\.qada-type-btn\{[^}]*min-height:44px/.test(trackerCss), ".qada-type-btn must enforce 44px minimum touch target");
  assert(/\.qada-est-grid\{[^}]*grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/.test(trackerCss), ".qada-est-grid must render years/months/days in a single 3-column horizontal row");
  assert(trackerCss.includes(".qada-projection-box{"), "assets/css/tracker.css must define .qada-projection-box");
  assert(trackerCss.includes(".is-qada-zero-state"), "assets/css/tracker.css must define .is-qada-zero-state");

  // 3. Import validation error localization checks (zero English schema field names / Latin chars)
  const invalidCases = [
    ["malformed JSON syntax", "{not-json"],
    ["non-object root", "[]"],
    ["unknown top-level key", makeValidBackup({ schemaVersion: 2 })],
    ["unsupported version", makeValidBackup({ version: 99 })],
    ["invalid exportedAt", makeValidBackup({ exportedAt: 12345 })],
    ["non-object counts", makeValidBackup({ counts: null })],
    ["unknown category key", makeValidBackup({ counts: { ...makeValidBackup().counts, extraPrayer: 1 } })],
    ["missing subh category", (() => { const b = makeValidBackup(); delete b.counts.subh; return b; })()],
    ["missing fasting category", (() => { const b = makeValidBackup(); delete b.baselines.fasting; return b; })()],
    ["negative category value", makeValidBackup({ counts: { ...makeValidBackup().counts, dhuhr: -3 } })],
    ["invalid dailyPace", makeValidBackup({ dailyPace: 9 })],
    ["non-array recentLog", makeValidBackup({ recentLog: "bad" })],
    ["invalid recentLog entry", makeValidBackup({ recentLog: ["bad-entry"] })],
    ["invalid autoAccrualEnabled", makeValidBackup({ autoAccrualEnabled: "true" })],
    ["invalid lastReconciledDate", makeValidBackup({ lastReconciledDate: "2026-12-14" })],
    ["non-array reconciledDates", makeValidBackup({ reconciledDates: "1448-07-01" })],
    ["invalid reconciledDates item", makeValidBackup({ reconciledDates: ["2026-12-14"] })]
  ];

  for (const [label, payload] of invalidCases) {
    const res = validateQadaLedgerImport(payload);
    assert(res.ok === false, `Expected validation failure for ${label}`);
    assert(typeof res.error === "string" && res.error.length > 0, `Expected non-empty error string for ${label}`);
    assert(
      !/[A-Za-z_]/.test(res.error),
      `Qada import error for "${label}" must contain zero English/schema identifiers, got: ${res.error}`
    );
  }

  // 3b. Import size-limit regression tests
  const validJsonStr = JSON.stringify(makeValidBackup());
  const validRes = validateQadaLedgerImport(validJsonStr);
  assert(validRes.ok === true, `Normal Qada export string must pass validation, got: ${validRes.error || ""}`);

  const oversizedStr = validJsonStr + " ".repeat(QADA_IMPORT_MAX_BYTES + 16);
  const oversizedRes = validateQadaLedgerImport(oversizedStr);
  assert(oversizedRes.ok === false, "Oversized Qada import string must be rejected before JSON.parse");
  assert(typeof oversizedRes.error === "string" && oversizedRes.error.length > 0, "Oversized Qada import must return a non-empty Arabic error");
  assert(!/[A-Za-z_]/.test(oversizedRes.error), `Oversized Qada import error must contain zero Latin chars, got: ${oversizedRes.error}`);

  const trackerTasbihSrc = readText("assets/js/tracker-tasbih.js");
  const idxFileSizeGuard = trackerTasbihSrc.indexOf("file.size > QADA_IMPORT_MAX_BYTES");
  const idxFileTextRead = trackerTasbihSrc.indexOf("await file.text()");
  assert(
    idxFileSizeGuard > 0 && idxFileTextRead > idxFileSizeGuard,
    "#qadaImportInput change handler must check file.size > QADA_IMPORT_MAX_BYTES before calling file.text()"
  );

  // Verify Arabic category labels appear for missing categories
  const missingSubh = (() => { const m = { ...makeValidBackup().counts }; delete m.subh; return m; })();
  const subhErr = validateQadaCategoryMapStrict(missingSubh, "الأعداد المتبقية");
  assert(!subhErr.ok && subhErr.error.includes("صلاة الصبح"), `Missing subh error must include Arabic label 'صلاة الصبح', got: ${subhErr.error}`);
  const missingFast = (() => { const m = { ...makeValidBackup().counts }; delete m.fasting; return m; })();
  const fastErr = validateQadaCategoryMapStrict(missingFast, "الأرصدة الأساسية");
  assert(!fastErr.ok && fastErr.error.includes("صيام شهر رمضان"), `Missing fasting error must include Arabic label 'صيام شهر رمضان', got: ${fastErr.error}`);

  // 4. Runtime zero-state transitions & openQadaModal focus management
  await withMockEnv(
    {
      globalKeys: ["document", "localStorage"],
      state: ["hijri", "worshipHistory", "qadaLedger"],
      cleanup() {
        try { dismissToast(); } catch {}
      }
    },
    async () => {
    const ls = createMockStorage();
    globalThis.localStorage = ls;
    const { byId, doc } = createMockQadaDom();
    globalThis.document = doc;

    const fixedNow = new Date("2026-12-14T08:00:00Z");
    const todayHijri = computeAutoHijriDate(fixedNow);
    const yesterdayKey = getHijriDateKey(addHijriDays(todayHijri, -1));
    state.hijri = { ...todayHijri };
    state.worshipHistory = {};

    // 4a. Fresh empty ledger -> 2-tab layout visible with zero-state disabled/hidden guards
    switchQadaTab("manual", { now: fixedNow });
    loadQadaLedger();
    renderTrackerQada(fixedNow);
    assert(byId.get("trackerQadaCard").classList.contains("is-qada-zero-state"), "Empty ledger must add .is-qada-zero-state");
    assert(byId.get("qadaOverviewRow").hidden === false, "Stats row must remain visible in empty state");
    assert(byId.get("qadaPanelManual").hidden === false, "Tab 1 (#qadaPanelManual) must be visible by default");
    assert(byId.get("qadaPanelCustom").hidden === true, "Tab 2 (#qadaPanelCustom) must be hidden by default");
    assert(byId.get("qadaLogDayBtn").disabled === true, "Empty ledger must disable #qadaLogDayBtn");
    assert(byId.get("qadaUndoBtn").disabled === true, "Fresh empty ledger must disable #qadaUndoBtn");
    assert(byId.get("trackerQadaResetAskBtn").hidden === true, "Empty ledger must hide #trackerQadaResetAskBtn");
    assert(byId.get("qadaLedgerCategoryList").innerHTML.includes('data-qada-cat="subh"'), "Tab 1 must render category rows even when empty");
    assert(byId.get("qadaProjectionBox").hidden === false, "Bottom projection box must be visible in Tab 1");
    assert(byId.get("qadaProjectedDaysSub").textContent.includes("وتيرة"), "Bottom projection box must show pace label when empty");

    // 4b. openQadaModal in empty state focuses #qadaTabManual
    openQadaModal();
    assert(byId.get("qadaTabManual").focusCalls >= 1, "openQadaModal in empty state must focus #qadaTabManual");

    // 4c. Switching to Tab 2 reveals #qadaPanelCustom while keeping #qadaProjectionBox visible & live-previewing
    byId.get("qadaTabCustom").click();
    assert(byId.get("qadaPanelManual").hidden === true, "Switching to Tab 2 must hide #qadaPanelManual");
    assert(byId.get("qadaPanelCustom").hidden === false, "Switching to Tab 2 must show #qadaPanelCustom");
    assert(byId.get("qadaTabCustom").getAttribute("aria-selected") === "true", "Tab 2 must set aria-selected=true");
    assert(byId.get("qadaProjectionBox").hidden === false, "Bottom projection box must remain visible in Tab 2");

    // Live preview in Tab 2 when entering duration + pace
    byId.get("qadaCalcDays").value = "10";
    setQadaDailyPace(2);
    byId.get("qadaPaceInput").value = "2";
    renderTrackerQada(fixedNow);
    assert(byId.get("qadaProjectedDateVal").textContent !== "—", "Tab 2 duration input must live-calculate projected completion date");
    assert(byId.get("qadaProjectedDaysSub").textContent.includes("وتيرة 2/يوم"), "Tab 2 projection must reflect updated payoff pace");

    // Submitting Tab 2 adds to ledger and updates stats
    byId.get("qadaCalcSubmitBtn").click();
    assert(state.qadaLedger.counts.subh === 10 && state.qadaLedger.counts.isha === 10, "Tab 2 Prayer submit must add 10 to all 5 obligatory prayers");
    assert(!byId.get("trackerQadaCard").classList.contains("is-qada-zero-state"), "Non-empty ledger after Tab 2 submit must exit zero-state");
    assert(byId.get("qadaCalcDays").value === "0", "Tab 2 submit must reset duration inputs to 0");

    // Switch back to Tab 1 and verify projection box reflects committed ledger
    byId.get("qadaTabManual").click();
    assert(byId.get("qadaPanelManual").hidden === false, "Switching back to Tab 1 must show #qadaPanelManual");
    assert(byId.get("qadaLogDayBtn").disabled === false, "Populated ledger must enable #qadaLogDayBtn");
    assert(byId.get("qadaUndoBtn").disabled === false, "Populated ledger after add must enable #qadaUndoBtn");
    assert(byId.get("qadaProjectedDaysSub").textContent.includes("وتيرة 2/يوم"), "Tab 1 projection box must reflect persisted pace");

    // 4d. Resetting populated ledger returns to zero-state with #qadaUndoBtn enabled, and undo restores full ledger
    resetQadaLedger(fixedNow);
    renderTrackerQada(fixedNow);
    assert(byId.get("trackerQadaCard").classList.contains("is-qada-zero-state"), "Resetting populated ledger must return to zero-state");
    assert(byId.get("qadaUndoBtn").disabled === false, "Zero-state after reset must keep #qadaUndoBtn enabled");
    byId.get("qadaUndoBtn").click();
    assert(!byId.get("trackerQadaCard").classList.contains("is-qada-zero-state"), "Undoing reset must restore full ledger");

    // 4e. Importing non-empty JSON exits zero-state automatically
    ls.removeItem(QADA_LEDGER_KEY);
    loadQadaLedger();
    renderTrackerQada(fixedNow);
    assert(byId.get("trackerQadaCard").classList.contains("is-qada-zero-state"), "Cleared storage must enter zero-state");
    const impRes = importQadaLedgerJson(JSON.stringify(makeValidBackup()), fixedNow);
    assert(impRes.ok === true, "Importing valid backup should succeed");
    renderTrackerQada(fixedNow);
    assert(!byId.get("trackerQadaCard").classList.contains("is-qada-zero-state"), "Non-empty imported ledger must exit zero-state");

    // 4f. Pending auto-accruals exit zero-state automatically
    ls.setItem(QADA_LEDGER_KEY, JSON.stringify({
      counts: { subh: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 },
      baselines: { subh: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 },
      dailyPace: 1,
      recentLog: [],
      autoAccrualEnabled: true,
      lastReconciledDate: "",
      reconciledDates: []
    }));
    state.worshipHistory = {
      [yesterdayKey]: {
        stations: Object.fromEntries(OBLIGATORY_PRAYER_IDS.slice(0, 4).map(id => [id, { done: true, steps: [] }])),
        dhikrTotal: 0,
        tasbihSessions: 0
      }
    };
    loadQadaLedger();
    renderTrackerQada(fixedNow);
    assert(!byId.get("trackerQadaCard").classList.contains("is-qada-zero-state"), "Pending auto-accruals must exit zero-state");
    assert(byId.get("qadaAccrualBanner").hidden === false, "Pending auto-accruals must show #qadaAccrualBanner");
    switchQadaTab("manual", { now: fixedNow });
    }
  );

  return {
    ok: errors.length === 0,
    name: "tracker-qada-zero-state",
    summary: "Card order preserved (#trackerHistoryCard first), compact Qada zero-state & focus transitions, and plain Arabic Qada import errors (0 English identifiers) verified",
    errors
  };
}

await runCli(import.meta.url, validateTrackerQadaZeroState);
