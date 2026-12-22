import { performance } from "node:perf_hooks";
import { loadCoreDatasets } from "./lib/load-data.mjs";
import { validateManifest } from "./check-manifest.mjs";
import { validateParity } from "./check-parity.mjs";
import { validateScheduleBuckets } from "./check-schedule-buckets.mjs";
import { validateCitations } from "./check-citations.mjs";
import { validateTimingWindows } from "./check-timing-windows.mjs";
import { validateOrthography } from "./check-orthography.mjs";
import { validateRitualGuides } from "./check-ritual-guides.mjs";
import { validateDuplicates } from "./check-duplicates.mjs";
import { validateOrphans } from "./check-orphans.mjs";
import { validateEsmImports } from "./check-esm-imports.mjs";
import { validateStaticAssets } from "./check-static-assets.mjs";
import { validateMinAssets } from "./check-min-assets.mjs";
import { validateCacheBust } from "./check-cache-bust.mjs";
import { validateSecurityHeaders } from "./check-security-headers.mjs";
import { validateAstroEngine } from "./check-astro-engine.mjs";
import { validateHydrationPerf } from "./check-hydration-perf.mjs";
import { validateTasbihTapPerf } from "./check-tasbih-tap-perf.mjs";
import { validateBackupUnified } from "./check-backup-unified.mjs";
import { validateQadaReset } from "./check-qada-reset.mjs";
import { validateCrossTabSync } from "./check-cross-tab-sync.mjs";
import { validateForegroundAdhan } from "./check-foreground-adhan.mjs";
import { validateTrackerPastDay } from "./check-tracker-past-day.mjs";
import { validateDayStepperImsakiyah } from "./check-day-stepper-imsakiyah.mjs";
import { validateSettingsAlertsCalc } from "./check-settings-alerts-calc.mjs";
import { validateTrackerQadaZeroState } from "./check-tracker-qada-zero-state.mjs";
import { validateLibrarySearchPicker } from "./check-library-search-picker.mjs";
import { validateMobileCalendarJump } from "./check-mobile-calendar-jump.mjs";
import { validateDynamicStationAttachment } from "./check-dynamic-station-attachment.mjs";
import { validateBatch2Ux } from "./check-batch2-ux.mjs";
import { validateV146Fixes } from "./check-v146-fixes.mjs";
import { validateV147Fixes } from "./check-v147-fixes.mjs";
import { validateV148Fixes } from "./check-v148-fixes.mjs";
import { validateV149Fixes } from "./check-v149-fixes.mjs";
import { validateV150HijriSettings } from "./check-v150-hijri-settings.mjs";
import { validateMidnightAlerts } from "./check-midnight-alerts.mjs";
import { validateFastingTaxonomy } from "./check-fasting-taxonomy.mjs";
import { validateScheduleOrdering } from "./check-schedule-ordering.mjs";
import { validateOccasionFallback } from "./check-occasion-fallback.mjs";
import { validateArabicUiFormatting } from "./check-arabic-ui-formatting.mjs";
import { validateBatch3Ux } from "./check-batch3-ux.mjs";
import { validatePerfBatch4a } from "./check-perf-batch-4a.mjs";
import { validatePerfBatch4b } from "./check-perf-batch-4b.mjs";
import { validateBatch5aUx } from "./check-batch5a-ux.mjs";
import { validateBatch5bParity } from "./check-batch5b-parity.mjs";
import { validateFormControlContrast } from "./check-form-control-contrast.mjs";
import { validateTasbihRoundEdit } from "./check-tasbih-round-edit.mjs";
import { validateReaderCounter } from "./check-reader-counter.mjs";
import { validateTimetableExport } from "./check-timetable-export.mjs";
import { validatePerPrayerAlerts } from "./check-per-prayer-alerts.mjs";
import { validateQiblaTargets } from "./check-qibla-targets.mjs";
import { validateExcusedWorshipDays } from "./check-excused-worship-days.mjs";
import { validateSwCacheSafety } from "./check-sw-cache-safety.mjs";
import { validateDevotionalTimingAccuracy } from "./check-devotional-timing-accuracy.mjs";
import { validateHighContrastBorders } from "./check-high-contrast-borders.mjs";
import { validatePerfV244 } from "./check-perf-v244.mjs";
import { validateWcagA11yV245 } from "./check-wcag-a11y-v245.mjs";
import { validateAmlLayoutSepia } from "./check-aml-layout-sepia.mjs";
import { validateV277Ux } from "./check-v277-ux.mjs";
import { validateV280Ux } from "./check-v280-ux.mjs";
import { validateV281Ux } from "./check-v281-ux.mjs";
import { validateV282Ux } from "./check-v282-ux.mjs";
import { validateV283Ux } from "./check-v283-ux.mjs";
import { validatePrintLayout } from "./check-print-layout.mjs";
import { validateAsyncTzSync } from "./check-async-tz-sync.mjs";
import { validateOccasionNotificationRouting } from "./check-occasion-notification-routing.mjs";
import { validateLocationHubPerf } from "./check-location-hub-perf.mjs";
import { validateShelfConsistency } from "./check-shelf-consistency.mjs";

