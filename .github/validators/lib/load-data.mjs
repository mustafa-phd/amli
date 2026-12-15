import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(__dirname, "..", "..", "..");

export function repoPath(...segments) {
  return join(REPO_ROOT, ...segments);
}

export function sha256Prefix32(absPath) {
  return createHash("sha256").update(readFileSync(absPath)).digest("hex").slice(0, 32);
}

export function readText(relPath) {
  return readFileSync(repoPath(relPath), "utf8");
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

export function loadCoreDatasets() {
  const full = readJson("data/mafatih_full.json");
  const index = readJson("data/mafatih_index.json");
  const schedule = readJson("data/calendar_schedule.json");
  const buckets = readJson("data/hijri_day_buckets.json");
  const timing = readJson("data/timing_windows.json");
  const sources = readJson("data/sources_catalog.json");
  const citations = readJson("data/citations_by_id.json");
  const manifest = readJson("data/catalog_manifest.json");
  return { full, index, schedule, buckets, timing, sources, citations, manifest };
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
