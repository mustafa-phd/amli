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
  importQadaLedgerJson,
  validateQadaCategoryMapStrict,
  validateQadaLedgerImport
} from "../../assets/js/tracker-tasbih.js";

function createMockQadaDom() {
  return createMockDocument({
    elements: [
      ["trackerQadaCard", "section"],
      ["qadaSummaryPill", "span"],
      ["qadaZeroState", "div", { hidden: true }],
      ["qadaZeroCalcBtn", "button"],
      ["qadaZeroManualBtn", "button"],
      ["qadaZeroImportBtn", "button"],
      ["qadaZeroUndoBtn", "button", { hidden: true }],
      ["qadaOverviewRow", "div"],
      ["qadaTotalRemainingVal", "span"],
      ["qadaOverallPercentVal", "span"],
      ["qadaProjectedDateVal", "span"],
      ["qadaProjectedDaysSub", "span"],
      ["qadaAccrualBanner", "div", { hidden: true }],
      ["qadaAccrualSummary", "p"],
      ["qadaAutoAccrualToggle", "input"],
      ["qadaActionsRow", "div"],
      ["qadaLogDayBtn", "button"],
      ["qadaUndoBtn", "button"],
      ["qadaLedgerCategoryList", "div"],
      ["qadaPaceWrap", "div"],
      ["qadaPaceGroup", "div"],
      ["qadaCalculatorDetails", "details"],
      ["qadaCalcYears", "input", { value: "0" }],
      ["qadaCalcMonths", "input", { value: "0" }],
      ["qadaCalcDays", "input", { value: "0" }],
      ["qadaCalcFastingDays", "input", { value: "0" }],
      ["qadaCalcPreview", "p"],
      ["qadaCalcModeGroup", "div"],
      ["qadaCalcSubmitLabel", "span"],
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

  for (const id of ["qadaZeroState", "qadaZeroCalcBtn", "qadaZeroManualBtn", "qadaZeroImportBtn", "qadaZeroUndoBtn", "qadaActionsRow", "qadaPaceWrap", "qadaBackupRow"]) {
    assert(trackerHtml.includes(`id="${id}"`), `tracker.html must include #${id}`);
  }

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

  // 2. CSS checks: compact zero-state classes and 44px minimum touch target
  const trackerCss = readText("assets/css/tracker.css");
  assert(trackerCss.includes(".qada-zero-state"), "assets/css/tracker.css must define .qada-zero-state");
  assert(trackerCss.includes(".is-qada-zero-state"), "assets/css/tracker.css must define .is-qada-zero-state");
  assert(/\.qada-zero-btn\{[^}]*min-height:44px/.test(trackerCss), ".qada-zero-btn must enforce 44px minimum touch target");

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

    // 4a. Fresh empty ledger -> compact zero-state
    loadQadaLedger();
    renderTrackerQada(fixedNow);
    assert(byId.get("trackerQadaCard").classList.contains("is-qada-zero-state"), "Empty ledger must add .is-qada-zero-state");
    assert(byId.get("qadaZeroState").hidden === false, "Empty ledger must show #qadaZeroState");
    assert(byId.get("qadaZeroUndoBtn").hidden === true, "Fresh empty ledger must hide #qadaZeroUndoBtn");
    assert(byId.get("qadaOverviewRow").hidden === true, "Zero-state must hide #qadaOverviewRow");
    assert(byId.get("qadaActionsRow").hidden === true, "Zero-state must hide #qadaActionsRow");
    assert(byId.get("qadaLedgerCategoryList").hidden === true, "Zero-state must hide #qadaLedgerCategoryList");
    assert(byId.get("qadaPaceWrap").hidden === true, "Zero-state must hide #qadaPaceWrap");
    assert(byId.get("qadaBackupRow").hidden === true, "Zero-state must hide #qadaBackupRow");
    assert(byId.get("trackerQadaResetAskBtn").hidden === true, "Zero-state must hide #trackerQadaResetAskBtn");
    assert(byId.get("qadaCalculatorDetails").hidden === true, "Zero-state must hide closed #qadaCalculatorDetails");

    // 4b. openQadaModal in zero-state focuses primary setup button (#qadaZeroCalcBtn)
    openQadaModal();
    assert(byId.get("qadaZeroCalcBtn").focusCalls >= 1, "openQadaModal in zero-state must focus #qadaZeroCalcBtn");

    // 4c. Clicking #qadaZeroCalcBtn opens calculator and focuses #qadaCalcYears
    byId.get("qadaZeroCalcBtn").click();
    assert(byId.get("qadaCalculatorDetails").hidden === false && byId.get("qadaCalculatorDetails").open === true, "Clicking #qadaZeroCalcBtn must reveal and open #qadaCalculatorDetails");
    assert(byId.get("qadaCalcYears").focusCalls >= 1, "Clicking #qadaZeroCalcBtn must focus #qadaCalcYears");

    // 4d. Clicking #qadaZeroManualBtn expands full Qada controls
    byId.get("qadaZeroManualBtn").click();
    assert(!byId.get("trackerQadaCard").classList.contains("is-qada-zero-state"), "Clicking #qadaZeroManualBtn must exit zero-state");
    assert(byId.get("qadaZeroState").hidden === true, "Manual expansion must hide #qadaZeroState");
    assert(byId.get("qadaOverviewRow").hidden === false, "Manual expansion must show #qadaOverviewRow");
    assert(byId.get("qadaLedgerCategoryList").hidden === false, "Manual expansion must show #qadaLedgerCategoryList");
    assert(byId.get("qadaLedgerCategoryList").innerHTML.includes('data-qada-cat="subh"'), "Manual expansion must render category rows");

    // 4e. Saving via duration calculator exits zero-state automatically
    resetQadaLedger(fixedNow);
    renderTrackerQada(fixedNow);
    assert(byId.get("trackerQadaCard").classList.contains("is-qada-zero-state"), "Reset empty ledger must stay in zero-state");
    const calcRes = applyQadaDurationCalculation({ days: 2, fastingDays: 0, mode: "add" }, fixedNow);
    assert(calcRes.ok === true, "Duration calculation should succeed");
    renderTrackerQada(fixedNow);
    assert(!byId.get("trackerQadaCard").classList.contains("is-qada-zero-state"), "Non-empty ledger after duration calculator must exit zero-state");

    // 4f. Resetting populated ledger returns to zero-state with undo button visible, and undo restores full ledger
    resetQadaLedger(fixedNow);
    renderTrackerQada(fixedNow);
    assert(byId.get("trackerQadaCard").classList.contains("is-qada-zero-state"), "Resetting populated ledger must return to zero-state");
    assert(byId.get("qadaZeroUndoBtn").hidden === false, "Zero-state after reset must show #qadaZeroUndoBtn");
    byId.get("qadaZeroUndoBtn").click();
    assert(!byId.get("trackerQadaCard").classList.contains("is-qada-zero-state"), "Undoing reset from zero-state must restore full ledger");

    // 4g. Importing non-empty JSON exits zero-state automatically
    ls.removeItem(QADA_LEDGER_KEY);
    loadQadaLedger();
    renderTrackerQada(fixedNow);
    assert(byId.get("trackerQadaCard").classList.contains("is-qada-zero-state"), "Cleared storage must enter zero-state");
    const impRes = importQadaLedgerJson(JSON.stringify(makeValidBackup()), fixedNow);
    assert(impRes.ok === true, "Importing valid backup should succeed");
    renderTrackerQada(fixedNow);
    assert(!byId.get("trackerQadaCard").classList.contains("is-qada-zero-state"), "Non-empty imported ledger must exit zero-state");

    // 4h. Pending auto-accruals exit zero-state automatically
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
