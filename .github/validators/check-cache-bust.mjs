/**
 * Dedicated cache-bust lockstep validator.
 * Verifies that sw.js CACHE_NAME (mafatih-m3-vN) stays in lockstep with:
 *  - Every ?v=N entry in sw.js CORE_ASSETS (all 13 versioned core assets)
 *  - Every ?v=N tag in all 5 root HTML pages (index, calendar, library, tracker, settings)
 *  - OVERLAYS_CSS_HREF in assets/js/core-app.js
 *  - Preservation of DETAIL_CACHE_NAME and STATIC_IMMUTABLE_CACHE
 *
 * Zero hardcoded release numbers or stale version blocklists.
 */
import { isDirectExecution, readText } from "./lib/load-data.mjs";

const EXPECTED_SW_VERSIONED_ASSETS = [
  "./assets/js/theme-boot.js",
  "./assets/css/base.css",
  "./assets/css/overlays.css",
  "./assets/css/times.css",
  "./assets/css/calendar.css",
  "./assets/css/library.css",
  "./assets/css/tracker.css",
  "./assets/css/settings.css",
  "./assets/js/pages/times.js",
  "./assets/js/pages/calendar.js",
  "./assets/js/pages/library.js",
  "./assets/js/pages/tracker.js",
  "./assets/js/pages/settings.js"
];

const HTML_PAGES = [
  { file: "index.html", pageCss: "./assets/css/times.css", pageJs: "./assets/js/pages/times.js" },
  { file: "calendar.html", pageCss: "./assets/css/calendar.css", pageJs: "./assets/js/pages/calendar.js" },
  { file: "library.html", pageCss: "./assets/css/library.css", pageJs: "./assets/js/pages/library.js" },
  { file: "tracker.html", pageCss: "./assets/css/tracker.css", pageJs: "./assets/js/pages/tracker.js" },
  { file: "settings.html", pageCss: "./assets/css/settings.css", pageJs: "./assets/js/pages/settings.js" }
];

export function validateCacheBust() {
  const errors = [];
  const assert = (cond, msg) => {
    if (!cond) errors.push(msg);
  };

  const swSrc = readText("sw.js");
  const cacheMatch = swSrc.match(/const\s+CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  if (!cacheMatch) {
    errors.push("sw.js missing valid CACHE_NAME declaration matching mafatih-m3-v<N>");
    return { name: "cache-bust", ok: false, errors, summary: "missing CACHE_NAME" };
  }
  const cacheVer = Number(cacheMatch[1]);
  assert(Number.isInteger(cacheVer) && cacheVer > 0, `sw.js CACHE_NAME version must be a positive integer (got ${cacheMatch[1]})`);
  const expectedQuery = `?v=${cacheVer}`;

  assert(
    swSrc.includes("const DETAIL_CACHE_NAME = 'mafatih-details-v6'"),
    "sw.js must preserve DETAIL_CACHE_NAME = 'mafatih-details-v6'"
  );
  assert(
    swSrc.includes("const STATIC_IMMUTABLE_CACHE = 'mafatih-static-v1'"),
    "sw.js must preserve STATIC_IMMUTABLE_CACHE = 'mafatih-static-v1'"
  );

  // 1. Verify sw.js CORE_ASSETS ?v= tags and expected 13 versioned assets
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

  // 2. Verify all 5 root HTML pages
  let htmlTagCount = 0;
  for (const { file, pageCss, pageJs } of HTML_PAGES) {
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
      `${pageCss}${expectedQuery}`,
      `${pageJs}${expectedQuery}`
    ];
    for (const asset of expectedPageAssets) {
      assert(htmlSrc.includes(asset), `${file} missing expected versioned asset ${asset}`);
    }
  }

  // 3. Verify assets/js/core-app.js OVERLAYS_CSS_HREF and zero stale ?v= tags
  const coreJs = readText("assets/js/core-app.js");
  const expectedOverlaysHref = `./assets/css/overlays.css${expectedQuery}`;
  assert(
    coreJs.includes(`const OVERLAYS_CSS_HREF = "${expectedOverlaysHref}"`) ||
    coreJs.includes(`const OVERLAYS_CSS_HREF = '${expectedOverlaysHref}'`),
    `assets/js/core-app.js OVERLAYS_CSS_HREF must equal "${expectedOverlaysHref}"`
  );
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
    summary: `mafatih-m3-v${cacheVer} lockstep verified across sw.js (${swVersionedCount} assets), 5 HTML pages (${htmlTagCount} tags), and core-app.js (${coreTagCount} tag) — ${totalTags} total ?v=${cacheVer} references`
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = validateCacheBust();
  if (!res.ok) {
    console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
    process.exit(1);
  }
  console.log(`[PASS] ${res.name}: ${res.summary}`);
}
