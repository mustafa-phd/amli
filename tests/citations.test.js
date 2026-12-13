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
const SW_PATH = path.join(ROOT, "sw.js");
const VALIDATOR_SCRIPT = path.join(ROOT, "scripts", "validate_citations.py");

function runValidator(extraArgs = []) {
  return spawnSync("python3", [VALIDATOR_SCRIPT, "--json", ...extraArgs], {
    cwd: ROOT,
    encoding: "utf8",
  });
}

function withMutatedDataset(mutateFn) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "amli-cit-"));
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

function loadProvenanceRenderersFromIndexHtml() {
  const html = fs.readFileSync(INDEX_HTML_PATH, "utf8");
  const escStart = html.indexOf("function escapeHtml(");
  const escEnd = html.indexOf("function buildNiyyahText(");
  const provStart = html.indexOf("function renderVerificationBadgeHtml(");
  const provEnd = html.indexOf("function renderItemModalContent(");
  assert.ok(escStart !== -1 && escEnd > escStart, "Could not locate escapeHtml in index.html");
  assert.ok(provStart !== -1 && provEnd > provStart, "Could not locate provenance helpers in index.html");

  const code = `
    function ic(name, cls = "") { return '<svg class="ms ' + cls + '" data-ic="' + name + '"></svg>'; }
    ${html.slice(escStart, escEnd)}
    ${html.slice(provStart, provEnd)}
    moduleExports = { renderVerificationBadgeHtml, renderProvenanceHtml };
  `;
  const sandbox = { moduleExports: null };
  vm.runInNewContext(code, sandbox);
  return sandbox.moduleExports;
}

test("validate_citations.py --check-split exits 0 with 100% schema coverage across all 696 entries", () => {
  const res = runValidator(["--check-split"]);
  assert.equal(res.status, 0, `Expected exit 0, got ${res.status}: ${res.stdout}\n${res.stderr}`);
  const report = JSON.parse(res.stdout);
  assert.equal(report.ok, true);
  assert.equal(report.error_count, 0);
  assert.equal(report.summary.total, 696);
  assert.equal(report.summary.other_deeds_count, 404);
  assert.equal(report.summary.calendar_occasions_count, 182);
  assert.equal(report.summary.daily_count, 110);
});

test("all 586 priority-module entries (مناسبات اليوم and أعمال أخرى) are verified or mafatih_only with zero pending_review", () => {
  const byId = new Map(fullDataset.map((it) => [it.id, it]));
  const idxById = new Map(indexDataset.map((it) => [it.id, it]));

  const flagshipSampleIds = [10, 51, 53, 58, 63, 113, 121, 129, 136, 141, 142, 143, 179, 190, 213, 232, 254, 263, 265, 268, 299, 304, 309, 333, 371, 652];
  for (const id of flagshipSampleIds) {
    const item = byId.get(id);
    assert.ok(item, `Missing id=${id}`);
    assert.equal(item.verification_status, "verified", `Expected id=${id} to be verified`);
    assert.equal(idxById.get(id)?.verification_status, "verified", `Expected index id=${id} to be verified`);
    assert.ok(Array.isArray(item.citations) && item.citations.length >= 1, `Expected citations on id=${id}`);
    for (const cit of item.citations) {
      for (const req of ["primary_book", "author", "narrator", "volume_page"]) {
        assert.equal(typeof cit[req], "string");
        assert.ok(cit[req].trim().length > 0, `Empty ${req} on id=${id}`);
      }
    }
  }

  // All 4 structural_note chapter introductions carry mafatih_only status with empty citations
  const structuralNotes = fullDataset.filter((it) => it.entry_kind === "structural_note");
  assert.equal(structuralNotes.length, 4);
  for (const note of structuralNotes) {
    assert.equal(note.verification_status, "mafatih_only", `Expected structural_note id=${note.id} to be mafatih_only`);
    assert.deepEqual(note.citations, []);
    assert.equal(idxById.get(note.id)?.verification_status, "mafatih_only");
  }

  // Invariant checks across status partitions: 0 pending_review in priority modules, zero fabrication on daily pending_review
  const verified = fullDataset.filter((it) => it.verification_status === "verified");
  const mafatihOnly = fullDataset.filter((it) => it.verification_status === "mafatih_only");
  const pending = fullDataset.filter((it) => it.verification_status === "pending_review");
  assert.ok(verified.length >= 500, `Expected at least 500 verified entries, got ${verified.length}`);
  assert.ok(mafatihOnly.length >= 4, `Expected at least 4 mafatih_only entries, got ${mafatihOnly.length}`);
  assert.equal(verified.length + mafatihOnly.length, 586, "All 586 priority-module entries must be resolved");
  assert.equal(pending.length, 110, "Only the 110 daily entries may remain pending_review");
  assert.equal(verified.length + mafatihOnly.length + pending.length, fullDataset.length);
  for (const it of pending) {
    assert.equal(it.temporal, "يومي / أوقات اليوم", `Unexpected non-daily pending entry id=${it.id}`);
    assert.deepEqual(it.citations, []);
  }
});

