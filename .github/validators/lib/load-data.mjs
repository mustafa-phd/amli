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

const ASSET_SIZE_BUDGETS = Object.freeze({
  coreAppBytes: 115000,
  baseCssBytes: 45000,
  baseCssGzBytes: 8500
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
      `assets/css/base.css exceeds 8,500 B gz9 budget: ${baseCssGzBytes}`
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

export function readText(relPath) {
  return readFileSync(repoPath(relPath), "utf8");
}

export function parseSwCacheInfo(swSrc) {
  if (typeof swSrc !== "string") return null;
  const match = swSrc.match(/const\s+CACHE_NAME\s*=\s*['"](amli-v(\d+))['"]/);
  if (!match) return null;
  const name = match[1];
  const version = Number(match[2]);
  return { name, version, expectedQuery: `?v=${version}` };
}

export function readSwCacheInfo() {
  return parseSwCacheInfo(readText("sw.js"));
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
  const chunkFiles = listDataShardChunks("citations");
  const merged = {};
  for (const rel of chunkFiles) {
    Object.assign(merged, readJson(rel));
  }
  return merged;
}

export function loadCoreDatasets() {
  const full = readJson("data/mafatih_full.json");
  const index = readJson("data/mafatih_index.json");
  const schedule = readJson("data/calendar_schedule.json");
  const buckets = readJson("data/hijri_day_buckets.json");
  const timing = readJson("data/timing_windows.json");
  const sources = readJson("data/sources_catalog.json");
  const citations = loadShardedCitations();
  const manifest = readJson("data/catalog_manifest.json");
  return { full, index, schedule, buckets, timing, sources, citations, manifest };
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
