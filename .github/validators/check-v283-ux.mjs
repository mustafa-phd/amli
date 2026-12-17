import { statSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { runCli, readText, repoPath, createAssert } from "./lib/load-data.mjs";

export function validateV283Ux() {
  const { errors, assert } = createAssert();

  const indexHtml = readText("index.html");
  const baseCss = readText("assets/css/base.css");
  const timesCss = readText("assets/css/times.css");
  const amlCss = readText("assets/css/aml.css");
  const tasbihSharedCss = readText("assets/css/tasbih-shared.css");
  const verifyBadgeCss = readText("assets/css/verify-badge.css");
  const sharedShellJs = readText("assets/js/shared-shell.js");
  const coreAppJs = readText("assets/js/core-app.js");
  const deedModalJs = readText("assets/js/deed-modal.js");
  const searchHelpersJs = readText("assets/js/search-helpers.js");
  const tasbihModalJs = readText("assets/js/tasbih-modal.js");
  const stateJs = readText("assets/js/state.js");
  const swJs = readText("sw.js");
  const htmlPages = [
    ["index.html", indexHtml],
    ["calendar.html", readText("calendar.html")],
    ["library.html", readText("library.html")],
    ["tracker.html", readText("tracker.html")],
    ["settings.html", readText("settings.html")],
    ["aml.html", readText("aml.html")]
  ];

  // 1. Imsakiyah button (#monthlyTimetableBtn): visible 'إمساكية' label on >= 840px, icon-only on < 840px
  const timetableBtnMatch = indexHtml.match(/<button\b[^>]*id="monthlyTimetableBtn"[^>]*>[\s\S]*?<\/button>/);
  const timetableBtnHtml = timetableBtnMatch ? timetableBtnMatch[0] : "";
  assert(
    Boolean(timetableBtnHtml) &&
    timetableBtnHtml.includes('aria-label="إمساكية"') &&
    timetableBtnHtml.includes('title="إمساكية"') &&
    timetableBtnHtml.includes('<span class="icon-btn-label">إمساكية</span>'),
    "index.html #monthlyTimetableBtn must use accessible aria-label/title='إمساكية' and <span class=\"icon-btn-label\">إمساكية</span>"
  );

  // Base CSS hides .icon-btn-label below 840px and reveals it at >= 840px
  assert(
    baseCss.includes(".icon-btn-label{display:none}") &&
    /@media \(min-width:840px\)\{[\s\S]*?\.icon-btn-label\{[^}]*display:inline/.test(baseCss),
    "assets/css/base.css must hide .icon-btn-label on <840px and display:inline on >=840px"
  );

  // times.css styles .header-timetable-btn as 44x44 icon-only on <840px and auto-width labeled pill on >=840px
  assert(
    /\.header-timetable-btn\{[^}]*width:44px[^}]*min-width:44px[^}]*height:44px[^}]*padding:0/.test(timesCss),
    "assets/css/times.css .header-timetable-btn must default to 44x44 icon-only pill on <840px"
  );
  assert(
    /@media \(min-width:840px\)\{[\s\S]*?\.header-timetable-btn\{[^}]*width:auto[^}]*padding:0 12px/.test(timesCss),
    "assets/css/times.css must expand .header-timetable-btn to auto width with horizontal padding on >=840px"
  );
  assert(
    !/@media \(max-width:420px\)\{[\s\S]*?\.header-timetable-btn/.test(timesCss),
    "assets/css/times.css must remove obsolete @media (max-width:420px) .header-timetable-btn overrides"
  );

  // 2. Deep cleanup guards: dead CSS/SVG/JS leftovers must stay removed
  assert(!baseCss.includes("--md-sys-typescale-title-medium"), "assets/css/base.css must not reintroduce unused --md-sys-typescale-title-medium");
  assert(!baseCss.includes(".card-check-btn"), "assets/css/base.css must not reintroduce dead .card-check-btn rules");
  assert(!baseCss.includes(".card-bm-icon"), "assets/css/base.css must not reintroduce dead .card-bm-icon rule");
  assert(!baseCss.includes(".lib-card-wrap.half-focus"), "assets/css/base.css must not reintroduce dead .lib-card-wrap.half-focus rules");
  assert(!timesCss.includes(".prayer-group-pre") && !timesCss.includes(".prayer-group-post"), "assets/css/times.css must not reintroduce dead .prayer-group-pre/.prayer-group-post rules");
  assert(!amlCss.includes(".reader-tasbih-launch-head") && !amlCss.includes(".reader-tasbih-launch-actions"), "assets/css/aml.css must not reintroduce dead .reader-tasbih-launch-head/.reader-tasbih-launch-actions rules");
  assert(!tasbihSharedCss.includes(".tasbih-saved-chip"), "assets/css/tasbih-shared.css must not reintroduce dead .tasbih-saved-chip rules");
  assert(!verifyBadgeCss.includes(".card-prog-foot .verify-badge"), "assets/css/verify-badge.css must not reintroduce dead .card-prog-foot .verify-badge rule");
  assert(!sharedShellJs.includes('id="ic-content_copy"'), "assets/js/shared-shell.js must not reintroduce unused ic-content_copy SVG symbol");
  assert(
    !coreAppJs.includes("getTemporalBadgeLabel") &&
    !searchHelpersJs.includes("getTemporalBadgeLabel") &&
    !deedModalJs.includes("getTemporalBadgeLabel"),
    "Dead getTemporalBadgeLabel helper must stay removed across core-app.js, search-helpers.js, and deed-modal.js"
  );
  assert(!coreAppJs.includes("getCompletionAriaLabel"), "Dead getCompletionAriaLabel helper must stay removed from core-app.js");

  // 3. Tasbih modal completed-sessions removal & Tasbih FAB count badge removal
  assert(
    !tasbihModalJs.includes("جلسات مكتملة") &&
    !tasbihModalJs.includes("جلسة مكتملة") &&
    !tasbihModalJs.includes("جلستان مكتملتان"),
    "assets/js/tasbih-modal.js must not display completed sessions ('جلسات مكتملة') in the Tasbih modal"
  );
  assert(
    tasbihModalJs.includes("dailyTotalPill.textContent = `تسبيح اليوم: ${stats.todayDhikrTotal}`;"),
    "assets/js/tasbih-modal.js #tasbihDailyTotal must display only 'تسبيح اليوم: <count>' without completed sessions"
  );
  assert(
    !tasbihModalJs.includes("syncTasbihFabBadge") && !tasbihModalJs.includes("tasbihFabBadgeDirty"),
    "assets/js/tasbih-modal.js must not reference removed syncTasbihFabBadge or tasbihFabBadgeDirty"
  );
  assert(
    !stateJs.includes("syncTasbihFabBadge") && !stateJs.includes("tasbihFabBadge"),
    "assets/js/state.js must not retain dead syncTasbihFabBadge or #tasbihFabBadge updater"
  );
  assert(
    !baseCss.includes(".tasbih-fab-badge"),
    "assets/css/base.css must not retain dead .tasbih-fab-badge rules"
  );
  for (const [pageName, htmlSrc] of htmlPages) {
    assert(
      !htmlSrc.includes("tasbihFabBadge") &&
      !htmlSrc.includes("tasbihFabCount") &&
      !htmlSrc.includes("readerTasbihFabCount") &&
      !htmlSrc.includes("tasbih-fab-badge"),
      `${pageName} must not render a count badge inside the floating Tasbih button`
    );
  }

  // 4. Cache bust & size budgets
  const swVerMatch = swJs.match(/const CACHE_NAME = 'mafatih-m3-v(\d+)';/);
  assert(Boolean(swVerMatch) && Number(swVerMatch[1]) >= 283, "sw.js CACHE_NAME must be 'mafatih-m3-v283' or newer");
  const coreAppBytes = statSync(repoPath("assets/js/core-app.js")).size;
  const baseCssBytes = statSync(repoPath("assets/css/base.css")).size;
  const baseCssGzBytes = gzipSync(Buffer.from(baseCss, "utf8"), { level: 9 }).length;
  assert(coreAppBytes < 115000, `assets/js/core-app.js exceeds 115,000 B budget: ${coreAppBytes}`);
  assert(baseCssBytes < 45000, `assets/css/base.css exceeds 45,000 B raw budget: ${baseCssBytes}`);
  assert(baseCssGzBytes < 8500, `assets/css/base.css exceeds 8,500 B gz9 budget: ${baseCssGzBytes}`);

  return {
    name: "v283-ux",
    ok: errors.length === 0,
    summary: `v283/v284 responsive Imsakiyah button, Tasbih clean FAB & no completed-sessions label, and deep cleanup verified (core-app ${(coreAppBytes / 1024).toFixed(1)}KB, base.css ${(baseCssBytes / 1024).toFixed(1)}KB/${(baseCssGzBytes / 1024).toFixed(1)}KB gz)`,
    errors
  };
}

await runCli(import.meta.url, validateV283Ux);
