/**
 * Dedicated cache-bust lockstep validator.
 * Verifies that sw.js CACHE_NAME (mafatih-m3-vN) stays in lockstep with:
 *  - Every ?v=N entry in sw.js CORE_ASSETS (the 4 versioned home-shell assets)
 *  - Every ?v=N tag in all 6 root HTML pages (index, calendar, library, tracker, settings, aml)
 *  - All 5 lazy/shared CSS href constants in assets/js/core-app.js
 *  - Dynamic DETAIL_CACHE_NAME parity between sw.js and assets/js/offline-details.js
 *  - Preservation of STATIC_IMMUTABLE_CACHE
 *
 * Zero hardcoded release numbers or stale version blocklists.
 */
import { runCli, readText, createAssert } from "./lib/load-data.mjs";

const EXPECTED_SW_VERSIONED_ASSETS = [
  "./assets/js/theme-boot.js",
  "./assets/css/base.css",
  "./assets/css/times.css",
  "./assets/js/pages/times.js"
];

const HTML_PAGES = [
  { file: "index.html", pageCss: "./assets/css/times.css", pageJs: "./assets/js/pages/times.js", extraCss: [] },
  { file: "calendar.html", pageCss: "./assets/css/calendar.css", pageJs: "./assets/js/pages/calendar.js", extraCss: [] },
  { file: "library.html", pageCss: "./assets/css/library.css", pageJs: "./assets/js/pages/library.js", extraCss: [] },
  { file: "tracker.html", pageCss: "./assets/css/tracker.css", pageJs: "./assets/js/pages/tracker.js", extraCss: [] },
  { file: "settings.html", pageCss: "./assets/css/settings.css", pageJs: "./assets/js/pages/settings.js", extraCss: ["./assets/css/typography-controls.css", "./assets/css/alert-card-shared.css"] },
  { file: "aml.html", pageCss: "./assets/css/aml.css", pageJs: "./assets/js/pages/aml.js", extraCss: ["./assets/css/verify-badge.css", "./assets/css/deed-shared.css"] }
];

