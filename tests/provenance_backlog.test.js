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
  assert.equal(withNotes.length, 7);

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

  // Pending entry WITH primary_source_note (ID 265)
  const html265 = renderProvenanceHtml(byId.get(265));
  assert.match(html265, /ملاحظة المصدر الأولي:/);
  assert.match(html265, /صفوان بن مهران الجمال/);
  assert.match(html265, /قيد المراجعة والتوثيق/);
  assert.match(html265, /موضعه في مفاتيح الجنان:/);
  assert.match(html265, /الباب الثالث: الزيارات/);

  // Pending entry WITH primary_source_note (ID 333)
  const html333 = renderProvenanceHtml(byId.get(333));
  assert.match(html333, /ملاحظة المصدر الأولي:/);
  assert.match(html333, /عيسى عليه السلام/);
  assert.match(html333, /قيد المراجعة والتوثيق/);

  // Verified entry WITH primary_source_note (ID 142)
  const html142 = renderProvenanceHtml(byId.get(142));
  assert.match(html142, /مصباح المتهجد/);
  assert.match(html142, /ملاحظة المصدر الأولي:/);
  assert.match(html142, /موضعه في مفاتيح الجنان:/);

  // Deduplication when book === part (ID 2: المقدمة)
  const html2 = renderProvenanceHtml(byId.get(2));
  assert.match(html2, /المقدمة › عام/);
  assert.doesNotMatch(html2, /المقدمة › المقدمة/);

  // Pending entry WITHOUT primary_source_note (ID 10)
  const html10 = renderProvenanceHtml(byId.get(10));
  assert.doesNotMatch(html10, /ملاحظة المصدر الأولي:/);
  assert.match(html10, /جاري العمل على توثيق التخريج الأولي/);
  assert.match(html10, /موضعه في مفاتيح الجنان:/);
});

test("audit_provenance_backlog.py reports accurate module coverage and exports prioritized verification queue", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "amli-backlog-"));
  const outPath = path.join(tmpDir, "backlog.json");
  try {
    const res = spawnSync("python3", [AUDIT_SCRIPT, "--out", outPath], {
      cwd: ROOT,
      encoding: "utf8",
    });
    assert.equal(res.status, 0, `Expected exit 0, got ${res.status}: ${res.stdout}\n${res.stderr}`);
    assert.match(res.stdout, /مناسبات اليوم: 177 total/);
    assert.match(res.stdout, /أعمال أخرى: 418 total/);
    assert.match(res.stdout, /الأعمال اليومية \(يومي\): 101 total/);

    const report = JSON.parse(fs.readFileSync(outPath, "utf8"));
    assert.equal(report.ok, true);
    assert.equal(report.error_count, 0);
    assert.equal(report.summary.total, 696);
    assert.equal(report.summary.with_mafatih_path, 696);
    assert.equal(report.summary.with_primary_source_note, 7);
    assert.equal(report.summary.modules.calendar_occasions.total, 177);
    assert.equal(report.summary.modules.other_deeds.total, 418);
    assert.equal(report.summary.modules.daily.total, 101);
    assert.equal(report.verification_queue_count, 689);

    // Queue must order مناسبات اليوم (priority 1) before أعمال أخرى (priority 2) before daily (priority 3)
    const queue = report.verification_queue;
    for (let i = 1; i < queue.length; i++) {
      assert.ok(
        queue[i].module_priority >= queue[i - 1].module_priority,
        `Queue out of module priority order at rank ${queue[i].priority_rank}`
      );
    }

    // Warm lead with primary_source_note in مناسبات اليوم (ID 265) is rank 1
    assert.equal(queue[0].id, 265);
    assert.equal(queue[0].module_key, "calendar_occasions");
    assert.equal(queue[0].has_primary_source_note, true);

    // Warm lead with primary_source_note in أعمال أخرى (ID 333) is first in أعمال أخرى
    const firstOther = queue.find((e) => e.module_key === "other_deeds");
    assert.equal(firstOther.id, 333);
    assert.equal(firstOther.has_primary_source_note, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("sw.js CACHE_NAME is bumped to mafatih-m3-v12 or newer", () => {
  const sw = fs.readFileSync(SW_PATH, "utf8");
  assert.match(sw, /const CACHE_NAME = ['"]mafatih-m3-v(1[2-9]|[2-9]\d+)['"];/);
});
