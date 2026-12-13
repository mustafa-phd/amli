import { loadAppSources } from "./helpers/app_sources.js";
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import fullDataset from "../data/mafatih_full.json" with { type: "json" };
import indexDataset from "../data/mafatih_index.json" with { type: "json" };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA_PATH = path.join(ROOT, "data", "mafatih_full.json");
const VALIDATOR_SCRIPT = path.join(ROOT, "scripts", "validate_catalog.py");
const INGEST_SCRIPT = path.join(ROOT, "scripts", "ingest_arabic_texts.py");

function runCatalogValidator(extraArgs = []) {
  return spawnSync("python3", [VALIDATOR_SCRIPT, "--json", ...extraArgs], {
    cwd: ROOT,
    encoding: "utf8",
  });
}

function withMutatedDataset(mutateFn) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "amli-cat-"));
  const tmpFile = path.join(tmpDir, "mafatih_full.json");
  try {
    const items = JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));
    mutateFn(items);
    fs.writeFileSync(tmpFile, JSON.stringify(items), "utf8");
    return runCatalogValidator(["--data", tmpFile]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function loadModalHelpersFromIndexHtml() {
  const html = loadAppSources().combined;

  const predStart = html.indexOf("function isPublishablePractice(");
  const predEnd = html.indexOf("function buildWorshipStations(");
  assert.ok(predStart !== -1 && predEnd > predStart, "Could not locate isPublishablePractice helpers");

  const accStart = html.indexOf("function getItemDesc(");
  const accEnd = html.indexOf("function buildModalProgressBarHtml(");
  assert.ok(accStart !== -1 && accEnd > accStart, "Could not locate modal step/accordion helpers");

  const provStart = html.indexOf("function renderVerificationBadgeHtml(");
  const provEnd = html.indexOf("function openStationModal(");
  assert.ok(provStart !== -1 && provEnd > provStart, "Could not locate provenance/timing helpers");

  const readerStart = html.indexOf("function renderReaderItemContent(");
  const readerEnd = html.indexOf("async function openItemReader(");
  assert.ok(readerStart !== -1 && readerEnd > readerStart, "Could not locate renderReaderItemContent");

  let lastRenderedBody = "";
  let lastRenderedGuideBody = "";
  const readerBodyEl = {
    set innerHTML(val) {
      lastRenderedBody = val;
    },
    get innerHTML() {
      return lastRenderedBody;
    },
    querySelector: () => null,
  };
  const readerGuideBodyEl = {
    set innerHTML(val) {
      lastRenderedGuideBody = val;
    },
    get innerHTML() {
      return lastRenderedGuideBody;
    },
    querySelectorAll: () => [],
  };
  const sandbox = {
    WUDU_STEPS: ["النية", "غسل الوجه", "غسل اليدين", "مسح الرأس والقدمين"],
    itemDetailCache: new Map(),
    state: { activeReader: null },
    ic: (name, cls = "") => `<svg class="ms ${cls}" data-ic="${name}"></svg>`,
    getItemProgress: () => ({ done: false, steps: [] }),
    getItemReadingTextLength: (it) => (typeof it?.arabic_text === "string" ? it.arabic_text.trim().length : 0),
    buildModalProgressBarHtml: (_p, total) => `<div class="dlg-prog-bar" data-total="${total}"></div>`,
    bindModalChecklistHandlers: () => {},
    bindModalQiblaLauncher: () => {},
    setSvgIcon: () => {},
    syncReaderSaveButton: () => {},
    syncTypographyControlsUI: () => {},
    showResumeChipIfEligible: () => {},
    $: (sel) => {
      if (sel === "#readerBody") return readerBodyEl;
      if (sel === "#readerGuideBody") return readerGuideBodyEl;
      if (sel === "#readerGuideBtn") return { hidden: false, setAttribute: () => {} };
      if (sel === "#readerGuideTitle") return { innerHTML: "" };
      if (sel === "#readerCopyBtn") return { hidden: false };
      if (sel === "#readerScroll") return { scrollTop: 0 };
      if (sel === "#readerScrollTopBtn") return { hidden: true };
      return null;
    },
    getMergedItem: (it) => it,
    moduleExports: null,
  };

  const code = `
    ${html.slice(predStart, predEnd)}
    ${html.slice(accStart, accEnd)}
    ${html.slice(provStart, provEnd)}
    ${html.slice(readerStart, readerEnd)}
    moduleExports = {
      isPublishablePractice,
      isPendingTextPractice,
      isDisplayablePractice,
      comparePendingOrder,
      isStructuralNote,
      hasArabicText,
      getFadilaHeading,
      getItemSteps,
      getAccordionItems,
      getItemAccordionCount,
      buildAccordionHtml,
      renderReaderItemContent,
      getLastBody: () => { return $("#readerBody").innerHTML; },
      getLastGuideBody: () => { return $("#readerGuideBody").innerHTML; },
      getState: () => state
    };
  `;
  vm.runInNewContext(code, sandbox);
  return sandbox.moduleExports;
}

test("validate_catalog.py --check-split exits 0 with valid entry_kind, content_status, and zero blank fadila", () => {
  const res = runCatalogValidator(["--check-split"]);
  assert.equal(res.status, 0, `Expected exit 0, got ${res.status}: ${res.stdout}\n${res.stderr}`);
  const report = JSON.parse(res.stdout);
  assert.equal(report.ok, true);
  assert.equal(report.error_count, 0);
  assert.equal(report.summary.total, 696);
  assert.equal(report.summary.entry_kind_counts.structural_note, 4);
  assert.equal(report.summary.entry_kind_counts.practice, 692);
  assert.equal(report.summary.content_status_counts.complete, 696);
  assert.equal(report.summary.content_status_counts.pending_text, 0);
  assert.equal(report.summary.publishable_practices, 692);
  assert.equal(report.summary.duplicate_publishable_titles, 0);
  assert.equal(report.summary.placeholder_main_practices, 0);
  assert.equal(report.summary.wave1_daily_weekly_pending, 0);
  assert.equal(report.summary.wave2_scheduled_pending, 0);
  assert.equal(report.summary.wave3_other_deeds_pending, 0);
  assert.equal(report.summary.boilerplate_guide_performance, 0);
  assert.equal(report.summary.duplicate_guide_performance, 0);
  assert.equal(report.summary.duplicate_guide_niyyah, 0);
  assert.equal(report.summary.duplicate_about, 0);
  assert.equal(report.summary.custom_guide_performance, 692);
  assert.equal(report.summary.custom_guide_niyyah, 692);
  assert.equal(report.summary.unique_about, 692);
  assert.equal(report.summary.fadila_populated, 692);
});

test("removed chapter divider stubs (202, 203, 206, 298) are absent and structural notes (2, 197, 216, 331) have no guide", () => {
  const byId = new Map(fullDataset.map((it) => [it.id, it]));
  const idxById = new Map(indexDataset.map((it) => [it.id, it]));

  for (const removedId of [202, 203, 206, 298]) {
    assert.equal(byId.has(removedId), false, `Stub id=${removedId} should be removed from mafatih_full.json`);
    assert.equal(idxById.has(removedId), false, `Stub id=${removedId} should be removed from mafatih_index.json`);
  }

  for (const snId of [2, 197, 216, 331]) {
    const item = byId.get(snId);
    assert.ok(item, `Missing structural_note id=${snId}`);
    assert.equal(item.entry_kind, "structural_note");
    assert.equal(idxById.get(snId)?.entry_kind, "structural_note");
    assert.equal(Object.prototype.hasOwnProperty.call(item, "guide"), false, `Structural note id=${snId} must not have guide`);
  }

  // Zero blank fadila strings remain anywhere in dataset
  for (const item of fullDataset) {
    if (Object.prototype.hasOwnProperty.call(item, "fadila")) {
      assert.ok(typeof item.fadila === "string" && item.fadila.trim().length > 0, `Blank fadila on id=${item.id}`);
    }
  }
});

test("all 38 Wave 1 daily and weekly entries have verified complete Arabic texts", () => {
  const byId = new Map(fullDataset.map((it) => [it.id, it]));
  const idxById = new Map(indexDataset.map((it) => [it.id, it]));
  const wave1Ids = [
    10, 11, 14, 17, 19, 20, 25, 38, 39, 44, 51, 304, 306, 364, 365,
    403, 409, 411, 413, 414, 425, 426, 427, 429, 430, 435, 436, 437,
    441, 459, 467, 480, 505, 549, 551, 554, 560, 574,
  ];

  for (const id of wave1Ids) {
    const item = byId.get(id);
    assert.ok(item, `Missing Wave 1 id=${id}`);
    assert.equal(item.entry_kind, "practice");
    assert.equal(item.content_status, "complete");
    assert.equal(idxById.get(id)?.content_status, "complete");
    assert.ok(typeof item.arabic_text === "string" && item.arabic_text.trim().length > 40, `Expected full Arabic text for id=${id}`);
  }

  // Zero daily/weekly practices remain pending_text
  const dailyWeeklyTemporals = new Set(["يومي / أوقات اليوم", "أسبوعي / أيام الأسبوع"]);
  const pendingDailyWeekly = fullDataset.filter(
    (it) => it.entry_kind === "practice" && dailyWeeklyTemporals.has(it.temporal) && it.content_status !== "complete"
  );
  assert.equal(pendingDailyWeekly.length, 0, `Unexpected pending daily/weekly entries: ${pendingDailyWeekly.map((x) => x.id).join(", ")}`);
});

test("Wave 2 scheduled occasions (annual & monthly) and Wave 3 other deeds (including flagships) are 100% complete", () => {
  const byId = new Map(fullDataset.map((it) => [it.id, it]));
  const idxById = new Map(indexDataset.map((it) => [it.id, it]));

  const wave2CoreIds = [106, 113, 142, 159, 207, 208, 209, 235, 260, 262, 268, 372];
  const wave3FlagshipIds = [57, 63, 77, 93, 309];

  for (const id of [...wave2CoreIds, ...wave3FlagshipIds]) {
    const item = byId.get(id);
    assert.ok(item, `Missing Wave 2/3 flagship id=${id}`);
    assert.equal(item.entry_kind, "practice");
    assert.equal(item.content_status, "complete");
    assert.equal(idxById.get(id)?.content_status, "complete");
    assert.ok(typeof item.arabic_text === "string" && item.arabic_text.trim().length > 40, `Expected full Arabic text for id=${id}`);
  }

  // Zero scheduled occasions (annual/monthly) remain pending_text
  const scheduledTemporals = new Set(["سنوي / أشهر محددة", "شهري (كل شهر)"]);
  const pendingScheduled = fullDataset.filter(
    (it) => it.entry_kind === "practice" && scheduledTemporals.has(it.temporal) && it.content_status !== "complete"
  );
  assert.equal(pendingScheduled.length, 0, `Unexpected pending Wave 2 entries: ${pendingScheduled.map((x) => x.id).join(", ")}`);

  // Zero undated practices (أعمال أخرى) remain pending_text
  const pendingOther = fullDataset.filter(
    (it) => it.entry_kind === "practice" && it.temporal === "بدون تاريخ أو وقت محدد" && it.content_status !== "complete"
  );
  assert.equal(pendingOther.length, 0, `Unexpected pending Wave 3 entries: ${pendingOther.map((x) => x.id).join(", ")}`);
});

test("validate_catalog.py rejects empty fadila, missing entry_kind, complete without text, and structural_note with guide", () => {
  const cases = [
    {
      name: "empty fadila string",
      expectedCategory: "empty_fadila",
      mutate: (items) => {
        items.find((x) => x.id === 10).fadila = "";
      },
    },
    {
      name: "invalid entry_kind",
      expectedCategory: "invalid_entry_kind",
      mutate: (items) => {
        items.find((x) => x.id === 10).entry_kind = "heading";
      },
    },
    {
      name: "complete status with empty arabic_text",
      expectedCategory: "complete_without_text",
      mutate: (items) => {
        const it = items.find((x) => x.id === 10);
        it.content_status = "complete";
        it.arabic_text = "   ";
      },
    },
    {
      name: "structural_note carrying worship guide",
      expectedCategory: "structural_note_has_guide",
      mutate: (items) => {
        items.find((x) => x.id === 2).guide = { waking: "test" };
      },
    },
    {
      name: "pending Wave 1 daily/weekly practice",
      expectedCategory: "wave1_daily_weekly_incomplete",
      mutate: (items) => {
        const it = items.find((x) => x.id === 304);
        it.content_status = "pending_text";
        it.arabic_text = "";
      },
    },
    {
      name: "pending Wave 2 scheduled practice",
      expectedCategory: "wave2_scheduled_incomplete",
      mutate: (items) => {
        const it = items.find((x) => x.id === 142);
        it.content_status = "pending_text";
        it.arabic_text = "";
      },
    },
    {
      name: "pending Wave 3 other-deeds practice",
      expectedCategory: "wave3_other_deeds_incomplete",
      mutate: (items) => {
        const it = items.find((x) => x.id === 63);
        it.content_status = "pending_text";
        it.arabic_text = "";
      },
    },
    {
      name: "duplicate publishable practice title",
      expectedCategory: "duplicate_publishable_title",
      mutate: (items) => {
        const a = items.find((x) => x.id === 10);
        const b = items.find((x) => x.id === 11);
        b.title = a.title;
      },
    },
    {
      name: "placeholder main='عام' on practice entry",
      expectedCategory: "placeholder_main_heading",
      mutate: (items) => {
        items.find((x) => x.id === 204).main = "عام";
      },
    },
    {
      name: "2-rak'ah boilerplate on multi-rak'ah prayer",
      expectedCategory: "boilerplate_prayer_conflict",
      mutate: (items) => {
        items.find((x) => x.id === 35).guide.performance =
          "الركعة الأولى: تكبيرة الإحرام، ثم الفاتحة والسورة، ثم الركوع والاعتدال، ثم السجدتين، ثم القيام. الركعة الثانية: الفاتحة والسورة، ثم القنوت قبل الركوع، ثم الركوع والاعتدال، ثم السجدتين، ثم الجلوس للتشهد والتسليم.";
      },
    },
    {
      name: "after_ziyarah on non-ziyarah type",
      expectedCategory: "after_ziyarah_on_non_ziyarah",
      mutate: (items) => {
        items.find((x) => x.id === 249).after_ziyarah = "دعاء تجريبي";
      },
    },
    {
      name: "Persian char in guide.performance",
      expectedCategory: "persian_char_guide",
      mutate: (items) => {
        items.find((x) => x.id === 10).guide.performance = "قراءة پاک";
      },
    },
    {
      name: "Persian char in about",
      expectedCategory: "persian_char_about",
      mutate: (items) => {
        items.find((x) => x.id === 10).about = "وصف پاک";
      },
    },
    {
      name: "Persian char in after_ziyarah",
      expectedCategory: "persian_char_after_ziyarah",
      mutate: (items) => {
        items.find((x) => x.type === "زيارات وإذن دخول ووداع" && x.after_ziyarah).after_ziyarah = "زيارة پاک";
      },
    },
    {
      name: "Legacy boilerplate guide.performance template",
      expectedCategory: "boilerplate_guide_performance",
      mutate: (items) => {
        items.find((x) => x.id === 10).guide.performance =
          "قراءة النص الوارد بتدبر وخشوع وتأنٍ، مع استحضار المعاني والتوسل إلى الله تعالى بالقبول.";
      },
    },
    {
      name: "Duplicate guide.performance across two practices",
      expectedCategory: "duplicate_guide_performance",
      mutate: (items) => {
        const a = items.find((x) => x.id === 10);
        const b = items.find((x) => x.id === 11);
        b.guide.performance = a.guide.performance;
      },
    },
    {
      name: "Missing guide.niyyah on practice",
      expectedCategory: "missing_guide_niyyah",
      mutate: (items) => {
        delete items.find((x) => x.id === 10).guide.niyyah;
      },
    },
    {
      name: "Duplicate guide.niyyah across two practices",
      expectedCategory: "duplicate_guide_niyyah",
      mutate: (items) => {
        const a = items.find((x) => x.id === 10);
        const b = items.find((x) => x.id === 11);
        b.guide.niyyah = a.guide.niyyah;
      },
    },
    {
      name: "Duplicate about across two practices",
      expectedCategory: "duplicate_about",
      mutate: (items) => {
        const a = items.find((x) => x.id === 10);
        const b = items.find((x) => x.id === 11);
        b.about = a.about;
      },
    },
    {
      name: "Persian char in fadila",
      expectedCategory: "persian_char_fadila",
      mutate: (items) => {
        items.find((x) => x.id === 10).fadila = "فضيلة پاک";
      },
    },
  ];

  for (const tc of cases) {
    const res = withMutatedDataset(tc.mutate);
    assert.notEqual(res.status, 0, `Expected non-zero exit for: ${tc.name}`);
    const report = JSON.parse(res.stdout);
    const categories = new Set(report.errors.map((e) => e.category));
    assert.ok(
      categories.has(tc.expectedCategory),
      `Expected '${tc.expectedCategory}' for ${tc.name}, got: ${[...categories].join(", ")}`
    );
  }
});

test("index.html filters non-publishable items, skips Wudu/niyyah on structural notes, guards empty text, and uses type-aware fadila headings", () => {
  const h = loadModalHelpersFromIndexHtml();
  const byId = new Map(fullDataset.map((it) => [it.id, it]));

  // 1. isPublishablePractice filtering
  assert.equal(h.isPublishablePractice(byId.get(10)), true);
  assert.equal(h.isPublishablePractice(byId.get(2)), false); // structural_note
  for (const flagshipId of [57, 63, 77, 106, 113, 142, 159, 309]) {
    assert.equal(h.isPublishablePractice(byId.get(flagshipId)), true, `Expected flagship id=${flagshipId} to be publishable`);
  }
  const syntheticPendingEntry = { ...byId.get(10), content_status: "pending_text", arabic_text: "" };
  assert.equal(h.isPublishablePractice(syntheticPendingEntry), false);
  assert.equal(h.isPendingTextPractice(syntheticPendingEntry), true);
  assert.equal(h.isDisplayablePractice(syntheticPendingEntry), true);
  assert.equal(h.isDisplayablePractice(byId.get(10)), true);
  for (const snId of [2, 197, 216, 331]) {
    assert.equal(h.isDisplayablePractice(byId.get(snId)), false, `structural_note id=${snId} must not be displayable`);
    assert.equal(h.isPendingTextPractice(byId.get(snId)), false, `structural_note id=${snId} must not be pending practice`);
  }
  assert.equal(h.isDisplayablePractice({ ...byId.get(10), content_status: "draft" }), false);

  // 2. Type-aware fadila headings
  assert.equal(h.getFadilaHeading("صلوات ركعتية"), "فضيلة هذه الصلاة");
  assert.equal(h.getFadilaHeading("أدعية"), "فضيلة هذا الدعاء");
  assert.equal(h.getFadilaHeading("زيارات وإذن دخول ووداع"), "فضيلة هذه الزيارة");
  assert.equal(h.getFadilaHeading("صلوات على المعصومين"), "فضيلة هذه الصلوات");
  assert.equal(h.getFadilaHeading("مناجاة"), "فضيلة هذه المناجاة");
  assert.equal(h.getFadilaHeading("نوع غير معروف"), "فضيلة هذا العمل");

  // 3. buildAccordionHtml respects includeWudu option
  const sampleSteps = [
    { title: "الخطوة الأولى", text: "نص ١" },
    { title: "الخطوة الثانية", text: "نص ٢" },
  ];
  const withWudu = h.buildAccordionHtml(sampleSteps, { done: false, steps: [] }, { includeWudu: true });
  const withoutWudu = h.buildAccordionHtml(sampleSteps, { done: false, steps: [] }, { includeWudu: false });
  assert.match(withWudu, /الوضوء الكامل خطوة بخطوة/);
  assert.doesNotMatch(withoutWudu, /الوضوء الكامل خطوة بخطوة/);

  // 4. structural_note reader skips Wudu, niyyah, and worship accordions
  const note = byId.get(2);
  h.renderReaderItemContent(note, null, "1448-01-01");
  const noteHtml = h.getLastBody();
  assert.match(noteHtml, /dlg-desc/);
  assert.match(noteHtml, /arabic-box/);
  assert.match(noteHtml, /المصدر والتخريج/);
  assert.doesNotMatch(noteHtml, /الوضوء الكامل/);
  assert.doesNotMatch(noteHtml, /النية واستقبال القبلة/);
  assert.doesNotMatch(noteHtml, /acc-list/);
  assert.equal(h.getLastGuideBody(), "");
  assert.equal(h.getState().activeReader.totalSteps, 0);

  // 5. Empty-text practice suppresses contradictory "قراءة النص الوارد" and shows honest pending-text notice
  h.renderReaderItemContent(syntheticPendingEntry, null, "1448-01-01");
  const pendingHtml = h.getLastBody();
  assert.doesNotMatch(pendingHtml, /قراءة النص الوارد/);
  assert.match(pendingHtml, /pending-text-notice/);
  assert.match(pendingHtml, /قيد التحقيق والإضافة/);
  assert.doesNotMatch(pendingHtml, /arabic-box/);

  // 6. Populated fadila renders under type-appropriate heading (not hardcoded prayer label for a dua)
  const duaWithFadila = { ...byId.get(10), fadila: "روي في فضل هذا الدعاء ثواب عظيم." };
  const duaSteps = h.getItemSteps(duaWithFadila);
  assert.equal(duaSteps[0].title, "فضيلة هذا الدعاء");

  // 7. getItemSteps suppresses generic boilerplate guide.performance while preserving authored custom performance
  const unauthoredBoilerplate = {
    ...byId.get(54),
    guide: {
      performance: "الركعة الأولى: تكبيرة الإحرام، ثم الفاتحة والسورة، ثم الركوع والاعتدال، ثم السجدتين، ثم القيام. الركعة الثانية: الفاتحة والسورة، ثم القنوت قبل الركوع، ثم الركوع والاعتدال، ثم السجدتين، ثم الجلوس للتشهد والتسليم.",
    },
  };
  const suppressedPerf = h.getItemSteps(unauthoredBoilerplate).find((s) => s.title === "كيفية الأداء");
  assert.ok(suppressedPerf, "Expected كيفية الأداء step");
  assert.doesNotMatch(suppressedPerf.text, /الركعة الأولى/, "Boilerplate 2-rak'ah text must be suppressed");
  assert.match(suppressedPerf.text, /قيد التحقيق والمراجعة/, "Expected neutral pending-guidance notice");

  // Custom authored multi-rak'ah and funeral prayers render their exact entry-specific steps
  const jafarSteps = h.getItemSteps(byId.get(35)).find((s) => s.title === "كيفية الأداء");
  assert.match(jafarSteps.text, /أربع ركعات/, "Salat Ja'far al-Tayyar must show 4-rak'ah steps");
  const funeralSteps = h.getItemSteps(byId.get(342)).find((s) => s.title === "كيفية الأداء");
  assert.match(funeralSteps.text, /خمس تكبيرات/, "Funeral prayer id=342 must show 5-takbir steps");

  // 8. Zero non-ziyarah entries carry after_ziyarah
  for (const id of [213, 228, 230, 249, 250, 264, 266, 270, 285, 287, 300, 305, 375, 380, 381]) {
    assert.equal(Object.prototype.hasOwnProperty.call(byId.get(id), "after_ziyarah"), false, `id=${id} must omit after_ziyarah`);
  }
});

test("calendar views surface pending_text scheduled practices sorted after complete ones, mark dots, exclude structural_note, and render reader fallback", () => {
  const html = loadAppSources().combined;
  const predStart = html.indexOf("function isPublishablePractice(");
  const predEnd = html.indexOf("function resolveAnchorTime(");
  const searchStart = html.indexOf("function normAr(");
  const searchEnd = html.indexOf("function renderDataPending(");
  const calStart = html.indexOf("function matchesCalendarRule(");
  const calEnd = html.indexOf("const debouncedRenderDayOccasions =");
  const cardStart = html.indexOf("function createLibCard(");
  const cardEnd = html.indexOf("function buildNiyyahText(");
  const provStart = html.indexOf("function renderVerificationBadgeHtml(");
  const provEnd = html.indexOf("function openStationModal(");
  const readerStart = html.indexOf("function renderReaderItemContent(");
  const readerEnd = html.indexOf("async function openItemReader(");

  assert.ok(predStart !== -1 && predEnd > predStart);
  assert.ok(searchStart !== -1 && searchEnd > searchStart);
  assert.ok(calStart !== -1 && calEnd > calStart);
  assert.ok(cardStart !== -1 && cardEnd > cardStart);
  assert.ok(provStart !== -1 && provEnd > provStart);
  assert.ok(readerStart !== -1 && readerEnd > readerStart);

  function makeEl(tag) {
    let htmlVal = "";
    return {
      tagName: tag.toUpperCase(),
      className: "",
      type: "",
      textContent: "",
      hidden: false,
      scrollTop: 0,
      dataset: {},
      attrs: {},
      children: [],
      onclick: null,
      get innerHTML() { return htmlVal; },
      set innerHTML(v) { htmlVal = String(v); this.children = []; },
      setAttribute(k, v) { this.attrs[k] = v; },
      appendChild(c) { this.children.push(c); return c; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
    };
  }

  const domMap = {
    "#calMonthTitle": makeEl("div"),
    "#calGrid": makeEl("div"),
    "#dayOccTitle": makeEl("div"),
    "#dayOccList": makeEl("div"),
    "#readerBody": makeEl("div"),
    "#readerCopyBtn": makeEl("button"),
    "#readerGuideBtn": makeEl("button"),
    "#readerGuideTitle": makeEl("div"),
    "#readerGuideBody": makeEl("div"),
    "#readerScroll": makeEl("div"),
    "#readerScrollTopBtn": makeEl("button"),
  };

  const completeScheduled = {
    id: 9001,
    title: "عمل يوم النصف من رجب المكتمل",
    type: "أدعية",
    main: "أعمال شهر رجب",
    book: "الباب الثاني",
    temporal: "سنوي / أشهر محددة",
    entry_kind: "practice",
    content_status: "complete",
    arabic_text: "اللهم صل على محمد وآل محمد",
    execution_window: {
      recurrence: "annual",
      hijri_month: 7,
      hijri_day: 15,
      label_ar: "يُؤتى به في منتصف شهر رجب.",
    },
  };
  const pendingScheduledSameDay = {
    id: 9002,
    title: "عمل يوم النصف من رجب قيد التحقيق",
    type: "زيارات وإذن دخول ووداع",
    main: "أعمال شهر رجب",
    book: "الباب الثاني",
    temporal: "سنوي / أشهر محددة",
    entry_kind: "practice",
    content_status: "pending_text",
    arabic_text: "",
    after_ziyarah: "اللهم إني أسألك بحق هذا اليوم المبارك.",
    guide: {
      performance: "قراءة النص الوارد بتوجه وخشوع.",
    },
    execution_window: {
      recurrence: "annual",
      hijri_month: 7,
      hijri_day: 15,
      label_ar: "يُستحب أداؤه في اليوم الخامس عشر من رجب.",
    },
  };
  const pendingScheduledOnlyDay = {
    id: 9003,
    title: "عمل ليلة الرغائب قيد التحقيق",
    type: "صلوات ركعتية",
    main: "أعمال شهر رجب",
    book: "الباب الثاني",
    temporal: "سنوي / أشهر محددة",
    entry_kind: "practice",
    content_status: "pending_text",
    arabic_text: "",
    execution_window: {
      recurrence: "annual",
      hijri_month: 7,
      hijri_day: 20,
      label_ar: "يُؤتى به في العشرين من رجب.",
    },
  };
  const structuralScheduled = {
    ...fullDataset.find((x) => x.id === 2),
    execution_window: {
      recurrence: "annual",
      hijri_month: 7,
      hijri_day: 15,
      label_ar: "ملاحظة هيكلية",
    },
  };

  // Put pending before complete in raw array to verify sorting puts complete first
  const items = [structuralScheduled, pendingScheduledSameDay, completeScheduled, pendingScheduledOnlyDay];
  const sandbox = {
    domMap,
    WUDU_STEPS: ["النية", "غسل الوجه", "غسل اليدين", "مسح الرأس والقدمين"],
    HIJRI_MONTHS: ["محرم", "صفر", "ربيع الأول", "ربيع الثاني", "جمادى الأولى", "جمادى الآخرة", "رجب", "شعبان", "رمضان", "شوال", "ذو القعدة", "ذو الحجة"],
    DOW_NAMES: ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"],
    CAL_GREG_FMT: { format: () => "15 Jan" },
    dayMatchCache: new Map(),
    itemDetailCache: new Map(),
    state: {
      data: items,
      dataLoaded: true,
      calendarSchedule: null,
      bookmarks: [],
      hijri: { year: 1448, month: 7, day: 15 },
      viewHijri: { year: 1448, month: 7, day: 1 },
      selectedDay: { year: 1448, month: 7, day: 15 },
      calSearch: "",
      activeReader: null,
    },
    $: (sel) => domMap[sel] || makeEl("div"),
    document: { createElement: makeEl },
    hijriToGregorian: (_y, _m, d) => new Date(2027, 0, d),
    monthLen: () => 30,
    getHijriDateKey: ({ year, month, day }) => `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    getDateCompletedCount: () => 0,
    getItemProgress: () => ({ done: false, steps: [] }),
    renderProgressBadgeHtml: () => "",
    getCompletionAriaLabel: (t) => t,
    ic: (name, cls = "") => `<svg class="ms ${cls}" data-ic="${name}"></svg>`,
    openItemModal: () => {},
    toggleItemCompleteAll: () => ({ done: false }),
    syncProgressViews: () => {},
    toast: () => {},
    announceStatus: () => {},
    renderDataPending: () => {},
    debouncedRenderDayOccasions: { cancel: () => {} },
    getItemReadingTextLength: () => 0,
    buildModalProgressBarHtml: (_p, total) => `<div class="dlg-prog-bar" data-total="${total}"></div>`,
    bindModalChecklistHandlers: () => {},
    bindModalQiblaLauncher: () => {},
    bindOptionalWuduHandlers: () => {},
    renderOptionalWuduHtml: () => "",
    setSvgIcon: () => {},
    syncReaderSaveButton: () => {},
    syncTypographyControlsUI: () => {},
    showResumeChipIfEligible: () => {},
    openReaderGuideSheet: () => {},
    moduleExports: null,
  };

  const accStart = html.indexOf("function getItemDesc(");
  const accEnd = html.indexOf("function buildModalProgressBarHtml(");
  const code = `
    ${html.slice(predStart, predEnd)}
    ${html.slice(searchStart, searchEnd)}
    ${html.slice(calStart, calEnd)}
    ${html.slice(cardStart, cardEnd)}
    ${html.slice(accStart, accEnd)}
    ${html.slice(provStart, provEnd)}
    ${html.slice(readerStart, readerEnd)}
    moduleExports = {
      state,
      domMap,
      precomputeSearchFields,
      getDayMatches,
      renderCalendar,
      renderDayOccasions,
      renderReaderItemContent,
    };
  `;
  vm.runInNewContext(code, sandbox);
  const rt = sandbox.moduleExports;
  rt.precomputeSearchFields(items);

  // 1. getDayMatches includes pending_text sorted after complete and excludes structural_note
  const day15 = rt.getDayMatches(1448, 7, 15);
  assert.deepEqual(Array.from(day15.items, (x) => x.id), [9001, 9002]);

  // 2. renderCalendar marks dots for day 15 and pending-only day 20
  rt.renderCalendar();
  const cells = rt.domMap["#calGrid"].children.filter((c) => c.dataset && c.dataset.dateKey);
  const cell15 = cells.find((c) => c.dataset.dateKey === "1448-07-15");
  const cell20 = cells.find((c) => c.dataset.dateKey === "1448-07-20");
  assert.ok(cell15 && cell15.className.includes("has-occasion"), "Expected occasion dot on 15 Rajab");
  assert.ok(cell20 && cell20.className.includes("has-occasion"), "Expected occasion dot on pending-only 20 Rajab");
  assert.match(cell20.innerHTML, /occ-dot/);

  // 3. renderDayOccasions renders complete first without pending badge, then pending with badge
  rt.renderDayOccasions();
  const dayCards = rt.domMap["#dayOccList"].children;
  assert.equal(dayCards.length, 2);
  assert.match(dayCards[0].children[0].innerHTML, /عمل يوم النصف من رجب المكتمل/);
  assert.doesNotMatch(dayCards[0].children[0].innerHTML, /النص قيد التحقيق/);
  assert.match(dayCards[1].children[0].innerHTML, /عمل يوم النصف من رجب قيد التحقيق/);
  assert.match(dayCards[1].children[0].innerHTML, /النص قيد التحقيق/);

  // 4. Calendar search surfaces pending entries sorted after complete and excludes structural_note
  rt.state.calSearch = "رجب";
  rt.renderDayOccasions();
  const searchCards = rt.domMap["#dayOccList"].children;
  assert.equal(searchCards.length, 3);
  assert.match(searchCards[0].children[0].innerHTML, /المكتمل/);
  assert.match(searchCards[1].children[0].innerHTML, /النص قيد التحقيق/);
  assert.match(searchCards[2].children[0].innerHTML, /ليلة الرغائب/);
  assert.match(searchCards[2].children[0].innerHTML, /النص قيد التحقيق/);

  // 5. renderReaderItemContent on pending_text entry shows timing, after_ziyarah, open prep-disclosure, pending-text-notice, and omits arabic-box
  rt.renderReaderItemContent(pendingScheduledSameDay, null, "1448-07-15");
  const readerHtml = rt.domMap["#readerBody"].innerHTML;
  assert.match(readerHtml, /pending-text-notice/);
  assert.match(readerHtml, /يُستحب أداؤه في اليوم الخامس عشر من رجب/);
  assert.match(readerHtml, /after-ziyarah-box/);
  assert.match(readerHtml, /اللهم إني أسألك بحق هذا اليوم المبارك/);
  assert.match(readerHtml, /<details class="prep-disclosure" id="readerPrepDisclosure" open>/);
  assert.doesNotMatch(readerHtml, /arabic-box/);
  assert.doesNotMatch(readerHtml, /قراءة النص الوارد/);
});

test("ingest_arabic_texts.py deterministically merges valid batches and rejects empty text, Persian chars/prose, and unapproved fields", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "amli-ingest-"));
  const tmpData = path.join(tmpDir, "mafatih_full.json");
  const tmpBatch = path.join(tmpDir, "batch.json");
  try {
    const sampleItems = JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));
    const target = sampleItems.find((x) => x.id === 63);
    target.content_status = "pending_text";
    target.arabic_text = "";
    fs.writeFileSync(tmpData, JSON.stringify(sampleItems, null, 2), "utf8");

    // 1. Valid ingestion flips content_status to complete
    fs.writeFileSync(
      tmpBatch,
      JSON.stringify([{ id: 63, arabic_text: "بِسْمِ اللَّهِ الرَّحْمَنِ الرَّحِيمِ اللَّهُمَّ إِنِّي أَسْأَلُكَ وَأَتَوَجَّهُ إِلَيْكَ." }]),
      "utf8"
    );
    const okRes = spawnSync("python3", [INGEST_SCRIPT, "--data", tmpData, "--batch", tmpBatch, "--json"], {
      cwd: ROOT,
      encoding: "utf8",
    });
    assert.equal(okRes.status, 0, `Expected exit 0, got ${okRes.status}: ${okRes.stdout}\n${okRes.stderr}`);
    const okReport = JSON.parse(okRes.stdout);
    assert.equal(okReport.ok, true);
    assert.equal(okReport.summary.flipped_to_complete, 1);
    const merged = JSON.parse(fs.readFileSync(tmpData, "utf8")).find((x) => x.id === 63);
    assert.equal(merged.content_status, "complete");
    assert.match(merged.arabic_text, /أَسْأَلُكَ/);

    // 2. Reject invalid batches without mutating data
    const invalidCases = [
      { name: "empty text", category: "empty_arabic_text", payload: [{ id: 63, arabic_text: "   " }] },
      { name: "Persian character", category: "persian_char_arabic_text", payload: [{ id: 63, arabic_text: "دعاء پاک" }] },
      { name: "Persian prose", category: "persian_arabic_text", payload: [{ id: 63, arabic_text: "دعاء بخوان" }] },
      { name: "unapproved field", category: "unapproved_fields", payload: [{ id: 63, arabic_text: "اللهم صل على محمد", rogue: true }] },
      { name: "verified without citations", category: "verified_without_citations", payload: [{ id: 63, arabic_text: "اللهم صل على محمد", verification_status: "verified", citations: [] }] },
    ];

    for (const tc of invalidCases) {
      fs.writeFileSync(tmpBatch, JSON.stringify(tc.payload), "utf8");
      const badRes = spawnSync("python3", [INGEST_SCRIPT, "--data", tmpData, "--batch", tmpBatch, "--json"], {
        cwd: ROOT,
        encoding: "utf8",
      });
      assert.notEqual(badRes.status, 0, `Expected non-zero exit for ${tc.name}`);
      const badReport = JSON.parse(badRes.stdout);
      const cats = new Set(badReport.errors.map((e) => e.category));
      assert.ok(cats.has(tc.category), `Expected '${tc.category}' for ${tc.name}, got ${[...cats].join(", ")}`);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("all publishable practices have unique titles, no placeholder main='عام', aligned ID 371 provenance, and index gzipped size <= 28 KB", () => {
  const seenTitles = new Map();
  const byId = new Map(fullDataset.map((it) => [it.id, it]));

  for (const it of fullDataset) {
    if (it.entry_kind === "practice") {
      assert.notEqual(
        (it.main || "").trim(),
        "عام",
        `Practice id=${it.id} must not have placeholder main='عام'`
      );
      if (it.content_status === "complete") {
        const title = (it.title || "").trim();
        assert.ok(title.length > 0, `Practice id=${it.id} must have a non-empty title`);
        assert.equal(
          seenTitles.has(title),
          false,
          `Duplicate publishable title '${title}' on id=${it.id} (first seen on id=${seenTitles.get(title)})`
        );
        seenTitles.set(title, it.id);
      }
    }
  }

  // Structural notes titled 'المقدمة' (IDs 2, 197, 216, 331) remain exempt
  for (const snId of [2, 197, 216, 331]) {
    assert.equal(byId.get(snId)?.entry_kind, "structural_note");
  }

  // ID 371 has aligned book/part and non-placeholder main
  const item371 = byId.get(371);
  assert.equal(item371.book, "الخاتمة ٢: آداب الموت والعوذات");
  assert.equal(item371.part, "الخاتمة - القسم الثاني");
  assert.notEqual(item371.main, "عام");

  // Gzipped mafatih_index.json stays within the 28 KB budget
  const indexRaw = fs.readFileSync(path.join(ROOT, "data", "mafatih_index.json"));
  const indexGzip = zlib.gzipSync(indexRaw, { level: 9 });
  assert.ok(
    indexGzip.length <= 28000,
    `Expected data/mafatih_index.json gzipped <= 28000 B, got ${indexGzip.length} B`
  );
});
