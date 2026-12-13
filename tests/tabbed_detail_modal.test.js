import { loadAppSources } from "./helpers/app_sources.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.resolve(import.meta.dirname, "..");
const INDEX_HTML = loadAppSources().combined;
const MAFATIH_DATA = JSON.parse(
  fs.readFileSync(path.join(ROOT, "data", "mafatih_full.json"), "utf8")
);

function loadTabbedModalHelpers() {
  const predStart = INDEX_HTML.indexOf("function isPublishablePractice(");
  const predEnd = INDEX_HTML.indexOf("function buildWorshipStations(");
  const accStart = INDEX_HTML.indexOf("function getItemDesc(");
  const accEnd = INDEX_HTML.indexOf("function buildModalProgressBarHtml(");
  const provStart = INDEX_HTML.indexOf("function renderVerificationBadgeHtml(");
  const provEnd = INDEX_HTML.indexOf("function openStationModal(");

  assert.ok(predStart !== -1 && predEnd > predStart);
  assert.ok(accStart !== -1 && accEnd > accStart);
  assert.ok(provStart !== -1 && provEnd > provStart);

  const elements = {
    "#dlgBody": { innerHTML: "", scrollTop: 0 },
    "#dlgTabs": { hidden: true },
    "#dlgTabText": {
      attrs: { "aria-selected": "true", tabindex: "0" },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return this.attrs[k]; },
    },
    "#dlgTabGuide": {
      attrs: { "aria-selected": "false", tabindex: "-1" },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return this.attrs[k]; },
    },
    "#dlgPanelText": { hidden: false },
    "#dlgPanelGuide": { hidden: true },
  };

  const sandbox = {
    WUDU_STEPS: [
      "النية: استحضار نية الوضوء قربةً إلى الله تعالى.",
      "غسل الوجه",
      "غسل اليد اليمنى",
      "غسل اليد اليسرى",
      "مسح الرأس",
      "مسح القدم اليمنى",
      "مسح القدم اليسرى",
    ],
    itemDetailCache: new Map(),
    state: { activeModal: null, readerFontSize: 17, readerLineHeight: 2.15 },
    ic: (name, cls = "") => `<svg class="ms ${cls}" data-ic="${name}"></svg>`,
    getItemProgress: () => ({ done: false, steps: [] }),
    buildModalProgressBarHtml: (_p, total) => `<div class="dlg-prog-bar" data-total="${total}"></div>`,
    bindModalChecklistHandlers: () => {},
    $: (sel) => elements[sel] || null,
    elements,
    getMergedItem: (it) => it,
    moduleExports: null,
  };

  const code = `
    ${INDEX_HTML.slice(predStart, predEnd)}
    ${INDEX_HTML.slice(accStart, accEnd)}
    ${INDEX_HTML.slice(provStart, provEnd)}
    moduleExports = {
      DEFAULT_GUIDE_WAKING,
      DEFAULT_GUIDE_CLOSING,
      getItemSteps,
      shouldIncludeWuduForItem,
      renderOptionalWuduHtml,
      renderModalReadingToolbarHtml,
      switchModalTab,
      renderItemModalContent,
      elements,
    };
  `;
  vm.runInNewContext(code, sandbox);
  return sandbox.moduleExports;
}

test("index.html includes accessible modal tablist markup and RTL arrow-key handler", () => {
  assert.ok(INDEX_HTML.includes('id="dlgTabs" role="tablist"'), "Missing #dlgTabs role=tablist");
  assert.ok(INDEX_HTML.includes('id="dlgTabText" role="tab" aria-selected="true" aria-controls="dlgPanelText"'), "Missing #dlgTabText");
  assert.ok(INDEX_HTML.includes('id="dlgTabGuide" role="tab" aria-selected="false" aria-controls="dlgPanelGuide"'), "Missing #dlgTabGuide");
  assert.ok(INDEX_HTML.includes('e.key === "ArrowLeft" || e.key === "ArrowRight"'), "Missing RTL arrow-key tab navigation");
});

