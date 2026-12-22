/**
 * Dedicated cache-bust lockstep validator.
 * Verifies that sw.js CACHE_NAME (amli-vN) stays in lockstep with:
 *  - Every ?v=N entry in sw.js CORE_ASSETS (the 4 versioned home-shell assets)
 *  - Every ?v=N tag in all 6 root HTML pages (index, calendar, library, tracker, settings, aml)
 *  - All 5 lazy/shared CSS href constants in assets/js/core-app.js
 *  - Dynamic DETAIL_CACHE_NAME parity between sw.js and assets/js/offline-details.js
 *  - Preservation of STATIC_IMMUTABLE_CACHE
 *
 * Zero hardcoded release numbers or stale version blocklists.
 */
import { runCli, readText, createAssert, parseSwCacheInfo } from "./lib/load-data.mjs";

function parseDetailCacheVersion(src) {
  const match = src.match(/const\s+DETAIL_CACHE_NAME\s*=\s*['"]amli-details-v(\d+)['"]/);
  return match ? Number(match[1]) : null;
}

function scanVersionedQueryTags(text, expectedVer, onMismatch) {
  const re = /(["'])([^"']+\?v=(\d+)(?:#[^"']*)?)\1/g;
  let count = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    count++;
    const refPath = m[2];
    const ver = Number(m[3]);
    if (ver !== expectedVer) {
      onMismatch(refPath, ver);
    }
  }
  return count;
}

const EXPECTED_SW_VERSIONED_ASSETS = [
  "./assets/icons/sprite.svg",
  "./assets/js/theme-boot.min.js",
  "./assets/css/base.min.css",
  "./assets/css/times.min.css",
  "./assets/js/pages/times.min.js"
];

const HTML_PAGES = [
  { file: "index.html", pageCss: "./assets/css/times.min.css", pageJs: "./assets/js/pages/times.min.js", extraCss: [] },
  { file: "calendar.html", pageCss: "./assets/css/calendar.min.css", pageJs: "./assets/js/pages/calendar.min.js", extraCss: [] },
  { file: "library.html", pageCss: "./assets/css/library.min.css", pageJs: "./assets/js/pages/library.min.js", extraCss: [] },
  { file: "tracker.html", pageCss: "./assets/css/tracker.min.css", pageJs: "./assets/js/pages/tracker.min.js", extraCss: [] },
  { file: "settings.html", pageCss: "./assets/css/settings.min.css", pageJs: "./assets/js/pages/settings.min.js", extraCss: ["./assets/css/alert-card-shared.min.css"] },
  { file: "aml.html", pageCss: "./assets/css/aml.min.css", pageJs: "./assets/js/pages/aml.min.js", extraCss: ["./assets/css/verify-badge.min.css", "./assets/css/deed-shared.min.css"] }
];

