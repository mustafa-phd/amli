import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

export const REPO_ROOT = resolve(import.meta.dirname, "..", "..", "..");

export const HTML_PAGES = Object.freeze([
  "index.html",
  "calendar.html",
  "library.html",
  "tracker.html",
  "settings.html",
  "aml.html"
]);

export const DETAIL_CHUNK_STEP = 50;
export const DETAIL_CHUNK_COUNT = 15;

export const REQUIRED_DETAIL_CHUNK_FILES = Array.from(
  { length: DETAIL_CHUNK_COUNT },
  (_, i) => `details/chunk_${i}.json`
);

export const REQUIRED_MANIFEST_FILES = [
  "mafatih_index.json",
  "mafatih_home_index.json",
  "calendar_schedule.json",
  "sources_catalog.json",
  "cities.json",
  ...REQUIRED_DETAIL_CHUNK_FILES
];

export const FULL_INDEX_FIELDS = Object.freeze([
  "id",
  "title",
  "type",
  "category",
  "tags",
  "home_section",
  "temporal",
  "subtemporal",
  "book",
  "main",
  "about",
  "calendar_rules",
  "execution_window",
  "schedule_mode",
  "schedule_anchor",
  "hero_eligible",
  "verification_status",
  "verification_tier",
  "entry_kind",
  "content_status",
  "requires_wudu",
  "canonical_id"
]);

export const INDEX_FIELDS = Object.freeze([
  "id",
  "title",
  "type",
  "category",
  "tags",
  "temporal",
  "book",
  "main",
  "about",
  "schedule_mode",
  "entry_kind",
  "content_status",
  "requires_wudu",
  "canonical_id"
]);

export const INDEX_OMITTED_FIELDS = Object.freeze([
  "subtemporal",
  "calendar_rules",
  "schedule_anchor",
  "hero_eligible",
  "verification_status",
  "verification_tier",
  "execution_window"
]);

export const DETAIL_CHUNK_FIELDS = Object.freeze([
  "id",
  "title",
  "type",
  "category",
  "temporal",
  "subtemporal",
  "book",
  "main",
  "about",
  "execution_window",
  "schedule_anchor",
  "hero_eligible",
  "verification_status",
  "verification_tier",
  "entry_kind",
  "content_status",
  "requires_wudu",
  "canonical_id"
]);

export const DETAIL_CHUNK_OMITTED_FIELDS = Object.freeze([
  "tags",
  "calendar_rules",
  "schedule_mode",
  "home_section"
]);

const ASSET_SIZE_BUDGETS = Object.freeze({
  coreAppBytes: 115000,
  baseCssBytes: 45000,
  baseCssGzBytes: 9500
});

export function assertCoreAssetBudgets(assert, { checkGzip = false, baseCss = null } = {}) {
  const coreAppBytes = statSync(repoPath("assets/js/core-app.js")).size;
  const baseCssBytes = statSync(repoPath("assets/css/base.css")).size;
  assert(
    coreAppBytes < ASSET_SIZE_BUDGETS.coreAppBytes,
    `assets/js/core-app.js exceeds 115,000 B budget: ${coreAppBytes}`
  );
  assert(
    baseCssBytes < ASSET_SIZE_BUDGETS.baseCssBytes,
    `assets/css/base.css exceeds 45,000 B raw budget: ${baseCssBytes}`
  );
  let baseCssGzBytes = null;
  if (checkGzip) {
    const cssText = typeof baseCss === "string" ? baseCss : readText("assets/css/base.css");
    baseCssGzBytes = gzipSync(Buffer.from(cssText, "utf8"), { level: 9 }).length;
    assert(
      baseCssGzBytes < ASSET_SIZE_BUDGETS.baseCssGzBytes,
      `assets/css/base.css exceeds ${ASSET_SIZE_BUDGETS.baseCssGzBytes.toLocaleString()} B gz9 budget: ${baseCssGzBytes}`
    );
  }
  return { coreAppBytes, baseCssBytes, baseCssGzBytes };
}

export function createAssert() {
  const errors = [];
  const assert = (cond, msg) => {
    if (!cond) errors.push(msg);
  };
  return { errors, assert };
}

export function repoPath(...segments) {
  return join(REPO_ROOT, ...segments);
}

export function sha256Prefix32(absPath) {
  return createHash("sha256").update(readFileSync(absPath)).digest("hex").slice(0, 32);
}

const TEXT_CACHE = new Map();

