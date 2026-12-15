import { isDirectExecution, readText } from "./lib/load-data.mjs";

export async function validateV148Fixes() {
  const errors = [];
  const assert = (cond, msg) => {
    if (!cond) errors.push(msg);
  };

  const timesCss = readText("assets/css/times.css");
  const baseCss = readText("assets/css/base.css");
  const timesJs = readText("assets/js/pages/times.js");
  const sharedShellSrc = readText("assets/js/shared-shell.js");
  const coreAppSrc = readText("assets/js/core-app.js");
  const htmlFiles = ["index.html", "calendar.html", "library.html", "tracker.html", "settings.html"];

  // 1. Card time slot (.w-time-badge) displays HH:MM:SS WITH NO BACKGROUND/BORDER/BOX-SHADOW
  assert(
    timesJs.includes("fmtTimeWithSeconds(st.time)"),
    "times.js must render card time with seconds via fmtTimeWithSeconds(st.time)"
  );
  assert(
    !timesJs.includes("card-check-btn") && !timesCss.includes(".card-check-btn"),
    "Outer .card-check-btn must remain removed (completion inside modal only)"
  );
  const badgeLine = timesCss.split(/\r?\n/).find(l => l.startsWith(".w-time-badge{")) || "";
  assert(
    badgeLine.includes("background:transparent") &&
    badgeLine.includes("border:none") &&
    badgeLine.includes("box-shadow:none") &&
    badgeLine.includes("font-variant-numeric:tabular-nums"),
    ".w-time-badge must have transparent background, no border, no box-shadow, and tabular-nums"
  );
  const activeBadgeLine = timesCss.split(/\r?\n/).find(l => l.startsWith(".w-card-wrap.active-now .w-time-badge{")) || "";
  assert(
    activeBadgeLine.includes("background:transparent") && activeBadgeLine.includes("border:none"),
    ".w-card-wrap.active-now .w-time-badge must also have transparent background and no border"
  );
  const endedBadgeLine = timesCss.split(/\r?\n/).find(l => l.startsWith(".w-card-wrap.ended-fixed .w-time-badge{")) || "";
  assert(
    endedBadgeLine.includes("background:transparent") && endedBadgeLine.includes("border:none"),
    ".w-card-wrap.ended-fixed .w-time-badge must also have transparent background and no border"
  );

  // 2. Single header notification icon (#notifBtn inside #notifMenuWrap) + restored #notifPopover with both buttons on same row
  for (const rel of htmlFiles) {
    const html = readText(rel);
    assert(
      html.includes('id="notifMenuWrap"') &&
      html.includes('id="notifBtn"') &&
      html.includes('aria-controls="notifPopover"') &&
      !html.includes('id="notifDisableBtn"'),
      `${rel} must have single #notifBtn inside #notifMenuWrap (aria-controls="notifPopover") and NO #notifDisableBtn in .app-bar`
    );
  }
  assert(
    sharedShellSrc.includes('id="notifPopover"') &&
    sharedShellSrc.includes("ensureNotifPopover()") &&
    sharedShellSrc.includes('<div class="notif-actions-row">') &&
    sharedShellSrc.includes('id="notifManageSettingsLink"') &&
    sharedShellSrc.includes('id="notifDisableBtn"') &&
    !sharedShellSrc.includes('id="notifAudioNote"') &&
    !sharedShellSrc.includes("إشعارات النظام مفعّلة") &&
    !sharedShellSrc.includes("وصوت الأذان والنغمات"),
    "shared-shell.js must include #notifPopover with #notifManageSettingsLink and #notifDisableBtn inside .notif-actions-row and without verbose status text"
  );
  const overlaysCss = readText("assets/css/overlays.css");
  assert(
    overlaysCss.includes(".notif-actions-row{display:flex;flex-wrap:nowrap;align-items:center;gap:8px;width:100%}"),
    "overlays.css must lay out .notif-actions-row side-by-side on a single row (display:flex;flex-wrap:nowrap)"
  );
  assert(
    coreAppSrc.includes('{ wrap: "#notifMenuWrap", trigger: "#notifBtn", panel: "#notifPopover" }') &&
    coreAppSrc.includes('toggleHeaderPopover("notifPopover", "notifBtn")'),
    "core-app.js must wire #notifBtn to toggle #notifPopover via HEADER_POPOVERS"
  );

  // 3. Monthly Imsakiyah: 4px accent line + border + tinted background AND clearly distinct obligatory vs recommended colors
  const obRowLine = timesCss.split(/\r?\n/).find(l => l.startsWith(".imsakiyah-table tbody tr.is-fasting-obligatory{")) || "";
  const recRowLine = timesCss.split(/\r?\n/).find(l => l.startsWith(".imsakiyah-table tbody tr.is-fasting-recommended{")) || "";
  const obBarLine = timesCss.split(/\r?\n/).find(l => l.startsWith(".imsakiyah-table tbody tr.is-fasting-obligatory td.imsakiyah-day-cell{")) || "";
  const recBarLine = timesCss.split(/\r?\n/).find(l => l.startsWith(".imsakiyah-table tbody tr.is-fasting-recommended td.imsakiyah-day-cell{")) || "";
  const obDarkBarLine = timesCss.split(/\r?\n/).find(l => l.startsWith('html[data-theme="dark"] .imsakiyah-table tbody tr.is-fasting-obligatory td.imsakiyah-day-cell{')) || "";
  const recDarkBarLine = timesCss.split(/\r?\n/).find(l => l.startsWith('html[data-theme="dark"] .imsakiyah-table tbody tr.is-fasting-recommended td.imsakiyah-day-cell{')) || "";
  assert(
    obRowLine && recRowLine && obRowLine !== recRowLine &&
    obBarLine.includes("inset -4px 0 0 #b45309") &&
    recBarLine.includes("inset -4px 0 0 #0f766e") &&
    obDarkBarLine.includes("inset -4px 0 0 #fbbf24") &&
    recDarkBarLine.includes("inset -4px 0 0 #2dd4bf"),
    "times.css must style obligatory (amber) and recommended (teal) Imsakiyah rows with distinct colors and 4px inline-start accent lines in both light and dark modes"
  );
  assert(
    timesCss.includes(".imsakiyah-legend-swatch.is-obligatory{") &&
    timesCss.includes(".imsakiyah-legend-swatch.is-recommended{") &&
    timesCss.includes("box-shadow:inset -4px 0 0 #b45309") &&
    timesCss.includes("box-shadow:inset -4px 0 0 #0f766e"),
    "times.css must style Imsakiyah legend swatches to match obligatory (amber) vs recommended (teal) palettes"
  );

  // 4. Cache version lockstep v148+
  const swSrc = readText("sw.js");
  const swMatch = swSrc.match(/CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  const cacheVer = swMatch ? Number(swMatch[1]) : 0;
  assert(cacheVer >= 148, `sw.js CACHE_NAME must be mafatih-m3-v148 or newer (got ${cacheVer})`);
  const expectedQuery = `?v=${cacheVer}`;
  for (const htmlFile of htmlFiles) {
    const htmlSrc = readText(htmlFile);
    assert(htmlSrc.includes(`theme-boot.js${expectedQuery}`), `${htmlFile} missing theme-boot.js${expectedQuery}`);
    assert(htmlSrc.includes(`base.css${expectedQuery}`), `${htmlFile} missing base.css${expectedQuery}`);
    assert(!htmlSrc.includes("?v=147"), `${htmlFile} must not contain stale ?v=147`);
  }

  return {
    name: "v148-fixes",
    ok: errors.length === 0,
    errors,
    summary: `Backgroundless card HH:MM:SS slot, single header #notifBtn + restored #notifPopover with side-by-side buttons, distinct amber/teal Imsakiyah accent lines, and v${cacheVer} lockstep verified`
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = await validateV148Fixes();
  if (res.ok) {
    console.log(`[PASS] ${res.name}: ${res.summary}`);
  } else {
    console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
    process.exit(1);
  }
}
