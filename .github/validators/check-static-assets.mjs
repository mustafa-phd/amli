import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import {
  HTML_PAGES,
  REPO_ROOT,
  createAssert,
  readJson,
  readText,
  repoPath,
  runCli,
  walkFiles
} from "./lib/load-data.mjs";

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

export function validateStaticAssets() {
  const { errors, assert } = createAssert();

  // 1. Syntax check on sw.js, assets/js/**/*.js, and .github/validators/**/*.mjs
  const jsFiles = [
    "sw.js",
    ...walkFiles("assets/js").filter(p => p.endsWith(".js")),
    ...walkFiles(".github/validators").filter(p => p.endsWith(".mjs"))
  ];
  for (const rel of jsFiles) {
    try {
      execFileSync(process.execPath, ["--check", repoPath(rel)], { stdio: "pipe" });
    } catch (err) {
      const detail = String(err.stderr || err.message || "").trim();
      errors.push(`Syntax error in ${rel}${detail ? `: ${detail}` : ""}`);
    }
  }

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

  const ignoreLines = readText(".assetsignore")
    .split(/\r?\n/)
    .map(l => l.trim());
  assert(ignoreLines.includes(".github"), ".assetsignore must exclude .github");
  assert(ignoreLines.includes("assets/m3 amax.html"), ".assetsignore must exclude assets/m3 amax.html");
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
    for (const ic of manifest.icons || []) {
      checkPath("manifest.json", ic.src);
    }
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

  const appJsFiles = walkFiles("assets/js").filter(p => p.endsWith(".js"));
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

  return {
    name: "static-assets",
    ok: errors.length === 0,
    summary: `Syntax (${jsFiles.length} JS/MJS), JSON (${jsonFiles.length} files), ${HTML_PAGES.length} HTML pages, wrangler, sw.js, manifest, ${cssFiles.length} CSS, ${appJsFiles.length} JS imports, and orphaned module removal verified`,
    errors
  };
}

runCli(import.meta.url, validateStaticAssets);