const VALIDATORS = [
  { id: "manifest", fn: validateManifest },
  { id: "parity", fn: validateParity },
  { id: "schedule-buckets", fn: validateScheduleBuckets },
  { id: "citations", fn: validateCitations },
  { id: "timing-windows", fn: validateTimingWindows },
  { id: "orthography", fn: validateOrthography },
  { id: "ritual-guides", fn: validateRitualGuides },
  { id: "duplicates", fn: validateDuplicates },
  { id: "orphans", fn: validateOrphans },
  { id: "esm-imports", fn: validateEsmImports },
  { id: "static-assets", fn: validateStaticAssets },
  { id: "min-assets", fn: validateMinAssets },
  { id: "cache-bust", fn: validateCacheBust },
  { id: "security-headers", fn: validateSecurityHeaders },
  { id: "astro-engine", fn: validateAstroEngine },
  { id: "hydration-perf", fn: validateHydrationPerf },
  { id: "tasbih-tap-perf", fn: validateTasbihTapPerf },
  { id: "backup-unified", fn: validateBackupUnified },
  { id: "qada-reset", fn: validateQadaReset },
  { id: "cross-tab-sync", fn: validateCrossTabSync },
  { id: "foreground-adhan", fn: validateForegroundAdhan },
  { id: "tracker-past-day", fn: validateTrackerPastDay },
  { id: "day-stepper-imsakiyah", fn: validateDayStepperImsakiyah },
  { id: "settings-alerts-calc", fn: validateSettingsAlertsCalc },
  { id: "tracker-qada-zero-state", fn: validateTrackerQadaZeroState },
  { id: "library-search-picker", fn: validateLibrarySearchPicker },
  { id: "mobile-calendar-jump", fn: validateMobileCalendarJump },
  { id: "dynamic-station-attachment", fn: validateDynamicStationAttachment },
  { id: "batch2-ux", fn: validateBatch2Ux },
  { id: "v146-fixes", fn: validateV146Fixes },
  { id: "v147-fixes", fn: validateV147Fixes },
  { id: "v148-fixes", fn: validateV148Fixes },
  { id: "v149-fixes", fn: validateV149Fixes },
  { id: "v150-hijri-settings", fn: validateV150HijriSettings },
  { id: "midnight-alerts", fn: validateMidnightAlerts },
  { id: "fasting-taxonomy", fn: validateFastingTaxonomy },
  { id: "schedule-ordering", fn: validateScheduleOrdering },
  { id: "occasion-fallback", fn: validateOccasionFallback },
  { id: "arabic-ui-formatting", fn: validateArabicUiFormatting },
  { id: "batch3-ux", fn: validateBatch3Ux },
  { id: "perf-batch-4a", fn: validatePerfBatch4a },
  { id: "perf-batch-4b", fn: validatePerfBatch4b },
  { id: "batch5a-ux", fn: validateBatch5aUx },
  { id: "batch5b-parity", fn: validateBatch5bParity },
  { id: "form-control-contrast", fn: validateFormControlContrast },
  { id: "tasbih-round-edit", fn: validateTasbihRoundEdit },
  { id: "reader-counter", fn: validateReaderCounter },
  { id: "timetable-export", fn: validateTimetableExport },
  { id: "per-prayer-alerts", fn: validatePerPrayerAlerts },
  { id: "qibla-targets", fn: validateQiblaTargets },
  { id: "excused-worship-days", fn: validateExcusedWorshipDays },
  { id: "sw-cache-safety", fn: validateSwCacheSafety },
  { id: "devotional-timing-accuracy", fn: validateDevotionalTimingAccuracy },
  { id: "high-contrast-borders", fn: validateHighContrastBorders },
  { id: "perf-v244", fn: validatePerfV244 },
  { id: "wcag-a11y-v245", fn: validateWcagA11yV245 },
  { id: "aml-layout-sepia", fn: validateAmlLayoutSepia },
  { id: "v277-ux", fn: validateV277Ux },
  { id: "v280-ux", fn: validateV280Ux },
  { id: "v281-ux", fn: validateV281Ux },
  { id: "v282-ux", fn: validateV282Ux },
  { id: "v283-ux", fn: validateV283Ux },
  { id: "print-layout", fn: validatePrintLayout },
  { id: "async-tz-sync", fn: validateAsyncTzSync },
  { id: "occasion-notification-routing", fn: validateOccasionNotificationRouting },
  { id: "location-hub-perf", fn: validateLocationHubPerf },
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
