import { isDirectExecution, readText } from "./lib/load-data.mjs";
import { fmtTimeWithSeconds } from "../../assets/js/core-app.js";

export async function validateV146Fixes() {
  const errors = [];
  const assert = (cond, msg) => {
    if (!cond) errors.push(msg);
  };

  // 1. Deed completion button visible at top inside both #readerView and #modalRoot
  const readerSrc = readText("assets/js/reader.js");
  assert(
    readerSrc.includes('id="readerCompleteBtn"') && readerSrc.includes('id="readerCompleteBar"'),
    "reader.js must render #readerCompleteBar with #readerCompleteBtn inside the modal"
  );
  assert(
    readerSrc.includes('"تم الإكمال"') && readerSrc.includes('"إكمال العمل"'),
    "reader.js must use 'إكمال العمل' / 'تم الإكمال' labels"
  );
  const completeBarIdx = readerSrc.indexOf("${completeBarHtml}");
  const textBlockIdx = readerSrc.indexOf("${textBlock}");
  assert(
    completeBarIdx !== -1 && textBlockIdx !== -1 && completeBarIdx < textBlockIdx,
    "reader.js must place ${completeBarHtml} above ${textBlock} so completion button is visible immediately on modal open"
  );

  const coreAppSrc = readText("assets/js/core-app.js");
  assert(
    coreAppSrc.includes('id="dlgCompleteAllBtn"') && coreAppSrc.includes('"تم الإكمال"') && coreAppSrc.includes('"إكمال العمل"'),
    "core-app.js modal progress bar must use 'إكمال العمل' / 'تم الإكمال' labels"
  );

  // 2. Card time slot displays time WITH seconds (tabular-nums) and #heroLiveClock is removed
  const timesJs = readText("assets/js/pages/times.js");
  const timesCss = readText("assets/css/times.css");
  assert(
    !timesJs.includes('id="heroLiveClockTime"') && !timesJs.includes('id="heroLiveClock"'),
    "times.js must NOT mount removed #heroLiveClock / #heroLiveClockTime"
  );
  assert(
    timesJs.includes("fmtTimeWithSeconds(st.time)"),
    "times.js must display prayer/station time with seconds via fmtTimeWithSeconds(st.time) in the card slot"
  );
  assert(
    timesCss.includes(".w-time-badge") && timesCss.includes("font-variant-numeric:tabular-nums"),
    "times.css must style .w-time-badge with tabular-nums to prevent layout jitter"
  );
  const sampleDate = new Date("2026-06-15T14:05:09Z");
  const formattedSec = fmtTimeWithSeconds(sampleDate, "UTC");
  assert(
    /\d{2}:\d{2}:\d{2}/.test(formattedSec),
    `fmtTimeWithSeconds must include HH:MM:SS seconds (got "${formattedSec}")`
  );

  // 3. Core active acts at full level like inactive acts
  assert(
    timesCss.includes('.two-col-grid[data-section-mode="active"]{grid-template-columns:minmax(0,1fr)}'),
    "times.css must render active core acts at full width (.two-col-grid[data-section-mode=\"active\"])"
  );
  assert(
    timesCss.includes(".two-col-grid>.w-card-wrap.is-obligatory-prayer{grid-column:1 / -1;width:100%}"),
    "times.css must keep obligatory prayer cards full-width in .two-col-grid"
  );

  // 4. Locked fard toggle looks half-disabled (keeps checked primary style, no dead flat gray !important)
  const baseCss = readText("assets/css/base.css");
  assert(
    baseCss.includes(".sw-row.is-locked,.sw-row.is-disabled{cursor:not-allowed;opacity:.62}"),
    "base.css must style .sw-row.is-locked as half-disabled (opacity .62, cursor not-allowed)"
  );
  assert(
    !baseCss.includes(".sw-row.is-locked .sw,.sw-row.is-disabled .sw{cursor:not-allowed;background:var(--c-surface-variant)!important"),
    "base.css must NOT override locked fard switch track to dead flat gray !important"
  );
  assert(
    !baseCss.includes(".sw-row.is-locked .sw .thumb,.sw-row.is-disabled .sw .thumb{background:var(--c-outline)!important"),
    "base.css must NOT override locked fard switch thumb to dead flat gray !important"
  );

  // 5. Notification status text removed from notification button / granted state
  for (const rel of [
    "index.html",
    "calendar.html",
    "library.html",
    "tracker.html",
    "settings.html",
    "assets/js/core-app.js",
    "assets/js/shared-shell.js",
    "assets/js/pages/times.js",
    "assets/js/pages/settings.js"
  ]) {
    const src = readText(rel);
    assert(
      !src.includes("إشعارات النظام مفعّلة") && !src.includes("وصوت الأذان والنغمات"),
      `${rel} must NOT contain removed notification status text ("إشعارات النظام مفعّلة" / "وصوت الأذان والنغمات")`
    );
  }
  const sharedShellSrc = readText("assets/js/shared-shell.js");
  assert(sharedShellSrc.includes('id="notifPopover"'), "shared-shell.js must include restored #notifPopover");

  // 6. GPS exact coordinates preserved (never city center)
  const locHubSrc = readText("assets/js/location-hub.js");
  assert(
    locHubSrc.includes("enableHighAccuracy: true") && !locHubSrc.includes("lat: nearest.city.lat"),
    "location-hub.js must preserve exact coordinates and never replace them with nearest.city.lat"
  );

  // 7. Monthly Imsakiyah fasting highlights use background color only (no heavy borders/inset bars)
  assert(
    timesCss.includes(".imsakiyah-table tbody tr.is-fasting-obligatory{background:color-mix("),
    "times.css must highlight obligatory fasting rows with background color only"
  );
  assert(
    timesCss.includes(".imsakiyah-table tbody tr.is-fasting-recommended{background:color-mix("),
    "times.css must highlight recommended fasting rows with background color only"
  );

  // 8. Cache version lockstep v146+
  const swSrc = readText("sw.js");
  const swMatch = swSrc.match(/CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  const cacheVer = swMatch ? Number(swMatch[1]) : 0;
  assert(cacheVer >= 146, `sw.js CACHE_NAME must be mafatih-m3-v146 or newer (got ${cacheVer})`);
  const expectedQuery = `?v=${cacheVer}`;
  for (const htmlFile of ["index.html", "calendar.html", "library.html", "tracker.html", "settings.html"]) {
    const htmlSrc = readText(htmlFile);
    assert(htmlSrc.includes(`theme-boot.js${expectedQuery}`), `${htmlFile} missing theme-boot.js${expectedQuery}`);
    assert(htmlSrc.includes(`base.css${expectedQuery}`), `${htmlFile} missing base.css${expectedQuery}`);
  }

  return {
    name: "v146-fixes",
    ok: errors.length === 0,
    errors,
    summary: `Modal completion top-bar, live HH:MM:SS clock (${formattedSec}), full-width active core acts, half-disabled fard toggle, clean notif button, exact GPS coords, active-style Imsakiyah fasting focus, and v${cacheVer} lockstep verified`
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = await validateV146Fixes();
  if (res.ok) {
    console.log(`[PASS] ${res.name}: ${res.summary}`);
  } else {
    console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
    process.exit(1);
  }
}
