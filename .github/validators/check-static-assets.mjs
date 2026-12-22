import { existsSync } from "node:fs";
import { execFile } from "node:child_process";
import { availableParallelism } from "node:os";
import { dirname, resolve } from "node:path";
import { promisify } from "node:util";
import {
  INLINE_BOOT_HTML_PAGES,
  buildInlineBoot,
  buildMinAssets,
  extractInlineScripts
} from "./build-min-assets.mjs";
import {
  HTML_PAGES,
  REPO_ROOT,
  createAssert,
  parseSwCacheInfo,
  readJson,
  readText,
  repoPath,
  runCli,
  walkFiles
} from "./lib/load-data.mjs";

const execFileAsync = promisify(execFile);

const FORBIDDEN_PATHS = ["src", "scripts", "tests", "package.json"];
const REQUIRED_PATHS = [
  "assets/css/base.css",
  "assets/css/times.css",
  "assets/css/calendar.css",
  "assets/css/library.css",
  "assets/css/tracker.css",
  "assets/css/settings.css",
  "assets/css/aml.css",
  "assets/js/core-app.js",
  "assets/js/worship-engine.js",
  "assets/js/pages/times.js",
  "assets/js/pages/calendar.js",
  "assets/js/pages/library.js",
  "assets/js/pages/tracker.js",
  "assets/js/pages/settings.js",
  "assets/js/pages/aml.js"
];

const EXPECTED_SW_VERSIONED_ASSETS = [
  "./assets/icons/sprite.svg",
  "./assets/css/base.min.css",
  "./assets/css/times.min.css",
  "./assets/js/pages/times.min.js"
];

const PRELOAD_HEADER_ROUTES = [
  "/",
  "/index.html",
  "/aml",
  "/aml.html",
  "/calendar",
  "/calendar.html",
  "/library",
  "/library.html",
  "/tracker",
  "/tracker.html",
  "/settings",
  "/settings.html"
];

const VERSIONED_HTML_PAGES = [
  { file: "index.html", pageCss: "./assets/css/times.min.css", pageJs: "./assets/js/pages/times.min.js", extraCss: [] },
  { file: "calendar.html", pageCss: "./assets/css/calendar.min.css", pageJs: "./assets/js/pages/calendar.min.js", extraCss: [] },
  { file: "library.html", pageCss: "./assets/css/library.min.css", pageJs: "./assets/js/pages/library.min.js", extraCss: [] },
  { file: "tracker.html", pageCss: "./assets/css/tracker.min.css", pageJs: "./assets/js/pages/tracker.min.js", extraCss: [] },
  { file: "settings.html", pageCss: "./assets/css/settings.min.css", pageJs: "./assets/js/pages/settings.min.js", extraCss: [] },
  { file: "aml.html", pageCss: "./assets/css/aml.min.css", pageJs: "./assets/js/pages/aml.min.js", extraCss: ["./assets/css/deed-shared.min.css"] }
];

const REQUIRED_CACHE_CONTROL_RULES = [
  ["/", "public, max-age=0, must-revalidate"],
  ["/index.html", "public, max-age=0, must-revalidate"],
  ["/calendar.html", "public, max-age=0, must-revalidate"],
  ["/library.html", "public, max-age=0, must-revalidate"],
  ["/tracker.html", "public, max-age=0, must-revalidate"],
  ["/settings.html", "public, max-age=0, must-revalidate"],
  ["/aml.html", "public, max-age=0, must-revalidate"],
  ["/calendar", "public, max-age=0, must-revalidate"],
  ["/library", "public, max-age=0, must-revalidate"],
  ["/tracker", "public, max-age=0, must-revalidate"],
  ["/settings", "public, max-age=0, must-revalidate"],
  ["/aml", "public, max-age=0, must-revalidate"],
  ["/sw.js", "public, max-age=0, must-revalidate"],
  ["/manifest.json", "public, max-age=0, must-revalidate"],
  ["/assets/css/*", "public, max-age=0, must-revalidate"],
  ["/assets/js/*", "public, max-age=0, must-revalidate"],
  ["/assets/fonts/*", "public, max-age=31536000, immutable"],
  ["/assets/audio/*", "public, max-age=2592000"],
  ["/assets/icons/*", "public, max-age=2592000"],
  ["/data/*", "public, max-age=0, must-revalidate"]
];

