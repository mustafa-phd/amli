import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import fullDataset from "../data/mafatih_full.json" with { type: "json" };
import sourcesCatalog from "../data/sources_catalog.json" with { type: "json" };
import citationsById from "../data/citations_by_id.json" with { type: "json" };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA_PATH = path.join(ROOT, "data", "mafatih_full.json");
const SOURCES_PATH = path.join(ROOT, "data", "sources_catalog.json");
const CITATIONS_PATH = path.join(ROOT, "data", "citations_by_id.json");
const INDEX_HTML_PATH = path.join(ROOT, "index.html");
const SW_PATH = path.join(ROOT, "sw.js");
const VALIDATOR_SCRIPT = path.join(ROOT, "scripts", "validate_citations_catalog.py");
const SYNC_SCRIPT = path.join(ROOT, "scripts", "sync_citations.py");

function runCatalogValidator(extraArgs = []) {
  return spawnSync("python3", [VALIDATOR_SCRIPT, "--json", ...extraArgs], {
    cwd: ROOT,
    encoding: "utf8",
  });
}

function withMutatedCatalog({ mutateSources, mutateCitations }) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "amli-cat-"));
  const tmpSources = path.join(tmpDir, "sources_catalog.json");
  const tmpCitations = path.join(tmpDir, "citations_by_id.json");
  try {
    const sources = JSON.parse(fs.readFileSync(SOURCES_PATH, "utf8"));
    const citations = JSON.parse(fs.readFileSync(CITATIONS_PATH, "utf8"));
    if (mutateSources) mutateSources(sources);
    if (mutateCitations) mutateCitations(citations);
    fs.writeFileSync(tmpSources, JSON.stringify(sources), "utf8");
    fs.writeFileSync(tmpCitations, JSON.stringify(citations), "utf8");
    return runCatalogValidator(["--data", DATA_PATH, "--sources", tmpSources, "--citations", tmpCitations]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function loadCitationHelpersFromIndexHtml(initialState = {}) {
  const html = fs.readFileSync(INDEX_HTML_PATH, "utf8");
  const escStart = html.indexOf("function escapeHtml(");
  const escEnd = html.indexOf("function buildNiyyahText(");
  const provStart = html.indexOf("function renderVerificationBadgeHtml(");
  const provEnd = html.indexOf("function renderItemModalContent(");
  assert.ok(escStart !== -1 && escEnd > escStart, "Could not locate escapeHtml in index.html");
  assert.ok(provStart !== -1 && provEnd > provStart, "Could not locate provenance helpers in index.html");

  const code = `
    const state = initialState;
    function ic(name, cls = "") { return '<svg class="ms ' + cls + '" data-ic="' + name + '"></svg>'; }
    ${html.slice(escStart, escEnd)}
    ${html.slice(provStart, provEnd)}
    moduleExports = { indexSourcesCatalog, resolveItemCitations, renderVerificationBadgeHtml, renderProvenanceHtml };
  `;
  const sandbox = { initialState, moduleExports: null };
  vm.runInNewContext(code, sandbox);
  return sandbox.moduleExports;
}

test("validate_citations_catalog.py passes with 100% referential integrity across all practices and sources", () => {
  const res = runCatalogValidator();
  assert.equal(res.status, 0, `Expected exit 0, got ${res.status}: ${res.stdout}\n${res.stderr}`);
  const report = JSON.parse(res.stdout);
  assert.equal(report.ok, true);
  assert.equal(report.error_count, 0);
  assert.equal(report.summary.total_practices, fullDataset.length);
  assert.equal(report.summary.mapped_practices, fullDataset.length);
  assert.ok(report.summary.total_sources >= 20, `Expected >= 20 canonical sources, got ${report.summary.total_sources}`);
  assert.equal(
    report.summary.referenced_sources,
    report.summary.total_sources,
    `Expected all ${report.summary.total_sources} canonical sources to be actively referenced, got ${report.summary.referenced_sources}`
  );
  const sc = report.summary.status_counts;
  assert.ok(sc.verified >= 500, `Expected >= 500 verified entries, got ${sc.verified}`);
  assert.ok(sc.mafatih_only >= 4, `Expected >= 4 mafatih_only entries, got ${sc.mafatih_only}`);
  assert.equal(sc.verified + sc.mafatih_only, 586, "All 586 priority-module entries must be resolved");
  assert.equal(sc.pending_review, 110, "Only the 110 daily entries may remain pending_review");
  assert.equal(sc.verified + sc.mafatih_only + sc.pending_review, fullDataset.length);

  // Canonical sync check must also pass with zero drift
  const syncRes = spawnSync("python3", [SYNC_SCRIPT, "--check"], { cwd: ROOT, encoding: "utf8" });
  assert.equal(syncRes.status, 0, `Expected sync_citations.py --check exit 0, got ${syncRes.status}: ${syncRes.stdout}\n${syncRes.stderr}`);
});

test("sources_catalog.json defines canonical classical compilations including مصباح المتهجد and إقبال الأعمال", () => {
  const byId = new Map(sourcesCatalog.map((s) => [s.source_id, s]));
  assert.ok(byId.has("misbah_al_mutahajjid"));
  assert.equal(byId.get("misbah_al_mutahajjid").book_title, "مصباح المتهجد");
  assert.ok(byId.has("iqbal_al_amal"));
  assert.equal(byId.get("iqbal_al_amal").book_title, "إقبال الأعمال");
  for (const src of sourcesCatalog) {
    for (const key of ["source_id", "book_title", "author", "edition"]) {
      assert.equal(typeof src[key], "string");
      assert.ok(src[key].trim().length > 0, `Empty ${key} on ${src.source_id}`);
    }
  }
});

test("validate_citations_catalog.py catches missing IDs, orphan IDs, dangling source_id, duplicates, and Persian/Latin text", () => {
  const cases = [
    {
      name: "missing practice ID",
      expectedCategory: "missing_practice_id",
      mutateCitations: (c) => {
        delete c["142"];
      },
    },
    {
      name: "orphan practice ID",
      expectedCategory: "orphan_practice_id",
      mutateCitations: (c) => {
        c["99999"] = { verification_status: "pending_review", citations: [] };
      },
    },
    {
      name: "dangling source_id",
      expectedCategory: "dangling_source_id",
      mutateCitations: (c) => {
        c["142"].citations[0].source_id = "nonexistent_book";
      },
    },
    {
      name: "duplicate source_id",
      expectedCategory: "duplicate_source_id",
      mutateSources: (s) => {
        s.push({ ...s[0] });
      },
    },
    {
      name: "Persian character in catalog edition",
      expectedCategory: "persian_chars",
      mutateSources: (s) => {
        s[0].edition = "تحقيق پ";
      },
    },
    {
      name: "Latin character in citation volume_page",
      expectedCategory: "latin_chars",
      mutateCitations: (c) => {
        c["179"].citations[0].volume_page = "Vol 1";
      },
    },
    {
      name: "verified entry with empty citations",
      expectedCategory: "verified_without_citations",
      mutateCitations: (c) => {
        c["3"] = { verification_status: "verified", citations: [] };
      },
    },
    {
      name: "pending_review entry with citations",
      expectedCategory: "pending_with_citations",
      mutateCitations: (c) => {
        c["3"] = {
          verification_status: "pending_review",
          citations: [{ source_id: "al_kafi", narrator: "عن الصادق", volume_page: "ج١" }],
        };
      },
    },
    {
      name: "verification_status parity mismatch with mafatih_full.json",
      expectedCategory: "status_parity_mismatch",
      mutateCitations: (c) => {
        c["3"] = { verification_status: "mafatih_only", citations: [] };
      },
    },
    {
      name: "denormalized citation parity mismatch with mafatih_full.json",
      expectedCategory: "citation_parity_mismatch",
      mutateCitations: (c) => {
        c["51"].citations[0].volume_page = "باب مختلف غير متطابق";
      },
    },
  ];

  for (const tc of cases) {
    const res = withMutatedCatalog(tc);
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

test("index.html resolves normalized citations from state catalog and degrades gracefully when unavailable", () => {
  const { indexSourcesCatalog, resolveItemCitations, renderProvenanceHtml } = loadCitationHelpersFromIndexHtml({
    sourcesCatalog,
    sourcesById: new Map(sourcesCatalog.map((s) => [s.source_id, s])),
    citationsById,
    citationsLoaded: true,
  });

  // Verify indexing helper
  const indexed = indexSourcesCatalog(sourcesCatalog);
  assert.equal(indexed.size, sourcesCatalog.length);
  assert.equal(indexed.get("misbah_al_mutahajjid").book_title, "مصباح المتهجد");

  // Resolve by integer ID directly
  const resolved142 = resolveItemCitations(142);
  assert.equal(resolved142.fromCatalog, true);
  assert.equal(resolved142.verification_status, "verified");
  assert.equal(resolved142.citations.length, 1);
  assert.equal(resolved142.citations[0].source_id, "misbah_al_mutahajjid");
  assert.equal(resolved142.citations[0].book_title, "مصباح المتهجد");
  assert.equal(resolved142.citations[0].author, "الشيخ محمد بن الحسن الطوسي");
  assert.ok(resolved142.citations[0].edition.includes("مؤسسة فقه الشيعة"));

  // Render provenance from normalized catalog even when inline citations are omitted
  const practice179 = fullDataset.find((it) => it.id === 179);
  const stripped179 = { ...practice179, citations: [] };
  const html179 = renderProvenanceHtml(stripped179);
  assert.match(html179, /إقبال الأعمال/);
  assert.match(html179, /السيد رضي الدين علي بن طاووس/);
  assert.match(html179, /الطبعة:/);
  assert.match(html179, /مكتب الإعلام الإسلامي/);
  assert.match(html179, /موضعه في مفاتيح الجنان/);

  // Graceful degradation when companion files fail to load (citationsById=null, sourcesById=empty)
  const degraded = loadCitationHelpersFromIndexHtml({
    sourcesCatalog: [],
    sourcesById: new Map(),
    citationsById: null,
    citationsLoaded: false,
  });
  const minimalItem = {
    id: 179,
    book: practice179.book,
    part: practice179.part,
    main: practice179.main,
  };
  const degradedRes = degraded.resolveItemCitations(minimalItem);
  assert.equal(degradedRes.fromCatalog, false);
  assert.equal(degradedRes.verification_status, "pending_review");
  assert.deepEqual([...degradedRes.citations], []);
  const degradedHtml = degraded.renderProvenanceHtml(minimalItem);
  assert.match(degradedHtml, /موضعه في مفاتيح الجنان/);
  assert.match(degradedHtml, new RegExp(practice179.main));
});

test("sw.js caches modal citation catalogs on demand with bumped CACHE_NAME and cleanup while index.html lazy-loads them", () => {
  const sw = fs.readFileSync(SW_PATH, "utf8");
  assert.match(sw, /const CACHE_NAME = ['"]mafatih-m3-v(4[5-9]|[5-9]\d+)['"];/);
  assert.doesNotMatch(sw, /['"]\.\/data\/sources_catalog\.json['"]/);
  assert.doesNotMatch(sw, /['"]\.\/data\/citations_by_id\.json['"]/);
  assert.match(sw, /\/data\/catalog_manifest\.json/);
  assert.match(sw, /caches\.delete/);
  assert.match(sw, /c\.put\(e\.request,\s*copy\)/);

  const html = fs.readFileSync(INDEX_HTML_PATH, "utf8");
  assert.match(html, /function ensureCitationsLoaded\(/);
  assert.match(html, /loadSourcesCatalog\(\)/);
  assert.match(html, /loadCitationsById\(\)/);
});
