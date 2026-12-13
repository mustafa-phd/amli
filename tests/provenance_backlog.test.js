import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import fullDataset from "../data/mafatih_full.json" with { type: "json" };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const INDEX_HTML_PATH = path.join(ROOT, "index.html");
const SW_PATH = path.join(ROOT, "sw.js");
const AUDIT_SCRIPT = path.join(ROOT, "scripts", "audit_provenance_backlog.py");

const SEVEN_PROSE_IDS = [142, 143, 179, 213, 265, 333, 652];
const PERSIAN_RE = /[پچژگکی]/;
const LATIN_RE = /[A-Za-z]/;

function loadProvenanceRenderers() {
  const html = fs.readFileSync(INDEX_HTML_PATH, "utf8");
  const escStart = html.indexOf("function escapeHtml(");
  const escEnd = html.indexOf("function buildNiyyahText(");
  const provStart = html.indexOf("function renderVerificationBadgeHtml(");
  const provEnd = html.indexOf("function renderItemModalContent(");
  assert.ok(escStart !== -1 && escEnd > escStart, "Could not locate escapeHtml");
  assert.ok(provStart !== -1 && provEnd > provStart, "Could not locate provenance helpers");

  const code = `
    function ic(name, cls = "") { return '<svg class="ms ' + cls + '" data-ic="' + name + '"></svg>'; }
    ${html.slice(escStart, escEnd)}
    ${html.slice(provStart, provEnd)}
    moduleExports = { renderProvenanceHtml };
  `;
  const sandbox = { moduleExports: null };
  vm.runInNewContext(code, sandbox);
  return sandbox.moduleExports;
}

test("all 7 prose-attribution entries carry clean idiomatic Arabic primary_source_note and sync to detail chunks", () => {
  const byId = new Map(fullDataset.map((it) => [it.id, it]));
  const withNotes = fullDataset.filter((it) => typeof it.primary_source_note === "string" && it.primary_source_note.trim());
  assert.ok(withNotes.length >= 7, `Expected at least 7 primary_source_note entries, got ${withNotes.length}`);

  for (const id of SEVEN_PROSE_IDS) {
    const item = byId.get(id);
    assert.ok(item, `Missing id=${id}`);
    assert.equal(typeof item.primary_source_note, "string");
    assert.ok(item.primary_source_note.trim().length > 10, `Empty primary_source_note on id=${id}`);
    assert.doesNotMatch(item.primary_source_note, PERSIAN_RE, `Persian char in primary_source_note on id=${id}`);
    assert.doesNotMatch(item.primary_source_note, LATIN_RE, `Latin char in primary_source_note on id=${id}`);

    const bucket = Math.floor(id / 50);
    const chunkPath = path.join(ROOT, "data", "details", `chunk_${bucket}.json`);
    const chunk = JSON.parse(fs.readFileSync(chunkPath, "utf8"));
    assert.equal(chunk[String(id)]?.primary_source_note, item.primary_source_note);
  }
});

test("renderProvenanceHtml renders primary_source_note, deduplicated Mafatih path, and honest pending notice", () => {
  const { renderProvenanceHtml } = loadProvenanceRenderers();
  const byId = new Map(fullDataset.map((it) => [it.id, it]));

  // Verified entry WITH primary_source_note (ID 265 — Safwan narration)
  const html265 = renderProvenanceHtml(byId.get(265));
  assert.match(html265, /ملاحظة المصدر الأولي:/);
  assert.match(html265, /صفوان بن مهران الجمال/);
  assert.match(html265, /موثّق من المصادر الأولية/);
  assert.match(html265, /موضعه في مفاتيح الجنان:/);
  assert.match(html265, /الباب الثالث: الزيارات/);

  // Verified entry WITH primary_source_note (ID 333 — Isa narration)
  const html333 = renderProvenanceHtml(byId.get(333));
  assert.match(html333, /ملاحظة المصدر الأولي:/);
  assert.match(html333, /عيسى \(عليه السلام\)|عيسى عليه السلام/);
  assert.match(html333, /موثّق من المصادر الأولية/);

  // Verified entry WITH primary_source_note (ID 142)
  const html142 = renderProvenanceHtml(byId.get(142));
  assert.match(html142, /مصباح المتهجد/);
  assert.match(html142, /ملاحظة المصدر الأولي:/);
  assert.match(html142, /موضعه في مفاتيح الجنان:/);

  // Deduplication when book === part (ID 2: المقدمة)
  const html2 = renderProvenanceHtml(byId.get(2));
  assert.match(html2, /المقدمة › عام/);
  assert.doesNotMatch(html2, /المقدمة › المقدمة/);

  // Pending entry WITHOUT primary_source_note (daily ID 3)
  const html3 = renderProvenanceHtml(byId.get(3));
  assert.doesNotMatch(html3, /ملاحظة المصدر الأولي:/);
  assert.match(html3, /جاري العمل على توثيق التخريج الأولي/);
  assert.match(html3, /موضعه في مفاتيح الجنان:/);
});

