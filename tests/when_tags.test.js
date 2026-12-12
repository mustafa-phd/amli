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
  const searchStart = html.indexOf("function normAr(");
  const searchEnd = html.indexOf("function renderDataPending(");
  const tagsStart = html.indexOf("function getOtherTags(");
  const tagsEnd = html.indexOf("function selectOtherTag(");
  const renderStart = html.indexOf("function renderOtherDeeds(");
  const renderEnd = html.indexOf("const debouncedRenderOtherDeeds =");
  const cardStart = html.indexOf("function createLibCard(");
  const cardEnd = html.indexOf("function escapeHtml(");

  assert.ok(predStart !== -1 && predEnd > predStart, "Could not locate isPublishablePractice");
  assert.ok(searchStart !== -1 && searchEnd > searchStart, "Could not locate precomputeSearchFields");
  assert.ok(tagsStart !== -1 && tagsEnd > tagsStart, "Could not locate getOtherTags");
  assert.ok(renderStart !== -1 && renderEnd > renderStart, "Could not locate renderOtherDeeds");
  assert.ok(cardStart !== -1 && cardEnd > cardStart, "Could not locate createLibCard");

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
      otherLimit: 40,
      hijri: { year: 1448, month: 7, day: 1 },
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
    moduleExports = {
      state,
      domMap: { otherGrid: $("#otherGrid"), otherResultCount: $("#otherResultCount") },
      getItemWhenTags,
      precomputeSearchFields,
      getOtherTags,
      renderOtherDeeds,
      createLibCard,
      getItemDesc,
    };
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
  assert.equal(report.summary.max_tags_per_entry, 3);
  assert.ok(report.summary.multi_tag_count >= 25, `Expected multi-tag entries, got ${report.summary.multi_tag_count}`);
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

  // General & scheduled entries must have empty when_tags and no illness boilerplate
  for (const id of [2, 3, 4, 38, 50, 51, 95, 96, 100, 102, 200, 221, 232, 290, 299, 309, 405]) {
    const it = byId.get(id);
    assert.ok(it, `Missing id=${id}`);
    assert.deepEqual(it.when_tags, [], `Expected empty when_tags on general/scheduled id=${id}`);
    assert.equal(it.when_tag, "", `Expected empty legacy when_tag on general/scheduled id=${id}`);
    assert.deepEqual(idxById.get(id)?.when_tags, []);
    assert.equal(idxById.get(id)?.when_tag, "");
    for (const pat of taxonomy.illness_boilerplate_patterns) {
      assert.ok(!it.about.includes(pat), `id=${id} about still contains illness boilerplate: ${it.about}`);
    }
  }

  // Weekly days 10..16 must have empty when_tags
  for (const id of [10, 11, 12, 13, 14, 15, 16]) {
    assert.deepEqual(byId.get(id)?.when_tags, []);
    assert.equal(byId.get(id)?.when_tag, "");
  }

  // Audited single-occasion entries
  assert.deepEqual(byId.get(66)?.when_tags, ["عند الضيق والهم والخوف"]);
  assert.deepEqual(byId.get(362)?.when_tags, ["عند الضيق والهم والخوف"]);
  assert.deepEqual(byId.get(254)?.when_tags, ["عند زيارة المشاهد والقبور"]);
  assert.deepEqual(byId.get(428)?.when_tags, [illnessTag]);

  // Verified multi-occasion entries (2-3 tags)
  assert.deepEqual(byId.get(432)?.when_tags, [illnessTag, "عند الضيق والهم والخوف"]);
  assert.deepEqual(byId.get(368)?.when_tags, ["عند الخروج من المنزل", "عند طلب الحاجة والتوسل"]);
  assert.deepEqual(byId.get(584)?.when_tags, ["عند الضيق والهم والخوف", illnessTag, "للتحصين والحرز ودفع البلاء"]);
  assert.deepEqual(byId.get(467)?.when_tags, [
    "لطلب الرزق وقضاء الدَّين",
    "للإيمان والعلم ومكارم الأخلاق",
    "عند التوبة والمناجاة",
  ]);
  assert.deepEqual(byId.get(481)?.when_tags, ["لطلب الرزق وقضاء الدَّين", "عند الضيق والهم والخوف"]);
});

