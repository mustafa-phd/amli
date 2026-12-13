import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import fullDataset from "../data/mafatih_full.json" with { type: "json" };
import indexDataset from "../data/mafatih_index.json" with { type: "json" };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA_PATH = path.join(ROOT, "data", "mafatih_full.json");
const INDEX_HTML_PATH = path.join(ROOT, "index.html");
const VALIDATOR_SCRIPT = path.join(ROOT, "scripts", "validate_when_tags.py");
const ILLNESS_CHAPTER = "أدعية وعوذات الآلام والأسقام وعلل الأعضاء والحمى وغيرها";
const ILLNESS_SHELF = "أدعية الآلام والأسقام";

function runValidator(extraArgs = []) {
  return spawnSync("python3", [VALIDATOR_SCRIPT, "--json", ...extraArgs], {
    cwd: ROOT,
    encoding: "utf8",
  });
}

function withMutatedDataset(mutateFn) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "amli-shelves-"));
  const tmpFile = path.join(tmpDir, "mafatih_full.json");
  try {
    const items = JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));
    mutateFn(items);
    fs.writeFileSync(tmpFile, JSON.stringify(items), "utf8");
    return runValidator(["--data", tmpFile]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function loadOtherDeedsHelpersFromIndexHtml(items) {
  const html = fs.readFileSync(INDEX_HTML_PATH, "utf8");
  const predStart = html.indexOf("function isPublishablePractice(");
  const predEnd = html.indexOf("function resolveAnchorTime(");
  const searchStart = html.indexOf("function normAr(");
  const searchEnd = html.indexOf("function renderDataPending(");
  const tagsStart = html.indexOf("function getOtherTags(");
  const tagsEnd = html.indexOf("function selectOtherTag(");
  const renderStart = html.indexOf("function renderOtherDeeds(");
  const renderEnd = html.indexOf("const debouncedRenderOtherDeeds =");
  const cardStart = html.indexOf("function createLibCard(");
  const cardEnd = html.indexOf("function buildNiyyahText(");
  const timingStart = html.indexOf("const RECURRENCE_LABELS_AR =");
  const timingEnd = html.indexOf("function renderItemModalContent(");

  assert.ok(predStart !== -1 && predEnd > predStart, "Could not locate isPublishablePractice");
  assert.ok(searchStart !== -1 && searchEnd > searchStart, "Could not locate precomputeSearchFields");
  assert.ok(tagsStart !== -1 && tagsEnd > tagsStart, "Could not locate getOtherTags");
  assert.ok(renderStart !== -1 && renderEnd > renderStart, "Could not locate renderOtherDeeds");
  assert.ok(cardStart !== -1 && cardEnd > cardStart, "Could not locate createLibCard");
  assert.ok(timingStart !== -1 && timingEnd > timingStart, "Could not locate renderTimingSummaryHtml");

  function makeEl(tag) {
    let htmlVal = "";
    return {
      tagName: tag.toUpperCase(),
      className: "",
      type: "",
      get innerHTML() {
        return htmlVal;
      },
      set innerHTML(v) {
        htmlVal = String(v);
        this.children = [];
      },
      textContent: "",
      hidden: false,
      attrs: {},
      children: [],
      setAttribute(k, v) {
        this.attrs[k] = v;
      },
      appendChild(child) {
        this.children.push(child);
        return child;
      },
    };
  }

  const domMap = {
    "#otherGrid": makeEl("div"),
    "#otherResultCount": makeEl("span"),
    "#loadMoreOtherBtn": makeEl("button"),
  };

  const sandbox = {
    state: {
      data: items,
      dataLoaded: true,
      otherTag: "الكل",
      otherSearch: "",
      otherLimit: 500,
      hijri: { year: 1448, month: 7, day: 1 },
      timingWindows: null,
    },
    $: (sel) => domMap[sel] || makeEl("div"),
    document: { createElement: makeEl },
    getHijriDateKey: () => "1448-07-01",
    getItemAccordionCount: () => 1,
    getItemProgress: () => ({ done: false, steps: [] }),
    renderVerificationBadgeHtml: () => "",
    renderProgressBadgeHtml: () => "",
    renderDataPending: () => {},
    getCompletionAriaLabel: (t) => t,
    ic: () => "",
    openItemModal: () => {},
    toggleItemCompleteAll: () => ({ done: false }),
    syncProgressViews: () => {},
    toast: () => {},
    announceStatus: () => {},
    debounce: (fn) => {
      const wrapped = (...args) => fn(...args);
      wrapped.cancel = () => {};
      return wrapped;
    },
    moduleExports: null,
  };

  const code = `
    ${html.slice(predStart, predEnd)}
    ${html.slice(searchStart, searchEnd)}
    ${html.slice(tagsStart, tagsEnd)}
    ${html.slice(renderStart, renderEnd)}
    ${html.slice(cardStart, cardEnd)}
    ${html.slice(timingStart, timingEnd)}
    moduleExports = {
      state,
      domMap: { otherGrid: $("#otherGrid"), otherResultCount: $("#otherResultCount") },
      CANONICAL_SHELF_ORDER,
      getCanonicalShelf,
      isOtherDeedsItem,
      precomputeSearchFields,
      getOtherTags,
      renderOtherDeeds,
      createLibCard,
      getItemDesc,
      renderTimingSummaryHtml,
    };
  `;
  vm.runInNewContext(code, sandbox);
  return sandbox.moduleExports;
}

test("validate_when_tags.py --check-split exits 0 with zero errors and 0 when_tag fields across all 696 entries", () => {
  const res = runValidator(["--check-split"]);
  assert.equal(res.status, 0, `Expected exit 0, got ${res.status}: ${res.stdout}\n${res.stderr}`);
  const report = JSON.parse(res.stdout);
  assert.equal(report.ok, true);
  assert.equal(report.error_count, 0);
  assert.equal(report.summary.total, 696);
  assert.ok(
    report.summary.shelf_count >= 8 && report.summary.shelf_count <= 10,
    `Expected 8..10 shelves, got ${report.summary.shelf_count}`
  );
  assert.equal(report.summary.illness_shelf_count, 42);
});

test("no entry in mafatih_full.json or mafatih_index.json retains when_tag/when_tags or illness about boilerplate on unrelated entries", () => {
  for (const it of fullDataset) {
    assert.equal("when_tag" in it, false, `when_tag still present on fullDataset id=${it.id}`);
    assert.equal("when_tags" in it, false, `when_tags still present on fullDataset id=${it.id}`);
  }
  for (const it of indexDataset) {
    assert.equal("when_tag" in it, false, `when_tag still present on indexDataset id=${it.id}`);
    assert.equal("when_tags" in it, false, `when_tags still present on indexDataset id=${it.id}`);
    assert.equal(typeof it.book, "string", `Missing canonical book field on indexDataset id=${it.id}`);
  }

  const byId = new Map(fullDataset.map((it) => [it.id, it]));
  for (const id of [51, 38, 95, 96, 100]) {
    const it = byId.get(id);
    assert.ok(it, `Expected id=${id} to exist`);
    assert.doesNotMatch(it.about || "", /المرض|الحمى|الأسقام|الشفاء/, `id=${id} has illness boilerplate in about`);
  }
});

test("validate_when_tags.py rejects leftover when_tag, when_tags, and illness boilerplate regressions", () => {
  const cases = [
    {
      name: "legacy when_tag present",
      expectedCategory: "forbidden_when_tag",
      mutate(items) {
        items.find((x) => x.id === 51).when_tag = "عند المرض والحمى والألم";
      },
    },
    {
      name: "when_tags array present",
      expectedCategory: "forbidden_when_tags",
      mutate(items) {
        items.find((x) => x.id === 51).when_tags = ["عند المرض والحمى والألم"];
      },
    },
    {
      name: "illness boilerplate in about on non-illness entry",
      expectedCategory: "illness_about_boilerplate",
      mutate(items) {
        items.find((x) => x.id === 51).about = "دعاء يُقرأ عند المرض والحمى والألم.";
      },
    },
    {
      name: "supplication under آيات الاسم الأعظم chapter",
      expectedCategory: "misrouted_supplication_chapter",
      mutate(items) {
        const it = items.find((x) => x.id === 63);
        it.type = "أدعية";
        it.main = "آيات الاسم الأعظم";
      },
    },
  ];

  for (const c of cases) {
    const res = withMutatedDataset(c.mutate);
    assert.notEqual(res.status, 0, `Expected non-zero exit for ${c.name}`);
    const report = JSON.parse(res.stdout);
    assert.equal(report.ok, false);
    assert.ok(
      report.errors.some((e) => e.category === c.expectedCategory),
      `Expected category ${c.expectedCategory} for ${c.name}, got ${JSON.stringify(report.errors)}`
    );
  }
});

test("index.html canonical shelf derivation covers 100% of undated entries across 8-10 clean Arabic shelves", () => {
  const items = indexDataset.map((it) => ({ ...it }));
  const helpers = loadOtherDeedsHelpersFromIndexHtml(items);
  helpers.precomputeSearchFields(items);

  const tags = helpers.getOtherTags();
  assert.equal(tags[0].tag, "الكل");
  const shelves = tags.slice(1);
  assert.ok(shelves.length >= 8 && shelves.length <= 10, `Expected 8..10 shelves, got ${shelves.length}`);

  const persianRe = /[پچژگکی]|نماز/;
  let shelfSum = 0;
  for (const s of shelves) {
    assert.ok(s.tag.trim().length > 0, "Shelf label must be non-empty");
    assert.ok(!persianRe.test(s.tag), `Persian character or word in shelf label: ${s.tag}`);
    assert.ok(s.count > 0, `Shelf ${s.tag} must have positive count`);
    shelfSum += s.count;
  }
  assert.equal(shelfSum, tags[0].count, "Every undated entry must map to exactly one canonical shelf");

  // Illness shelf must contain ONLY entries from the canonical illness chapter
  helpers.state.otherTag = ILLNESS_SHELF;
  helpers.renderOtherDeeds();
  const illnessCards = helpers.domMap.otherGrid.children;
  const expectedPublishableIllness = items.filter(
    (it) => helpers.isOtherDeedsItem(it) && it.main === ILLNESS_CHAPTER
  );
  assert.equal(illnessCards.length, expectedPublishableIllness.length);
  assert.ok(illnessCards.length > 0, "Illness shelf must contain publishable illness entries");
  const illnessItems = items.filter((it) => helpers.isOtherDeedsItem(it) && helpers.getCanonicalShelf(it) === ILLNESS_SHELF);
  assert.equal(illnessItems.length, expectedPublishableIllness.length);
  for (const it of illnessItems) {
    assert.equal(it.main, ILLNESS_CHAPTER, `Non-illness entry id=${it.id} (${it.main}) in illness shelf`);
  }
  // Also verify every undated entry in mafatih_index.json (including pending) maps cleanly
  const allUndated = items.filter((it) => it.temporal === "بدون تاريخ أو وقت محدد");
  for (const it of allUndated) {
    const s = helpers.getCanonicalShelf(it);
    assert.ok(s && !persianRe.test(s), `Invalid shelf '${s}' for undated id=${it.id}`);
    if (s === ILLNESS_SHELF) {
      assert.equal(it.main, ILLNESS_CHAPTER, `Non-illness undated id=${it.id} mapped to illness shelf`);
    }
  }

  // Cards and modal helpers render clean canonical metadata with zero undefined or stray separators
  for (const it of items.filter((x) => helpers.isOtherDeedsItem(x))) {
    const card = helpers.createLibCard(it, false, true);
    const btnHtml = card.children[0].innerHTML;
    assert.ok(!btnHtml.includes("undefined"), `Card for id=${it.id} contains undefined`);
    assert.ok(!btnHtml.includes("• </div>") && !btnHtml.includes("> •"), `Card for id=${it.id} has stray bullet`);

    const desc = helpers.getItemDesc(it);
    assert.ok(desc.length > 0 && !desc.includes("undefined"), `getItemDesc for id=${it.id} invalid: ${desc}`);

    const timingHtml = helpers.renderTimingSummaryHtml(it);
    assert.ok(!timingHtml.includes("undefined"), `renderTimingSummaryHtml for id=${it.id} contains undefined`);
    assert.match(timingHtml, /القسم:/, `renderTimingSummaryHtml for id=${it.id} missing canonical section`);
  }

  // Fallback getItemDesc handles empty about cleanly using canonical main or shelf
  assert.equal(
    helpers.getItemDesc({ type: "أدعية", about: "", main: "في ذكر بعض الأدعية المشهورة", book: "الباب الأول: الأدعية والتعقيبات" }),
    "أدعية • في ذكر بعض الأدعية المشهورة."
  );
  assert.equal(
    helpers.getItemDesc({ type: "أدعية", about: "", main: "عام", book: "الخاتمة ٢: آداب الموت والعوذات" }),
    "أدعية • الأدعية المأثورة."
  );

  // IDs 61-62 stay under 'آيات الاسم الأعظم' -> 'خواص السور والآيات',
  // while the 12 supplications (IDs 63-67, 69, 71-76) route to 'الأدعية المأثورة'
  const byId = new Map(items.map((it) => [it.id, it]));
  for (const id of [61, 62]) {
    assert.equal(byId.get(id).main, "آيات الاسم الأعظم", `Expected id=${id} to keep main='آيات الاسم الأعظم'`);
    assert.equal(helpers.getCanonicalShelf(byId.get(id)), "خواص السور والآيات", `Expected id=${id} on خواص السور والآيات`);
  }
  for (const id of [63, 64, 65, 66, 67, 69, 71, 72, 73, 74, 75, 76]) {
    assert.notEqual(byId.get(id).main, "آيات الاسم الأعظم", `Supplication id=${id} must not have main='آيات الاسم الأعظم'`);
    assert.equal(helpers.getCanonicalShelf(byId.get(id)), "الأدعية المأثورة", `Expected supplication id=${id} on الأدعية المأثورة`);
  }
});

test("validate_when_tags.py --check-split rejects title parity drift between mafatih_full.json and mafatih_index.json", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "amli-title-parity-"));
  const tmpIdx = path.join(tmpDir, "mafatih_index.json");
  try {
    const idxItems = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "mafatih_index.json"), "utf8"));
    idxItems.find((x) => x.id === 63).title = "عنوان مختلف للاختبار";
    fs.writeFileSync(tmpIdx, JSON.stringify(idxItems), "utf8");
    const res = runValidator(["--check-split", "--index", tmpIdx]);
    assert.notEqual(res.status, 0, "Expected non-zero exit when mafatih_index.json title drifts");
    const report = JSON.parse(res.stdout);
    assert.ok(
      report.errors.some((e) => e.category === "split_field_mismatch" && e.id === 63 && e.message.includes("'title'")),
      `Expected split_field_mismatch on title for id=63, got ${JSON.stringify(report.errors)}`
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
