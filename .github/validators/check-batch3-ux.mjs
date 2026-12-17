import { runCli, readText, createAssert } from "./lib/load-data.mjs";
import { withMockEnv } from "./lib/mock-env.mjs";
import {
  GREGORIAN_MONTHS_AR,
  formatGregorianMonthAr,
  formatGregorianMonthYearAr,
  formatGregorianShortAr,
  formatGregorianDateAr,
  formatGregorianTimestampAr,
  bindTablistKeyboard
} from "../../assets/js/state.js";
import {
  getAccordionItems,
  toast
} from "../../assets/js/core-app.js";
import {
  getCitationPendingNoticeText,
  renderProvenanceHtml,
  renderActSourcePopoverHtml
} from "../../assets/js/provenance-popover.js";

export async function validateBatch3Ux(datasets) {
  const { errors, assert } = createAssert();

  const coreJs = readText("assets/js/core-app.js");
  const timesJs = readText("assets/js/pages/times.js");
  const calendarJs = readText("assets/js/pages/calendar.js");
  const trackerTasbihJs = readText("assets/js/tracker-tasbih.js");
  const tasbihModalJs = readText("assets/js/tasbih-modal.js");
  const deedModalJs = readText("assets/js/deed-modal.js");
  const readerJs = readText("assets/js/reader.js");
  const locationHubJs = readText("assets/js/location-hub.js");
  const backupJs = readText("assets/js/backup.js");
  const baseCss = readText("assets/css/base.css");
  const overlaysCss = readText("assets/css/overlays.css");
  const tasbihSharedCss = readText("assets/css/tasbih-shared.css");
  const deedSharedCss = readText("assets/css/deed-shared.css");
  const timesCss = readText("assets/css/times.css");
  const trackerCss = readText("assets/css/tracker.css");
  const calendarCss = readText("assets/css/calendar.css");
  const settingsHtml = readText("settings.html");
  const settingsJs = readText("assets/js/pages/settings.js");

  // 1. Preview mode station modal controls
  assert(
    /function\s+bindModalChecklistHandlers\(container\s*=\s*\$\("#dlgBody"\),\s*ctx\s*=\s*state\.activeModal\)[\s\S]{0,160}Boolean\(ctx\.previewMode\)/.test(deedModalJs),
    "deed-modal.js bindModalChecklistHandlers must be preview-aware via ctx.previewMode"
  );
  assert(!timesJs.includes(".step-chk"), "times.js must not reference removed .step-chk selector");
  assert(
    /const\s+openHeroEntry[\s\S]{0,260}openStationModal\(entry\.item,\s*\{\s*dateObj:\s*state\.hijri,\s*triggerEl,\s*previewMode:\s*false\s*\}\)/.test(timesJs),
    "times.js openHeroEntry must open station modal with { previewMode: false }"
  );
  assert(
    /\.acc-check:disabled,\s*\.acc-check\[aria-disabled="true"\]\{/.test(deedSharedCss),
    "deed-shared.css must style disabled .acc-check controls"
  );

  // 2. Tasbih reset undo, active preset guard, modal controls, toast null-guard, and Reader lifecycle
  assert(
    tasbihModalJs.includes('id="tasbihDailyTotal"') && settingsHtml.includes('id="settingsTasbihHapticToggle"'),
    "tasbih-modal.js must include #tasbihDailyTotal and settings.html must include #settingsTasbihHapticToggle"
  );
  assert(
    /selectTasbihPreset\([^,]+,\s*\{\s*forceReset:\s*false\s*\}\)/.test(tasbihModalJs),
    "tasbih-modal.js preset selection must pass { forceReset: false }"
  );
  assert(
    tasbihModalJs.includes("function restoreTasbihSnapshot(") &&
    tasbihModalJs.includes('actionLabel: "تراجع"'),
    "tasbih-modal.js must provide undo snackbar via restoreTasbihSnapshot"
  );
  assert(
    settingsJs.includes('$("#settingsTasbihHapticToggle")') || settingsJs.includes('getElementById("settingsTasbihHapticToggle")'),
    "settings.js must bind #settingsTasbihHapticToggle"
  );
  // Runtime check: toast() must safely no-op without throwing when #snack is absent
  withMockEnv({ globals: { document: { querySelector: () => null, getElementById: () => null } } }, () => {
    let threw = false;
    try {
      toast("test", { actionLabel: "تراجع", onAction: () => {} });
    } catch {
      threw = true;
    }
    assert(!threw, "toast() must safely no-op when #snack or #snackMsg is missing");
  });
  assert(
    /function\s+openReaderCollectionSheet[\s\S]{0,250}pauseReaderAutoScroll\(\)/.test(readerJs),
    "reader.js openReaderCollectionSheet must call pauseReaderAutoScroll()"
  );
  assert(
    /function\s+openReaderGuideSheet[\s\S]{0,250}pauseReaderAutoScroll\(\)/.test(readerJs),
    "reader.js openReaderGuideSheet must call pauseReaderAutoScroll()"
  );
  assert(
    /if\s*\(\s*(?:scroller\.)?scrollTop\s*>\s*24\s*\)\s*hideResumeChip\(\)/.test(readerJs),
    "reader.js scroll handler must dismiss #readerResumeChip when scrollTop > 24"
  );
  assert(
    (/prefers-reduced-motion:\s*reduce/.test(readerJs) || (/prefers-reduced-motion:\s*reduce/.test(readText("assets/js/state.js")) && /prefersReducedMotion\(\)/.test(readerJs))),
    "reader.js must honor prefers-reduced-motion for smooth scrolling"
  );

  // 3. Shared Arabic Gregorian date helper & RTL CSS direction fixes
  assert(
    Array.isArray(GREGORIAN_MONTHS_AR) && GREGORIAN_MONTHS_AR.length === 12 &&
    GREGORIAN_MONTHS_AR[0] === "كانون الثاني" && GREGORIAN_MONTHS_AR[11] === "كانون الأول",
    "GREGORIAN_MONTHS_AR must export 12 Iraqi/Levantine Arabic month names"
  );
  assert(formatGregorianMonthAr({ year: 2026, month: 1, day: 1 }) === "كانون الثاني", "formatGregorianMonthAr mismatch");
  assert(formatGregorianMonthYearAr({ year: 2026, month: 4, day: 1 }) === "نيسان 2026", "formatGregorianMonthYearAr mismatch");
  assert(formatGregorianShortAr({ year: 2026, month: 3, day: 5 }) === "5 آذار", "formatGregorianShortAr mismatch");
  assert(formatGregorianDateAr(new Date(Date.UTC(2026, 2, 15, 12, 0, 0)), { timeZone: "UTC" }) === "15 آذار 2026", "formatGregorianDateAr mismatch");
  assert(formatGregorianTimestampAr("2026-03-15T12:30:00Z").includes("آذار 2026"), "formatGregorianTimestampAr mismatch");
  for (const [label, src] of [
    ["times.js", timesJs],
    ["calendar.js", calendarJs],
    ["tracker-tasbih.js", trackerTasbihJs],
    ["core-app.js", coreJs],
    ["backup.js", backupJs]
  ]) {
    assert(!src.includes("QADA_GREGORIAN_MONTHS_AR"), `${label} must not define duplicate QADA_GREGORIAN_MONTHS_AR`);
    assert(!/const\s+GREGORIAN_MONTHS_AR\s*=/.test(src), `${label} must not redefine GREGORIAN_MONTHS_AR locally`);
    assert(!/toLocaleDateString\(["']ar-IQ["']/.test(src), `${label} must use shared Gregorian helper instead of toLocaleDateString("ar-IQ")`);
    assert(!/Intl\.DateTimeFormat\(["']ar-IQ["']/.test(src), `${label} must use shared Gregorian helper instead of Intl.DateTimeFormat("ar-IQ")`);
  }
  assert(/\.calc-preview-time\{[^}]*direction:rtl;unicode-bidi:isolate/.test(overlaysCss), "overlays.css .calc-preview-time must set direction:rtl;unicode-bidi:isolate");
  assert(/\.tasbih-count-sub\{[^}]*direction:rtl;unicode-bidi:isolate/.test(tasbihSharedCss), "tasbih-shared.css .tasbih-count-sub must set direction:rtl;unicode-bidi:isolate");
  assert(/\.w-time-badge\{[^}]*direction:rtl;unicode-bidi:isolate/.test(timesCss), "times.css .w-time-badge must set direction:rtl;unicode-bidi:isolate");
  assert(/\.imsakiyah-time-cell\{[^}]*direction:rtl;unicode-bidi:isolate/.test(timesCss), "times.css .imsakiyah-time-cell must set direction:rtl;unicode-bidi:isolate");
  assert(/\.tracker-prayer-time\{[^}]*direction:rtl;unicode-bidi:isolate/.test(trackerCss), "tracker.css .tracker-prayer-time must set direction:rtl;unicode-bidi:isolate");
  assert(
    backupJs.includes('class="backup-mode-copy"') && overlaysCss.includes(".backup-mode-copy{"),
    "backup.js and overlays.css must vertically stack .backup-mode-sub inside .backup-mode-copy"
  );

  // 4. Semantic button & error states
  assert(
    /\.btn:disabled,\.btn\[aria-disabled="true"\]\{[^}]*opacity:\.45[^}]*cursor:not-allowed/.test(baseCss) &&
    /\.sl:disabled,\.sl\[aria-disabled="true"\]\{[^}]*cursor:not-allowed/.test(baseCss),
    "base.css must define global disabled button and .sl state (opacity:.45, cursor:not-allowed)"
  );
  assert(
    /\.btn\.pop-action:disabled\{[^}]*cursor:wait/.test(baseCss),
    "base.css must preserve .btn.pop-action:disabled wait cursor"
  );
  assert(
    /\.btn\.btn-danger\{[^}]*var\(--c-error-container\)[^}]*var\(--c-error\)/.test(baseCss) &&
    /\.loc-alert\{[^}]*var\(--c-error-container\)[^}]*var\(--c-error\)/.test(overlaysCss) &&
    /\.loc-input\[aria-invalid="true"\]\{[^}]*var\(--c-error\)/.test(overlaysCss) &&
    /\.calc-input\[aria-invalid="true"\]\{[^}]*var\(--c-error\)/.test(overlaysCss),
    "base.css and overlays.css must use semantic --c-error / --c-error-container tokens for danger & invalid states"
  );
  assert(
    /function openConfirmModal\([\s\S]*?class="btn btn-danger sl"/.test(coreJs),
    "core-app.js openConfirmModal must render confirm button with btn-danger class"
  );
  for (const id of ["trackerQadaResetConfirmBtn", "qadaImportConfirmBtn"]) {
    assert(
      new RegExp(`openConfirmModal\\(\\{[\\s\\S]*?confirmId:\\s*["']${id}["']`).test(trackerTasbihJs),
      `tracker-tasbih.js #${id} must wire through openConfirmModal (btn-danger)`
    );
  }

  // 5. Static CSS boundary check: shared UX rules moved from times.css to base.css & calendar.css
  const timesCssNoPrint = timesCss.replace(/@media print\{[\s\S]*$/m, "");
  assert(!timesCssNoPrint.includes(".snack"), "times.css must not contain non-print .snack rules (moved to base.css)");
  assert(!timesCssNoPrint.includes(".adhan-banner"), "times.css must not contain non-print .adhan-banner rules (moved to base.css)");
  assert(
    !timesCss.includes("@supports selector(:has(*))") &&
    !timesCss.includes(".hijri-bar:has(:focus-visible)"),
    "times.css must not contain shared :has(:focus-visible) focus-ring rules (moved to base.css)"
  );
  assert(!timesCss.includes("forced-colors:active"), "times.css must not contain shared forced-colors rules (moved to base.css/calendar.css)");
  assert(
    baseCss.includes(".adhan-banner{bottom:calc(24px") &&
    baseCss.includes(".hijri-bar:has(:focus-visible),.sbar:has(:focus-visible),.sw:has(input:focus-visible){outline:var(--focus-ring-width) solid var(--focus-ring-color)") &&
    baseCss.includes("@media (forced-colors:active)"),
    "base.css must own desktop .snack/.adhan-banner offset, :has(:focus-visible) focus-ring rules, and shared forced-colors rules"
  );
  assert(
    /@media\s*\(forced-colors:active\)[\s\S]*\.cat-item\[aria-pressed="true"\]/.test(calendarCss),
    "calendar.css must own .cat-item[aria-pressed='true'] forced-colors rules"
  );

  // 6. Shared tablist keyboard helper & calendar focus preservation
  assert(typeof bindTablistKeyboard === "function", "state.js must export bindTablistKeyboard");
  {
    const tabs = [
      { id: "t0", getAttribute: k => (k === "aria-selected" ? "true" : null) },
      { id: "t1", getAttribute: k => (k === "aria-selected" ? "false" : null) }
    ];
    withMockEnv({ globals: { document: { documentElement: { dir: "rtl" }, activeElement: tabs[0] } } }, () => {
      const handlers = new Map();
      let activated = [];
      const tablist = {
        dir: "rtl",
        addEventListener(ev, fn) { handlers.set(ev, fn); }
      };
      bindTablistKeyboard(tablist, tabs, tab => activated.push(tab.id));
      const keydown = handlers.get("keydown");
      assert(typeof keydown === "function", "bindTablistKeyboard must attach keydown listener");
      let prevented = false;
      keydown({
        key: "ArrowLeft",
        preventDefault() { prevented = true; }
      });
      assert(prevented && activated[0] === "t1", "RTL ArrowLeft must advance to next tab and call onActivate");
    });
  }
  assert(
    locationHubJs.includes("requestHubLocationSwitch") &&
    !locationHubJs.includes("hubTabCalc") &&
    !locationHubJs.includes("renderHubTabsHtml"),
    "location-hub.js must route #calcSwitchToLocBtn through requestHubLocationSwitch without hub tab switcher (#hubTabCalc)"
  );
  assert(
    calendarJs.includes("preserveFocusAcrossRender") &&
    calendarJs.includes("#searchActsList") &&
    calendarJs.includes("#desktopCatList") &&
    calendarJs.includes("function removeRecentSearch("),
    "calendar.js must preserve focus across search act types, categories, and recent-search removal"
  );

  // 7. Sticky Imsakiyah headers/day col, mobile <380px heatmap wrap, desktop 384px calendar sidebar
  assert(
    timesCss.includes(".imsakiyah-table thead th{position:sticky;top:0") &&
    timesCss.includes("td.imsakiyah-day-cell") &&
    /@media print\{[\s\S]*position:static/.test(timesCss),
    "times.css must implement sticky Imsakiyah headers & day column with @media print reset"
  );
  assert(
    /@media\s*\(max-width:380px\)\{\s*\.history-grid:not\(\.is-30\)\{grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/.test(trackerCss),
    "tracker.css must wrap 7-day .history-grid:not(.is-30) to 4 columns below 380px"
  );
  assert(
    /body\[data-page="calendar"\]\s+\.wrap\{[^}]*grid-template-columns:384px minmax\(0,1fr\)/.test(calendarCss),
    "calendar.css desktop calendar sidebar must be 384px"
  );

  // 8. Lane 1 UI-side follow-up: tier-aware provenance rendering
  assert(typeof getCitationPendingNoticeText === "function", "core-app.js must export getCitationPendingNoticeText");
  let mafatihOnlyCount = 0;
  let structuralNoteCount = 0;
  let sourceLinkedPendingCount = 0;
  for (const rec of datasets.full) {
    const citEntry = datasets.citations[String(rec.id)];
    const mergedRec = citEntry ? { ...rec, citations: citEntry.citations, source_tier: citEntry.source_tier || rec.source_tier } : rec;
    const provHtml = renderProvenanceHtml(mergedRec);
    const popHtml = renderActSourcePopoverHtml(mergedRec);
    const citations = Array.isArray(mergedRec.citations) ? mergedRec.citations : [];
    const tier = mergedRec.source_tier || (citations[0] && citations[0].source_tier) || "";
    if (tier === "mafatih_only") {
      mafatihOnlyCount++;
      assert(!provHtml.includes("prov-pending-notice"), `mafatih_only record #${rec.id} must not render prov-pending-notice`);
      assert(!popHtml.includes("source-pop-pending-notice"), `mafatih_only record #${rec.id} must not render source-pop-pending-notice`);
    } else if (tier === "structural_note") {
      structuralNoteCount++;
      assert(!provHtml.includes("prov-pending-notice"), `structural_note record #${rec.id} must not render prov-pending-notice`);
      assert(!popHtml.includes("source-pop-pending-notice"), `structural_note record #${rec.id} must not render source-pop-pending-notice`);
    } else if (tier === "source_linked") {
      const hasNumericPage = citations.some(c => typeof c.page === "number" && Number.isFinite(c.page) && c.page >= 1);
      if (!hasNumericPage) {
        sourceLinkedPendingCount++;
        assert(provHtml.includes("prov-pending-notice"), `source_linked record #${rec.id} without numeric page must keep prov-pending-notice`);
      }
    }
  }
  const synthMafatih = {
    id: 99901,
    title: "اختبار مفاتيح",
    verification_status: "mafatih_only",
    citations: [{ source_id: "mafatih", book_title: "مفاتيح الجنان", author: "الشيخ عباس القمي", narrator_specificity: "compiler" }]
  };
  assert(
    !renderProvenanceHtml(synthMafatih).includes("prov-pending-notice") &&
    renderProvenanceHtml(synthMafatih).includes("دون تخريج حديثي منفصل") &&
    !renderActSourcePopoverHtml(synthMafatih).includes("source-pop-pending-notice"),
    "Synthetic mafatih_only record must show compiler context without pending notice"
  );
  const synthStructural = {
    id: 99902,
    title: "اختبار ملاحظة",
    entry_kind: "structural_note",
    citations: [{ source_id: "mafatih", book_title: "مفاتيح الجنان", author: "الشيخ عباس القمي", attribution_type: "structural_note" }]
  };
  assert(
    !renderProvenanceHtml(synthStructural).includes("prov-pending-notice") &&
    renderProvenanceHtml(synthStructural).includes("مقدمة تحريرية") &&
    !renderActSourcePopoverHtml(synthStructural).includes("source-pop-pending-notice"),
    "Synthetic structural_note record must show editorial context without pending notice"
  );

  // Mixed-pagination notice (secondary citation with page >= 1 alongside unpaginated primary source)
  const rec305 = datasets.full.find(r => r.id === 305);
  const cit305 = datasets.citations["305"];
  const citations305 = (cit305 && Array.isArray(cit305.citations) ? cit305.citations : (rec305 && rec305.citations)) || [];
  const notice305 = getCitationPendingNoticeText(citations305, { verification_tier: rec305?.verification_tier || "source_linked" });
  assert(
    notice305.includes("المرجع الثانوي") && notice305.includes("للمصدر الأولي"),
    `ID 305 must emit mixed-pagination notice acknowledging secondary pagination and pending primary pagination (got: "${notice305}")`
  );
  const synthMixedGeneric = [
    { source_id: "bihar_al_anwar", source_tier: "secondary", volume: 99, page: 114, narrator_specificity: "specific" },
    { source_id: "misbah_al_zair", source_tier: "primary", narrator_specificity: "generic_umbrella" }
  ];
  const noticeMixedGeneric = getCitationPendingNoticeText(synthMixedGeneric, { verification_tier: "umbrella_linked" });
  assert(
    noticeMixedGeneric.includes("المرجع الثانوي") && noticeMixedGeneric.includes("والرواة") && noticeMixedGeneric.includes("للمصدر الأولي"),
    `Synthetic mixed-pagination record with generic_umbrella must mention secondary pagination, narrators, and primary source (got: "${noticeMixedGeneric}")`
  );

  // 9. Lane 1 UI-side follow-up: Wudu step ordering & legacy namaz fallback removal
  assert(
    !coreJs.includes("صلوات ركعتية (نماز)"),
    "core-app.js must not contain legacy 'صلوات ركعتية (نماز)' category fallback"
  );
  const synthSteps = [
    { title: "النهوض والاستعداد", body: "النهوض والاستعداد للعبادة." },
    { title: "النية", body: "أصلي هذه الصلاة قربة إلى الله تعالى." },
    { title: "الركعة الأولى", body: "قراءة الفاتحة." }
  ];
  const accItems = getAccordionItems(synthSteps, { includeWudu: true, fadila: "فضل عظيم لهذه الصلاة." });
  const titles = accItems.map(x => x.title);
  const prepIdx = titles.indexOf("النهوض والاستعداد");
  const wuduIdx = titles.findIndex(t => t.includes("الوضوء"));
  const niyyahIdx = titles.indexOf("النية");
  assert(
    prepIdx >= 0 && wuduIdx === prepIdx + 1 && niyyahIdx === wuduIdx + 1,
    `Wudu step must appear right after النهوض والاستعداد and before النية (got: ${titles.join(" -> ")})`
  );

  return {
    name: "batch3-ux",
    ok: errors.length === 0,
    errors,
    summary: `Preview modal, Tasbih undo & controls, Reader lifecycle, Arabic Gregorian helpers & RTL CSS, semantic buttons/errors, CSS boundary, tablist keyboard & focus, sticky Imsakiyah/mobile heatmap/384px calendar, tier-aware provenance (${mafatihOnlyCount} mafatih_only, ${structuralNoteCount} structural_note, ${sourceLinkedPendingCount} pending source_linked), and Wudu ordering verified`
  };
}

await runCli(import.meta.url, validateBatch3Ux, { loadDatasets: true });
