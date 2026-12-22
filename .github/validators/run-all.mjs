import { performance } from "node:perf_hooks";
import { loadCoreDatasets } from "./lib/load-data.mjs";
import { validateCatalogIntegrity } from "./check-catalog-integrity.mjs";
import { validateScheduleOccasions } from "./check-schedule-occasions.mjs";
import { validateCitations } from "./check-citations.mjs";
import { validateTimingWindows } from "./check-timing-windows.mjs";
import { validateOrthography } from "./check-orthography.mjs";
import { validateRitualGuides } from "./check-ritual-guides.mjs";
import { validateEsmImports } from "./check-esm-imports.mjs";
import { validateStaticAssets } from "./check-static-assets.mjs";
import { validateMinAssets } from "./check-min-assets.mjs";
import { validateCacheBust } from "./check-cache-bust.mjs";
import { validateSecurityHeaders } from "./check-security-headers.mjs";
import { validateAstroEngine } from "./check-astro-engine.mjs";
import { validatePerfRuntime } from "./check-perf-runtime.mjs";
import { validatePerfBudgets } from "./check-perf-budgets.mjs";
import { validateBackupUnified } from "./check-backup-unified.mjs";
import { validateCrossTabSync } from "./check-cross-tab-sync.mjs";
import { validateAlertsAudio } from "./check-alerts-audio.mjs";
import { validateAlertsSchedule } from "./check-alerts-schedule.mjs";
import { validateTracker } from "./check-tracker.mjs";
import { validateCalendarUx } from "./check-calendar-ux.mjs";
import { validateLibrarySearchPicker } from "./check-library-search-picker.mjs";
import { validateDynamicStationAttachment } from "./check-dynamic-station-attachment.mjs";
import { validateUxCore } from "./check-ux-core.mjs";
import { validateUxReaderLayout } from "./check-ux-reader-layout.mjs";
import { validateUxTasbih } from "./check-ux-tasbih.mjs";
import { validateA11y } from "./check-a11y.mjs";
import { validateQiblaTargets } from "./check-qibla-targets.mjs";
import { validateExcusedWorshipDays } from "./check-excused-worship-days.mjs";
import { validateSwCacheSafety } from "./check-sw-cache-safety.mjs";
import { validateDevotionalTimingAccuracy } from "./check-devotional-timing-accuracy.mjs";
import { validateAsyncTzSync } from "./check-async-tz-sync.mjs";
import { validateShelfConsistency } from "./check-shelf-consistency.mjs";
import { validateHomeDeedSearch } from "./check-home-deed-search.mjs";

const VALIDATORS = [
  { id: "catalog-integrity", fn: validateCatalogIntegrity },
  { id: "schedule-occasions", fn: validateScheduleOccasions },
  { id: "citations", fn: validateCitations },
  { id: "timing-windows", fn: validateTimingWindows },
  { id: "orthography", fn: validateOrthography },
  { id: "ritual-guides", fn: validateRitualGuides },
  { id: "esm-imports", fn: validateEsmImports },
  { id: "static-assets", fn: validateStaticAssets },
  { id: "min-assets", fn: validateMinAssets },
  { id: "cache-bust", fn: validateCacheBust },
  { id: "security-headers", fn: validateSecurityHeaders },
  { id: "astro-engine", fn: validateAstroEngine },
  { id: "perf-runtime", fn: validatePerfRuntime },
  { id: "perf-budgets", fn: validatePerfBudgets },
  { id: "backup-unified", fn: validateBackupUnified },
  { id: "cross-tab-sync", fn: validateCrossTabSync },
  { id: "alerts-audio", fn: validateAlertsAudio },
  { id: "alerts-schedule", fn: validateAlertsSchedule },
  { id: "tracker", fn: validateTracker },
  { id: "calendar-ux", fn: validateCalendarUx },
  { id: "library-search-picker", fn: validateLibrarySearchPicker },
  { id: "dynamic-station-attachment", fn: validateDynamicStationAttachment },
  { id: "ux-core", fn: validateUxCore },
  { id: "ux-reader-layout", fn: validateUxReaderLayout },
  { id: "ux-tasbih", fn: validateUxTasbih },
  { id: "a11y", fn: validateA11y },
  { id: "qibla-targets", fn: validateQiblaTargets },
  { id: "excused-worship-days", fn: validateExcusedWorshipDays },
  { id: "sw-cache-safety", fn: validateSwCacheSafety },
  { id: "devotional-timing-accuracy", fn: validateDevotionalTimingAccuracy },
  { id: "async-tz-sync", fn: validateAsyncTzSync },
  { id: "shelf-consistency", fn: validateShelfConsistency },
  { id: "home-deed-search", fn: validateHomeDeedSearch }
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
  const res = await v.fn(datasets);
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