export function readText(relPath) {
  if (TEXT_CACHE.has(relPath)) return TEXT_CACHE.get(relPath);
  const text = readFileSync(repoPath(relPath), "utf8");
  TEXT_CACHE.set(relPath, text);
  return text;
}

/**
 * Declarative static-source assertion runner.
 * Supports either `runSourceChecks(assert, sourcesMap, rules)` or `runSourceChecks(assert, rules)`
 * (where `rule.file` is a repo-relative path loaded via memoized `readText`).
 * Each entry in `mustInclude`/`mustExclude`/`mustMatch`/`mustNotMatch` may be a string/RegExp
 * or a `[pattern, customMsg]` tuple.
 */
export function runSourceChecks(assert, sourcesOrRules, maybeRules) {
  const hasSourcesMap = !Array.isArray(sourcesOrRules);
  const sources = hasSourcesMap ? sourcesOrRules : null;
  const rules = hasSourcesMap ? maybeRules : sourcesOrRules;
  for (const rule of rules) {
    const src = sources
      ? (Object.hasOwn(sources, rule.file) ? sources[rule.file] : null)
      : readText(rule.file);
    assert(typeof src === "string", `Unknown source key "${rule.file}" in static source rule`);
    if (typeof src !== "string") continue;
    for (const entry of rule.mustInclude || []) {
      const [needle, msg] = Array.isArray(entry) ? entry : [entry, rule.msg];
      assert(src.includes(needle), msg || `${rule.file} must include ${JSON.stringify(needle)}`);
    }
    for (const entry of rule.mustExclude || []) {
      const [needle, msg] = Array.isArray(entry) ? entry : [entry, rule.msg];
      assert(!src.includes(needle), msg || `${rule.file} must exclude ${JSON.stringify(needle)}`);
    }
    for (const entry of rule.mustMatch || []) {
      const [re, msg] = Array.isArray(entry) ? entry : [entry, rule.msg];
      assert(re.test(src), msg || `${rule.file} must match ${re}`);
    }
    for (const entry of rule.mustNotMatch || []) {
      const [re, msg] = Array.isArray(entry) ? entry : [entry, rule.msg];
      assert(!re.test(src), msg || `${rule.file} must not match ${re}`);
    }
  }
}

const ARABIC_DIACRITICS_RE = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const ARABIC_DIACRITICS_AND_TATWEEL_RE = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;

export function stripArabicDiacritics(str, { stripTatweel = false } = {}) {
  if (typeof str !== "string" || !str) return "";
  return str.replace(stripTatweel ? ARABIC_DIACRITICS_AND_TATWEEL_RE : ARABIC_DIACRITICS_RE, "");
}

export function normalizeArabicCore(str) {
  if (typeof str !== "string" || !str) return "";
  return str
    .replace(ARABIC_DIACRITICS_AND_TATWEEL_RE, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه");
}

export function extractCssRules(css, { skipMedia } = {}) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [];
  let i = 0;
  const len = clean.length;

  function scanBlock(endIdx) {
    while (i < endIdx) {
      while (i < endIdx && /\s/.test(clean[i])) i++;
      if (i >= endIdx) break;
      const start = i;
      while (i < endIdx && clean[i] !== "{" && clean[i] !== "}") i++;
      if (i >= endIdx || clean[i] === "}") {
        i++;
        continue;
      }
      const selector = clean.slice(start, i).trim();
      i++;
      let depth = 1;
      const bodyStart = i;
      while (i < endIdx && depth > 0) {
        if (clean[i] === "{") depth++;
        else if (clean[i] === "}") depth--;
        i++;
      }
      const bodyEnd = i - 1;
      if (/^@media\b/i.test(selector)) {
        if (typeof skipMedia === "function" && skipMedia(selector)) continue;
        const saved = i;
        i = bodyStart;
        scanBlock(bodyEnd);
        i = saved;
      } else if (/^@supports\b/i.test(selector)) {
        const saved = i;
        i = bodyStart;
        scanBlock(bodyEnd);
        i = saved;
      } else if (!selector.startsWith("@")) {
        rules.push({ selector, body: clean.slice(bodyStart, bodyEnd) });
      }
    }
  }

  scanBlock(len);
  return rules;
}

