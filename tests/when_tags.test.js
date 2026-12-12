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
import taxonomy from "../data/when_tag_taxonomy.json" with { type: "json" };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA_PATH = path.join(ROOT, "data", "mafatih_full.json");
const INDEX_HTML_PATH = path.join(ROOT, "index.html");
const VALIDATOR_SCRIPT = path.join(ROOT, "scripts", "validate_when_tags.py");

function runValidator(extraArgs = []) {
  return spawnSync("python3", [VALIDATOR_SCRIPT, "--json", ...extraArgs], {
    cwd: ROOT,
    encoding: "utf8",
  });
}

function withMutatedDataset(mutateFn) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "amli-wt-"));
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
  const tagsStart = html.indexOf("function getOtherTags(");
  const tagsEnd = html.indexOf("function selectOtherTag(");
  const cardStart = html.indexOf("function createLibCard(");
  const cardEnd = html.indexOf("/* Accordion & Modal Checklist Builders */");

  assert.ok(predStart !== -1 && predEnd > predStart, "Could not locate isPublishablePractice");
  assert.ok(tagsStart !== -1 && tagsEnd > tagsStart, "Could not locate getOtherTags");
  assert.ok(cardStart !== -1 && cardEnd > cardStart, "Could not locate createLibCard");

  function makeEl(tag) {
    return {
      tagName: tag.toUpperCase(),
      className: "",
      type: "",
      innerHTML: "",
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

  const sandbox = {
    state: {
      data: items,
      hijri: { year: 1448, month: 7, day: 1 },
    },
    document: { createElement: makeEl },
    getHijriDateKey: () => "1448-07-01",
    getItemAccordionCount: () => 1,
    getItemProgress: () => ({ done: false, steps: [] }),
    renderVerificationBadgeHtml: () => "",
    renderProgressBadgeHtml: () => "",
    getCompletionAriaLabel: (t) => t,
    ic: () => "",
    openItemModal: () => {},
    toggleItemCompleteAll: () => ({ done: false }),
    syncProgressViews: () => {},
    toast: () => {},
    announceStatus: () => {},
    moduleExports: null,
  };

  const code = `
    ${html.slice(predStart, predEnd)}
    ${html.slice(tagsStart, tagsEnd)}
    ${html.slice(cardStart, cardEnd)}
    moduleExports = { getOtherTags, createLibCard };
  `;
  vm.runInNewContext(code, sandbox);
  return sandbox.moduleExports;
}

test("validate_when_tags.py --check-split exits 0 with zero errors across all 696 entries", () => {
  const res = runValidator(["--check-split"]);
  assert.equal(res.status, 0, `Expected exit 0, got ${res.status}: ${res.stdout}\n${res.stderr}`);
  const report = JSON.parse(res.stdout);
  assert.equal(report.ok, true);
  assert.equal(report.error_count, 0);
  assert.equal(report.summary.total, 696);
  assert.ok(report.summary.taxonomy_size >= 12 && report.summary.taxonomy_size <= 15);
});

test("controlled Arabic taxonomy contains 12-15 idiomatic Arabic tags with zero Persian characters", () => {
  assert.ok(Array.isArray(taxonomy.tags));
  assert.ok(taxonomy.tags.length >= 12 && taxonomy.tags.length <= 15);
  assert.equal(taxonomy.allow_empty, true);
  const persianRe = /[پچژگکی]/;
  const latinRe = /[A-Za-z]/;
  const seen = new Set();
  for (const entry of taxonomy.tags) {
    assert.equal(typeof entry.tag, "string");
    assert.ok(entry.tag.trim().length > 0);
    assert.ok(!persianRe.test(entry.tag), `Persian char in tag: ${entry.tag}`);
    assert.ok(!latinRe.test(entry.tag), `Latin char in tag: ${entry.tag}`);
    assert.ok(!seen.has(entry.tag), `Duplicate tag: ${entry.tag}`);
    seen.add(entry.tag);
  }
  assert.ok(seen.has("عند المرض والحمى والألم"));
});

test("audited false positives and general entries are cleanly reclassified without illness boilerplate", () => {
  const byId = new Map(fullDataset.map((it) => [it.id, it]));
  const idxById = new Map(indexDataset.map((it) => [it.id, it]));
  const illnessTag = "عند المرض والحمى والألم";

  // General & scheduled entries must not carry illness tag or illness boilerplate
  for (const id of [2, 3, 4, 38, 50, 51, 95, 96, 100, 102, 200, 221, 232, 290, 299, 309, 405]) {
    const it = byId.get(id);
    assert.ok(it, `Missing id=${id}`);
    assert.notEqual(it.when_tag, illnessTag, `id=${id} must not have illness when_tag`);
    assert.equal(it.when_tag, "", `Expected empty when_tag on general/scheduled id=${id}, got ${it.when_tag}`);
    assert.equal(idxById.get(id)?.when_tag, "");
    for (const pat of taxonomy.illness_boilerplate_patterns) {
      assert.ok(!it.about.includes(pat), `id=${id} about still contains illness boilerplate: ${it.about}`);
    }
  }

  // Weekly days 10..16 must not carry Quran-recitation tag
  for (const id of [10, 11, 12, 13, 14, 15, 16]) {
    assert.equal(byId.get(id)?.when_tag, "");
  }

  // Audited non-illness situational entries
  assert.equal(byId.get(66)?.when_tag, "عند الضيق والهم والخوف");
  assert.equal(byId.get(362)?.when_tag, "عند الضيق والهم والخوف");
  assert.equal(byId.get(254)?.when_tag, "عند زيارة المشاهد والقبور");

  // Genuine illness practices (including scheduled daily entries targeting illness)
  assert.equal(byId.get(428)?.when_tag, illnessTag);
  assert.equal(byId.get(432)?.when_tag, illnessTag);
});

test("validate_when_tags.py rejects unknown when_tag and illness boilerplate on non-illness entries", () => {
  const cases = [
    {
      name: "unknown when_tag outside taxonomy",
      expectedCategory: "unknown_when_tag",
      mutate: (items) => {
        items.find((x) => x.id === 51).when_tag = "تصنيف عشوائي غير معتمد";
      },
    },
    {
      name: "illness boilerplate in about on non-illness entry",
      expectedCategory: "illness_boilerplate_in_about",
      mutate: (items) => {
        const it = items.find((x) => x.id === 51);
        it.when_tag = "";
        it.about = "دعاء وعمل مأثور يُقرأ عند المرض والحمى والألم.";
      },
    },
    {
      name: "illness boilerplate phrase in about on non-illness entry",
      expectedCategory: "illness_boilerplate_in_about",
      mutate: (items) => {
        const it = items.find((x) => x.id === 254);
        it.about = "زيارة مأثورة تتضمن طلب الشفاء والعافية ودفع الأسقام.";
      },
    },
  ];

  for (const tc of cases) {
    const res = withMutatedDataset(tc.mutate);
    assert.notEqual(res.status, 0, `Expected non-zero exit for: ${tc.name}`);
    const report = JSON.parse(res.stdout);
    assert.equal(report.ok, false);
    const categories = new Set(report.errors.map((e) => e.category));
    assert.ok(
      categories.has(tc.expectedCategory),
      `Expected category '${tc.expectedCategory}' for ${tc.name}, got: ${[...categories].join(", ")}`
    );
  }
});

test("index.html getOtherTags skips empty when_tag and createLibCard omits bullet separator when absent", () => {
  const sampleItems = [
    {
      id: 232,
      title: "زيارة أمين الله",
      type: "زيارات وإذن دخول ووداع",
      temporal: "بدون تاريخ أو وقت محدد",
      when_tag: "",
      entry_kind: "practice",
      content_status: "complete",
    },
    {
      id: 299,
      title: "زيارة آل يس",
      type: "زيارات وإذن دخول ووداع",
      temporal: "بدون تاريخ أو وقت محدد",
      when_tag: "   ",
      entry_kind: "practice",
      content_status: "complete",
    },
    {
      id: 506,
      title: "أدعية الآلام والأسقام",
      type: "أدعية",
      temporal: "بدون تاريخ أو وقت محدد",
      when_tag: "عند المرض والحمى والألم",
      entry_kind: "practice",
      content_status: "complete",
    },
  ];

  const { getOtherTags, createLibCard } = loadOtherDeedsHelpersFromIndexHtml(sampleItems);
  const tags = JSON.parse(JSON.stringify(getOtherTags()));
  assert.deepEqual(tags, [
    { tag: "الكل", count: 3 },
    { tag: "عند المرض والحمى والألم", count: 1 },
  ]);

  // Empty when_tag card must NOT have stray bullet separator
  const emptyCard = createLibCard(sampleItems[0], false, true);
  assert.ok(emptyCard.children[0].innerHTML.includes('<div class="lib-meta">زيارات وإذن دخول ووداع</div>'));
  assert.ok(!emptyCard.children[0].innerHTML.includes("•"));

  // Whitespace-only when_tag card must NOT have stray bullet separator
  const wsCard = createLibCard(sampleItems[1], false, true);
  assert.ok(wsCard.children[0].innerHTML.includes('<div class="lib-meta">زيارات وإذن دخول ووداع</div>'));
  assert.ok(!wsCard.children[0].innerHTML.includes("•"));

  // Populated when_tag card includes bullet separator cleanly
  const taggedCard = createLibCard(sampleItems[2], false, true);
  assert.ok(taggedCard.children[0].innerHTML.includes('<div class="lib-meta">عند المرض والحمى والألم • أدعية</div>'));
});
