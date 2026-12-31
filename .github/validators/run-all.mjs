import { performance } from "node:perf_hooks";
import { loadCoreDatasets } from "./lib/harness.mjs";
import { validateCatalogIntegrity, validateCitations, validateRitualGuides, validateOrthography, validateShelfConsistency } from "./check-catalog-integrity.mjs";
import { validateAstroEngine, validateTimingAccuracy, validateScheduleOccasions } from "./check-timing-accuracy.mjs";
import { validateEsmImports, validateStaticAssets, validateSwCacheSafety, validatePerf } from "./check-assets-esm.mjs";
import { validateTracker, validateBackupUnified, validateSync } from "./check-storage-tracker.mjs";
import { validateAlerts, validateWebPush } from "./check-alerts.mjs";
import { validateA11y, validateUxCore, validateUxPages } from "./check-ux.mjs";

const VALIDATORS = [
  { id: "catalog-integrity", fn: validateCatalogIntegrity },
  { id: "schedule-occasions", fn: validateScheduleOccasions },
  { id: "citations", fn: validateCitations },
  { id: "orthography", fn: validateOrthography },
  { id: "ritual-guides", fn: validateRitualGuides },
  { id: "esm-imports", fn: validateEsmImports },
  { id: "static-assets", fn: validateStaticAssets },
  { id: "astro-engine", fn: validateAstroEngine },
  { id: "perf", fn: validatePerf },
  { id: "backup-unified", fn: validateBackupUnified },
  { id: "sync", fn: validateSync },
  { id: "alerts", fn: validateAlerts },
  { id: "web-push", fn: validateWebPush },
  { id: "tracker", fn: validateTracker },
  { id: "timing-accuracy", fn: validateTimingAccuracy },
  { id: "ux-core", fn: validateUxCore },
  { id: "ux-pages", fn: validateUxPages },
  { id: "a11y", fn: validateA11y },
  { id: "sw-cache-safety", fn: validateSwCacheSafety },
  { id: "shelf-consistency", fn: validateShelfConsistency }
];

function parseOnlyArg(argv) {
  const idx = argv.indexOf("--only");
  if (idx === -1) return null;
  const val = argv[idx + 1];
  if (!val) {
    console.error("Usage: node .github/validators/run-all.mjs [--only <validator-id>]");
    process.exit(2);
  }
  return new Set(val.split(",").map(s => s.trim()).filter(Boolean));
}

const t0 = performance.now();
const only = parseOnlyArg(process.argv.slice(2));
const selected = only ? VALIDATORS.filter(v => only.has(v.id)) : VALIDATORS;

if (selected.length === 0) {
  console.error(`No matching validators for --only. Available: ${VALIDATORS.map(v => v.id).join(", ")}`);
  process.exit(2);
}

let datasets;
try {
  datasets = loadCoreDatasets();
} catch (err) {
  console.error(`[FAIL] load-data: ${err.message}`);
  process.exit(1);
}

let failed = 0;
for (const v of selected) {
  const start = performance.now();
  let res;
  try {
    res = await v.fn(datasets);
  } catch (err) {
    failed++;
    const ms = (performance.now() - start).toFixed(0);
    console.error(`[FAIL] ${v.id} (${ms}ms) — uncaught exception:\n - ${err?.stack || err?.message || String(err)}`);
    continue;
  }
  const ms = (performance.now() - start).toFixed(0);
  if (res.ok) {
    console.log(`[PASS] ${res.name} (${ms}ms): ${res.summary}`);
  } else {
    failed++;
    const shown = res.errors.slice(0, 50);
    const extra = res.errors.length > shown.length ? `\n - ... and ${res.errors.length - shown.length} more errors` : "";
    console.error(`[FAIL] ${res.name} (${ms}ms) — ${res.errors.length} error(s):\n - ${shown.join("\n - ")}${extra}`);
  }
}

const totalMs = (performance.now() - t0).toFixed(0);
if (failed > 0) {
  console.error(`\nDevotional validation FAILED: ${failed}/${selected.length} validator(s) failed (${totalMs}ms)`);
  process.exit(1);
}
console.log(`\nDevotional validation PASSED: ${selected.length}/${selected.length} validators passed (${totalMs}ms)`);
process.exit(0);
