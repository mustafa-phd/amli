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

function loadReadingFirstHelpers() {
  const predStart = INDEX_HTML.indexOf("function isPublishablePractice(");
  const predEnd = INDEX_HTML.indexOf("function buildWorshipStations(");
  const accStart = INDEX_HTML.indexOf("function getItemDesc(");
  const accEnd = INDEX_HTML.indexOf("function buildModalProgressBarHtml(");
  const provStart = INDEX_HTML.indexOf("function renderVerificationBadgeHtml(");
  const provEnd = INDEX_HTML.indexOf("function openStationModal(");
  assert.ok(predStart !== -1 && predEnd > predStart);
  assert.ok(accStart !== -1 && accEnd > accStart);
  assert.ok(provStart !== -1 && provEnd > provStart);

  let lastRenderedBody = "";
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
    state: { activeModal: null },
    ic: (name, cls = "") => `<svg class="ms ${cls}" data-ic="${name}"></svg>`,
    getItemProgress: () => ({ done: false, steps: [] }),
    buildModalProgressBarHtml: (_p, total) => `<div class="dlg-prog-bar" data-total="${total}"></div>`,
    bindModalChecklistHandlers: () => {},
    $: (sel) => {
      if (sel === "#dlgBody") {
        return {
          set innerHTML(val) {
            lastRenderedBody = val;
          },
          get innerHTML() {
            return lastRenderedBody;
          },
        };
      }
      return {};
    },
    getMergedItem: (it) => it,
    moduleExports: null,
  };

  const code = `
    ${INDEX_HTML.slice(predStart, predEnd)}
    ${INDEX_HTML.slice(accStart, accEnd)}
    ${INDEX_HTML.slice(provStart, provEnd)}
    moduleExports = {
      PRAYER_STATION_IDS,
      shouldIncludeWuduForItem,
      shouldIncludeWuduForStation,
      getAccordionItems,
      getItemAccordionCount,
      buildAccordionHtml,
      renderItemModalContent,
      getLastBody: () => $("#dlgBody").innerHTML,
    };
  `;
  vm.runInNewContext(code, sandbox);
  return sandbox.moduleExports;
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
    { id: "morning_deeds", category: "deed" },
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

test("app removes copy buttons while keeping conditional text controls, ARIA dialog attributes, and body scroll lock", () => {
  assert.ok(!INDEX_HTML.includes('id="dlgCopyBtn"'), "#dlgCopyBtn should be removed");
  assert.ok(!INDEX_HTML.includes('id="readerCopyBtn"'), "#readerCopyBtn should be removed");
  assert.ok(!INDEX_HTML.includes('id="ic-content_copy"'), "#ic-content_copy SVG symbol should be removed");
  assert.ok(INDEX_HTML.includes('aria-labelledby="dlgTitle" tabindex="-1"'), "Missing ARIA dialog attributes on #modalDialog");
  assert.ok(INDEX_HTML.includes("document.body.style.overflow = isInert ? \"hidden\" : \"\""), "Missing body scroll lock in setBackgroundInert");
});
