import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import "./helpers/test_env.js";
import { state } from "../js/state.js";
import {
  PRAYER_STATION_IDS,
  shouldIncludeWuduForItem,
  shouldIncludeWuduForStation,
  getAccordionItems,
  getItemAccordionCount,
  buildAccordionHtml,
  renderItemModalContent,
} from "../js/main.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const INDEX_HTML = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const MAIN_JS = fs.readFileSync(path.join(ROOT, "js", "main.js"), "utf8");
const MAFATIH_DATA = JSON.parse(
  fs.readFileSync(path.join(ROOT, "data", "mafatih_full.json"), "utf8")
);

function loadReadingFirstHelpers() {
  let lastRenderedBody = "";
  const dlgBody = {
    set innerHTML(val) { lastRenderedBody = val; },
    get innerHTML() { return lastRenderedBody; },
    querySelectorAll() { return []; },
    querySelector() { return null; },
  };
  const elements = {
    "#dlgBody": dlgBody,
    "#dlgTabs": { hidden: true },
    "#dlgTabText": { setAttribute() {}, getAttribute() { return "true"; } },
    "#dlgTabGuide": { setAttribute() {}, getAttribute() { return "false"; } },
    "#dlgPanelText": { hidden: false },
    "#dlgPanelGuide": { hidden: true },
  };
  globalThis.document = {
    querySelector: (sel) => elements[sel] || null,
    querySelectorAll: () => [],
  };
  state.activeModal = null;
  state.progress = {};
  state.dailyLog = {};

  return {
    PRAYER_STATION_IDS,
    shouldIncludeWuduForItem,
    shouldIncludeWuduForStation,
    getAccordionItems,
    getItemAccordionCount,
    buildAccordionHtml,
    renderItemModalContent,
    getLastBody: () => lastRenderedBody,
  };
}

test("shouldIncludeWuduForItem follows explicit requires_wudu independently of type across all 696 dataset entries", () => {
  const h = loadReadingFirstHelpers();
  let wuduTrueCount = 0;
  let wuduFalseCount = 0;

  for (const it of MAFATIH_DATA) {
    const include = h.shouldIncludeWuduForItem(it);
    assert.equal(
      include,
      it.requires_wudu,
      `Expected shouldIncludeWuduForItem(${it.id}) to match requires_wudu=${it.requires_wudu} (type=${it.type})`
    );
    if (include) wuduTrueCount++;
    else wuduFalseCount++;
  }

  const item247 = MAFATIH_DATA.find((it) => it.id === 247);
  assert.equal(item247.type, "أدعية");
  assert.equal(h.shouldIncludeWuduForItem(item247), true, "Mixed prayer+dua id=247 must include Wudu");

  for (const id of [143, 415, 417, 422, 426, 552]) {
    const it = MAFATIH_DATA.find((x) => x.id === id);
    assert.equal(h.shouldIncludeWuduForItem(it), false, `Reclassified non-prayer id=${id} must omit Wudu`);
  }

  assert.equal(wuduTrueCount, 65, "Expected 65 entries requiring Wudu");
  assert.equal(wuduFalseCount, MAFATIH_DATA.length - 65);
  assert.equal(h.shouldIncludeWuduForItem({ type: "صلوات ركعتية (نماز)" }), true);
});

test("shouldIncludeWuduForStation enables Wudu only for prayer and optional-prayer stations", () => {
  const h = loadReadingFirstHelpers();
  const prayerStations = [
    { id: "subh", category: "prayer" },
    { id: "dhuhr", category: "prayer" },
    { id: "asr", category: "prayer" },
    { id: "maghrib", category: "prayer" },
    { id: "isha", category: "prayer" },
    { id: "nafila_fajr", category: "deed" },
    { id: "shuruq", category: "deed" },
    { id: "nafila_dhuhr", category: "deed" },
    { id: "nafila_asr", category: "deed" },
    { id: "nafila_maghrib", category: "deed" },
    { id: "ghufayla", category: "deed" },
    { id: "watira", category: "deed" },
    { id: "layl", category: "deed" },
  ];
  const nonPrayerStations = [
    { id: "fajr", category: "deed" },
    { id: "bayn", category: "deed" },
    { id: "duha", category: "deed" },
    { id: "ghuroob", category: "deed" },
    { id: "sahar", category: "deed" },
  ];

  for (const st of prayerStations) {
    assert.equal(h.shouldIncludeWuduForStation(st), true, `Expected Wudu for station ${st.id}`);
  }
  for (const st of nonPrayerStations) {
    assert.equal(h.shouldIncludeWuduForStation(st), false, `Expected no Wudu for station ${st.id}`);
  }
});

test("renderItemModalContent puts .arabic-box directly below .dlg-desc, omits Wudu on non-prayers, and collapses accordions when arabic_text exists", () => {
  const h = loadReadingFirstHelpers();

  const mashlul = MAFATIH_DATA.find((it) => it.id === 54);
  assert.ok(mashlul, "Expected دعاء مَشلُول (id 54)");
  h.renderItemModalContent(mashlul, null, "1448-07-01");
  const mashlulHtml = h.getLastBody();

  const descIdx = mashlulHtml.indexOf('class="dlg-desc"');
  const arabicIdx = mashlulHtml.indexOf('class="arabic-box"');
  const accIdx = mashlulHtml.indexOf('class="acc-list"');
  assert.ok(descIdx !== -1 && arabicIdx > descIdx && accIdx > arabicIdx, "Expected .dlg-desc -> .arabic-box -> .acc-list order");
  assert.doesNotMatch(mashlulHtml, /الوضوء الكامل خطوة بخطوة/, "Non-prayer supplication must not include Wudu panel");
  assert.doesNotMatch(mashlulHtml, /class="acc-item open/, "Accordion panels must start collapsed when arabic_text is present");

  const prayerItem = MAFATIH_DATA.find((it) => it.type === "صلوات ركعتية");
  assert.ok(prayerItem, "Expected a ritual prayer item");
  h.renderItemModalContent(prayerItem, null, "1448-07-01");
  const prayerHtml = h.getLastBody();
  assert.match(prayerHtml, /الوضوء الكامل خطوة بخطوة/, "Ritual prayer item must include 7-step Wudu panel");

  // Step-only item (no arabic_text) should open first accordion panel
  const stepOnlyHtml = h.buildAccordionHtml(
    [
      { title: "الخطوة الأولى", text: "تفاصيل ١" },
      { title: "الخطوة الثانية", text: "تفاصيل ٢" },
    ],
    { done: false, steps: [] },
    { includeWudu: false, defaultOpenFirst: true }
  );
  assert.match(stepOnlyHtml, /class="acc-item open" data-step-index="0"/);
  assert.doesNotMatch(stepOnlyHtml, /class="acc-item open" data-step-index="1"/);
});

test("index.html wires copy button, conditional text controls, ARIA dialog attributes, and body scroll lock", () => {
  assert.ok(INDEX_HTML.includes('id="dlgCopyBtn"'), "Missing #dlgCopyBtn in .dlg-actions");
  assert.ok(INDEX_HTML.includes('id="readerCopyBtn"'), "Missing #readerCopyBtn in #readerView");
  assert.ok(INDEX_HTML.includes('id="ic-content_copy"'), "Missing #ic-content_copy SVG symbol");
  assert.ok(INDEX_HTML.includes('aria-labelledby="dlgTitle" tabindex="-1"'), "Missing ARIA dialog attributes on #modalDialog");
  assert.ok(MAIN_JS.includes("document.body.style.overflow = isInert ? \"hidden\" : \"\""), "Missing body scroll lock in setBackgroundInert");
});