test("validate_when_tags.py rejects unknown tags, >3 tags, duplicates, legacy drift, and illness boilerplate", () => {
  const cases = [
    {
      name: "unknown tag in when_tags outside taxonomy",
      expectedCategory: "unknown_when_tag",
      mutate: (items) => {
        const it = items.find((x) => x.id === 51);
        it.when_tags = ["تصنيف عشوائي غير معتمد"];
        it.when_tag = "تصنيف عشوائي غير معتمد";
      },
    },
    {
      name: "more than 3 tags in when_tags",
      expectedCategory: "too_many_when_tags",
      mutate: (items) => {
        const it = items.find((x) => x.id === 432);
        it.when_tags = [
          "عند المرض والحمى والألم",
          "عند الضيق والهم والخوف",
          "للتحصين والحرز ودفع البلاء",
          "عند طلب الحاجة والتوسل",
        ];
      },
    },
    {
      name: "duplicate tag in when_tags",
      expectedCategory: "duplicate_when_tag",
      mutate: (items) => {
        const it = items.find((x) => x.id === 432);
        it.when_tags = ["عند المرض والحمى والألم", "عند المرض والحمى والألم"];
      },
    },
    {
      name: "non-array when_tags",
      expectedCategory: "invalid_when_tags_type",
      mutate: (items) => {
        items.find((x) => x.id === 51).when_tags = "عند المرض والحمى والألم";
      },
    },
    {
      name: "legacy when_tag drifted from when_tags[0]",
      expectedCategory: "legacy_when_tag_drift",
      mutate: (items) => {
        const it = items.find((x) => x.id === 368);
        it.when_tag = "عند طلب الحاجة والتوسل";
      },
    },
    {
      name: "illness boilerplate in about on non-illness entry",
      expectedCategory: "illness_boilerplate_in_about",
      mutate: (items) => {
        const it = items.find((x) => x.id === 51);
        it.when_tags = [];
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

test("index.html getOtherTags, renderOtherDeeds, createLibCard, and getItemDesc handle empty and multi-tag arrays", () => {
  const byId = new Map(fullDataset.map((it) => [it.id, it]));
  const sampleItems = [
    { ...byId.get(52) },  // empty when_tags (دعاء عَشَرات, complete practice)
    { ...byId.get(54) },  // empty when_tags (دعاء مَشلُول, complete practice)
    { ...byId.get(368) }, // 2 tags: leaving home + needs
    { ...byId.get(432) }, // 2 tags: illness + distress (daily scheduled, also surfaces in situational chips)
  ];

  const helpers = loadOtherDeedsHelpersFromIndexHtml(sampleItems);
  helpers.precomputeSearchFields(sampleItems);

  // Curated priority order: illness -> distress -> needs -> leaving home
  const tags = JSON.parse(JSON.stringify(helpers.getOtherTags()));
  assert.deepEqual(tags, [
    { tag: "الكل", count: 4 },
    { tag: "عند المرض والحمى والألم", count: 1 },
    { tag: "عند الضيق والهم والخوف", count: 1 },
    { tag: "عند طلب الحاجة والتوسل", count: 1 },
    { tag: "عند الخروج من المنزل", count: 1 },
  ]);

  // Selecting illness chip renders id=432
  helpers.state.otherTag = "عند المرض والحمى والألم";
  helpers.renderOtherDeeds();
  assert.equal(helpers.domMap.otherGrid.children.length, 1);
  assert.ok(helpers.domMap.otherGrid.children[0].children[0].innerHTML.includes(byId.get(432).title));

  // Selecting distress chip ALSO renders id=432
  helpers.state.otherTag = "عند الضيق والهم والخوف";
  helpers.renderOtherDeeds();
  assert.equal(helpers.domMap.otherGrid.children.length, 1);
  assert.ok(helpers.domMap.otherGrid.children[0].children[0].innerHTML.includes(byId.get(432).title));

  // Selecting leaving home or needs chip renders id=368 under both
  for (const tag of ["عند الخروج من المنزل", "عند طلب الحاجة والتوسل"]) {
    helpers.state.otherTag = tag;
    helpers.renderOtherDeeds();
    assert.equal(helpers.domMap.otherGrid.children.length, 1);
    assert.ok(helpers.domMap.otherGrid.children[0].children[0].innerHTML.includes(byId.get(368).title));
  }

  // Search matches secondary tag ("الضيق" matches id=432 even though primary tag is illness)
  helpers.state.otherTag = "الكل";
  helpers.state.otherSearch = "الضيق";
  helpers.renderOtherDeeds();
  assert.equal(helpers.domMap.otherGrid.children.length, 1);
  assert.ok(helpers.domMap.otherGrid.children[0].children[0].innerHTML.includes(byId.get(432).title));

  // Empty when_tags cards must NOT have stray bullet separator
  const emptyCard = helpers.createLibCard(sampleItems[0], false, true);
  assert.ok(emptyCard.children[0].innerHTML.includes('<div class="lib-meta">أدعية</div>'));
  assert.ok(!emptyCard.children[0].innerHTML.includes("•"));

  const emptyZiyarahCard = helpers.createLibCard(byId.get(309), false, true);
  assert.ok(emptyZiyarahCard.children[0].innerHTML.includes('<div class="lib-meta">زيارات وإذن دخول ووداع</div>'));
  assert.ok(!emptyZiyarahCard.children[0].innerHTML.includes("•"));

  // Multi-tag card displays primary tag when_tags[0] cleanly
  const multiCard = helpers.createLibCard(sampleItems[3], false, true);
  assert.ok(multiCard.children[0].innerHTML.includes('<div class="lib-meta">عند المرض والحمى والألم • أدعية</div>'));

  // getItemDesc fallback handles empty when_tags without stray bullet and populated when_tags with when_tags[0]
  assert.equal(helpers.getItemDesc({ type: "أدعية", about: "", when_tags: [] }), "أدعية.");
  assert.equal(
    helpers.getItemDesc({ type: "أدعية", about: "", when_tags: ["عند المرض والحمى والألم", "عند الضيق والهم والخوف"] }),
    "أدعية • عند المرض والحمى والألم."
  );
});