export function validateCacheBust() {
  const { errors, assert } = createAssert();

  const swSrc = readText("sw.js");
  const cacheMatch = swSrc.match(/const\s+CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  if (!cacheMatch) {
    errors.push("sw.js missing valid CACHE_NAME declaration matching mafatih-m3-v<N>");
    return { name: "cache-bust", ok: false, errors, summary: "missing CACHE_NAME" };
  }
  const cacheVer = Number(cacheMatch[1]);
  assert(Number.isInteger(cacheVer) && cacheVer > 0, `sw.js CACHE_NAME version must be a positive integer (got ${cacheMatch[1]})`);
  const expectedQuery = `?v=${cacheVer}`;

  const detailCacheMatch = swSrc.match(/const\s+DETAIL_CACHE_NAME\s*=\s*['"]mafatih-details-v(\d+)['"]/);
  const detailCacheVer = detailCacheMatch ? Number(detailCacheMatch[1]) : 0;
  assert(
    Boolean(detailCacheMatch) && Number.isInteger(detailCacheVer) && detailCacheVer > 0,
    `sw.js missing valid DETAIL_CACHE_NAME declaration matching mafatih-details-v<N> (got ${detailCacheMatch ? detailCacheMatch[1] : "none"})`
  );
  const offlineDetailsJs = readText("assets/js/offline-details.js");
  const offlineDetailMatch = offlineDetailsJs.match(/const\s+DETAIL_CACHE_NAME\s*=\s*['"]mafatih-details-v(\d+)['"]/);
  assert(
    Boolean(offlineDetailMatch) && Number(offlineDetailMatch[1]) === detailCacheVer,
    `assets/js/offline-details.js DETAIL_CACHE_NAME (mafatih-details-v${offlineDetailMatch ? offlineDetailMatch[1] : "none"}) must match sw.js (mafatih-details-v${detailCacheVer})`
  );
  const stateJs = readText("assets/js/state.js");
  const stateDetailMatch = stateJs.match(/const\s+DETAIL_CACHE_NAME\s*=\s*['"]mafatih-details-v(\d+)['"]/);
  assert(
    Boolean(stateDetailMatch) && Number(stateDetailMatch[1]) === detailCacheVer,
    `assets/js/state.js DETAIL_CACHE_NAME (mafatih-details-v${stateDetailMatch ? stateDetailMatch[1] : "none"}) must match sw.js (mafatih-details-v${detailCacheVer})`
  );
  assert(
    swSrc.includes("const STATIC_IMMUTABLE_CACHE = 'mafatih-static-v1'"),
    "sw.js must preserve STATIC_IMMUTABLE_CACHE = 'mafatih-static-v1'"
  );

  // 1. Verify sw.js CORE_ASSETS ?v= tags and expected 17 versioned assets
  const coreAssetsMatch = swSrc.match(/const\s+CORE_ASSETS\s*=\s*\[([\s\S]*?)\];/);
  assert(Boolean(coreAssetsMatch), "sw.js missing CORE_ASSETS array");
  let swVersionedCount = 0;
  if (coreAssetsMatch) {
    const coreAssetsBody = coreAssetsMatch[1];
    const queryRe = /(['"])([^'"]+\?v=(\d+))\1/g;
    let m;
    while ((m = queryRe.exec(coreAssetsBody)) !== null) {
      swVersionedCount++;
      const assetPath = m[2];
      const ver = Number(m[3]);
      if (ver !== cacheVer) {
        errors.push(`sw.js CORE_ASSETS entry "${assetPath}" has ?v=${ver}, expected ${expectedQuery}`);
      }
    }
    for (const baseAsset of EXPECTED_SW_VERSIONED_ASSETS) {
      const expectedEntry = `${baseAsset}${expectedQuery}`;
      assert(
        coreAssetsBody.includes(`'${expectedEntry}'`) || coreAssetsBody.includes(`"${expectedEntry}"`),
        `sw.js CORE_ASSETS missing expected versioned entry ${expectedEntry}`
      );
    }
  }

  // 2. Verify all 6 root HTML pages
  let htmlTagCount = 0;
  for (const { file, pageCss, pageJs, extraCss } of HTML_PAGES) {
    const htmlSrc = readText(file);
    const tagRe = /(["'])([^"']+\?v=(\d+))\1/g;
    let m;
    while ((m = tagRe.exec(htmlSrc)) !== null) {
      htmlTagCount++;
      const refPath = m[2];
      const ver = Number(m[3]);
      if (ver !== cacheVer) {
        errors.push(`${file} references "${refPath}" (?v=${ver}), expected ${expectedQuery}`);
      }
    }

    const expectedPageAssets = [
      `./assets/js/theme-boot.js${expectedQuery}`,
      `./assets/css/base.css${expectedQuery}`,
      ...extraCss.map(css => `${css}${expectedQuery}`),
      `${pageCss}${expectedQuery}`,
      `${pageJs}${expectedQuery}`
    ];
    for (const asset of expectedPageAssets) {
      assert(htmlSrc.includes(asset), `${file} missing expected versioned asset ${asset}`);
    }
  }

  // 3. Verify assets/js/core-app.js CSS href constants and zero stale ?v= tags
  const coreJs = readText("assets/js/core-app.js");
  const expectedCoreCssConstants = [
    ["OVERLAYS_CSS_HREF", `./assets/css/overlays.css${expectedQuery}`],
    ["TASBIH_SHARED_CSS_HREF", `./assets/css/tasbih-shared.css${expectedQuery}`],
    ["VERIFY_BADGE_CSS_HREF", `./assets/css/verify-badge.css${expectedQuery}`],
    ["ALERT_CARD_SHARED_CSS_HREF", `./assets/css/alert-card-shared.css${expectedQuery}`],
    ["DEED_SHARED_CSS_HREF", `./assets/css/deed-shared.css${expectedQuery}`]
  ];
  for (const [constName, expectedHref] of expectedCoreCssConstants) {
    assert(
      coreJs.includes(`const ${constName} = "${expectedHref}"`) ||
      coreJs.includes(`const ${constName} = '${expectedHref}'`),
      `assets/js/core-app.js ${constName} must equal "${expectedHref}"`
    );
  }
  let coreTagCount = 0;
  const coreQueryRe = /(["'])([^"']+\?v=(\d+))\1/g;
  let cm;
  while ((cm = coreQueryRe.exec(coreJs)) !== null) {
    coreTagCount++;
    const refPath = cm[2];
    const ver = Number(cm[3]);
    if (ver !== cacheVer) {
      errors.push(`assets/js/core-app.js references "${refPath}" (?v=${ver}), expected ${expectedQuery}`);
    }
  }

  const totalTags = swVersionedCount + htmlTagCount + coreTagCount;
  return {
    name: "cache-bust",
    ok: errors.length === 0,
    errors,
    summary: `mafatih-m3-v${cacheVer} lockstep verified across sw.js (${swVersionedCount} assets), ${HTML_PAGES.length} HTML pages (${htmlTagCount} tags), and core-app.js (${coreTagCount} tag) — ${totalTags} total ?v=${cacheVer} references; DETAIL_CACHE_NAME mafatih-details-v${detailCacheVer} synced`
  };
}

await runCli(import.meta.url, validateCacheBust);