test("audit_provenance_backlog.py reports 100% priority-module coverage and exports only daily entries in pending queue", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "amli-backlog-"));
  const outPath = path.join(tmpDir, "backlog.json");
  try {
    const res = spawnSync("python3", [AUDIT_SCRIPT, "--out", outPath], {
      cwd: ROOT,
      encoding: "utf8",
    });
    assert.equal(res.status, 0, `Expected exit 0, got ${res.status}: ${res.stdout}\n${res.stderr}`);
    assert.match(res.stdout, /مناسبات اليوم: 182 total/);
    assert.match(res.stdout, /أعمال أخرى: 404 total/);
    assert.match(res.stdout, /الأعمال اليومية \(يومي\): 110 total/);

    const report = JSON.parse(fs.readFileSync(outPath, "utf8"));
    assert.equal(report.ok, true);
    assert.equal(report.error_count, 0);
    assert.equal(report.summary.total, 696);
    assert.equal(report.summary.with_mafatih_path, 696);
    assert.ok(report.summary.with_primary_source_note >= 7);
    assert.ok(report.summary.verified >= 500, `Expected >= 500 verified entries, got ${report.summary.verified}`);
    assert.ok(report.summary.mafatih_only >= 4, `Expected >= 4 mafatih_only entries, got ${report.summary.mafatih_only}`);
    assert.equal(report.summary.modules.calendar_occasions.total, 182);
    assert.equal(report.summary.modules.calendar_occasions.pending_review, 0);
    assert.equal(report.summary.modules.calendar_occasions.coverage_pct, 100);
    assert.equal(report.summary.modules.other_deeds.total, 404);
    assert.equal(report.summary.modules.other_deeds.pending_review, 0);
    assert.equal(report.summary.modules.other_deeds.coverage_pct, 100);
    assert.equal(report.summary.modules.daily.total, 110);
    assert.equal(report.summary.modules.daily.pending_review, 110);
    assert.equal(
      report.verification_queue_count,
      report.summary.total - report.summary.verified - report.summary.mafatih_only
    );
    assert.equal(report.verification_queue_count, 110);
    assert.equal(report.verification_queue_count, report.summary.pending_review);

    // Every remaining queue entry must be in the excluded daily module
    const queue = report.verification_queue;
    for (const entry of queue) {
      assert.equal(entry.module_key, "daily", `Unexpected priority-module entry id=${entry.id} in pending queue`);
    }
    assert.equal(queue[0].module_key, "daily");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("audit_provenance_backlog.py fails strict completion gate if any priority-module entry reverts to pending_review", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "amli-backlog-gate-"));
  const tmpData = path.join(tmpDir, "mafatih_full.json");
  try {
    const mutated = JSON.parse(JSON.stringify(fullDataset));
    const occItem = mutated.find((x) => x.id === 10);
    occItem.verification_status = "pending_review";
    occItem.citations = [];
    const otherItem = mutated.find((x) => x.id === 57);
    otherItem.verification_status = "pending_review";
    otherItem.citations = [];
    fs.writeFileSync(tmpData, JSON.stringify(mutated), "utf8");

    const res = spawnSync("python3", [AUDIT_SCRIPT, "--data", tmpData, "--json"], {
      cwd: ROOT,
      encoding: "utf8",
    });
    assert.notEqual(res.status, 0, "Expected non-zero exit when priority-module entries are pending_review");
    const report = JSON.parse(res.stdout);
    assert.equal(report.ok, false);
    const gateErrors = report.errors.filter((e) => e.category === "priority_module_pending_review");
    assert.equal(gateErrors.length, 2);
    assert.deepEqual(gateErrors.map((e) => e.id).sort((a, b) => a - b), [10, 57]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("sw.js CACHE_NAME is bumped to mafatih-m3-v12 or newer", () => {
  const sw = fs.readFileSync(SW_PATH, "utf8");
  assert.match(sw, /const CACHE_NAME = ['"]mafatih-m3-v(1[2-9]|[2-9]\d+)['"];/);
});
