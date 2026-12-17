import { runCli, readText, createAssert } from "./lib/load-data.mjs";
import { createMockDocument } from "./lib/mock-dom.mjs";
import { withMockEnv } from "./lib/mock-env.mjs";
import { createMockStorage } from "./lib/mock-storage.mjs";
import TzDate from "../../assets/js/tz-date.js";
import {
  coreHooks,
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
  QADA_HIJRI_YEAR_DAYS,
  QADA_RAMADAN_DAYS,
  computeQadaCustomAddInput,
  computeQadaProjection,
  loadQadaLedger,
  renderTrackerQada,
  openQadaModal,
  resetQadaLedger,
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
      ["qadaHijriWrap", "div", { hidden: true }],
      ["qadaHijriGrid", "div"],
      ["qadaCalcHijriYears", "input", { value: "0" }],
      ["qadaCalcRamadan", "input", { value: "0" }],
      ["qadaHijriHint", "p"],
      ["qadaCalcDays", "input", { value: "0" }],
      ["qadaCalcMonths", "input", { value: "0" }],
      ["qadaCalcYears", "input", { value: "0" }],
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
    "qadaHijriWrap",
    "qadaHijriGrid",
    "qadaCalcHijriYears",
    "qadaCalcRamadan",
    "qadaHijriHint",
    "qadaEstGrid",
    "qadaCalcDays",
    "qadaCalcMonths",
    "qadaCalcYears",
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
  assert(/>سجل<\/button>/.test(qadaSectionHtml), "#trackerQadaCard Tab 1 (#qadaTabManual) must be labeled 'سجل'");
  assert(/>تخصيص<\/button>/.test(qadaSectionHtml), "#trackerQadaCard Tab 2 (#qadaTabCustom) must be labeled 'تخصيص'");
  assert(!qadaSectionHtml.includes("إضافة وإنقاص الصلوات"), "#trackerQadaCard Tab 1 must rename legacy 'إضافة وإنقاص الصلوات' label");
  assert(!qadaSectionHtml.includes("إضافة مخصصة"), "#trackerQadaCard Tab 2 must rename legacy 'إضافة مخصصة' label");
  assert(qadaSectionHtml.includes("سنوات فريضة"), "#trackerQadaCard Tab 2 must include 'سنوات فريضة' control");
  assert(qadaSectionHtml.includes("رمضان"), "#trackerQadaCard Tab 2 must include 'رمضان' control");
  assert(qadaSectionHtml.includes("إضافة إلى السجل"), "#trackerQadaCard Tab 2 submit button must be labeled 'إضافة إلى السجل'");
  assert(qadaSectionHtml.includes("وتيرة السداد"), "#trackerQadaCard Tab 2 must include 'وتيرة السداد' input");
  assert(
    qadaSectionHtml.includes('role="tablist"') &&
    qadaSectionHtml.includes('role="tab"') &&
    qadaSectionHtml.includes('role="tabpanel"'),
    "#trackerQadaCard must expose accessible ARIA tablist/tab/tabpanel roles"
  );

  const idxHijriWrap = qadaSectionHtml.indexOf('id="qadaHijriWrap"');
  const idxHijriGrid = qadaSectionHtml.indexOf('id="qadaHijriGrid"');
  const idxRamadan = qadaSectionHtml.indexOf('id="qadaCalcRamadan"');
  const idxHijriYears = qadaSectionHtml.indexOf('id="qadaCalcHijriYears"');
  const idxEstGrid = qadaSectionHtml.indexOf('id="qadaEstGrid"');
  const idxCalcDays = qadaSectionHtml.indexOf('id="qadaCalcDays"');
  const idxCalcMonths = qadaSectionHtml.indexOf('id="qadaCalcMonths"');
  const idxCalcYears = qadaSectionHtml.indexOf('id="qadaCalcYears"');
  assert(
    qadaSectionHtml.includes('id="qadaHijriWrap" hidden'),
    "#qadaHijriWrap must be hidden by default (Prayer mode)"
  );
  assert(
    idxHijriWrap > 0 &&
    idxHijriGrid > idxHijriWrap &&
    idxRamadan > idxHijriGrid &&
    idxHijriYears > idxRamadan &&
    idxEstGrid > idxHijriYears,
    "#qadaHijriGrid DOM order must be: رمضان (#qadaCalcRamadan) BEFORE سنوات فريضة (#qadaCalcHijriYears), directly above #qadaEstGrid"
  );
  assert(
    idxCalcDays > idxEstGrid &&
    idxCalcMonths > idxCalcDays &&
    idxCalcYears > idxCalcMonths,
    "#qadaEstGrid DOM order must be: الأيام (#qadaCalcDays) -> الأشهر (#qadaCalcMonths) -> السنوات (#qadaCalcYears)"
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

  // 1b. v198/v199/v204/v205 tracker regression guards: no export buttons in reset/Qada, backup reminders, auto-accrual moved to settings.html, clean استيراد سجل label with .amli accept under the hood, removed streak hint/reset, renamed commitment labels, and concise fasting hint
  assert(!trackerHtml.includes('id="trackerResetExportBtn"'), "tracker.html must remove #trackerResetExportBtn from reset confirmation");
  assert(!trackerHtml.includes('id="trackerResetBackupBtn"'), "tracker.html must remove #trackerResetBackupBtn from reset confirmation");
  assert(!trackerHtml.includes('id="qadaExportBtn"'), "tracker.html must remove #qadaExportBtn from Qada toolbar");
  const trackerBody = trackerHtml.slice(trackerHtml.indexOf("<body"));
  assert(!trackerBody.includes("JSON") && !trackerBody.includes("application/json") && !trackerBody.includes(".json"), "tracker.html must not contain JSON or .json in Qada import UI");
  assert(trackerHtml.includes('id="qadaImportInput" accept=".amli"'), "tracker.html #qadaImportInput must strictly accept .amli");
  assert(qadaSectionHtml.includes("<span>استيراد سجل</span>"), "tracker.html #qadaImportBtn must be labeled 'استيراد سجل'");
  assert(!qadaSectionHtml.includes("دون حذف تلقائي"), "tracker.html Qada section must not contain 'دون حذف تلقائي'");
  assert(qadaSectionHtml.includes("رمضان 30 يوم، وسنة تحسب رمضان + ايام فريضة"), "tracker.html #qadaHijriHint must display updated Fasting helper text");
  assert(!qadaSectionHtml.includes("في الصيام: كل رمضان أو سنة فريضة"), "tracker.html must remove legacy Fasting helper text");
  assert(!qadaSectionHtml.includes("رصيد"), "tracker.html #trackerQadaCard must not contain the word 'رصيد'");
  assert(!qadaSectionHtml.includes("صيام شهر رمضان"), "tracker.html #trackerQadaCard must rename 'صيام شهر رمضان' to 'ايام صيام'");

  // 1b-home. v208 home page guards: Imsakiyah in top header next to Notifications, single-row City + Compass, & Daily Deeds under Clock as in-flow tall desktop / closed mobile accordion
  const indexHtml = readText("index.html");
  const timesCss = readText("assets/css/times.css");
  const timesJs = readText("assets/js/pages/times.js");
  const appBarStart = indexHtml.indexOf('id="appBar"');
  const appBarEnd = indexHtml.indexOf("</header>", appBarStart);
  const appBarHtml = appBarStart >= 0 && appBarEnd > appBarStart ? indexHtml.slice(appBarStart, appBarEnd) : "";
  const idxHeaderTimetable = appBarHtml.indexOf('id="monthlyTimetableBtn"');
  const idxHeaderNotifWrap = appBarHtml.indexOf('id="notifMenuWrap"');
  const idxHeaderNotifBtn = appBarHtml.indexOf('id="notifBtn"');
  assert(
    idxHeaderTimetable >= 0 &&
    idxHeaderNotifWrap > idxHeaderTimetable &&
    idxHeaderNotifBtn > idxHeaderNotifWrap &&
    /<span[^>]*>إمساكية<\/span>/.test(appBarHtml),
    "index.html must place #monthlyTimetableBtn ('إمساكية') in #appBar directly next to #notifMenuWrap / #notifBtn"
  );
  const idxHeroWrap = indexHtml.indexOf('id="heroClockWrap"');
  const idxShellSidebar = indexHtml.indexOf('id="shellSidebar"');
  const idxShellMain = indexHtml.indexOf('id="shellMain"');
  const idxUntimed = indexHtml.indexOf('id="dailyUntimedWrap"');
  const heroWrapSlice = idxHeroWrap >= 0 && idxUntimed > idxHeroWrap ? indexHtml.slice(idxHeroWrap, idxUntimed) : "";
  assert(
    !heroWrapSlice.includes('id="monthlyTimetableBtn"') && !timesJs.includes('class="hero-timetable-btn'),
    "#monthlyTimetableBtn must be removed from .hero-meta-actions inside .hero-clock (both index.html and times.js)"
  );
  assert(
    /\.hero-meta-row\{[^}]*flex-wrap:nowrap/.test(timesCss),
    "assets/css/times.css .hero-meta-row must enforce flex-wrap:nowrap so City and Compass stay on one row"
  );
  assert(
    idxShellSidebar > 0 && idxHeroWrap > idxShellSidebar && idxUntimed > idxHeroWrap && idxShellMain > idxUntimed,
    "index.html must place #dailyUntimedWrap directly under #heroClockWrap inside #shellSidebar"
  );
  assert(
    !/\.shell-sidebar \.daily-untimed-shelf \.anytime-shelf-panel\{[^}]*position:absolute/.test(timesCss) &&
    !/\.shell-sidebar \.daily-untimed-shelf \.anytime-shelf-panel\{[^}]*width:min\(/.test(timesCss),
    "assets/css/times.css must NOT render #dailyUntimedWrap as a position:absolute floating overlay"
  );
  assert(
    /body\[data-page="times"\] \.shell-sidebar\{[^}]*max-height:none[^}]*overflow:visible/.test(timesCss) &&
    /\.shell-sidebar \.daily-untimed-shelf \.anytime-shelf-grid\{[^}]*grid-template-columns:minmax\(0,1fr\)[^}]*max-height:none[^}]*overflow-y:visible/.test(timesCss),
    "assets/css/times.css must expand #dailyUntimedWrap tall in-flow (single column, max-height:none, overflow-y:visible) inside #shellSidebar on desktop"
  );
  assert(
    timesJs.includes('TWO_COL_LAYOUT_MQ = "(min-width: 1024px)"') &&
    timesJs.includes("window.matchMedia(TWO_COL_LAYOUT_MQ)") &&
    /worshipRenderState\.anytimeShelfOpen === null\s*\?\s*isTwoColumnLayout\(\)\s*:\s*Boolean\(worshipRenderState\.anytimeShelfOpen\)/.test(timesJs) &&
    /mq\.addEventListener\(\s*["']change["']\s*,/.test(timesJs) &&
    !timesJs.includes("bindAnytimeShelfDismissHandlers"),
    "assets/js/pages/times.js must sync #dailyUntimedWrap open/closed default via TWO_COL_LAYOUT_MQ = \"(min-width: 1024px)\", window.matchMedia(TWO_COL_LAYOUT_MQ), isTwoColumnLayout(), and mq.addEventListener(\"change\", ...) without popover dismiss handlers"
  );
  const trackerVisibleText = trackerBody.replace(/<input\b[^>]*>/gi, "").replace(/<[^>]+>/g, " ");
  assert(!/\.amli/i.test(trackerVisibleText), "tracker.html must not contain any visible .amli text in UI labels");
  assert(!trackerHtml.includes('id="trackerHistoryHint"'), "tracker.html must remove #trackerHistoryHint");
  assert(!trackerHtml.includes("السلسلة تُحتسب للأيام التي أُتمت فيها الفرائض الخمس"), "tracker.html must remove streak helper note");
  assert(!trackerHtml.includes('id="trackerResetAskBtn"'), "tracker.html must remove #trackerResetAskBtn from #trackerHistoryCard");
  assert(!trackerHtml.includes('id="trackerResetConfirmBox"'), "tracker.html must remove #trackerResetConfirmBox from #trackerHistoryCard");
  assert(!trackerHtml.includes('id="trackerResetConfirmBtn"'), "tracker.html must remove #trackerResetConfirmBtn from #trackerHistoryCard");
  assert(!trackerHtml.includes('id="trackerResetCancelBtn"'), "tracker.html must remove #trackerResetCancelBtn from #trackerHistoryCard");
  assert(trackerHtml.includes(">ايام التزام<"), "tracker.html must label commitment days as 'ايام التزام'");
  assert(trackerHtml.includes(">أطول ايام التزام<"), "tracker.html must label longest commitment run as 'أطول ايام التزام'");
  assert(!trackerHtml.includes("السلسلة الحالية") && !trackerHtml.includes("أطول سلسلة"), "tracker.html must remove legacy 'السلسلة الحالية' and 'أطول سلسلة' labels");
  const trackerTasbihJsSrc = readText("assets/js/tracker-tasbih.js");
  assert(
    !trackerHtml.includes('id="trackerQadaResetConfirmBox"') && !trackerHtml.includes('id="qadaImportConfirmBox"'),
    "tracker.html must remove inline #trackerQadaResetConfirmBox and #qadaImportConfirmBox (harmonized into stacked modals)"
  );
  assert(
    trackerTasbihJsSrc.includes("openQadaResetConfirmModal") &&
    trackerTasbihJsSrc.includes("تأكد من نسخ اعمالك احتياطيا"),
    "tracker-tasbih.js Qada reset modal must show reminder 'تأكد من نسخ اعمالك احتياطيا'"
  );

  const idxObligatoryGrid = trackerHtml.indexOf('id="trackerObligatoryGrid"');
  const idxExcusedRow = trackerHtml.indexOf('id="trackerExcusedPauseRow"');
  const idxExcusedToggle = trackerHtml.indexOf('id="trackerExcusedPauseToggle"');
  const idxChecklistEnd = trackerHtml.indexOf("</section>", idxChecklist);
  assert(
    idxObligatoryGrid > idxChecklist &&
    idxExcusedRow > idxObligatoryGrid &&
    idxExcusedToggle > idxExcusedRow &&
    idxExcusedToggle < idxChecklistEnd &&
    idxChecklistEnd < idxQada,
    "tracker.html must keep #trackerExcusedPauseToggle (#trackerExcusedPauseRow) at the end of #trackerChecklistCard after #trackerObligatoryGrid"
  );
  assert(
    !trackerHtml.includes('id="qadaAutoAccrualToggle"') && !trackerHtml.includes('id="qadaAutoAccrualRow"'),
    "tracker.html must remove #qadaAutoAccrualRow and #qadaAutoAccrualToggle (moved to settings.html)"
  );

  // 1c. Auto-accrual toggle moved to settings.html and wired in assets/js/pages/settings.js
  const settingsHtml = readText("settings.html");
  const settingsJs = readText("assets/js/pages/settings.js");
  assert(
    settingsHtml.includes('id="qadaAutoAccrualToggle"') &&
    settingsHtml.includes("الترحيل التلقائي الاختياري للفوائت"),
    "settings.html must include #qadaAutoAccrualToggle ('الترحيل التلقائي الاختياري للفوائت')"
  );
  assert(
    settingsJs.includes('"#qadaAutoAccrualToggle"') &&
    settingsJs.includes("autoAccrualEnabled") &&
    settingsJs.includes("QADA_LEDGER_KEY"),
    "assets/js/pages/settings.js must wire #qadaAutoAccrualToggle to QADA_LEDGER_KEY autoAccrualEnabled"
  );

  // 2. CSS checks: 2-tab switcher, single-row 3-col duration grid, 44px touch targets, and bottom projection box
  const trackerCss = readText("assets/css/tracker.css");
  assert(trackerCss.includes(".qada-tabs{"), "assets/css/tracker.css must define .qada-tabs");
  assert(/\.qada-tab\{[^}]*min-height:44px/.test(trackerCss), ".qada-tab must enforce 44px minimum touch target");
  assert(/\.qada-type-btn\{[^}]*min-height:44px/.test(trackerCss), ".qada-type-btn must enforce 44px minimum touch target");
  assert(/\.qada-est-grid\{[^}]*grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/.test(trackerCss), ".qada-est-grid must render days/months/years in a single 3-column horizontal row");
  assert(/\.qada-hijri-grid\{[^}]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/.test(trackerCss), ".qada-hijri-grid must render Hijri obligatory years and Ramadan in a 2-column row");
  assert(trackerCss.includes(".qada-pace-wrap[hidden]{display:none}"), ".qada-pace-wrap[hidden] must enforce display:none");
  assert(trackerCss.includes(".qada-hijri-wrap[hidden]{display:none}"), ".qada-hijri-wrap[hidden] must enforce display:none");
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
  assert(!trackerTasbihSrc.includes("رصيد") && !trackerTasbihSrc.includes("الأرصدة"), "assets/js/tracker-tasbih.js must remove all 'رصيد' / 'الأرصدة' wording from Qada UI");
  assert(!trackerTasbihSrc.includes("صيام شهر رمضان") && trackerTasbihSrc.includes('plannerLabel: "ايام صيام"'), "assets/js/tracker-tasbih.js must rename 'صيام شهر رمضان' to 'ايام صيام'");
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
  const fastErr = validateQadaCategoryMapStrict(missingFast, "الأعداد الأساسية");
  assert(!fastErr.ok && fastErr.error.includes("ايام صيام"), `Missing fasting error must include Arabic label 'ايام صيام', got: ${fastErr.error}`);

  // 4. Runtime zero-state transitions & openQadaModal focus management
  await withMockEnv(
    {
      globalKeys: ["document", "localStorage"],
      state: ["hijri", "worshipHistory", "qadaLedger", "location"],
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
    assert(QADA_HIJRI_YEAR_DAYS === 354, "Hijri lunar year constant must be 354 days per Mafatih al-Jinan");
    assert(QADA_RAMADAN_DAYS === 30, "Ramadan duration constant must be 30 days");

    byId.get("qadaTabCustom").click();
    assert(byId.get("qadaPanelManual").hidden === true, "Switching to Tab 2 must hide #qadaPanelManual");
    assert(byId.get("qadaPanelCustom").hidden === false, "Switching to Tab 2 must show #qadaPanelCustom");
    assert(byId.get("qadaTabCustom").getAttribute("aria-selected") === "true", "Tab 2 must set aria-selected=true");
    assert(byId.get("qadaProjectionBox").hidden === false, "Bottom projection box must remain visible in Tab 2");
    assert(byId.get("qadaPaceWrap").hidden === false, "#qadaPaceWrap must be visible in Prayer mode");
    assert(byId.get("qadaHijriWrap").hidden === true, "#qadaHijriWrap must be hidden in Prayer mode");

    // Prayer mode: ignores Hijri obligatory years & Ramadan completely; computes only from days/months/years
    const prayerIgnoresHijri = computeQadaCustomAddInput({ customType: "prayer", hijriYears: "2", ramadanCount: "3", days: "5", months: "0", years: "0" });
    assert(prayerIgnoresHijri.ok && prayerIgnoresHijri.prayerDays === 5 && prayerIgnoresHijri.totalPrayers === 25, `Expected 5 prayer days (25 prayers) ignoring hijriYears/ramadanCount in Prayer mode, got ${prayerIgnoresHijri.prayerDays}`);
    const prayerOnlyRamadan = computeQadaCustomAddInput({ customType: "prayer", hijriYears: "1", ramadanCount: "1", days: "0", months: "0", years: "0" });
    assert(!prayerOnlyRamadan.ok && prayerOnlyRamadan.allZero === true, "Prayer mode must ignore hijriYears/ramadanCount when days/months/years are 0");

    // Fasting mode: hides #qadaPaceWrap, shows #qadaHijriWrap, computes (Ramadan + Hijri obligatory years) * 30 + extra days
    const fastingBtn = byId.get("qadaCustomTypeFasting");
    const prayerBtn = byId.get("qadaCustomTypePrayer");
    fastingBtn.setAttribute("data-qada-custom-type", "fasting");
    prayerBtn.setAttribute("data-qada-custom-type", "prayer");
    fastingBtn.closest = sel => (sel === "[data-qada-custom-type]" ? fastingBtn : null);
    prayerBtn.closest = sel => (sel === "[data-qada-custom-type]" ? prayerBtn : null);
    byId.get("qadaCustomTypeGroup").dispatchEvent({ type: "click", target: fastingBtn });
    assert(byId.get("qadaPaceWrap").hidden === true, "#qadaPaceWrap must be hidden when Fasting is selected");
    assert(byId.get("qadaHijriWrap").hidden === false, "#qadaHijriWrap must be visible when Fasting is selected");
    assert(
      byId.get("qadaHijriHint").textContent === "رمضان 30 يوم، وسنة تحسب رمضان + ايام فريضة",
      `Expected updated Fasting helper text in #qadaHijriHint, got: ${byId.get("qadaHijriHint").textContent}`
    );

    byId.get("qadaCalcRamadan").value = "1";
    byId.get("qadaCalcDays").value = "5";
    renderTrackerQada(fixedNow);
    assert(byId.get("qadaPaceWrap").hidden === true, "renderTrackerQada must keep #qadaPaceWrap hidden in Fasting mode");
    assert(byId.get("qadaHijriWrap").hidden === false, "renderTrackerQada must keep #qadaHijriWrap visible in Fasting mode");
    assert(byId.get("qadaProjectedDaysSub").textContent.includes("35"), "Fasting live preview must reflect 1 Ramadan (30) + 5 days = 35 fasting days");
    byId.get("qadaCalcSubmitBtn").click();
    assert(state.qadaLedger.counts.fasting === 35, `Expected 35 fasting days after Ramadan+days submit, got ${state.qadaLedger.counts.fasting}`);
    assert(byId.get("qadaCalcRamadan").value === "0" && byId.get("qadaCalcDays").value === "0", "Fasting submit must reset Ramadan and Days inputs to 0");

    // Fasting mode: Hijri obligatory year adds 30 fasting days
    const hijriFastCalc = computeQadaCustomAddInput({ customType: "fasting", hijriYears: "2", ramadanCount: "1", days: "4", months: "0", years: "0" });
    assert(hijriFastCalc.ok && hijriFastCalc.fastingDays === 94, `Expected 94 fasting days (2*30 + 1*30 + 4), got ${hijriFastCalc.fastingDays}`);

    // Switch back to Prayer mode -> #qadaPaceWrap becomes visible again and #qadaHijriWrap hides again
    byId.get("qadaCustomTypeGroup").dispatchEvent({ type: "click", target: prayerBtn });
    assert(byId.get("qadaPaceWrap").hidden === false, "#qadaPaceWrap must become visible again when switching back to Prayer mode");
    assert(byId.get("qadaHijriWrap").hidden === true, "#qadaHijriWrap must hide again when switching back to Prayer mode");

    // Live preview in Tab 2 Prayer mode ignores stale Hijri year input and uses only days/months/years + pace
    byId.get("qadaCalcHijriYears").value = "1";
    byId.get("qadaCalcRamadan").value = "2";
    byId.get("qadaCalcDays").value = "10";
    setQadaDailyPace(2);
    byId.get("qadaPaceInput").value = "2";
    renderTrackerQada(fixedNow);
    assert(byId.get("qadaProjectedDateVal").textContent !== "—", "Tab 2 duration input must live-calculate projected completion date");
    assert(byId.get("qadaProjectedDaysSub").textContent.includes("وتيرة 2/يوم"), "Tab 2 projection must reflect updated payoff pace");

    // Submitting Tab 2 Prayer adds ONLY 10 days (ignoring hijriYears=1 & ramadan=2) to all 5 obligatory prayers and resets inputs
    byId.get("qadaCalcSubmitBtn").click();
    assert(state.qadaLedger.counts.subh === 10 && state.qadaLedger.counts.isha === 10, `Tab 2 Prayer submit must add 10 days (ignoring hijri/ramadan) to all 5 obligatory prayers, got ${state.qadaLedger.counts.subh}`);
    assert(!byId.get("trackerQadaCard").classList.contains("is-qada-zero-state"), "Non-empty ledger after Tab 2 submit must exit zero-state");
    assert(byId.get("qadaCalcHijriYears").value === "0" && byId.get("qadaCalcRamadan").value === "0" && byId.get("qadaCalcDays").value === "0", "Tab 2 submit must reset all duration inputs to 0");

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

    // 4g. coreHooks.getActiveTimeZone is registered and computeQadaProjection honors state.location.tz (v215)
    assert(typeof coreHooks.getActiveTimeZone === "function", "coreHooks.getActiveTimeZone must be registered as a function");
    state.location = { lat: 33.3152, lng: 44.3661, cityAr: "بغداد", countryAr: "العراق", tz: "Asia/Baghdad", source: "manual" };
    const baghdadLedger = {
      counts: { subh: 1, dhuhr: 1, asr: 1, maghrib: 1, isha: 1, ayat: 0, fasting: 0 },
      baselines: { subh: 1, dhuhr: 1, asr: 1, maghrib: 1, isha: 1, ayat: 0, fasting: 0 },
      dailyPace: 1,
      recentLog: [],
      autoAccrualEnabled: false,
      lastReconciledDate: "",
      reconciledDates: []
    };
    const baghdadNow = new Date("2026-12-16T22:00:00Z"); // 2026-12-17 01:00 in Asia/Baghdad (+03:00)
    const baghdadProj = computeQadaProjection(baghdadLedger, baghdadNow);
    const projectedKey = baghdadProj.projectedDate
      ? TzDate.getCivilDateKey(baghdadProj.projectedDate, "Asia/Baghdad")
      : "";
    assert(
      projectedKey === "2026-12-18",
      `computeQadaProjection for Asia/Baghdad at 2026-12-16T22:00:00Z must project 2026-12-18, got ${projectedKey}`
    );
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