const REQUIRED_PERMISSIONS_TOKENS = [
  "geolocation=(self)",
  "camera=()",
  "microphone=()",
  "payment=()",
  "usb=()"
];

async function runSyntaxCheckPool(jsFiles, errors) {
  const concurrency = Math.max(2, Math.min(8, typeof availableParallelism === "function" ? availableParallelism() : 4));
  let cursor = 0;
  const worker = async () => {
    while (cursor < jsFiles.length) {
      const rel = jsFiles[cursor++];
      try {
        await execFileAsync(process.execPath, ["--check", repoPath(rel)], { timeout: 15000 });
      } catch (err) {
        const detail = String(err?.stderr || err?.message || "").trim();
        errors.push(`Syntax error in ${rel}${detail ? `: ${detail}` : ""}`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, jsFiles.length) }, worker));
}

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

function checkCacheBust(errors, assert, swSrc, coreJs) {
  const cacheInfo = parseSwCacheInfo(swSrc);
  if (!cacheInfo) {
    errors.push("sw.js missing valid CACHE_NAME declaration matching amli-v<N>");
    return "cache-bust: missing CACHE_NAME";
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
  const stateJs = readText("assets/js/state.js");
  const stateDetailVer = parseDetailCacheVersion(stateJs);
  assert(
    stateDetailVer !== null && stateDetailVer === detailCacheVer,
    `assets/js/state.js DETAIL_CACHE_NAME (amli-details-v${stateDetailVer ?? "none"}) must match sw.js (amli-details-v${detailCacheVer ?? 0})`
  );
  assert(
    swSrc.includes("const STATIC_IMMUTABLE_CACHE = 'amli-static-v2'"),
    "sw.js must preserve STATIC_IMMUTABLE_CACHE = 'amli-static-v2'"
  );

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

  let htmlTagCount = 0;
  for (const { file, pageCss, pageJs, extraCss } of VERSIONED_HTML_PAGES) {
    const htmlSrc = readText(file);
    htmlTagCount += scanVersionedQueryTags(htmlSrc, cacheVer, (refPath, ver) => {
      errors.push(`${file} references "${refPath}" (?v=${ver}), expected ${expectedQuery}`);
    });
    const expectedPageAssets = [
      `./assets/icons/sprite.svg${expectedQuery}`,
      `./assets/css/base.min.css${expectedQuery}`,
      ...extraCss.map(css => `${css}${expectedQuery}`),
      `${pageCss}${expectedQuery}`,
      `${pageJs}${expectedQuery}`
    ];
    for (const asset of expectedPageAssets) {
      assert(htmlSrc.includes(asset), `${file} missing expected versioned asset ${asset}`);
    }
    assert(
      htmlSrc.includes(`<link rel="preload" as="image" type="image/svg+xml" href="./assets/icons/sprite.svg${expectedQuery}">`),
      `${file} missing <link rel="preload" as="image" type="image/svg+xml" href="./assets/icons/sprite.svg${expectedQuery}">`
    );
  }
  htmlTagCount += scanVersionedQueryTags(readText("404.html"), cacheVer, (refPath, ver) => {
    errors.push(`404.html references "${refPath}" (?v=${ver}), expected ${expectedQuery}`);
  });
  const headersSrc = existsSync(repoPath("_headers")) ? readText("_headers") : "";
  let headersTagCount = 0;
  for (const m of headersSrc.matchAll(/<([^>]+\?v=(\d+)(?:#[^>]*)?)>/g)) {
    headersTagCount++;
    const ver = Number(m[2]);
    if (ver !== cacheVer) {
      errors.push(`_headers Link header "${m[1]}" has ?v=${ver}, expected ${expectedQuery}`);
    }
  }

  const expectedCoreCssConstants = [
    ["OVERLAYS_CSS_HREF", `./assets/css/overlays.min.css${expectedQuery}`],
    ["TASBIH_SHARED_CSS_HREF", `./assets/css/tasbih-shared.min.css${expectedQuery}`],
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

  const expectedSpriteHref = `./assets/icons/sprite.svg${expectedQuery}`;
  assert(
    stateJs.includes(`const SVG_SPRITE_HREF = "${expectedSpriteHref}"`) ||
    stateJs.includes(`const SVG_SPRITE_HREF = '${expectedSpriteHref}'`),
    `assets/js/state.js SVG_SPRITE_HREF must equal "${expectedSpriteHref}"`
  );
  const stateTagCount = scanVersionedQueryTags(stateJs, cacheVer, (refPath, ver) => {
    errors.push(`assets/js/state.js references "${refPath}" (?v=${ver}), expected ${expectedQuery}`);
  });

  const totalTags = swVersionedCount + htmlTagCount + headersTagCount + coreTagCount + stateTagCount;
  return {
    summary: `amli-v${cacheVer} (${totalTags} ?v=${cacheVer} refs, amli-details-v${detailCacheVer})`,
    expectedQuery
  };
}

function parseHeadersFile(raw) {
  const routes = new Map();
  const parseErrors = [];
  const lines = raw.split(/\r?\n/);
  let currentRoute = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    if (/^[ \t]/.test(line)) {
      if (!currentRoute) {
        parseErrors.push(`_headers:${i + 1} indented header line appears before any route pattern`);
        continue;
      }
      const colonIdx = trimmed.indexOf(":");
      if (colonIdx <= 0) {
        parseErrors.push(`_headers:${i + 1} invalid header line "${trimmed}" (expected "Name: Value")`);
        continue;
      }
      const name = trimmed.slice(0, colonIdx).trim().toLowerCase();
      const value = trimmed.slice(colonIdx + 1).trim();
      if (!value) {
        parseErrors.push(`_headers:${i + 1} header "${name}" has empty value`);
        continue;
      }
      const headerMap = routes.get(currentRoute);
      if (!headerMap.has(name)) headerMap.set(name, []);
      headerMap.get(name).push(value);
    } else {
      currentRoute = trimmed;
      if (!routes.has(currentRoute)) routes.set(currentRoute, new Map());
    }
  }

  return { routes, parseErrors };
}

function parseCspDirectives(cspValue) {
  const directives = new Map();
  for (const part of cspValue.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const tokens = trimmed.split(/\s+/);
    const directive = tokens[0].toLowerCase();
    const sources = tokens.slice(1);
    if (!directives.has(directive)) directives.set(directive, sources);
  }
  return directives;
}

function checkSecurityHeaders(errors, appJsFiles, expectedQuery) {
  if (!existsSync(repoPath("_headers"))) {
    errors.push("Missing required _headers file at repository root");
    return;
  }
  const { routes, parseErrors } = parseHeadersFile(readText("_headers"));
  errors.push(...parseErrors);
  const { hash: expectedBootHash } = buildInlineBoot();

  const globalHeaders = routes.get("/*");
  if (!globalHeaders) {
    errors.push('_headers must define a global "/*" rule with HTTP security headers');
  } else {
    const cspValues = globalHeaders.get("content-security-policy");
    if (!cspValues || cspValues.length === 0) {
      errors.push('_headers "/*" rule is missing Content-Security-Policy');
    } else {
      const directives = parseCspDirectives(cspValues[0]);
      const requireDirectiveSources = (name, expectedSources) => {
        const sources = directives.get(name);
        if (!sources) {
          errors.push(`Content-Security-Policy is missing required directive "${name}"`);
          return null;
        }
        for (const src of expectedSources) {
          if (!sources.includes(src)) {
            errors.push(`Content-Security-Policy directive "${name}" must include "${src}"`);
          }
        }
        return sources;
      };

      requireDirectiveSources("default-src", ["'self'"]);
      for (const dirName of ["script-src", "style-src"]) {
        const srcs = requireDirectiveSources(dirName, ["'self'"]);
        if (srcs) {
          for (const forbidden of ["'unsafe-inline'", "'unsafe-eval'", "*"]) {
            if (srcs.includes(forbidden)) {
              errors.push(`Content-Security-Policy directive "${dirName}" must not allow ${forbidden}`);
            }
          }
          if (dirName === "script-src") {
            if (!srcs.includes(expectedBootHash) || srcs.length !== 2) {
              errors.push(`Content-Security-Policy directive "script-src" must be exactly "'self' ${expectedBootHash}" (got "${srcs.join(" ")}")`);
            }
          }
        }
      }
      requireDirectiveSources("img-src", ["'self'", "data:"]);
      requireDirectiveSources("font-src", ["'self'"]);
      requireDirectiveSources("connect-src", ["'self'", "https://nominatim.openstreetmap.org", "https://get.geojs.io"]);
      requireDirectiveSources("media-src", ["'self'", "blob:"]);
      requireDirectiveSources("worker-src", ["'self'"]);
      requireDirectiveSources("manifest-src", ["'self'"]);
      requireDirectiveSources("base-uri", ["'self'"]);
      requireDirectiveSources("form-action", ["'self'"]);

      const objectSrc = directives.get("object-src");
      if (!objectSrc || objectSrc.length !== 1 || objectSrc[0] !== "'none'") {
        errors.push(`Content-Security-Policy directive "object-src" must be "'none'"`);
      }
      const frameAncestors = directives.get("frame-ancestors");
      if (!frameAncestors || frameAncestors.length !== 1 || frameAncestors[0] !== "'none'") {
        errors.push(`Content-Security-Policy directive "frame-ancestors" must be "'none'"`);
      }
    }

    const hsts = globalHeaders.get("strict-transport-security");
    if (!hsts || hsts.length === 0) {
      errors.push('_headers "/*" rule is missing Strict-Transport-Security');
    } else {
      const hstsParts = hsts[0].split(";").map(s => s.trim()).filter(Boolean);
      const maxAgePart = hstsParts.find(p => /^max-age=\d+$/i.test(p));
      const maxAge = maxAgePart ? Number(maxAgePart.split("=")[1]) : 0;
      const hasIncludeSubDomains = hstsParts.some(p => p.toLowerCase() === "includesubdomains");
      if (!maxAgePart || maxAge < 31536000) {
        errors.push('_headers "/*" Strict-Transport-Security must include "max-age=31536000" (or higher)');
      }
      if (!hasIncludeSubDomains) {
        errors.push('_headers "/*" Strict-Transport-Security must include "includeSubDomains"');
      }
    }

    const xfo = globalHeaders.get("x-frame-options");
    if (!xfo || !xfo.includes("DENY")) errors.push('_headers "/*" rule must set "X-Frame-Options: DENY"');
    const xcto = globalHeaders.get("x-content-type-options");
    if (!xcto || !xcto.includes("nosniff")) errors.push('_headers "/*" rule must set "X-Content-Type-Options: nosniff"');
    const rp = globalHeaders.get("referrer-policy");
    if (!rp || !rp.includes("strict-origin-when-cross-origin")) {
      errors.push('_headers "/*" rule must set "Referrer-Policy: strict-origin-when-cross-origin"');
    }
    const pp = globalHeaders.get("permissions-policy");
    if (!pp || pp.length === 0) {
      errors.push('_headers "/*" rule is missing Permissions-Policy');
    } else {
      const tokens = new Set(pp[0].split(",").map(s => s.trim()).filter(Boolean));
      for (const requiredToken of REQUIRED_PERMISSIONS_TOKENS) {
        if (!tokens.has(requiredToken)) errors.push(`Permissions-Policy must include "${requiredToken}"`);
      }
    }
  }

  for (const [route, expectedCacheControl] of REQUIRED_CACHE_CONTROL_RULES) {
    const routeHeaders = routes.get(route);
    if (!routeHeaders) {
      errors.push(`_headers is missing route rule "${route}"`);
      continue;
    }
    const cacheValues = routeHeaders.get("cache-control") || [];
    if (!cacheValues.includes(expectedCacheControl)) {
      errors.push(`_headers route "${route}" must set "Cache-Control: ${expectedCacheControl}"`);
    }
  }

  const expectedFontLink = "</assets/fonts/noto-kufi-arabic-core.woff2>; rel=preload; as=font; type=font/woff2; crossorigin";
  const expectedSpriteLink = `</assets/icons/sprite.svg${expectedQuery}>; rel=preload; as=image; type=image/svg+xml`;
  for (const route of PRELOAD_HEADER_ROUTES) {
    const routeHeaders = routes.get(route);
    if (!routeHeaders) continue;
    const links = routeHeaders.get("link") || [];
    if (!links.includes(expectedFontLink)) {
      errors.push(`_headers route "${route}" must set "Link: ${expectedFontLink}"`);
    }
    if (!links.includes(expectedSpriteLink)) {
      errors.push(`_headers route "${route}" must set "Link: ${expectedSpriteLink}"`);
    }
  }

  const inlineStyleAttrRe = /\bstyle\s*=\s*["']/i;
  const cssTextRe = /\.style\.cssText\b/;
  const setAttrStyleRe = /\bsetAttribute\s*\(\s*["']style["']/i;
  for (const relPath of [...HTML_PAGES, ...appJsFiles]) {
    if (!existsSync(repoPath(relPath))) continue;
    const lines = readText(relPath).split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (inlineStyleAttrRe.test(line)) {
        errors.push(`${relPath}:${i + 1} contains forbidden inline style="..." attribute (blocked by style-src 'self')`);
      }
      if (cssTextRe.test(line)) {
        errors.push(`${relPath}:${i + 1} contains forbidden .style.cssText assignment (use individual CSSOM properties)`);
      }
      if (setAttrStyleRe.test(line)) {
        errors.push(`${relPath}:${i + 1} contains forbidden setAttribute("style", ...) call (blocked by style-src 'self')`);
      }
    }
  }
}

function checkMinAssets(errors, assert, appJsFiles) {
  const res = buildMinAssets({ checkOnly: true });
  for (const rel of res.missing) {
    errors.push(`Missing pre-minified sibling: ${rel} (run: node .github/validators/build-min-assets.mjs)`);
  }
  for (const rel of res.stale) {
    errors.push(`Stale pre-minified sibling out of sync with readable source: ${rel} (run: node .github/validators/build-min-assets.mjs)`);
  }
  for (const rel of res.orphans) {
    errors.push(`Orphan pre-minified file with no readable source sibling: ${rel}`);
  }
  for (const rel of res.inlineBootMissing) {
    errors.push(`Missing inline boot <script> slot in ${rel} (run: node .github/validators/build-min-assets.mjs)`);
  }
  for (const rel of res.inlineBootStale) {
    errors.push(`Stale inline boot <script> out of sync with assets/js/theme-boot.js in ${rel} (run: node .github/validators/build-min-assets.mjs)`);
  }
  if (res.headersHashStale) {
    errors.push(`Stale CSP script-src hash in _headers (expected ${res.inlineBootHash}; run: node .github/validators/build-min-assets.mjs)`);
  }
  assert(!existsSync(repoPath("assets/js/theme-boot.min.js")), "Orphaned assets/js/theme-boot.min.js must remain deleted (inlined into HTML shells)");
  const { code: expectedBootCode } = buildInlineBoot();
  for (const htmlRel of INLINE_BOOT_HTML_PAGES) {
    const html = readText(htmlRel);
    assert(!html.includes("theme-boot.min.js"), `${htmlRel} must not reference external theme-boot.min.js`);
    const inlineScripts = extractInlineScripts(html);
    assert(
      inlineScripts.length === 1 && inlineScripts[0].code === expectedBootCode,
      `${htmlRel} must contain exactly 1 inline <script> byte-identical to minified assets/js/theme-boot.js`
    );
  }

  const minJsFiles = appJsFiles.filter(p => p.endsWith(".min.js"));
  const relImportRe = /(?:(?:from|import)\s+|import\(\s*)["'](\.\.?\/[^"']+)["']/g;
  let checkedImports = 0;
  for (const rel of minJsFiles) {
    const txt = readText(rel);
    for (const m of txt.matchAll(relImportRe)) {
      const spec = m[1].split(/[?#]/)[0];
      if (!spec.endsWith(".js")) continue;
      checkedImports++;
      assert(spec.endsWith(".min.js"), `${rel} imports unminified module "${m[1]}" instead of .min.js sibling`);
    }
  }
  const savedKb = ((res.totalRawBytes - res.totalMinBytes) / 1024).toFixed(1);
  return `${res.jsCount} JS + ${res.cssCount} CSS .min + ${res.inlineBootPages} inline boot (${res.inlineBootHash}) byte-identical (-${savedKb}KB, ${checkedImports} min imports)`;
}

export async function validateStaticAssets() {
  const { errors, assert } = createAssert();

  const appJsFiles = walkFiles("assets/js").filter(p => p.endsWith(".js"));
  const jsFiles = [
    "sw.js",
    ...appJsFiles,
    ...walkFiles(".github/validators").filter(p => p.endsWith(".mjs"))
  ];

  // 1. Bounded concurrent syntax check on sw.js, assets/js/**/*.js, and .github/validators/**/*.mjs
  const syntaxPromise = runSyntaxCheckPool(jsFiles, errors);

  // 2. JSON parse check on manifest.json and all data/**/*.json
  const jsonFiles = ["manifest.json", ...walkFiles("data").filter(p => p.endsWith(".json"))];
  for (const rel of jsonFiles) {
    try {
      readJson(rel);
    } catch (err) {
      errors.push(err.message);
    }
  }

  // 3. Static asset integrity check
  const checkPath = (src, ref, base = REPO_ROOT) => {
    const clean = ref.split(/[?#]/)[0];
    if (!clean || /^(https?:|mailto:|tel:|data:|javascript:)/.test(clean)) return;
    if (clean.startsWith("/")) {
      const rel = clean.replace(/^\/+/, "");
      const candidates = rel
        ? [
            resolve(REPO_ROOT, rel),
            ...(rel.endsWith("/") ? [] : [resolve(REPO_ROOT, `${rel}.html`)]),
            resolve(REPO_ROOT, rel, "index.html")
          ]
        : [resolve(REPO_ROOT, "index.html")];
      if (!candidates.some(existsSync)) errors.push(`${src} -> missing: ${ref}`);
      return;
    }
    const target = resolve(base, clean);
    if (!existsSync(target)) errors.push(`${src} -> missing: ${ref}`);
  };

  try {
    const wrangler = JSON.parse(
      readText("wrangler.jsonc")
        .replace(/\/\/.*$/gm, "")
        .replace(/\/\*[\s\S]*?\*\//g, "")
    );
    assert(!wrangler.main, "wrangler.jsonc must not define main Worker script");
    assert(Boolean(wrangler.assets?.directory), "wrangler.jsonc must define assets.directory");
  } catch (err) {
    errors.push(`Invalid wrangler.jsonc: ${err.message}`);
  }

  for (const forbidden of FORBIDDEN_PATHS) {
    assert(!existsSync(repoPath(forbidden)), `Path must not exist: ${forbidden}`);
  }
  for (const required of REQUIRED_PATHS) {
    assert(existsSync(repoPath(required)), `Required path missing: ${required}`);
    const minSibling = required.endsWith(".js")
      ? `${required.slice(0, -3)}.min.js`
      : `${required.slice(0, -4)}.min.css`;
    assert(existsSync(repoPath(minSibling)), `Required minified sibling missing: ${minSibling}`);
  }

  const ignoreLines = readText(".assetsignore").split(/\r?\n/).map(l => l.trim());
  assert(ignoreLines.includes(".github"), ".assetsignore must exclude .github");
  assert(ignoreLines.includes("assets/m3 amax.html"), ".assetsignore must exclude assets/m3 amax.html");
  assert(ignoreLines.includes("مصادر.txt"), ".assetsignore must exclude مصادر.txt");
  assert(ignoreLines.includes("assets/js/**/*.js"), ".assetsignore must exclude unminified assets/js/**/*.js");
  assert(ignoreLines.includes("!assets/js/**/*.min.js"), ".assetsignore must keep assets/js/**/*.min.js published");
  assert(ignoreLines.includes("assets/css/**/*.css"), ".assetsignore must exclude unminified assets/css/**/*.css");
  assert(ignoreLines.includes("!assets/css/**/*.min.css"), ".assetsignore must keep assets/css/**/*.min.css published");
  assert(!ignoreLines.includes("sw.js"), ".assetsignore must keep sw.js published");

  for (const page of HTML_PAGES) {
    const html = readText(page);
    for (const m of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      checkPath(page, m[1]);
    }
  }

  const sw = readText("sw.js");
  const coreAssetsMatch = sw.match(/const CORE_ASSETS = \[([\s\S]*?)\];/);
  if (!coreAssetsMatch) {
    errors.push("sw.js missing CORE_ASSETS");
  } else {
    for (const s of coreAssetsMatch[1].matchAll(/'([^']+)'/g)) {
      checkPath("sw.js:CORE_ASSETS", s[1]);
    }
  }

  try {
    const manifest = readJson("manifest.json");
    if (manifest.start_url) checkPath("manifest.json", manifest.start_url);
    for (const ic of manifest.icons || []) checkPath("manifest.json", ic.src);
  } catch {
    // Already reported in JSON parse step above.
  }

  const cssFiles = walkFiles("assets/css").filter(p => p.endsWith(".css"));
  for (const cssPath of cssFiles) {
    const css = readText(cssPath);
    const baseDir = dirname(repoPath(cssPath));
    for (const m of css.matchAll(/url\(["']?([^"')]+)["']?\)/g)) {
      checkPath(cssPath, m[1], baseDir);
    }
  }

  for (const p of appJsFiles) {
    const txt = readText(p);
    const baseDir = dirname(repoPath(p));
    for (const m of txt.matchAll(/(?:from\s+|import\(\s*)["'](\.\.?\/[^"']+)["']/g)) {
      checkPath(p, m[1], baseDir);
    }
    for (const m of txt.matchAll(/["'](\.\/(?:assets|data)\/[^"'`$]+)["']/g)) {
      checkPath(p, m[1], REPO_ROOT);
    }
  }

  // 4. Orphaned module removal (timetable-export.js & hijri-tools.js)
  assert(!existsSync(repoPath("assets/js/timetable-export.js")), "Orphaned assets/js/timetable-export.js must remain deleted");
  assert(!existsSync(repoPath("assets/js/hijri-tools.js")), "Orphaned assets/js/hijri-tools.js must remain deleted");
  assert(!sw.includes("timetable-export.js"), "sw.js must not reference deleted timetable-export.js");
  assert(!sw.includes("hijri-tools.js"), "sw.js must not reference deleted hijri-tools.js");
  const coreJs = readText("assets/js/core-app.js");
  const timesJs = readText("assets/js/pages/times.js");
  const calendarJs = readText("assets/js/pages/calendar.js");
  const calendarHtml = readText("calendar.html");
  assert(!coreJs.includes("loadTimetableExportModule"), "core-app.js must not export unused loadTimetableExportModule");
  assert(!coreJs.includes("timetable-export.js"), "core-app.js must not import deleted timetable-export.js");
  assert(!coreJs.includes("getDateCompletedCount"), "core-app.js must not retain unused getDateCompletedCount");
  assert(
    !timesJs.includes("imsakiyahIcsBtn") &&
    !timesJs.includes("imsakiyahCsvBtn") &&
    !timesJs.includes("imsakiyahShareBtn") &&
    !timesJs.includes("loadTimetableExportModule"),
    "times.js must NOT render or wire removed Imsakiyah export buttons"
  );
  assert(!calendarHtml.includes('id="upcomingOccExportIcsBtn"') && !calendarJs.includes("upcomingOccExportIcsBtn"), "calendar.html & calendar.js must NOT render removed #upcomingOccExportIcsBtn");
  for (const htmlFile of HTML_PAGES) {
    const html = readText(htmlFile);
    assert(!html.includes("timetable-export.js"), `${htmlFile} must NOT reference deleted timetable-export.js`);
    assert(!html.includes("hijri-tools.js"), `${htmlFile} must NOT reference deleted hijri-tools.js`);
  }

  // 5. Cache-bust lockstep, security headers + inline styles, and minified asset freshness
  const overlaysCss = readText("assets/css/overlays.css");
  assert(
    /\.modal-root:not\(\[open\]\)\s*\{[^}]*display\s*:\s*none\b/.test(overlaysCss) ||
    /\.modal-root\[open\]\s*\{[^}]*display\s*:\s*flex\b/.test(overlaysCss),
    "assets/css/overlays.css must hide closed .modal-root dialogs via .modal-root:not([open]){display:none} or scope display:flex to [open]"
  );
  const amlCss = readText("assets/css/aml.css");
  assert(
    /\.reader-sheet-root:not\(\[open\]\)\s*\{[^}]*display\s*:\s*none\b/.test(amlCss) ||
    /\.reader-sheet-root\[open\]\s*\{[^}]*display\s*:\s*flex\b/.test(amlCss),
    "assets/css/aml.css must hide closed .reader-sheet-root dialogs via .reader-sheet-root:not([open]){display:none} or scope display:flex to [open]"
  );
  assert(
    !/style\s*:\s*\{\s*minWidth\b/.test(timesJs),
    "assets/js/pages/times.js must not emit inline style: { minWidth: ... } in card markup (breaks style-src 'self' on skeleton snapshot restore)"
  );
  const cacheBust = checkCacheBust(errors, assert, sw, coreJs);
  const cacheBustSummary = typeof cacheBust === "string" ? cacheBust : cacheBust.summary;
  const expectedQuery = typeof cacheBust === "string" ? "" : cacheBust.expectedQuery;
  checkSecurityHeaders(errors, appJsFiles, expectedQuery);
  const minSummary = checkMinAssets(errors, assert, appJsFiles);

  await syntaxPromise;

  return {
    name: "static-assets",
    ok: errors.length === 0,
    summary: `Syntax (${jsFiles.length} JS/MJS), JSON (${jsonFiles.length}), ${HTML_PAGES.length} HTML, wrangler, sw.js, ${cacheBustSummary}, 6 security headers + ${REQUIRED_CACHE_CONTROL_RULES.length} Cache-Control rules + 0 inline styles, and ${minSummary} verified`,
    errors
  };
}

await runCli(import.meta.url, validateStaticAssets);