export function parseSwCacheInfo(swSrc) {
  if (typeof swSrc !== "string") return null;
  const match = swSrc.match(/const\s+CACHE_NAME\s*=\s*['"](amli-v(\d+))['"]/);
  if (!match) return null;
  const name = match[1];
  const version = Number(match[2]);
  return { name, version, expectedQuery: `?v=${version}` };
}

export function readJson(relPath) {
  const abs = repoPath(relPath);
  if (!existsSync(abs)) {
    throw new Error(`Missing required file: ${relPath}`);
  }
  const raw = readFileSync(abs, "utf8");
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new Error(`Invalid JSON in ${relPath}: ${err.message}`);
  }
}

export function walkFiles(relDir) {
  const start = repoPath(relDir);
  if (!existsSync(start)) return [];
  const out = [];
  const stack = [start];
  while (stack.length) {
    const dir = stack.pop();
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      const st = statSync(full);
      if (st.isDirectory()) {
        stack.push(full);
      } else {
        out.push(relative(REPO_ROOT, full).replace(/\\/g, "/"));
      }
    }
  }
  return out.sort();
}

export function listDataShardChunks(subdir, { stripDataPrefix = false } = {}) {
  const prefix = `data/${subdir}/`;
  const chunks = [];
  for (const rel of walkFiles(`data/${subdir}`)) {
    if (!rel.startsWith(prefix)) continue;
    const filename = rel.slice(prefix.length);
    const match = /^chunk_(\d+)\.json$/.exec(filename);
    if (!match) continue;
    chunks.push({
      path: stripDataPrefix ? rel.slice("data/".length) : rel,
      index: Number(match[1])
    });
  }
  chunks.sort((a, b) => a.index - b.index);
  return chunks.map(entry => entry.path);
}

export function loadShardedCitations() {
  const chunkFiles = listDataShardChunks("details");
  const merged = {};
  for (const rel of chunkFiles) {
    const chunk = readJson(rel);
    for (const [idStr, rec] of Object.entries(chunk || {})) {
      if (!rec || typeof rec !== "object") continue;
      merged[idStr] = {
        verification_status: rec.verification_status || "verified",
        citations: Array.isArray(rec.citations) ? rec.citations : []
      };
    }
  }
  return merged;
}

export function loadCoreDatasets() {
  const full = readJson("data/mafatih_full.json");
  const index = readJson("data/mafatih_index.json");
  const calendarBundle = readJson("data/calendar_schedule.json");
  const schedule = calendarBundle?.rules;
  const buckets = calendarBundle?.buckets;
  const hijriMonths = calendarBundle?.hijri_months;
  const sources = readJson("data/sources_catalog.json");
  const citations = loadShardedCitations();
  const manifest = readJson("data/catalog_manifest.json");
  return { full, index, schedule, buckets, hijriMonths, sources, citations, manifest };
}

export function rebuildCatalogManifest({
  manifest,
  requiredFiles = [],
  discoveredChunks = [],
  writeIfChanged = false
}) {
  const manifestFileList = Array.from(new Set([...requiredFiles, ...discoveredChunks]));
  const nextFiles = {};
  for (const fname of manifestFileList) {
    nextFiles[fname] = sha256Prefix32(repoPath("data", fname));
  }
  const nextManifest = {
    version: manifest.version,
    files: nextFiles
  };
  const nextManifestRaw = JSON.stringify(nextManifest);
  const manifestPath = repoPath("data/catalog_manifest.json");
  if (writeIfChanged) {
    const prevManifestRaw = existsSync(manifestPath) ? readFileSync(manifestPath, "utf8") : "";
    const updated = nextManifestRaw !== prevManifestRaw;
    if (updated) {
      writeFileSync(manifestPath, nextManifestRaw, "utf8");
    }
    return { manifest: nextManifest, fileCount: manifestFileList.length, updated };
  }
  writeFileSync(manifestPath, nextManifestRaw, "utf8");
  return { manifest: nextManifest, fileCount: manifestFileList.length, updated: true };
}

export function isDirectExecution(metaUrl) {
  return Boolean(process.argv[1]) && resolve(process.argv[1]) === fileURLToPath(metaUrl);
}

export async function runCli(metaUrl, validatorFn, options = {}) {
  if (!isDirectExecution(metaUrl)) return;
  const res = options.loadDatasets
    ? await validatorFn(loadCoreDatasets())
    : await validatorFn();
  if (res.ok) {
    console.log(`[PASS] ${res.name}: ${res.summary}`);
    if (options.exitOnPass) process.exit(0);
  } else {
    console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
    process.exit(1);
  }
}