test("renderItemModalContent enables Text and Guide tabs with reading toolbar when arabic_text is present", () => {
  const h = loadTabbedModalHelpers();
  const mashlul = MAFATIH_DATA.find((it) => it.id === 54);
  assert.ok(mashlul);

  h.renderItemModalContent(mashlul, null, "1448-07-01");
  const html = h.elements["#dlgBody"].innerHTML;

  assert.equal(h.elements["#dlgTabs"].hidden, false, "Tab bar must be visible when arabic_text is present");
  assert.equal(h.elements["#dlgTabText"].getAttribute("aria-selected"), "true");
  assert.equal(h.elements["#dlgTabGuide"].getAttribute("aria-selected"), "false");
  assert.equal(h.elements["#dlgPanelText"].hidden, false);
  assert.equal(h.elements["#dlgPanelGuide"].hidden, true);

  assert.ok(html.includes('id="dlgPanelText" role="tabpanel" aria-labelledby="dlgTabText"'));
  assert.ok(html.includes('id="dlgPanelGuide" role="tabpanel" aria-labelledby="dlgTabGuide" hidden'));
  assert.ok(html.includes('id="dlgReadingToolbar" role="toolbar"'));
  assert.ok(html.includes('id="dlgToolbarFontDec"'));
  assert.ok(html.includes('id="dlgToolbarFontInc"'));
  assert.ok(html.includes('id="dlgToolbarLineHeight"'));
  assert.ok(!html.includes('id="dlgToolbarCopy"'), "#dlgToolbarCopy should be removed");

  // Zero accordion panels inside #dlgPanelText
  const textPanelHtml = html.slice(0, html.indexOf('id="dlgPanelGuide"'));
  assert.doesNotMatch(textPanelHtml, /class="acc-list"/, "No accordions allowed in Text tabpanel");
  assert.ok(textPanelHtml.indexOf('id="dlgReadingToolbar"') < textPanelHtml.indexOf('class="arabic-box"'));

  // Non-prayer item renders optional collapsed Wudu button in Guide tabpanel
  const guidePanelHtml = html.slice(html.indexOf('id="dlgPanelGuide"'));
  assert.ok(guidePanelHtml.includes('class="wudu-opt-btn sl" aria-expanded="false"'));
  assert.doesNotMatch(guidePanelHtml, /الوضوء الكامل خطوة بخطوة/);
});

test("renderItemModalContent hides tab bar for step-only items without arabic_text", () => {
  const h = loadTabbedModalHelpers();
  const baseItem = MAFATIH_DATA.find((it) => it.entry_kind !== "structural_note");
  assert.ok(baseItem, "Expected a practice item in MAFATIH_DATA");
  const stepOnly = {
    ...baseItem,
    arabic_text: "",
  };

  h.renderItemModalContent(stepOnly, null, "1448-07-01");
  const html = h.elements["#dlgBody"].innerHTML;

  assert.equal(h.elements["#dlgTabs"].hidden, true, "Tab bar must be hidden for step-only items");
  assert.doesNotMatch(html, /id="dlgPanelText"/, "Must not render empty Text tabpanel");
  assert.ok(html.includes('class="acc-list"'), "Guide accordions must render directly");
});

test("getItemSteps suppresses default boilerplate waking and closing on non-prayer items while keeping them on prayers", () => {
  const h = loadTabbedModalHelpers();

  const mashlul = MAFATIH_DATA.find((it) => it.id === 54);
  const nonPrayerSteps = h.getItemSteps(mashlul);
  assert.equal(nonPrayerSteps.some((s) => s.title === "النهوض والاستعداد"), false, "Default waking must be suppressed on non-prayer items");
  assert.equal(nonPrayerSteps.some((s) => s.title === "التعقيب والختام"), false, "Default closing must be suppressed on non-prayer items");
  assert.equal(nonPrayerSteps.some((s) => s.title === "كيفية الأداء"), true, "Performance step must be preserved");

  // Custom non-default waking/closing on a non-prayer item must still be shown
  const customNonPrayer = {
    ...mashlul,
    guide: {
      ...mashlul.guide,
      waking: "استعداد خاص بهذه الزيارة.",
      closing: "ختام خاص بهذه الزيارة.",
    },
  };
  const customSteps = h.getItemSteps(customNonPrayer);
  assert.equal(customSteps.some((s) => s.title === "النهوض والاستعداد"), true);
  assert.equal(customSteps.some((s) => s.title === "التعقيب والختام"), true);

  // Ritual prayer item retains waking, closing, and 7-step Wudu
  const prayerItem = MAFATIH_DATA.find((it) => it.type === "صلوات ركعتية");
  assert.ok(prayerItem);
  const prayerSteps = h.getItemSteps(prayerItem);
  assert.equal(prayerSteps.some((s) => s.title === "النهوض والاستعداد"), true, "Prayer item must retain waking step");
  assert.equal(prayerSteps.some((s) => s.title === "التعقيب والختام"), true, "Prayer item must retain closing step");
});
