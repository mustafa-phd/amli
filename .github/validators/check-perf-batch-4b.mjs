import { existsSync, statSync } from "node:fs";
import { posix, resolve } from "node:path";
import { REPO_ROOT, readText, walkFiles, runCli, createAssert, assertCoreAssetBudgets, parseSwCacheInfo } from "./lib/load-data.mjs";

const LAZY_ONLY_MODULES = new Set([
  "./assets/js/location-hub.min.js",
  "./assets/js/location-ip.min.js",
  "./assets/js/qibla.min.js",
  "./assets/js/reader.min.js",
  "./assets/js/backup.min.js",
  "./assets/js/hijri-modal.min.js",
  "./assets/js/adhan-audio.min.js",
  "./assets/js/offline-details.min.js",
  "./assets/js/provenance-popover.min.js",
  "./assets/js/imsakiyah-modal.min.js",
  "./assets/js/alert-sync.min.js",
  "./assets/js/tasbih-modal.min.js",
  "./assets/js/catalog-sync.min.js",
  "./assets/js/day-rule-matcher.min.js"
]);

function extractStaticImports(relFile, readCached) {
  const src = readCached(relFile);
  // Strip block and line comments to avoid matching commented-out imports
  const stripped = src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:\\])\/\/[^\n]*/g, "$1");
  const deps = new Set();
  const addSpec = spec => {
    if (!spec || !spec.endsWith(".js")) return;
    deps.add(posix.normalize(posix.join(posix.dirname(relFile), spec)));
  };
  // 1. Side-effect imports: import "./x.js"; or import"./x.min.js";
  const sideEffectRe = /(?:^|[\n;}])\s*import\s*["'](\.[^"']+)["']/g;
  let m;
  while ((m = sideEffectRe.exec(stripped)) !== null) {
    addSpec(m[1]);
  }
  // 2. Named / default / namespace imports: import ... from "./x.js"; (including minified import{...}from"./x.min.js")
  const fromRe = /(?:^|[\n;}])\s*import(?:\s+|(?=[{*]))(?!\()[^;'"\n]*(?:\{[\s\S]*?\}[^;'"\n]*)?\bfrom\s*["'](\.[^"']+)["']/g;
  while ((m = fromRe.exec(stripped)) !== null) {
    addSpec(m[1]);
  }
  return Array.from(deps);
}

function computeTransitiveStaticGraph(entryRelFile, readCached) {
  const visited = new Set();
  const stack = [entryRelFile];
  while (stack.length > 0) {
    const cur = stack.pop();
    if (visited.has(cur)) continue;
    visited.add(cur);
    for (const dep of extractStaticImports(cur, readCached)) {
      if (!visited.has(dep)) stack.push(dep);
    }
  }
  return visited;
}

function parseUnicodeRange(rangeStr) {
  const ranges = [];
  for (const part of rangeStr.split(",")) {
    const token = part.trim();
    const m = /^U\+([0-9A-Fa-f]+)(?:-([0-9A-Fa-f]+))?$/.exec(token);
    if (!m) continue;
    const start = Number.parseInt(m[1], 16);
    const end = m[2] ? Number.parseInt(m[2], 16) : start;
    ranges.push([start, end]);
  }
  return ranges;
}

function codepointInRanges(cp, ranges) {
  for (const [lo, hi] of ranges) {
    if (cp >= lo && cp <= hi) return true;
  }
  return false;
}

export async function validatePerfBatch4b() {
  const { errors, assert } = createAssert();
  const fileCache = new Map();
  const readCached = rel => {
    if (!fileCache.has(rel)) fileCache.set(rel, readText(rel));
    return fileCache.get(rel);
  };

  const swJs = readCached("sw.js");
  const coreJs = readCached("assets/js/core-app.js");
  const baseCss = readCached("assets/css/base.css");
  const overlaysCss = readCached("assets/css/overlays.css");
  const deedSharedCss = readCached("assets/css/deed-shared.css");
  const tasbihSharedCss = readCached("assets/css/tasbih-shared.css");

  const cacheInfo = parseSwCacheInfo(swJs);
  const expectedQuery = cacheInfo ? cacheInfo.expectedQuery : "";

  // 1. Lazy subsystem extraction (c54f4bd8)
  const newLazyModules = [
    "assets/js/hijri-modal.js",
    "assets/js/adhan-audio.js",
    "assets/js/offline-details.js",
    "assets/js/provenance-popover.js",
    "assets/js/catalog-store.js",
    "assets/js/worship-history.js",
    "assets/js/search-helpers.js"
  ];
  for (const modPath of newLazyModules) {
    assert(existsSync(resolve(REPO_ROOT, modPath)), `Missing extracted module ${modPath}`);
  }
  assert(
    swJs.includes("url.pathname.includes('/assets/js/')") &&
    swJs.includes("scheduleCachePut(cache, cacheKey, clean)"),
    "sw.js runtime static-asset fetch handler must cache lazy JS modules on first request"
  );
  assert(
    coreJs.includes('import("./hijri-modal.js")') &&
    coreJs.includes('import("./adhan-audio.js")') &&
    coreJs.includes('import("./offline-details.js")') &&
    coreJs.includes('import("./provenance-popover.js")') &&
    coreJs.includes('import("./catalog-store.js")') &&
    coreJs.includes('import("./worship-history.js")'),
    "core-app.js must dynamically import extracted lazy/route modules via _loadLazyModule"
  );
  // 2. Core asset budgets & deferred overlays CSS split (cccb1797)
  const { coreAppBytes: coreBytes, baseCssBytes, baseCssGzBytes: baseCssGzip } = assertCoreAssetBudgets(assert, {
    checkGzip: true,
    baseCss
  });
  const overlaysCssBytes = Buffer.byteLength(overlaysCss, "utf8");
  const deedSharedCssBytes = Buffer.byteLength(deedSharedCss, "utf8");
  assert(
    overlaysCssBytes + deedSharedCssBytes > 40000 && overlaysCssBytes > 30000 && deedSharedCssBytes > 8000,
    `assets/css/overlays.css (${overlaysCssBytes} B) + assets/css/deed-shared.css (${deedSharedCssBytes} B) must contain extracted modal/overlay and shared deed rules`
  );
  assert(
    baseCss.includes(".tasbih-fab{") && !baseCss.includes(".tasbih-tap-btn{") && tasbihSharedCss.includes(".tasbih-tap-btn{"),
    "base.css must retain .tasbih-fab{ while modal-only .tasbih-tap-btn{ rules live in assets/css/tasbih-shared.css"
  );
  assert(!baseCss.includes(".modal-root{") && overlaysCss.includes(".modal-root{"), "modal-root rules must live in overlays.css, not base.css");
  assert(
    coreJs.includes("function ensureOverlaysCss()"),
    "core-app.js must define ensureOverlaysCss()"
  );

  // 3. Complete per-page HTML modulepreload 1-to-1 transitive graph parity (3fa005eb)
  const pageEntries = [
    { html: "index.html", entry: "assets/js/pages/times.min.js", expectedCount: 13 },
    { html: "calendar.html", entry: "assets/js/pages/calendar.min.js", expectedCount: 11 },
    { html: "library.html", entry: "assets/js/pages/library.min.js", expectedCount: 11 },
    { html: "tracker.html", entry: "assets/js/pages/tracker.min.js", expectedCount: 11 },
    { html: "settings.html", entry: "assets/js/pages/settings.min.js", expectedCount: 13 },
    { html: "aml.html", entry: "assets/js/pages/aml.min.js", expectedCount: 9, allowReaderModules: true }
  ];

  for (const { html, entry, expectedCount, allowReaderModules } of pageEntries) {
    const htmlSrc = readCached(html);
    assert(!htmlSrc.includes("overlays.css") && !htmlSrc.includes("overlays.min.css"), `${html} must not include render-blocking overlays CSS link`);
    if (html !== "aml.html") {
      assert(!htmlSrc.includes("deed-shared.css") && !htmlSrc.includes("deed-shared.min.css"), `${html} must not include render-blocking deed-shared CSS link`);
    }
    const graph = computeTransitiveStaticGraph(entry, readCached);
    if (html === "aml.html") {
      for (const forbidden of [
        "assets/js/astro-engine.min.js",
        "assets/js/sunset-boundary.min.js",
        "assets/js/deed-modal.min.js",
        "assets/js/collections-prefs.min.js"
      ]) {
        assert(!graph.has(forbidden), `aml.html cold static graph must not include ${forbidden}`);
      }
    }
    const expectedHrefs = new Set(
      Array.from(graph, rel => (rel === entry ? `./${rel}${expectedQuery}` : `./${rel}`))
    );

    const actualHrefs = [];
    const re = /<link\s+rel="modulepreload"\s+href="([^"]+)"(?:\s+fetchpriority="low")?\s*>/g;
    let m;
    while ((m = re.exec(htmlSrc)) !== null) {
      actualHrefs.push(m[1]);
    }
    const actualSet = new Set(actualHrefs);
    assert(actualSet.size === actualHrefs.length, `${html} contains duplicate modulepreload hrefs`);
    assert(
      actualSet.size === expectedCount && graph.size === expectedCount,
      `${html} must preload ${expectedCount} static modules (got ${actualSet.size} tags, ${graph.size} graph nodes)`
    );

    for (const href of expectedHrefs) {
      assert(actualSet.has(href), `${html} missing <link rel="modulepreload" href="${href}">`);
    }
    for (const href of actualSet) {
      assert(expectedHrefs.has(href), `${html} has extra/non-static modulepreload href="${href}"`);
      const bare = href.split("?")[0];
      const allowedOnAml = allowReaderModules && (bare === "./assets/js/reader.min.js" || bare === "./assets/js/provenance-popover.min.js");
      if (!allowedOnAml) {
        assert(!LAZY_ONLY_MODULES.has(bare), `${html} must not modulepreload lazy module ${bare}`);
      }
    }
    if (html === "calendar.html" || html === "library.html" || html === "settings.html" || html === "tracker.html") {
      assert(!actualSet.has("./assets/js/worship-schedule.min.js"), `${html} must never preload worship-schedule.min.js`);
    }
    if (html === "aml.html") {
      assert(!actualSet.has("./assets/js/catalog-store.min.js"), "aml.html must not modulepreload catalog-store.min.js");
    }
    if (html === "tracker.html") {
      for (const forbidden of [
        "./assets/js/worship-engine.min.js",
        "./assets/js/day-buckets.min.js",
        "./assets/js/prayer-timing.min.js",
        "./assets/js/tasbih-modal.min.js"
      ]) {
        assert(!actualSet.has(forbidden), `tracker.html must never preload ${forbidden}`);
      }
    }
    if (html === "settings.html") {
      assert(!actualSet.has("./assets/js/tracker-tasbih.min.js"), "settings.html must never preload tracker-tasbih.min.js");
    }
  }

  // 4. SW immutable cache, HTTP cache reuse, clean HTML precache, bounded concurrency, deferred registration (4cfe8388)
  assert(swJs.includes("k !== STATIC_IMMUTABLE_CACHE"), "sw.js activate cleanup must whitelist STATIC_IMMUTABLE_CACHE");
  assert(!swJs.includes("'./assets/js/theme-boot.js',") && !swJs.includes("'./assets/js/theme-boot.min.js',"), "sw.js CORE_ASSETS must remove duplicate unversioned theme-boot");
  const precacheFnMatch = swJs.match(/async function precacheAssets[\s\S]*?\n\}/);
  const precacheFn = precacheFnMatch ? precacheFnMatch[0] : "";
  assert(precacheFn.length > 0 && !precacheFn.includes("cache: 'reload'"), "sw.js precacheAssets must not use unconditional { cache: 'reload' }");
  assert(precacheFn.includes("cache: 'default'") && precacheFn.includes("cache: 'no-cache'"), "sw.js precacheAssets must use 'default' for versioned/immutable assets and 'no-cache' for unversioned assets");
  assert(precacheFn.includes("HTML_CLEAN_ROUTES") && swJs.includes("'./index.html': './'"), "sw.js precacheAssets must fetch canonical clean HTML routes to avoid HTTP 307 redirects");
  assert(/const PRECACHE_CONCURRENCY\s*=\s*[456];/.test(swJs), "sw.js must bound precacheAssets concurrency to 4-6");
  assert(
    /window\.addEventListener\("load",\s*\(\)\s*=>\s*\{[\s\S]*?requestIdleCallback\([\s\S]*?timeout:\s*2000[\s\S]*?navigator\.serviceWorker\.register\("sw\.js"\)/.test(coreJs) ||
    /const registerSw\s*=\s*\(\)\s*=>\s*\{\s*navigator\.serviceWorker\.register\("sw\.js"\)/.test(coreJs),
    "core-app.js must defer navigator.serviceWorker.register('sw.js') to requestIdleCallback with 2000ms fallback after window.load"
  );

  // 5. Merged & clamped Noto Kufi Arabic WOFF2 subset (80b9e83d)
  const coreFontPath = resolve(REPO_ROOT, "assets/fonts/noto-kufi-arabic-core.woff2");
  assert(existsSync(coreFontPath), "assets/fonts/noto-kufi-arabic-core.woff2 must exist");
  assert(!existsSync(resolve(REPO_ROOT, "assets/fonts/noto-kufi-arabic-arabic.woff2")), "Legacy noto-kufi-arabic-arabic.woff2 must be removed");
  assert(!existsSync(resolve(REPO_ROOT, "assets/fonts/noto-kufi-arabic-latin.woff2")), "Legacy noto-kufi-arabic-latin.woff2 must be removed");
  const coreFontBytes = existsSync(coreFontPath) ? statSync(coreFontPath).size : 0;
  assert(coreFontBytes > 10000 && coreFontBytes < 65000, `noto-kufi-arabic-core.woff2 size (${coreFontBytes} B) must be between 10 KB and 65 KB`);

  const fontFaceMatches = baseCss.match(/@font-face\{[^}]+\}/g) || [];
  assert(fontFaceMatches.length === 1, `base.css must declare exactly 1 @font-face rule (got ${fontFaceMatches.length})`);
  const fontFaceRule = fontFaceMatches[0] || "";
  assert(fontFaceRule.includes('../fonts/noto-kufi-arabic-core.woff2'), "base.css @font-face must reference ../fonts/noto-kufi-arabic-core.woff2");
  const urMatch = fontFaceRule.match(/unicode-range:([^;}\n]+)/);
  const unicodeRanges = urMatch ? parseUnicodeRange(urMatch[1]) : [];
  assert(unicodeRanges.length > 0, "base.css @font-face must declare unicode-range");

  for (const { html } of pageEntries) {
    const htmlSrc = readCached(html);
    assert(
      htmlSrc.includes('<link rel="preload" href="./assets/fonts/noto-kufi-arabic-core.woff2" as="font" type="font/woff2" crossorigin>'),
      `${html} must preload ./assets/fonts/noto-kufi-arabic-core.woff2`
    );
    assert(!htmlSrc.includes("noto-kufi-arabic-arabic.woff2") && !htmlSrc.includes("noto-kufi-arabic-latin.woff2"), `${html} must not reference legacy font files`);
  }
  assert(
    swJs.includes("'./assets/fonts/noto-kufi-arabic-core.woff2'") &&
    !swJs.includes("noto-kufi-arabic-arabic.woff2") &&
    !swJs.includes("noto-kufi-arabic-latin.woff2"),
    "sw.js CORE_ASSETS must reference only ./assets/fonts/noto-kufi-arabic-core.woff2"
  );

  // Verify every non-control, non-box-drawing codepoint in HTML, JS, and data/*.json falls within declared unicode-range
  const filesToScan = [
    "index.html",
    "calendar.html",
    "library.html",
    "tracker.html",
    "settings.html",
    "aml.html",
    ...walkFiles("assets/js").filter(f => f.endsWith(".js")),
    ...walkFiles("data").filter(f => f.endsWith(".json"))
  ];
  const uncovered = new Set();
  for (const rel of filesToScan) {
    const text = fileCache.get(rel) ?? readText(rel);
    for (const ch of text) {
      const cp = ch.codePointAt(0);
      if (cp < 0x20 || cp === 0x2500) continue; // control chars & JS comment box-drawing divider
      if (!codepointInRanges(cp, unicodeRanges)) {
        uncovered.add(`U+${cp.toString(16).toUpperCase().padStart(4, "0")}`);
      }
    }
  }
  assert(uncovered.size === 0, `Codepoints outside declared @font-face unicode-range: ${Array.from(uncovered).join(", ")}`);

  return {
    name: "perf-batch-4b",
    ok: errors.length === 0,
    errors,
    summary: `Lazy subsystems (core-app ${(coreBytes / 1024).toFixed(1)}KB), overlays.css split (base.css ${(baseCssBytes / 1024).toFixed(1)}KB raw / ${(baseCssGzip / 1024).toFixed(1)}KB gz), 6-page modulepreload parity, SW immutable cache & clean routes, and merged WOFF2 (${(coreFontBytes / 1024).toFixed(1)}KB, 0 uncovered codepoints) verified`
  };
}

await runCli(import.meta.url, validatePerfBatch4b);
