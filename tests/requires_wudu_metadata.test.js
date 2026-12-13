import { loadAppSources } from "./helpers/app_sources.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.resolve(import.meta.dirname, "..");
const INDEX_HTML = loadAppSources().combined;
const SW_JS = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
const FULL_DATA = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "mafatih_full.json"), "utf8"));
const INDEX_DATA = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "mafatih_index.json"), "utf8"));

const DEFAULT_WAKING =
  "النهوض بسكينة وطمأنينة، وتنظيف الفم (بالسواك أو المضمضة)، واستحضار الخشوع والتفرغ للعبادة.";
const DEFAULT_CLOSING =
  "الختام بالصلاة على محمد وآل محمد، ثم سجدة الشكر أو الدعاء بالقبول وقضاء الحوائج وتعجيل الفرج.";

function loadWuduHelper() {
  const start = INDEX_HTML.indexOf("function shouldIncludeWuduForItem(");
  const end = INDEX_HTML.indexOf("function shouldIncludeWuduForStation(");
  assert.ok(start !== -1 && end > start, "Could not locate shouldIncludeWuduForItem");
  const sandbox = { moduleExports: null };
  vm.runInNewContext(
    `${INDEX_HTML.slice(start, end)}\nmoduleExports = { shouldIncludeWuduForItem };`,
    sandbox
  );
  return sandbox.moduleExports.shouldIncludeWuduForItem;
}

test("all records in mafatih_full.json and mafatih_index.json carry boolean requires_wudu decoupled from type", () => {
  assert.equal(FULL_DATA.length, INDEX_DATA.length);
  const byId = new Map(FULL_DATA.map((it) => [it.id, it]));
  let trueCount = 0;
  let falseCount = 0;

  for (let i = 0; i < FULL_DATA.length; i++) {
    const full = FULL_DATA[i];
    const slim = INDEX_DATA[i];
    assert.equal(typeof full.requires_wudu, "boolean", `Missing boolean requires_wudu on full id=${full.id}`);
    assert.equal(typeof slim.requires_wudu, "boolean", `Missing boolean requires_wudu on index id=${slim.id}`);
    assert.equal(slim.requires_wudu, full.requires_wudu, `Index requires_wudu mismatch on id=${full.id}`);
    if (full.type === "صلوات ركعتية") {
      assert.equal(full.requires_wudu, true, `Expected requires_wudu=true on prayer id=${full.id}`);
    }
    if (full.requires_wudu) {
      trueCount++;
    } else {
      falseCount++;
    }
  }

  // Reclassified non-prayers must have requires_wudu=false and non-prayer types
  for (const id of [143, 415, 417, 422, 426, 552]) {
    const it = byId.get(id);
    assert.ok(it, `Missing reclassified id=${id}`);
    assert.equal(it.requires_wudu, false, `Expected requires_wudu=false on reclassified id=${id}`);
    assert.notEqual(it.type, "صلوات ركعتية", `Expected non-prayer type on reclassified id=${id}`);
  }

  // Mixed-type prayer + dua id=247 carries requires_wudu=true independently of type
  const item247 = byId.get(247);
  assert.ok(item247, "Missing id=247");
  assert.equal(item247.type, "أدعية");
  assert.equal(item247.requires_wudu, true);

  assert.equal(trueCount, 65, "Expected 65 entries with requires_wudu=true (64 صلوات ركعتية + mixed prayer id=247)");
  assert.equal(falseCount, FULL_DATA.length - 65);
});

test("non-prayer records omit duplicated default guide.waking and guide.closing boilerplate", () => {
  let wuduTrueCount = 0;
  let prayerWakingCount = 0;
  let prayerClosingCount = 0;

  for (const it of FULL_DATA) {
    const g = it.guide;
    if (!g) continue;
    if (it.requires_wudu) {
      wuduTrueCount++;
      if (g.waking) prayerWakingCount++;
      if (g.closing) prayerClosingCount++;
    } else {
      assert.notEqual(
        (g.waking || "").trim(),
        DEFAULT_WAKING,
        `Non-prayer id=${it.id} still carries duplicated default guide.waking`
      );
      assert.notEqual(
        (g.closing || "").trim(),
        DEFAULT_CLOSING,
        `Non-prayer id=${it.id} still carries duplicated default guide.closing`
      );
    }
  }

  assert.equal(prayerWakingCount, wuduTrueCount, "Wudu-requiring items should retain guide.waking");
  assert.equal(prayerClosingCount, wuduTrueCount, "Wudu-requiring items should retain guide.closing");
});

test("shouldIncludeWuduForItem prefers explicit requires_wudu boolean and falls back to legacy type string", () => {
  const shouldIncludeWuduForItem = loadWuduHelper();

  // Explicit boolean takes precedence over type
  assert.equal(shouldIncludeWuduForItem({ type: "أدعية", requires_wudu: true }), true);
  assert.equal(shouldIncludeWuduForItem({ type: "صلوات ركعتية", requires_wudu: false }), false);
  assert.equal(shouldIncludeWuduForItem({ type: "صلوات ركعتية (نماز)", requires_wudu: false }), false);

  // Backward compatibility fallback when requires_wudu is absent (older cached dataset)
  assert.equal(shouldIncludeWuduForItem({ type: "صلوات ركعتية (نماز)" }), true);
  assert.equal(shouldIncludeWuduForItem({ type: "صلوات ركعتية" }), true);
  assert.equal(shouldIncludeWuduForItem({ type: "أدعية" }), false);
  assert.equal(shouldIncludeWuduForItem(null), false);
});

test("index.html wires responsive reader sheet, scroll-to-top button, collapsible bottom guidance, and sw.js cache v34+", () => {
  assert.ok(INDEX_HTML.includes(".modal-root.is-reader-sheet .dialog{max-width:640px}"), "Missing 640px desktop reader sheet width");
  assert.ok(INDEX_HTML.includes('id="readerScrollTopBtn"'), "Missing #readerScrollTopBtn");
  assert.ok(INDEX_HTML.includes('id="readerPrepDisclosure"'), "Missing collapsible #readerPrepDisclosure");
  assert.ok(INDEX_HTML.includes("آداب وكيفية الأداء"), "Missing collapsible bottom guidance title");

  const match = SW_JS.match(/CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(match, "Could not parse CACHE_NAME in sw.js");
  assert.ok(Number(match[1]) >= 34, `Expected sw.js CACHE_NAME >= v34, got v${match[1]}`);
});