test("validate_citations.py rejects invalid schema, fabricated/empty verified citations, and Persian or Latin characters", () => {
  const cases = [
    {
      name: "invalid verification_status enum",
      expectedCategory: "invalid_verification_status",
      mutate: (items) => {
        items[0].verification_status = "guessed";
      },
    },
    {
      name: "verified entry with empty citations array",
      expectedCategory: "verified_without_citations",
      mutate: (items) => {
        const it = items.find((x) => x.id === 10);
        it.verification_status = "verified";
        it.citations = [];
      },
    },
    {
      name: "pending_review entry with citations",
      expectedCategory: "pending_with_citations",
      mutate: (items) => {
        const it = items.find((x) => x.id === 10);
        it.verification_status = "pending_review";
        it.citations = [
          { primary_book: "الكافي", author: "الكليني", narrator: "عن الصادق", volume_page: "ج١ ص١" },
        ];
      },
    },
    {
      name: "Persian character in citation field",
      expectedCategory: "citation_persian_chars",
      mutate: (items) => {
        const it = items.find((x) => x.id === 179);
        it.citations[0].primary_book = "إقبال الأعمال پ";
      },
    },
    {
      name: "Latin text in citation field",
      expectedCategory: "citation_latin_chars",
      mutate: (items) => {
        const it = items.find((x) => x.id === 213);
        it.citations[0].volume_page = "Vol 2 p. 50";
      },
    },
    {
      name: "missing required citation field",
      expectedCategory: "citation_field_missing",
      mutate: (items) => {
        const it = items.find((x) => x.id === 652);
        delete it.citations[0].narrator;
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

test("index.html renders المصدر والتخريج provenance section and card verification badges cleanly", () => {
  const { renderVerificationBadgeHtml, renderProvenanceHtml } = loadProvenanceRenderersFromIndexHtml();
  const byId = new Map(fullDataset.map((it) => [it.id, it]));

  // Card verification indicators
  assert.match(renderVerificationBadgeHtml("verified"), /verify-badge is-verified/);
  assert.match(renderVerificationBadgeHtml("verified"), /موثّق/);
  assert.match(renderVerificationBadgeHtml("mafatih_only"), /verify-badge is-mafatih/);
  assert.equal(renderVerificationBadgeHtml("pending_review"), "");

  // Verified modal provenance (ID 213)
  const verifiedHtml = renderProvenanceHtml(byId.get(213));
  assert.match(verifiedHtml, /المصدر والتخريج/);
  assert.match(verifiedHtml, /موثّق من المصادر الأولية/);
  assert.match(verifiedHtml, /من لا يحضره الفقيه/);
  assert.match(verifiedHtml, /الشيخ محمد بن علي بن بابويه القمي/);
  assert.match(verifiedHtml, /الأصبغ بن نباتة/);
  assert.match(verifiedHtml, /الباب الثالث: الزيارات/);
  assert.match(verifiedHtml, /آداب الزيارة/);

  // Mafatih-only modal provenance (ID 2) deduplicates book/part
  const mafatihHtml = renderProvenanceHtml(byId.get(2));
  assert.match(mafatihHtml, /من متن مفاتيح الجنان/);
  assert.doesNotMatch(mafatihHtml, /المقدمة › المقدمة/);

  // Pending review modal provenance (daily ID 3) shows honest notice + Mafatih path
  const pendingHtml = renderProvenanceHtml(byId.get(3));
  assert.match(pendingHtml, /قيد المراجعة والتوثيق/);
  assert.match(pendingHtml, /جاري العمل على توثيق التخريج الأولي/);
  assert.match(pendingHtml, /موضعه في مفاتيح الجنان/);
});

test("sw.js CACHE_NAME is bumped to mafatih-m3-v9 or newer", () => {
  const sw = fs.readFileSync(SW_PATH, "utf8");
  assert.match(sw, /const CACHE_NAME = ['"]mafatih-m3-v(9|\d{2,})['"];/);
});