export function validateCacheBust() {
  const { errors, assert } = createAssert();

  const swSrc = readText("sw.js");
  const cacheInfo = parseSwCacheInfo(swSrc);
  if (!cacheInfo) {
    errors.push("sw.js missing valid CACHE_NAME declaration matching amli-v<N>");
    return { name: "cache-bust", ok: false, errors, summary: "missing CACHE_NAME" };
  }
  const { version: cacheVer, expectedQuery } = cacheInfo;
  assert(Number.isInteger(cacheVer) && cacheVer > 0, `sw.js CACHE_NAME version must be a positive integer (got ${cacheVer})`);

  const detailCacheVer = parseDetailCacheVersion(swSrc);
  assert(
    Number.isInteger(detailCacheVer) && detailCacheVer > 0,
    `sw.js missing valid DETAIL_CACHE_NAME declaration matching amli-details-v<N> (got ${detailCacheVer ?? "none"})`
  );
  const offlineDetailVer = parseDetailCacheVersion(readText("assets/js/offline-details.js"));
  assert(
    offlineDetailVer !== null && offlineDetailVer === detailCacheVer,
    `assets/js/offline-details.js DETAIL_CACHE_NAME (amli-details-v${offlineDetailVer ?? "none"}) must match sw.js (amli-details-v${detailCacheVer ?? 0})`
  );
  const stateDetailVer = parseDetailCacheVersion(readText("assets/js/state.js"));
  assert(
    stateDetailVer !== null && stateDetailVer === detailCacheVer,
    `assets/js/state.js DETAIL_CACHE_NAME (amli-details-v${stateDetailVer ?? "none"}) must match sw.js (amli-details-v${detailCacheVer ?? 0})`
  );
  assert(
    swSrc.includes("const STATIC_IMMUTABLE_CACHE = 'amli-static-v2'"),
    "sw.js must preserve STATIC_IMMUTABLE_CACHE = 'amli-static-v2'"
  );

  // 1. Verify sw.js CORE_ASSETS ?v= tags and expected 17 versioned assets
  const coreAssetsMatch = swSrc.match(/const\s+CORE_ASSETS\s*=\s*\[([\s\S]*?)\];/);
  assert(Boolean(coreAssetsMatch), "sw.js missing CORE_ASSETS array");
  let swVersionedCount = 0;
  if (coreAssetsMatch) {
    const coreAssetsBody = coreAssetsMatch[1];
    swVersionedCount = scanVersionedQueryTags(coreAssetsBody, cacheVer, (assetPath, ver) => {
      errors.push(`sw.js CORE_ASSETS entry "${assetPath}" has ?v=${ver}, expected ${expectedQuery}`);
    });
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
    htmlTagCount += scanVersionedQueryTags(htmlSrc, cacheVer, (refPath, ver) => {
      errors.push(`${file} references "${refPath}" (?v=${ver}), expected ${expectedQuery}`);
    });

    const expectedPageAssets = [
      `./assets/js/theme-boot.min.js${expectedQuery}`,
      `./assets/css/base.min.css${expectedQuery}`,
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
    ["OVERLAYS_CSS_HREF", `./assets/css/overlays.min.css${expectedQuery}`],
    ["TASBIH_SHARED_CSS_HREF", `./assets/css/tasbih-shared.min.css${expectedQuery}`],
    ["VERIFY_BADGE_CSS_HREF", `./assets/css/verify-badge.min.css${expectedQuery}`],
    ["ALERT_CARD_SHARED_CSS_HREF", `./assets/css/alert-card-shared.min.css${expectedQuery}`],
    ["DEED_SHARED_CSS_HREF", `./assets/css/deed-shared.min.css${expectedQuery}`]
  ];
  for (const [constName, expectedHref] of expectedCoreCssConstants) {
    assert(
      coreJs.includes(`const ${constName} = "${expectedHref}"`) ||
      coreJs.includes(`const ${constName} = '${expectedHref}'`),
      `assets/js/core-app.js ${constName} must equal "${expectedHref}"`
    );
  }
  const coreTagCount = scanVersionedQueryTags(coreJs, cacheVer, (refPath, ver) => {
    errors.push(`assets/js/core-app.js references "${refPath}" (?v=${ver}), expected ${expectedQuery}`);
  });

  // 4. Verify assets/js/state.js SVG_SPRITE_HREF lockstep
  const stateJs = readText("assets/js/state.js");
  const expectedSpriteHref = `./assets/icons/sprite.svg${expectedQuery}`;
  assert(
    stateJs.includes(`const SVG_SPRITE_HREF = "${expectedSpriteHref}"`) ||
    stateJs.includes(`const SVG_SPRITE_HREF = '${expectedSpriteHref}'`),
    `assets/js/state.js SVG_SPRITE_HREF must equal "${expectedSpriteHref}"`
  );
  const stateTagCount = scanVersionedQueryTags(stateJs, cacheVer, (refPath, ver) => {
    errors.push(`assets/js/state.js references "${refPath}" (?v=${ver}), expected ${expectedQuery}`);
  });

  const totalTags = swVersionedCount + htmlTagCount + coreTagCount + stateTagCount;
  return {
    name: "cache-bust",
    ok: errors.length === 0,
    errors,
    summary: `amli-v${cacheVer} lockstep verified across sw.js (${swVersionedCount} assets), ${HTML_PAGES.length} HTML pages (${htmlTagCount} tags), and core-app.js (${coreTagCount} tag) — ${totalTags} total ?v=${cacheVer} references; DETAIL_CACHE_NAME amli-details-v${detailCacheVer} synced`
  };
}

await runCli(import.meta.url, validateCacheBust);
