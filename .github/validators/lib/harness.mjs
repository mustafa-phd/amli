import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, posix, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import vm from "node:vm";
import { state as defaultState, coreHooks as defaultCoreHooks, lazyHooks as defaultLazyHooks, invalidateStorageCacheKey, clearStorageCache } from "../../../assets/js/state.js";
import { DEFAULT_CALC_SETTINGS } from "../../../assets/js/tz-calc.js";

export const REPO_ROOT = resolve(import.meta.dirname, "..", "..", "..");

export const HTML_PAGES = Object.freeze([
  "index.html",
  "calendar.html",
  "library.html",
  "tracker.html",
  "settings.html",
  "aml.html"
]);

export const VERSIONED_HTML_PAGES = Object.freeze([
  Object.freeze({ file: "index.html", pageCss: "./assets/css/times.min.css", pageJs: "./assets/js/pages/times.min.js", extraCss: Object.freeze([]) }),
  Object.freeze({ file: "calendar.html", pageCss: "./assets/css/calendar.min.css", pageJs: "./assets/js/pages/calendar.min.js", extraCss: Object.freeze([]) }),
  Object.freeze({ file: "library.html", pageCss: "./assets/css/library.min.css", pageJs: "./assets/js/pages/library.min.js", extraCss: Object.freeze([]) }),
  Object.freeze({ file: "tracker.html", pageCss: "./assets/css/tracker.min.css", pageJs: "./assets/js/pages/tracker.min.js", extraCss: Object.freeze([]) }),
  Object.freeze({ file: "settings.html", pageCss: "./assets/css/settings.min.css", pageJs: "./assets/js/pages/settings.min.js", extraCss: Object.freeze([]) }),
  Object.freeze({ file: "aml.html", pageCss: "./assets/css/aml.min.css", pageJs: "./assets/js/pages/aml.min.js", extraCss: Object.freeze([]) })
]);

export const DETAIL_CHUNK_STEP = 5;
export const DETAIL_CHUNK_COUNT = 143;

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
  "timing_label",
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
  "home_section",
  "execution_window",
  "schedule_anchor",
  "hero_eligible"
]);

export function validatorResult(name, errors, summary) {
  return { name, ok: errors.length === 0, errors, summary };
}

export function createAssert(name) {
  const errors = [];
  const assert = (cond, msg) => {
    if (!cond) errors.push(msg);
  };
  const check = (cond, msg) => {
    if (!cond) errors.push(msg);
    return Boolean(cond);
  };
  const eq = (actual, expected, msg) =>
    assert(actual === expected, `${msg} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`);
  const jsonEq = (actual, expected, msg) =>
    assert(JSON.stringify(actual) === JSON.stringify(expected), `${msg} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`);
  const match = (obj, spec, msg) => {
    for (const [k, exp] of Object.entries(spec)) {
      const val = obj?.[k];
      if (!(typeof exp === "function" ? exp(val, obj) : val === exp)) {
        errors.push(`${msg}: ${k} mismatch (got ${JSON.stringify(val)}, obj=${JSON.stringify(obj)})`);
        return false;
      }
    }
    return true;
  };
  const hasAll = (coll, items, msg) => {
    const missing = items.filter(x => (typeof coll === "string" || Array.isArray(coll) ? !coll.includes(x) : !coll?.has?.(x)));
    if (missing.length) errors.push(`${msg} (missing=${JSON.stringify(missing)})`);
  };
  const lacksAll = (coll, items, msg) => {
    const present = items.filter(x => (typeof coll === "string" || Array.isArray(coll) ? coll.includes(x) : coll?.has?.(x)));
    if (present.length) errors.push(`${msg} (unexpected=${JSON.stringify(present)})`);
  };
  const finish = summary => validatorResult(name, errors, summary);
  return { errors, assert, check, eq, jsonEq, match, hasAll, lacksAll, finish };
}

function runWithRestore(fn, restore) {
  let restored = false;
  const runRestore = () => {
    if (restored) return;
    restored = true;
    restore();
  };
  try {
    const res = fn();
    if (res && typeof res.then === "function") return res.finally(runRestore);
    runRestore();
    return res;
  } catch (err) {
    runRestore();
    throw err;
  }
}

export function withPatched(target, patches, fn) {
  const saved = [];
  return runWithRestore(
    () => {
      for (const [key, val] of Object.entries(patches)) {
        const orig = Object.getOwnPropertyDescriptor(target, key);
        saved.push([key, orig]);
        if (orig && (!orig.writable || "get" in orig || "set" in orig)) {
          Object.defineProperty(target, key, {
            value: val,
            configurable: true,
            writable: true,
            enumerable: orig.enumerable
          });
        } else {
          target[key] = val;
        }
      }
      return fn();
    },
    () => {
      for (let i = saved.length - 1; i >= 0; i--) {
        const [key, orig] = saved[i];
        if (orig !== undefined) Object.defineProperty(target, key, orig);
        else delete target[key];
      }
    }
  );
}

export function repoPath(...segments) {
  return join(REPO_ROOT, ...segments);
}

export function sha256Hex(bufOrStr, length = 32) {
  return createHash("sha256").update(bufOrStr).digest("hex").slice(0, length);
}

export function sha256Prefix32(absPath) {
  return sha256Hex(readFileSync(absPath), 32);
}

export function normalizeAssetRelPath(rawPath) {
  return String(rawPath || "").replace(/^(?:\.\/|\/)+/, "");
}

export function createRelativeResolver(relPath) {
  const dir = posix.dirname(relPath);
  return (spec) => {
    const clean = spec.split(/[?#]/)[0];
    if (!clean.startsWith(".")) return null;
    return posix.normalize(posix.join(dir, clean));
  };
}

export function extractRelativeStaticImports(relFile) {
  const tokens = tokenizeJs(readText(relFile), { unquoteStrings: true });
  const resolveTarget = createRelativeResolver(relFile);
  const deps = new Set();
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].type !== "ident" || tokens[i].value !== "import") continue;
    const next = tokens[i + 1];
    if (!next || isPunct(next, ["(", "."])) continue;
    let j = i + 1;
    let spec = null;
    if (tokens[j]?.type === "string") {
      spec = tokens[j].value;
    } else {
      while (j < tokens.length && !(tokens[j].type === "ident" && tokens[j].value === "from")) j++;
      if (tokens[j]?.value === "from" && tokens[j + 1]?.type === "string") {
        spec = tokens[j + 1].value;
        j++;
      }
    }
    if (spec) {
      const target = resolveTarget(spec);
      if (target && target.endsWith(".js")) deps.add(target);
      i = j;
    }
  }
  return Array.from(deps);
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

export const ARABIC_LETTER_RE = /[\u0600-\u06FF]/;

export function normalizeArabicCore(str) {
  if (typeof str !== "string" || !str) return "";
  return str
    .replace(ARABIC_DIACRITICS_AND_TATWEEL_RE, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه");
}

export function normalizeArabicText(text) {
  if (typeof text !== "string" || !text) return "";
  return normalizeArabicCore(text)
    .replace(/[^\u0621-\u064A0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseSwCacheInfo(swSrc) {
  if (typeof swSrc !== "string") return null;
  const match = swSrc.match(/const\s+CACHE_NAME\s*=\s*['"](amli-v(\d+))['"]/);
  if (!match) return null;
  const name = match[1];
  const version = Number(match[2]);
  return { name, version, expectedQuery: `?v=${version}` };
}

export function parseSwManifest(swSrc) {
  const src = typeof swSrc === "string" ? swSrc : "";
  const htmlRoutesMatch = src.match(/const\s+HTML_CLEAN_ROUTES\s*=\s*\{([\s\S]*?)\};/);
  const sharedShellMatch = src.match(/const\s+SHARED_SHELL_ASSETS_LIST\s*=\s*\[([\s\S]*?)\];/);
  const routeAssetsMatch = src.match(/const\s+ROUTE_ASSETS\s*=\s*\{([\s\S]*?)\};/);
  const overlayWarmupMatch = src.match(/const\s+OVERLAY_WARMUP_ASSETS\s*=\s*\[([\s\S]*?)\];/);
  const deferredFreshMatch = src.match(/const\s+DEFERRED_FRESH_ASSETS\s*=\s*new\s+Set\(\[([\s\S]*?)\]\);/);
  const precacheHashesMatch = src.match(/const\s+PRECACHE_HASHES\s*=\s*Object\.freeze\(\{([\s\S]*?)\}\);/);

  let htmlCleanRoutes = null;
  if (htmlRoutesMatch) {
    htmlCleanRoutes = new Map();
    for (const m of htmlRoutesMatch[1].matchAll(/['"]([^'"]+)['"]\s*:\s*['"]([^'"]+)['"]/g)) {
      htmlCleanRoutes.set(m[1], m[2]);
    }
  }

  const sharedShell = sharedShellMatch
    ? Array.from(sharedShellMatch[1].matchAll(/['"]([^'"]+)['"]/g), m => m[1])
    : null;

  let routeAssets = null;
  if (routeAssetsMatch) {
    routeAssets = new Map();
    for (const rm of routeAssetsMatch[1].matchAll(/['"](\.\/[^'"]+\.html)['"]\s*:\s*\[([\s\S]*?)\]/g)) {
      routeAssets.set(rm[1], new Set(Array.from(rm[2].matchAll(/['"]([^'"]+)['"]/g), m => m[1])));
    }
  }

  const overlayWarmup = overlayWarmupMatch
    ? Array.from(overlayWarmupMatch[1].matchAll(/['"]([^'"]+)['"]/g), m => m[1])
    : null;

  const deferredFresh = deferredFreshMatch
    ? Array.from(deferredFreshMatch[1].matchAll(/['"]([^'"]+)['"]/g), m => m[1])
    : null;

  let precacheHashes = null;
  if (precacheHashesMatch) {
    precacheHashes = {};
    for (const m of precacheHashesMatch[1].matchAll(/['"]([^'"]+)['"]\s*:\s*['"]([^'"]*)['"]/g)) {
      precacheHashes[m[1]] = m[2];
    }
  }

  return {
    htmlCleanRoutes,
    sharedShell,
    routeAssets,
    overlayWarmup,
    deferredFresh,
    precacheHashes,
    precacheHashesRange: precacheHashesMatch
      ? { start: precacheHashesMatch.index, end: precacheHashesMatch.index + precacheHashesMatch[0].length }
      : null,
    rawBlocks: {
      htmlCleanRoutes: htmlRoutesMatch ? htmlRoutesMatch[1] : null,
      sharedShell: sharedShellMatch ? sharedShellMatch[1] : null,
      routeAssets: routeAssetsMatch ? routeAssetsMatch[1] : null,
      overlayWarmup: overlayWarmupMatch ? overlayWarmupMatch[1] : null,
      deferredFresh: deferredFreshMatch ? deferredFreshMatch[1] : null,
      precacheHashes: precacheHashesMatch ? precacheHashesMatch[1] : null
    }
  };
}

export function loadAssetsIgnore(rawText = readText(".assetsignore")) {
  const activeLines = String(rawText ?? "")
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l && !l.startsWith("#"));
  const lines = new Set(activeLines);
  const rules = activeLines.map(line => {
    const negated = line.startsWith("!");
    const raw = negated ? line.slice(1) : line;
    const reStr = raw
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*\*\//g, "(?:.+/)?")
      .replace(/\*/g, "[^/]*");
    return { negated, raw, re: new RegExp(`^${reStr}$`) };
  });
  const isExcluded = relPath => {
    let excluded = false;
    for (const rule of rules) {
      if (rule.re.test(relPath)) excluded = !rule.negated;
    }
    return excluded;
  };
  return { lines, rules, isExcluded };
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

function loadShardedCitations() {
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

export function isDirectExecution(metaUrl) {
  return Boolean(process.argv[1]) && resolve(process.argv[1]) === fileURLToPath(metaUrl);
}

export async function runCli(metaUrl, validatorFns, options = {}) {
  if (!isDirectExecution(metaUrl)) return;
  const fns = Array.isArray(validatorFns) ? validatorFns : [validatorFns];
  const datasets = options.loadDatasets ? loadCoreDatasets() : undefined;
  let failed = false;
  for (const fn of fns) {
    const res = options.loadDatasets ? await fn(datasets) : await fn();
    if (res.ok) {
      console.log(`[PASS] ${res.name}: ${res.summary}`);
    } else {
      failed = true;
      console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
    }
  }
  if (failed) process.exit(1);
  if (options.exitOnPass) process.exit(0);
}

// --- Schedule day-bucket compilation & lookup (merged from schedule-buckets.mjs) ---

export const VALID_RULE_TYPES = new Set([
  "hijri_date",
  "hijri_month",
  "hijri_last_day",
  "hijri_monthly",
  "weekday",
  "hijri_month_weekday",
  "solar_date"
]);

export function createEmptyBuckets() {
  return {
    hijri: {},
    hijri_month: {},
    hijri_last_day: {},
    monthly_day: {},
    monthly_last_day: { eve_after_sunset: [], daytime: [] },
    weekday: {},
    hijri_month_weekday: {},
    hijri_month_weekday_occ: {},
    solar_date: {},
    solar_month: {},
    solar_range: {}
  };
}

function addToPhaseBucket(target, id, isEve, includeEve) {
  if (isEve) {
    if (!target.eve_after_sunset.includes(id)) target.eve_after_sunset.push(id);
  } else if (includeEve) {
    if (!target.eve_after_sunset.includes(id)) target.eve_after_sunset.push(id);
    if (!target.daytime.includes(id)) target.daytime.push(id);
  } else {
    if (!target.daytime.includes(id)) target.daytime.push(id);
  }
}

function addToBucket(map, key, id, isEve, includeEve) {
  if (!map[key]) map[key] = { eve_after_sunset: [], daytime: [] };
  addToPhaseBucket(map[key], id, isEve, includeEve);
}

export function indexRulesIntoBuckets(buckets, id, rules, { errors } = {}) {
  if (!Array.isArray(rules)) return;
  const validate = Array.isArray(errors);
  const inRange = (val, lo, hi) => Number.isInteger(val) && val >= lo && val <= hi;
  const checkRule = (i, cond, msg) => {
    if (!cond && validate) errors.push(`ID ${id} rule[${i}]: ${msg}`);
    return cond || !validate;
  };

  for (let i = 0; i < rules.length; i++) {
    const r = rules[i];
    if (!r || typeof r !== "object") continue;
    const isEve = r.is_eve === true;
    const incEve = r.include_eve === true;

    if (r.type === "hijri_date") {
      if (!checkRule(i, inRange(r.month, 1, 12), `hijri_date invalid month ${JSON.stringify(r.month)}`)) continue;
      let days = [];
      if (Array.isArray(r.days) && r.days.length > 0) {
        days = r.days;
      } else if (Number.isInteger(r.start_day) && Number.isInteger(r.end_day) && (!validate || r.start_day <= r.end_day)) {
        for (let d = r.start_day; d <= r.end_day; d++) days.push(d);
      } else if (validate) {
        errors.push(`ID ${id} rule[${i}]: hijri_date requires non-empty days[] or valid start_day..end_day`);
        continue;
      }
      for (const d of days) {
        if (!checkRule(i, inRange(d, 1, 30), `hijri_date invalid day ${JSON.stringify(d)}`)) continue;
        addToBucket(buckets.hijri, `${r.month}-${d}`, id, isEve, incEve);
      }
    } else if (r.type === "hijri_month") {
      if (!checkRule(i, inRange(r.month, 1, 12), `hijri_month invalid month ${JSON.stringify(r.month)}`)) continue;
      addToBucket(buckets.hijri_month, String(r.month), id, isEve, incEve);
    } else if (r.type === "hijri_last_day") {
      if (!checkRule(i, inRange(r.month, 1, 12), `hijri_last_day invalid month ${JSON.stringify(r.month)}`)) continue;
      addToBucket(buckets.hijri_last_day, String(r.month), id, isEve, incEve);
    } else if (r.type === "hijri_monthly") {
      if (Array.isArray(r.days)) {
        for (const d of r.days) {
          if (!checkRule(i, inRange(d, 1, 30), `hijri_monthly invalid day ${JSON.stringify(d)}`)) continue;
          addToBucket(buckets.monthly_day, String(d), id, isEve, incEve);
        }
      }
      if (r.last_day === true) addToPhaseBucket(buckets.monthly_last_day, id, isEve, incEve);
    } else if (r.type === "weekday") {
      if (!Array.isArray(r.days_of_week) || r.days_of_week.length === 0) {
        if (validate) errors.push(`ID ${id} rule[${i}]: weekday requires non-empty days_of_week[]`);
        continue;
      }
      for (const dow of r.days_of_week) {
        if (!checkRule(i, inRange(dow, 0, 6), `weekday invalid day_of_week ${JSON.stringify(dow)}`)) continue;
        addToBucket(buckets.weekday, String(dow), id, isEve, incEve);
      }
    } else if (r.type === "hijri_month_weekday") {
      if (!checkRule(i, inRange(r.month, 1, 12), `hijri_month_weekday invalid month ${JSON.stringify(r.month)}`)) continue;
      if (!checkRule(i, inRange(r.day_of_week, 0, 6), `hijri_month_weekday invalid day_of_week ${JSON.stringify(r.day_of_week)}`)) continue;
      if (r.occurrence != null) {
        if (!checkRule(i, inRange(r.occurrence, 1, 5), `hijri_month_weekday invalid occurrence ${JSON.stringify(r.occurrence)}`)) continue;
        addToBucket(buckets.hijri_month_weekday_occ, `${r.month}-${r.day_of_week}-${r.occurrence}`, id, isEve, incEve);
      } else {
        addToBucket(buckets.hijri_month_weekday, `${r.month}-${r.day_of_week}`, id, isEve, incEve);
      }
    } else if (r.type === "solar_date") {
      const hasRangeFields = r.start_month !== undefined || r.start_day !== undefined || r.end_month !== undefined || r.end_day !== undefined;
      if (hasRangeFields) {
        const validRange = inRange(r.start_month, 1, 12) && inRange(r.start_day, 1, 31) && inRange(r.end_month, 1, 12) && inRange(r.end_day, 1, 31);
        if (!validRange) {
          if (validate) errors.push(`ID ${id} rule[${i}]: solar_date range requires valid integer start_month/end_month (1..12) and start_day/end_day (1..31)`);
          continue;
        }
        addToBucket(buckets.solar_range, `${r.start_month}-${r.start_day}..${r.end_month}-${r.end_day}`, id, isEve, incEve);
        continue;
      }
      if (!checkRule(i, inRange(r.month, 1, 12), `solar_date invalid month ${JSON.stringify(r.month)}`)) continue;
      if (r.day != null) {
        if (!checkRule(i, inRange(r.day, 1, 31), `solar_date invalid day ${JSON.stringify(r.day)}`)) continue;
        addToBucket(buckets.solar_date, `${r.month}-${r.day}`, id, isEve, incEve);
      } else {
        addToBucket(buckets.solar_month, String(r.month), id, isEve, incEve);
      }
    }
  }
}

export function collectBucketIds(buckets) {
  const ids = new Set();
  const visit = node => {
    if (Array.isArray(node)) {
      for (const v of node) {
        if (typeof v === "number") ids.add(v);
      }
    } else if (node && typeof node === "object") {
      for (const v of Object.values(node)) visit(v);
    }
  };
  for (const [k, v] of Object.entries(buckets || {})) {
    if (k === "version") continue;
    visit(v);
  }
  return ids;
}

// --- ES2024 JavaScript lexer & delimiter helpers ---

/**
 * Shared zero-dependency ES2024 JavaScript lexer and delimiter matcher
 * used by `.github/validators/build-min-assets.mjs` and `.github/validators/check-assets-esm.mjs`.
 */

const REGEX_PRECEDING_KEYWORDS = new Set([
  "return", "case", "throw", "delete", "void", "typeof", "in", "instanceof",
  "of", "new", "yield", "await", "else", "do"
]);

const REGEX_PRECEDING_PUNCTS = new Set([
  "(", "[", "{", ",", ";", ":", "?", "=", "=>", "!", "~", "+", "-", "*", "/",
  "%", "&", "|", "^", "<", ">", "&&", "||", "??", "==", "!=", "===", "!==",
  "<=", ">=", "+=", "-=", "*=", "/=", "%=", "&&=", "||=", "??=", "**", "**=",
  "<<", ">>", ">>>", "<<=", ">>=", ">>>=", "&=", "|=", "^=", "..."
]);

const EXPR_PRECEDING_PUNCTS = new Set([
  "(", "[", ",", "=", ":", "?", "&&", "||", "??", "+", "-", "*", "/", "%",
  "!", "~", "==", "!=", "===", "!==", "<", ">", "<=", ">=", "+=", "-=", "*=",
  "/=", "%=", "&&=", "||=", "??=", "**", "**=", "<<", ">>", ">>>", "<<=",
  ">>=", ">>>=", "&=", "|=", "^=", "..."
]);

const EXPR_PRECEDING_KEYWORDS = new Set([
  "return", "throw", "yield", "await", "typeof", "void", "delete", "in",
  "instanceof", "of", "new", "case"
]);

export const CONTROL_PAREN_KEYWORDS = new Set(["if", "while", "for", "with"]);

export function isExprPrecedingToken(tok) {
  return Boolean(
    tok && (
      tok.type === "template_head" ||
      tok.type === "template_middle" ||
      (tok.type === "punct" && EXPR_PRECEDING_PUNCTS.has(tok.value)) ||
      (tok.type === "ident" && EXPR_PRECEDING_KEYWORDS.has(tok.value))
    )
  );
}

function isIdentStart(ch) {
  if (!ch) return false;
  const c = ch.charCodeAt(0);
  return (
    (c >= 97 && c <= 122) ||
    (c >= 65 && c <= 90) ||
    c === 95 || // _
    c === 36 || // $
    c >= 128
  );
}

function isIdentPart(ch) {
  if (!ch) return false;
  const c = ch.charCodeAt(0);
  return isIdentStart(ch) || (c >= 48 && c <= 57);
}

function isDigit(ch) {
  return ch >= "0" && ch <= "9";
}

function isWs(ch) {
  return ch === " " || ch === "\t" || ch === "\f" || ch === "\v" || ch === "\u00a0" || ch === "\ufeff";
}

function canStartRegex(tokens) {
  const prev = tokens[tokens.length - 1];
  if (!prev) return true;
  if (prev.type === "template_head" || prev.type === "template_middle") return true;
  if (prev.type === "punct") {
    if (prev.value === ")") {
      // After `if (...)`, `while (...)`, `for (...)`, `with (...)`, `/` starts a regex
      return prev.closesControlParen === true;
    }
    if (prev.value === "}") {
      // After a block statement `}`, `/` starts a regex; after object literal `}`, `/` is division
      return prev.closesBlock === true;
    }
    return REGEX_PRECEDING_PUNCTS.has(prev.value);
  }
  if (prev.type === "ident") return REGEX_PRECEDING_KEYWORDS.has(prev.value);
  return false;
}

/**
 * Full ES2024 lexer preserving exact token boundaries, template literal parts,
 * regex literals vs division, newline presence (`nlBefore`), and 1-based `line` numbers.
 *
 * @param {string} src
 * @param {{ unquoteStrings?: boolean }} [options]
 */
export function tokenizeJs(src, { unquoteStrings = false } = {}) {
  const tokens = [];
  const len = src.length;
  let i = 0;
  let line = 1;
  let nlBefore = false;

  // Stack of `{ kind: 'paren', isControl } | { kind: 'brace', isBlock }`
  const delimStack = [];
  const templateBraceDepths = [];

  const scanTemplatePart = (isHead) => {
    const start = i;
    const startLine = line;
    const pushTemplateToken = (type) => {
      tokens.push({ type, value: src.slice(start, i), nlBefore: isHead ? nlBefore : false, line: startLine });
      if (isHead) nlBefore = false;
    };
    i++; // skip opening ` or closing }
    while (i < len) {
      const ch = src[i];
      if (ch === "\\") {
        if (src[i + 1] === "\n") line++;
        i += 2;
        continue;
      }
      if (ch === "`") {
        i++;
        pushTemplateToken(isHead ? "template" : "template_tail");
        return;
      }
      if (ch === "$" && src[i + 1] === "{") {
        i += 2;
        pushTemplateToken(isHead ? "template_head" : "template_middle");
        templateBraceDepths.push(0);
        return;
      }
      if (ch === "\n") line++;
      i++;
    }
    pushTemplateToken(isHead ? "template" : "template_tail");
  };

  while (i < len) {
    const ch = src[i];

    // Whitespace
    if (isWs(ch)) {
      i++;
      continue;
    }
    if (ch === "\n") {
      nlBefore = true;
      line++;
      i++;
      continue;
    }
    if (ch === "\r") {
      nlBefore = true;
      i++;
      continue;
    }

    // Single-line comment
    if (ch === "/" && src[i + 1] === "/") {
      i += 2;
      while (i < len && src[i] !== "\n" && src[i] !== "\r") i++;
      continue;
    }

    // Multi-line comment
    if (ch === "/" && src[i + 1] === "*") {
      i += 2;
      while (i < len && !(src[i] === "*" && src[i + 1] === "/")) {
        if (src[i] === "\n") {
          nlBefore = true;
          line++;
        } else if (src[i] === "\r") {
          nlBefore = true;
        }
        i++;
      }
      i += 2;
      continue;
    }

    // String literals
    if (ch === "'" || ch === '"') {
      const quote = ch;
      const start = i;
      const startLine = line;
      let val = "";
      i++;
      while (i < len && src[i] !== quote) {
        if (src[i] === "\\") {
          if (src[i + 1] === "\n") line++;
          if (unquoteStrings) val += src[i + 1] ?? "";
          i += 2;
          continue;
        }
        if (src[i] === "\n") line++;
        if (unquoteStrings) val += src[i];
        i++;
      }
      if (i < len) i++;
      tokens.push({
        type: "string",
        value: unquoteStrings ? val : src.slice(start, i),
        nlBefore,
        line: startLine
      });
      nlBefore = false;
      continue;
    }

    // Template literal start
    if (ch === "`") {
      scanTemplatePart(true);
      continue;
    }

    // Regex literal vs division
    if (ch === "/" && canStartRegex(tokens)) {
      const start = i;
      const startLine = line;
      i++;
      let inClass = false;
      while (i < len) {
        const rc = src[i];
        if (rc === "\\") {
          if (src[i + 1] === "\n") line++;
          i += 2;
          continue;
        }
        if (rc === "[") inClass = true;
        else if (rc === "]") inClass = false;
        else if (rc === "/" && !inClass) {
          i++;
          while (i < len && isIdentPart(src[i])) i++;
          break;
        } else if (rc === "\n" || rc === "\r") {
          break;
        }
        i++;
      }
      tokens.push({ type: "regex", value: src.slice(start, i), nlBefore, line: startLine });
      nlBefore = false;
      continue;
    }

    // Numbers (decimal, .5, 0x, 0b, 0o, bigint, scientific notation)
    if (isDigit(ch) || (ch === "." && isDigit(src[i + 1]))) {
      const start = i;
      const startLine = line;
      if (ch === "0" && (src[i + 1] === "x" || src[i + 1] === "X" || src[i + 1] === "b" || src[i + 1] === "B" || src[i + 1] === "o" || src[i + 1] === "O")) {
        i += 2;
        while (i < len && (isIdentPart(src[i]) || src[i] === "_")) i++;
      } else {
        while (i < len && (isDigit(src[i]) || src[i] === "_")) i++;
        if (src[i] === "." && src[i + 1] !== ".") {
          i++;
          while (i < len && (isDigit(src[i]) || src[i] === "_")) i++;
        }
        if (src[i] === "e" || src[i] === "E") {
          i++;
          if (src[i] === "+" || src[i] === "-") i++;
          while (i < len && (isDigit(src[i]) || src[i] === "_")) i++;
        }
        if (src[i] === "n") i++;
      }
      tokens.push({ type: "number", value: src.slice(start, i), nlBefore, line: startLine });
      nlBefore = false;
      continue;
    }

    // Identifiers (including private #ident)
    if (isIdentStart(ch) || (ch === "#" && isIdentStart(src[i + 1]))) {
      const start = i;
      const startLine = line;
      i++;
      while (i < len && isIdentPart(src[i])) i++;
      tokens.push({ type: "ident", value: src.slice(start, i), nlBefore, line: startLine });
      nlBefore = false;
      continue;
    }

    // Track template literal `${...}` closing brace
    if (ch === "{") {
      const prev = tokens[tokens.length - 1];
      const isBlock = !isExprPrecedingToken(prev);
      if (templateBraceDepths.length > 0) {
        templateBraceDepths[templateBraceDepths.length - 1]++;
      }
      delimStack.push({ kind: "brace", isBlock });
      tokens.push({ type: "punct", value: "{", nlBefore, line });
      nlBefore = false;
      i++;
      continue;
    }

    if (ch === "}") {
      if (templateBraceDepths.length > 0) {
        const depth = templateBraceDepths[templateBraceDepths.length - 1];
        if (depth === 0) {
          templateBraceDepths.pop();
          scanTemplatePart(false);
          continue;
        }
        templateBraceDepths[templateBraceDepths.length - 1] = depth - 1;
      }
      const top = delimStack.length > 0 && delimStack[delimStack.length - 1].kind === "brace"
        ? delimStack.pop()
        : null;
      tokens.push({
        type: "punct",
        value: "}",
        nlBefore,
        line,
        closesBlock: top ? top.isBlock : true
      });
      nlBefore = false;
      i++;
      continue;
    }

    if (ch === "(") {
      const prev = tokens[tokens.length - 1];
      const isControl = Boolean(prev && prev.type === "ident" && CONTROL_PAREN_KEYWORDS.has(prev.value));
      delimStack.push({ kind: "paren", isControl });
      tokens.push({ type: "punct", value: "(", nlBefore, line });
      nlBefore = false;
      i++;
      continue;
    }

    if (ch === ")") {
      const top = delimStack.length > 0 && delimStack[delimStack.length - 1].kind === "paren"
        ? delimStack.pop()
        : null;
      tokens.push({
        type: "punct",
        value: ")",
        nlBefore,
        line,
        closesControlParen: top ? top.isControl : false
      });
      nlBefore = false;
      i++;
      continue;
    }

    // Multi-char punctuators (4, 3, 2 chars)
    const four = src.slice(i, i + 4);
    if (four === ">>>=") {
      tokens.push({ type: "punct", value: four, nlBefore, line });
      nlBefore = false;
      i += 4;
      continue;
    }
    const three = src.slice(i, i + 3);
    if (
      three === "===" || three === "!==" || three === "..." ||
      three === "&&=" || three === "||=" || three === "??=" ||
      three === "**=" || three === "<<=" || three === ">>=" ||
      three === ">>>"
    ) {
      tokens.push({ type: "punct", value: three, nlBefore, line });
      nlBefore = false;
      i += 3;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (
      two === "?." || two === "=>" || two === "==" || two === "!=" ||
      two === "<=" || two === ">=" || two === "&&" || two === "||" ||
      two === "??" || two === "++" || two === "--" || two === "+=" ||
      two === "-=" || two === "*=" || two === "/=" || two === "%=" ||
      two === "**" || two === "<<" || two === ">>" || two === "&=" ||
      two === "|=" || two === "^="
    ) {
      // Disambiguate `?.` before digit: `x?.5:1` is ternary `?` + `.5`, NOT optional chaining!
      if (two === "?." && isDigit(src[i + 2])) {
        tokens.push({ type: "punct", value: "?", nlBefore, line });
        nlBefore = false;
        i++;
        continue;
      }
      tokens.push({ type: "punct", value: two, nlBefore, line });
      nlBefore = false;
      i += 2;
      continue;
    }

    tokens.push({ type: "punct", value: ch, nlBefore, line });
    nlBefore = false;
    i++;
  }

  return tokens;
}

export function findMatchingDelim(tokens, openIdx, openVal, closeVal) {
  let depth = 0;
  for (let i = openIdx; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === "punct") {
      if (t.value === openVal) depth++;
      else if (t.value === closeVal) {
        depth--;
        if (depth === 0) return i;
      }
    }
  }
  return -1;
}

export function skipDeclaratorInit(tokens, startIdx, endIdx = tokens.length, { stopOnInOf = false, stopOnSemi = true } = {}) {
  let j = startIdx;
  let depth = 0;
  while (j < endIdx) {
    const t = tokens[j];
    if (t.type === "punct") {
      const v = t.value;
      if (v === "(" || v === "[" || v === "{") depth++;
      else if (v === ")" || v === "]" || v === "}") {
        if (depth === 0) break;
        depth--;
      } else if (depth === 0 && (v === "," || (stopOnSemi && v === ";"))) {
        break;
      }
    } else if (stopOnInOf && depth === 0 && t.type === "ident" && (t.value === "in" || t.value === "of")) {
      break;
    }
    j++;
  }
  return j;
}

export function skipDefaultInitializer(tokens, startIdx, endIdx = tokens.length) {
  if (startIdx >= endIdx) return startIdx;
  const startTok = tokens[startIdx];
  if (!startTok || startTok.type !== "punct" || startTok.value !== "=") return startIdx;
  return skipDeclaratorInit(tokens, startIdx + 1, endIdx, { stopOnSemi: false });
}

export function isPunct(tok, value) {
  if (!tok || tok.type !== "punct") return false;
  if (value === undefined) return true;
  if (typeof value === "string") return tok.value === value;
  if (Array.isArray(value)) return value.includes(tok.value);
  return Boolean(value?.has?.(tok.value));
}

export function isSpreadPunct(tokens, idx) {
  return isPunct(tokens[idx], "...");
}

export function isNonPropertyIdent(tokens, idx, value) {
  const t = tokens[idx];
  if (!t || t.type !== "ident") return false;
  const prev = tokens[idx - 1];
  if (prev?.type === "punct" && (prev.value === "." || prev.value === "?.")) return false;
  if (value === undefined) return true;
  if (typeof value === "string") return t.value === value;
  if (Array.isArray(value)) return value.includes(t.value);
  return Boolean(value?.has?.(t.value));
}

function skipPatternNode(tokens, idx) {
  const t = tokens[idx];
  if (isPunct(t, ["{", "["])) {
    const end = findMatchingDelim(tokens, idx, t.value, t.value === "{" ? "}" : "]");
    return end !== -1 ? end + 1 : idx + 1;
  }
  return idx + 1;
}

export function parseJsBindingPattern(tokens, idx, hooks = {}) {
  const t = tokens[idx];
  if (!t) return idx;
  const {
    onBinding,
    onObjectOpen,
    onObjectKey,
    onArrayElement,
    recurseObjectValues = true,
    recurseArrayElements = true
  } = hooks;

  if (t.type === "ident") {
    onBinding?.(t.value, idx, { isShorthandDestruct: false, isRest: false });
    return idx + 1;
  }

  if (isPunct(t, "{")) {
    const close = findMatchingDelim(tokens, idx, "{", "}");
    if (close === -1) return idx + 1;
    onObjectOpen?.(idx, close);
    let j = idx + 1;
    while (j < close) {
      if (isSpreadPunct(tokens, j)) {
        j++;
        if (tokens[j]?.type === "ident") {
          onBinding?.(tokens[j].value, j, { isShorthandDestruct: false, isRest: true });
          j++;
        }
        continue;
      }
      if (isPunct(tokens[j], "[")) {
        const brClose = findMatchingDelim(tokens, j, "[", "]");
        if (brClose !== -1) {
          j = brClose + 1;
          if (isPunct(tokens[j], ":")) {
            j = recurseObjectValues ? parseJsBindingPattern(tokens, j + 1, hooks) : skipPatternNode(tokens, j + 1);
          }
        } else {
          j++;
        }
      } else if (tokens[j].type === "ident" || tokens[j].type === "string" || tokens[j].type === "number") {
        const isAliased = isPunct(tokens[j + 1], ":");
        onObjectKey?.(tokens[j], j, isAliased);
        if (isAliased) {
          j = recurseObjectValues ? parseJsBindingPattern(tokens, j + 2, hooks) : skipPatternNode(tokens, j + 2);
        } else if (tokens[j].type === "ident") {
          onBinding?.(tokens[j].value, j, { isShorthandDestruct: true, isRest: false });
          j++;
        } else {
          j++;
        }
      } else {
        j++;
        continue;
      }
      j = skipDefaultInitializer(tokens, j, close);
      if (isPunct(tokens[j], ",")) j++;
    }
    return close + 1;
  }

  if (isPunct(t, "[")) {
    const close = findMatchingDelim(tokens, idx, "[", "]");
    if (close === -1) return idx + 1;
    let elemIdx = 0;
    let j = idx + 1;
    while (j < close) {
      if (isPunct(tokens[j], ",")) {
        elemIdx++;
        j++;
        continue;
      }
      const isRest = isSpreadPunct(tokens, j);
      if (isRest) j++;
      if (tokens[j]?.type === "ident") {
        if (!isRest) onArrayElement?.(elemIdx, "ident", tokens[j], j);
        onBinding?.(tokens[j].value, j, { isShorthandDestruct: false, isRest });
        j++;
      } else if (isPunct(tokens[j], "{")) {
        const nestedClose = findMatchingDelim(tokens, j, "{", "}");
        if (!isRest) onArrayElement?.(elemIdx, "object", tokens[j], j, nestedClose);
        j = recurseArrayElements ? parseJsBindingPattern(tokens, j, hooks) : (nestedClose !== -1 ? nestedClose + 1 : j + 1);
      } else if (isPunct(tokens[j], "[")) {
        const nestedClose = findMatchingDelim(tokens, j, "[", "]");
        if (!isRest) onArrayElement?.(elemIdx, "array", tokens[j], j, nestedClose);
        j = recurseArrayElements ? parseJsBindingPattern(tokens, j, hooks) : (nestedClose !== -1 ? nestedClose + 1 : j + 1);
      } else {
        j++;
        continue;
      }
      j = skipDefaultInitializer(tokens, j, close);
    }
    return close + 1;
  }

  return idx + 1;
}

export function collectPatternBindings(tokens, idx, out) {
  const addName = typeof out === "function" ? out : name => out.add(name);
  return parseJsBindingPattern(tokens, idx, { onBinding: name => addName(name) });
}


// --- Environment & Worship state snapshotting (from mock-env.mjs) ---

function cloneSmallSnapshot(val) {
  if (val === null || typeof val !== "object") return val;
  if (Array.isArray(val)) return val.length <= 32 ? [...val] : val;
  if (Object.getPrototypeOf(val) === Object.prototype) {
    return Object.keys(val).length <= 32 ? { ...val } : val;
  }
  return val;
}

function snapshotHooks(target, spec) {
  const saved = [];
  if (!target || !spec) return saved;
  if (Array.isArray(spec)) {
    for (const key of spec) {
      saved.push([key, Object.hasOwn(target, key), target[key]]);
    }
  } else if (typeof spec === "object") {
    for (const [key, val] of Object.entries(spec)) {
      saved.push([key, Object.hasOwn(target, key), target[key]]);
      target[key] = val;
    }
  }
  return saved;
}

function restoreHooks(target, saved) {
  for (const [key, had, val] of saved) {
    if (had) target[key] = val;
    else delete target[key];
  }
}

export const BAGHDAD_COORDS = Object.freeze({ lat: 33.3152, lng: 44.3661 });
export const BAGHDAD_TZ = "Asia/Baghdad";
export const BAGHDAD_LOCATION = Object.freeze({
  lat: BAGHDAD_COORDS.lat,
  lng: BAGHDAD_COORDS.lng,
  cityAr: "بغداد",
  countryAr: "العراق",
  tz: BAGHDAD_TZ,
  source: "manual"
});

export const CITY_PRESETS = Object.freeze({
  baghdad: BAGHDAD_LOCATION,
  najaf: Object.freeze({ lat: 32.0259, lng: 44.3462, cityAr: "النجف الأشرف", countryAr: "العراق", tz: BAGHDAD_TZ, source: "manual" }),
  amara: Object.freeze({ lat: 31.8358, lng: 47.1448, cityAr: "العمارة", countryAr: "العراق", tz: BAGHDAD_TZ, source: "manual" }),
  london: Object.freeze({ lat: 51.5074, lng: -0.1278, cityAr: "لندن", countryAr: "المملكة المتحدة", tz: "Europe/London", source: "manual" }),
  losAngeles: Object.freeze({ lat: 34.0522, lng: -118.2437, cityAr: "لوس أنجلوس", countryAr: "الولايات المتحدة", tz: "America/Los_Angeles", source: "manual" }),
  reykjavik: Object.freeze({ lat: 64.1466, lng: -21.9426, cityAr: "ريكيافيك", countryAr: "آيسلندا", tz: "Atlantic/Reykjavik", source: "manual" }),
  madrid: Object.freeze({ lat: 40.4168, lng: -3.7038, cityAr: "مدريد", countryAr: "إسبانيا", tz: "Europe/Madrid", source: "manual" }),
  newYork: Object.freeze({ lat: 40.7128, lng: -74.006, cityAr: "نيويورك", countryAr: "الولايات المتحدة", tz: "America/New_York", source: "manual" })
});

export function applyCityState(cityOrCoords, cityArOrOpts, countryAr, tz, maybeOpts) {
  let coords;
  let cityAr;
  let resolvedCountryAr;
  let resolvedTz;
  let opts;
  let baseLoc = null;
  if (typeof cityArOrOpts === "string") {
    coords = cityOrCoords;
    cityAr = cityArOrOpts;
    resolvedCountryAr = countryAr;
    resolvedTz = tz;
    opts = maybeOpts || {};
  } else {
    const preset = typeof cityOrCoords === "string" ? CITY_PRESETS[cityOrCoords] : cityOrCoords;
    if (!preset) throw new Error(`Unknown city preset: ${cityOrCoords}`);
    baseLoc = preset;
    coords = { lat: preset.lat, lng: preset.lng };
    cityAr = preset.cityAr;
    resolvedCountryAr = preset.countryAr;
    resolvedTz = preset.tz ?? "";
    opts = cityArOrOpts || {};
  }
  const target = opts.stateTarget || defaultState;
  target.coords = { ...coords };
  target.location = {
    ...(baseLoc || {}),
    ...coords,
    ...(cityAr !== undefined ? { cityAr } : {}),
    ...(resolvedCountryAr !== undefined ? { countryAr: resolvedCountryAr } : {}),
    tz: resolvedTz,
    source: opts.source || baseLoc?.source || "manual",
    ...(opts.locationExtra || {})
  };
  if (opts.cityTimeZone !== undefined) target.cityTimeZone = opts.cityTimeZone;
  else if (opts.withCityTimeZone) target.cityTimeZone = resolvedTz;
  if (opts.calcSettings !== undefined) {
    target.calcSettings = opts.calcSettings === "default"
      ? { ...DEFAULT_CALC_SETTINGS, adjustments: { ...(DEFAULT_CALC_SETTINGS.adjustments || {}) } }
      : opts.calcSettings;
  }
  if (opts.firedToday !== undefined) target.firedToday = opts.firedToday;
  if (opts.clearStorage) opts.clearStorage.clear();
  if (opts.alertPrefs !== undefined) {
    target.alertPrefs = typeof opts.savePrefs === "function" ? opts.savePrefs(opts.alertPrefs) : opts.alertPrefs;
  }
  if (opts.hijriOffset !== undefined) target.hijriOffset = opts.hijriOffset;
  if (opts.showShuruq !== undefined) target.showShuruq = opts.showShuruq;
  if (opts.showAsrFadila !== undefined) target.showAsrFadila = opts.showAsrFadila;
  if (opts.showIshaOpt !== undefined) target.showIshaOpt = opts.showIshaOpt;
  if (opts.clearWorshipCache) {
    if (typeof opts.clearWorshipCache === "function") opts.clearWorshipCache();
    else defaultCoreHooks.invalidateWorshipCache?.();
  }
  return target.location;
}

export function createMockServiceWorker(options = {}) {
  const { reg, target, onPostMessage, controller, includeGetRegistration = Boolean(reg), withListeners = false } = options;
  const worker = target ?? (typeof onPostMessage === "function" ? { postMessage: onPostMessage } : { postMessage() {} });
  const sw = reg
    ? {
        controller: controller !== undefined ? controller : reg.active,
        ready: Promise.resolve(reg)
      }
    : {
        controller: controller !== undefined ? controller : worker,
        ready: Promise.resolve({ active: worker })
      };
  if (includeGetRegistration) sw.getRegistration = () => Promise.resolve(reg || { active: worker });
  return withListeners ? createMockEventTarget(sw) : sw;
}

export function withFullCatalogWorshipEnv(options = {}, fn) {
  const { full, datasets, includeDailyItems = true, ...rest } = options;
  const ds = datasets || (full ? { full } : null);
  const items = ds?.full ?? options.data;
  const dailyItems = rest.dailyItems !== undefined
    ? rest.dailyItems
    : (includeDailyItems && Array.isArray(items)
      ? items.filter(it => it.execution_window?.recurrence === "daily")
      : []);
  return withWorshipEnv(
    {
      ...(ds?.buckets !== undefined ? { hijriDayBuckets: ds.buckets } : {}),
      ...(ds?.schedule !== undefined ? { calendarSchedule: ds.schedule } : {}),
      ...rest,
      ...(items !== undefined ? { data: items } : {}),
      dailyItems
    },
    fn
  );
}

export function withWorshipEnv(options = {}, fn) {
  const {
    coords,
    location,
    cityTimeZone,
    calcSettings,
    data,
    dataById,
    dailyItems,
    hijriDayBuckets,
    calendarSchedule,
    state,
    stateOverrides,
    cleanup,
    ...rest
  } = options;

  const worshipState = {
    coords: { ...(coords || BAGHDAD_COORDS) },
    location: { ...(location || BAGHDAD_LOCATION) },
    cityTimeZone: cityTimeZone ?? BAGHDAD_TZ
  };

  if (calcSettings !== undefined) worshipState.calcSettings = calcSettings;
  if (data !== undefined) worshipState.data = data;
  if (dataById !== undefined) {
    worshipState.dataById = dataById;
  } else if (Array.isArray(data)) {
    worshipState.dataById = new Map(data.map(item => [item.id, item]));
  }
  if (dailyItems !== undefined) worshipState.dailyItems = dailyItems;
  if (hijriDayBuckets !== undefined) worshipState.hijriDayBuckets = hijriDayBuckets;
  if (calendarSchedule !== undefined) worshipState.calendarSchedule = calendarSchedule;
  if (state && typeof state === "object" && !Array.isArray(state)) Object.assign(worshipState, state);
  if (stateOverrides && typeof stateOverrides === "object") Object.assign(worshipState, stateOverrides);

  const coreHooksObj = rest.coreHooksTarget || defaultCoreHooks;
  return withMockEnv(
    {
      ...rest,
      state: worshipState,
      cleanup() {
        try {
          if (typeof cleanup === "function") cleanup();
        } finally {
          coreHooksObj.invalidateWorshipCache?.();
        }
      }
    },
    fn
  );
}

const WITH_MOCK_ENV_PRESETS = Object.freeze({
  browser: Object.freeze({
    globalKeys: Object.freeze(["window", "document", "localStorage", "navigator"])
  }),
  browserTimers: Object.freeze({
    globalKeys: Object.freeze(["window", "document", "localStorage", "navigator", "setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"])
  }),
  alerts: Object.freeze({
    globalKeys: Object.freeze(["window", "document", "localStorage", "Notification", "navigator", "setTimeout", "clearTimeout"]),
    stateKeys: Object.freeze(["alertPrefs", "firedToday", "location", "stations"]),
    clearAlertSchedule: true
  }),
  location: Object.freeze({
    stateKeys: Object.freeze(["location", "coords", "calcSettings"])
  }),
  worship: Object.freeze({
    stateKeys: Object.freeze(["hijri", "hijriOffset", "stations", "coords", "location", "calcSettings"])
  }),
  worshipHistory: Object.freeze({
    stateKeys: Object.freeze(["coords", "location", "cityTimeZone", "calcSettings", "hijriOffset", "excusedPauseActive", "worshipHistory", "hijri", "trackerSelectedDateKey"])
  }),
  tracker: Object.freeze({
    stateKeys: Object.freeze(["hijri", "hijriOffset", "stations", "coords", "location", "calcSettings", "worshipHistory", "historyRangeDays", "trackerSelectedDateKey", "renderedTabs", "dirtyTabs", "qadaLedger", "tasbih"])
  })
});

export function withMockEnv(config = {}, fn) {
  const savedGlobals = new Map();
  const presetNames = [];
  if (typeof config.preset === "string") presetNames.push(config.preset);
  if (Array.isArray(config.presets)) presetNames.push(...config.presets);
  const activePresets = presetNames.map(name => WITH_MOCK_ENV_PRESETS[name]).filter(Boolean);

  const snapshotGlobal = key => {
    if (savedGlobals.has(key)) return;
    savedGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  };

  const setGlobal = (key, value) => {
    snapshotGlobal(key);
    const origDesc = savedGlobals.get(key);
    Object.defineProperty(globalThis, key, {
      value,
      configurable: true,
      writable: true,
      enumerable: origDesc ? origDesc.enumerable : true
    });
  };

  const deleteGlobal = key => {
    snapshotGlobal(key);
    delete globalThis[key];
  };

  const storage = config.storage
    ? (typeof config.storage === "object" && typeof config.storage.getItem === "function"
      ? config.storage
      : createMockStorage(typeof config.storage === "object" ? config.storage : {}))
    : null;
  const dom = config.dom
    ? (typeof config.dom === "object" && "doc" in config.dom
      ? config.dom
      : createMockDocument(typeof config.dom === "object" ? config.dom : {}))
    : null;
  const timers = config.timers
    ? createFakeTimerScheduler(typeof config.timers === "object" ? config.timers : {})
    : null;
  const frames = config.frames
    ? createFakeFrameScheduler(typeof config.frames === "object" ? config.frames : {})
    : null;

  for (const preset of activePresets) {
    if (Array.isArray(preset.globalKeys)) {
      for (const key of preset.globalKeys) snapshotGlobal(key);
    }
  }
  if (Array.isArray(config.globalKeys)) {
    for (const key of config.globalKeys) snapshotGlobal(key);
  }
  if (config.notification) {
    snapshotGlobal("Notification");
    snapshotGlobal("window");
  }
  if (storage) setGlobal("localStorage", storage);
  if (dom) setGlobal("document", dom.doc);
  if (timers) {
    setGlobal("setTimeout", timers.setTimeout);
    setGlobal("clearTimeout", timers.clearTimeout);
    setGlobal("setInterval", timers.setInterval);
    setGlobal("clearInterval", timers.clearInterval);
  }
  if (frames) {
    setGlobal("requestAnimationFrame", frames.requestAnimationFrame);
    setGlobal("cancelAnimationFrame", frames.cancelAnimationFrame);
  }
  if (config.serviceWorker) setGlobal("navigator", { serviceWorker: config.serviceWorker });
  if (config.globals && typeof config.globals === "object") {
    for (const [key, val] of Object.entries(config.globals)) setGlobal(key, val);
  }
  const notif = config.notification
    ? installMockNotification(typeof config.notification === "object" ? config.notification : {})
    : null;

  const stateObj = config.stateTarget || defaultState;
  const savedState = new Map();
  const snapshotStateKey = key => {
    if (savedState.has(key)) return;
    savedState.set(key, cloneSmallSnapshot(stateObj[key]));
  };
  for (const preset of activePresets) {
    if (Array.isArray(preset.stateKeys)) {
      for (const key of preset.stateKeys) snapshotStateKey(key);
    }
  }
  if (Array.isArray(config.stateKeys)) {
    for (const key of config.stateKeys) snapshotStateKey(key);
  }
  if (Array.isArray(config.state)) {
    for (const key of config.state) snapshotStateKey(key);
  } else if (config.state && typeof config.state === "object") {
    for (const [key, val] of Object.entries(config.state)) {
      snapshotStateKey(key);
      stateObj[key] = val;
    }
  }

  const coreHooksObj = config.coreHooksTarget || defaultCoreHooks;
  const lazyHooksObj = config.lazyHooksTarget || defaultLazyHooks;
  const savedCoreHooks = snapshotHooks(coreHooksObj, config.coreHooks);
  const savedLazyHooks = snapshotHooks(lazyHooksObj, config.lazyHooks);
  const shouldClearAlertSchedule = config.clearAlertSchedule !== undefined
    ? Boolean(config.clearAlertSchedule)
    : activePresets.some(p => p.clearAlertSchedule);

  return runWithRestore(
    () => fn({ setGlobal, deleteGlobal, storage, dom, timers, frames, notif }),
    () => {
      try {
        if (typeof config.cleanup === "function") config.cleanup();
        if (shouldClearAlertSchedule && typeof coreHooksObj.scheduleNextStationAlert === "function") {
          try { coreHooksObj.scheduleNextStationAlert(new Date(), [], []); } catch {}
        }
      } finally {
        for (const [key, desc] of savedGlobals.entries()) {
          if (desc !== undefined) Object.defineProperty(globalThis, key, desc);
          else delete globalThis[key];
        }
        for (const [key, val] of savedState.entries()) stateObj[key] = val;
        restoreHooks(coreHooksObj, savedCoreHooks);
        restoreHooks(lazyHooksObj, savedLazyHooks);
      }
    }
  );
}

// --- Web Storage mock (from mock-storage.mjs) ---

export function createMockStorage(options = {}) {
  const map = new Map();
  const readCounts = new Map();
  const writeCounts = new Map();
  let readCount = 0;
  let writeCount = 0;
  let removeCount = 0;
  let throwOnGet = Boolean(options.throwOnGet);

  if (options.initial) {
    const entries = options.initial instanceof Map
      ? options.initial.entries()
      : Array.isArray(options.initial)
        ? options.initial
        : Object.entries(options.initial);
    for (const [k, v] of entries) map.set(String(k), String(v));
  }

  const resetCounters = () => {
    readCount = 0;
    writeCount = 0;
    removeCount = 0;
    readCounts.clear();
    writeCounts.clear();
  };

  const storage = {
    map,
    setThrowOnGet(flag) { throwOnGet = Boolean(flag); },
    resetCounters,
    resetReadCount() { readCount = 0; readCounts.clear(); },
    resetWriteCount() { writeCount = 0; writeCounts.clear(); },
    getReadCount(key) { return key !== undefined ? (readCounts.get(key) || 0) : readCount; },
    getWriteCount(key) { return key !== undefined ? (writeCounts.get(key) || 0) : writeCount; },
    getRemoveCount() { return removeCount; },
    getItem(key) {
      readCount += 1;
      readCounts.set(key, (readCounts.get(key) || 0) + 1);
      if (throwOnGet) {
        const err = new Error("SecurityError");
        err.name = "SecurityError";
        throw err;
      }
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
      writeCount += 1;
      writeCounts.set(key, (writeCounts.get(key) || 0) + 1);
      if (globalThis.localStorage === storage) invalidateStorageCacheKey(key);
    },
    removeItem(key) {
      map.delete(key);
      removeCount += 1;
      if (globalThis.localStorage === storage) invalidateStorageCacheKey(key);
    },
    clear() {
      map.clear();
      writeCounts.clear();
      if (globalThis.localStorage === storage) clearStorageCache();
    },
    get length() { return map.size; },
    key(index) { return Array.from(map.keys())[index] ?? null; }
  };
  return storage;
}

// --- Notification & Cache API mocks (from mock-notifications.mjs) ---

export function installMockNotification({
  permission = "granted",
  onConstruct = null,
  requestPermission = null,
  windowObj = null,
  href = "https://amli.local/"
} = {}) {
  const MockNotification = function MockNotification(...args) {
    this.onclose = null;
    if (typeof onConstruct === "function") onConstruct.apply(this, args);
  };
  MockNotification.permission = permission;
  if (typeof requestPermission === "function") {
    MockNotification.requestPermission = (...args) => requestPermission(MockNotification, ...args);
  }
  globalThis.Notification = MockNotification;
  if (windowObj && typeof windowObj === "object") {
    windowObj.Notification = MockNotification;
    globalThis.window = windowObj;
  } else {
    globalThis.window = { location: { href }, Notification: MockNotification };
  }
  return MockNotification;
}

export function createMockCaches(options = {}) {
  if (options && typeof options === "object" && options.stateful) {
    const { origin = null } = options;
    const store = new Map();
    const deletedKeys = [];
    const stats = { has: 0, open: 0, keys: 0, match: 0, put: 0, delete: 0 };
    const normalizeKey = reqOrUrl => {
      const raw = typeof reqOrUrl === "string" ? reqOrUrl : reqOrUrl?.url;
      return origin ? new URL(raw, `${origin}/sw.js`).href : raw;
    };
    const cacheApi = {
      async has(name) {
        stats.has += 1;
        return store.has(name);
      },
      async open(name) {
        stats.open += 1;
        if (!store.has(name)) store.set(name, new Map());
        const entries = store.get(name);
        return {
          async keys() { stats.keys += 1; return Array.from(entries.keys(), url => ({ url })); },
          async match(req, opts = {}) {
            stats.match += 1;
            const key = normalizeKey(req);
            const cloneRes = v => (typeof v?.clone === "function" ? v.clone() : v);
            if (entries.has(key)) return cloneRes(entries.get(key));
            if (origin && opts && opts.ignoreSearch) {
              const targetPath = new URL(key).pathname;
              for (const [k, v] of entries.entries()) {
                if (new URL(k).pathname === targetPath) return cloneRes(v);
              }
            }
            return undefined;
          },
          async put(req, res) {
            stats.put += 1;
            entries.set(normalizeKey(req), res);
          },
          async delete(req) {
            stats.delete += 1;
            const key = normalizeKey(req);
            deletedKeys.push(key);
            return entries.delete(key);
          }
        };
      },
      async keys() { return Array.from(store.keys()); },
      async delete(name) {
        stats.delete += 1;
        return store.delete(name);
      }
    };
    return { cacheApi, caches: cacheApi, store, buckets: store, stats, deletedKeys };
  }
  const hitUrl = typeof options === "boolean" ? options : (options.hitUrl !== false);
  const fakeCache = {
    async match() { return hitUrl ? { ok: true, status: 200 } : undefined; },
    async put() {},
    async keys() { return []; },
    async delete() { return true; }
  };
  return { async open() { return fakeCache; } };
}

// --- IndexedDB & Animation Frame mocks ---

export function createMockIndexedDB(options = {}) {
  const {
    backingStore = new Map(),
    stagedReadwrite = false,
    trackStores = false,
    autoCompleteTx = false,
    waitForReads = false
  } = options;
  const createdStores = [];
  const stateObj = {
    openMode: options.openMode || "ok",
    abortNextReadwrite: false,
    throwOnNextTransaction: false,
    openCount: 0,
    closeCount: 0,
    putCount: 0,
    deleteCount: 0,
    readwriteTxCount: 0,
    lastDb: null,
    createdStores,
    backingStore
  };

  const indexedDB = {
    open() {
      stateObj.openCount += 1;
      if (stateObj.openMode === "throw") throw new Error("sync open failure");
      const req = {};
      queueMicrotask(() => {
        if (stateObj.openMode === "error") return void req.onerror?.();
        if (stateObj.openMode === "blocked") return void req.onblocked?.();
        const storeSet = new Set(createdStores);
        const db = {
          objectStoreNames: { contains: name => (trackStores ? storeSet.has(name) : true) },
          createObjectStore(name) { storeSet.add(name); createdStores.push(name); },
          close() { stateObj.closeCount += 1; },
          onversionchange: null,
          onclose: null,
          transaction(_storeName, mode) {
            if (stateObj.throwOnNextTransaction) {
              stateObj.throwOnNextTransaction = false;
              throw new Error("InvalidStateError: database connection is closing");
            }
            if (mode === "readwrite") stateObj.readwriteTxCount += 1;
            const staged = stagedReadwrite && mode === "readwrite" ? new Map(backingStore) : null;
            const shouldAbort = mode === "readwrite" && stateObj.abortNextReadwrite;
            if (shouldAbort) stateObj.abortNextReadwrite = false;
            let pendingGets = 0;
            let completionQueued = false;
            const tx = { oncomplete: null, onerror: null, onabort: null };
            const applyWrite = (isPut, key, val) => {
              stateObj[isPut ? "putCount" : "deleteCount"] += 1;
              const target = staged || backingStore;
              if (isPut) target.set(key, val);
              else target.delete(key);
              if (!staged && !autoCompleteTx) queueMicrotask(() => tx.oncomplete?.());
            };
            const store = {
              get(key) {
                if (waitForReads) pendingGets += 1;
                const r = {};
                queueMicrotask(() => {
                  r.result = backingStore.has(key) ? backingStore.get(key) : undefined;
                  r.onsuccess?.();
                  if (waitForReads && --pendingGets === 0 && !completionQueued) {
                    completionQueued = true;
                    queueMicrotask(() => { if (pendingGets === 0) tx.oncomplete?.(); });
                  }
                });
                return r;
              },
              put(val, key) { applyWrite(true, key, val); },
              delete(key) { applyWrite(false, key); }
            };
            tx.objectStore = () => store;
            if (autoCompleteTx) {
              queueMicrotask(() => {
                if (mode === "readwrite" && shouldAbort) return void tx.onabort?.();
                if (mode === "readwrite" && staged) {
                  backingStore.clear();
                  for (const [k, v] of staged.entries()) backingStore.set(k, v);
                }
                tx.oncomplete?.();
              });
            }
            return tx;
          }
        };
        stateObj.lastDb = db;
        req.result = db;
        if (trackStores) req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    }
  };

  const closeLastDb = () => {
    stateObj.lastDb?.onclose?.();
    stateObj.lastDb = null;
  };

  return { indexedDB, state: stateObj, closeLastDb };
}

export function createFakeFrameScheduler({ maxIterations = 50 } = {}) {
  const queue = [];
  const canceledIds = [];
  let nextId = 1;
  let scheduledCount = 0;

  const requestAnimationFrame = cb => {
    const id = nextId++;
    scheduledCount += 1;
    queue.push({ id, cb });
    return id;
  };

  const cancelAnimationFrame = id => {
    canceledIds.push(id);
    const idx = queue.findIndex(item => item.id === id);
    if (idx !== -1) queue.splice(idx, 1);
  };

  const flush = () => {
    let guard = 0;
    while (queue.length > 0 && guard++ < maxIterations) {
      const batch = queue.splice(0, queue.length);
      for (const entry of batch) entry.cb();
    }
  };

  const flushNext = (ts = 16) => {
    if (queue.length === 0) return false;
    const entry = queue.shift();
    entry.cb(ts);
    return true;
  };

  return {
    queue,
    canceledIds,
    requestAnimationFrame,
    cancelAnimationFrame,
    flush,
    flushNext,
    clear: () => { queue.length = 0; },
    getScheduledCount: () => scheduledCount,
    resetScheduledCount: () => { scheduledCount = 0; },
    getPendingCount: () => queue.length
  };
}

export function createFakeTimerScheduler({ fallbackClearTimeout = null, fallbackClearInterval = null } = {}) {
  const timers = new Map();
  const canceledIds = [];
  let nextId = 1;

  const schedule = (fn, ms = 0, interval = false) => {
    const id = nextId++;
    timers.set(id, { fn, ms, delay: ms, interval });
    return id;
  };

  const cancel = (id, fallback) => {
    if (timers.delete(id)) {
      canceledIds.push(id);
    } else if (typeof fallback === "function") {
      fallback(id);
    }
  };

  const setTimeout = (fn, ms = 0) => schedule(fn, ms, false);
  const clearTimeout = id => cancel(id, fallbackClearTimeout);
  const setInterval = (fn, ms = 0) => schedule(fn, ms, true);
  const clearInterval = id => cancel(id, fallbackClearInterval);

  const flushUpTo = maxMs => {
    const due = Array.from(timers.entries()).filter(([, t]) => t.ms <= maxMs);
    for (const [id, t] of due) {
      if (!t.interval) timers.delete(id);
    }
    for (const [, t] of due) t.fn();
    return due.length;
  };

  const flushImmediate = (maxMs = 16) => flushUpTo(maxMs);

  const flushAll = () => {
    const pending = Array.from(timers.entries());
    timers.clear();
    for (const [, t] of pending) t.fn();
    return pending.length;
  };

  const reset = () => {
    timers.clear();
    canceledIds.length = 0;
  };

  return {
    timers,
    canceledIds,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    flushUpTo,
    flushImmediate,
    flushAll,
    reset,
    clear: () => timers.clear()
  };
}

export function createFakeIdleScheduler() {
  const queue = [];
  const canceled = [];
  let nextId = 1;
  const requestIdleCallback = fn => {
    const id = nextId++;
    queue.push({ id, fn });
    return id;
  };
  const cancelIdleCallback = id => { canceled.push(id); };
  const flush = (deadline = { didTimeout: false, timeRemaining: () => 50 }) => {
    let ran = 0;
    while (queue.length) {
      queue.shift().fn(deadline);
      ran++;
    }
    return ran;
  };
  const clear = () => { queue.length = 0; };
  return { queue, canceled, requestIdleCallback, cancelIdleCallback, flush, clear };
}

export function createMockResizeObserver() {
  const instances = [];
  const observed = [];
  class MockResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.observed = [];
      this.disconnected = false;
      instances.push(this);
    }
    observe(el) {
      this.observed.push(el);
      observed.push(el);
    }
    disconnect() { this.disconnected = true; }
    trigger(entries) { if (!this.disconnected && typeof this.cb === "function") this.cb(entries); }
  }
  return {
    MockResizeObserver,
    instances,
    observed,
    trigger: entries => instances[instances.length - 1]?.trigger(entries)
  };
}

// --- Shared async & Response micro-helpers ---

export function mockResponse(body, { status = 200, contentType, headers = {} } = {}) {
  const isRaw = body == null || typeof body === "string" || body instanceof ArrayBuffer || ArrayBuffer.isView(body) || (typeof Blob !== "undefined" && body instanceof Blob) || (typeof ReadableStream !== "undefined" && body instanceof ReadableStream);
  return new Response(isRaw ? body : JSON.stringify(body), {
    status,
    headers: { ...(contentType ? { "content-type": contentType } : {}), ...headers }
  });
}

export function jsonResponse(body, status = 200, headers = {}) {
  return mockResponse(body, { status, contentType: "application/json; charset=utf-8", headers });
}

export function flushMicrotasks(turns = 8) {
  let p = Promise.resolve();
  for (let i = 0; i < turns; i++) {
    p = p.then(() => {});
  }
  return p;
}

export function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

// --- Unified VM Sandbox helpers (from mock-vm.mjs + custom VM loaders) ---

const STANDARD_VM_GLOBALS = {
  URL,
  URLSearchParams,
  Response,
  Headers,
  Set,
  Map,
  Promise,
  Object,
  Array,
  Number,
  String,
  Boolean,
  Date,
  Error,
  Math,
  JSON,
  RegExp,
  encodeURIComponent,
  console,
  AbortController,
  setTimeout,
  clearTimeout
};

export function stripEsmSyntax(src) {
  return String(src || "")
    .replace(/^\s*import\s+[\s\S]*?from\s+["'][^"']+["'];?\s*$/gm, "")
    .replace(/^\s*export\s+(?:default\s+\w+|\{[\s\S]*?\});?\s*$/gm, "")
    .replace(/^export\s+/gm, "");
}

export function runInVmSandbox(code, sandbox = {}, { filename, bare = false } = {}) {
  const ctxObj = bare ? Object.assign(Object.create(null), sandbox) : sandbox;
  const ctx = vm.createContext(ctxObj);
  const result = vm.runInContext(code, ctx, filename ? { filename } : undefined);
  return { result, context: ctx, sandbox: ctxObj };
}

export function createFakeDateClass(nowOrGetter, { hasInstance = false } = {}) {
  const RealDate = globalThis.Date;
  const getNowMs = typeof nowOrGetter === "function" ? nowOrGetter : () => nowOrGetter;
  class FakeDate extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [getNowMs()]));
    }
    static now() {
      return getNowMs();
    }
  }
  if (hasInstance) {
    Object.defineProperty(FakeDate, Symbol.hasInstance, {
      value: v => v instanceof RealDate
    });
  }
  return FakeDate;
}

async function seedMockCache(cachesApi, cacheName, entries) {
  const cache = await cachesApi.open(cacheName);
  const pairs = Array.isArray(entries) ? entries : Object.entries(entries || {});
  for (const [key, res] of pairs) {
    await cache.put(key, res);
  }
  return cache;
}

export function loadSwSandbox(
  swSrc,
  {
    origin = "https://amli.mustafa-phd.workers.dev",
    fetchImpl = null,
    clients = [],
    onOpenWindow = null,
    onShowNotification = null,
    store = null,
    ResponseCtor = Response,
    evalSuffix = ""
  } = {}
) {
  const listeners = new Map();
  const shownNotifs = [];
  const cacheStore = store || createMockCaches({ stateful: true, origin });
  const selfObj = {
    location: new URL(`${origin}/sw.js`),
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    skipWaiting() { return Promise.resolve(); },
    clients: {
      claim() { return Promise.resolve(); },
      matchAll() { return Promise.resolve(clients); },
      openWindow(url) { return typeof onOpenWindow === "function" ? onOpenWindow(url) : Promise.resolve({ url }); }
    },
    caches: cacheStore.caches,
    registration: {
      showNotification(title, opts) {
        shownNotifs.push({ title, opts });
        return Promise.resolve(typeof onShowNotification === "function" ? onShowNotification(title, opts) : undefined);
      }
    }
  };

  const sandbox = {
    ...STANDARD_VM_GLOBALS,
    Response: ResponseCtor,
    self: selfObj,
    caches: cacheStore.caches,
    fetch: fetchImpl
  };
  sandbox.globalThis = sandbox;
  const code = evalSuffix ? `${swSrc}\n${evalSuffix}` : swSrc;
  const { result, context } = runInVmSandbox(code, sandbox, { filename: "sw.js" });

  const dispatchEvent = async (type, eventInit = {}) => {
    const handlers = listeners.get(type) || [];
    if (handlers.length === 0) return undefined;
    const waitPromises = [];
    const event = {
      ...eventInit,
      waitUntil(p) {
        waitPromises.push(Promise.resolve(p));
      }
    };
    handlers[0](event);
    if (waitPromises.length === 1) return await waitPromises[0];
    if (waitPromises.length > 1) return await Promise.all(waitPromises);
    return undefined;
  };

  const dispatchMessage = (data, portsOrOpts = {}) => {
    const opts = Array.isArray(portsOrOpts) ? { ports: portsOrOpts } : (portsOrOpts || {});
    const { ports = [], source } = opts;
    return dispatchEvent("message", {
      data,
      ports,
      ...(source !== undefined ? { source } : {})
    });
  };

  const dispatchPush = payload =>
    dispatchEvent("push", {
      data: {
        json: () => payload,
        text: () => (typeof payload === "string" ? payload : JSON.stringify(payload))
      }
    });

  const dispatchFetch = (
    url,
    { mode = "cors", cache = "default", method = "GET", headers, preloadResponse, wait = false, request = null } = {}
  ) => {
    const fetchListener = (listeners.get("fetch") || [])[0];
    let respondWithCalled = false;
    let waitUntilCalled = false;
    let responsePromise = null;
    const waitPromises = [];
    const req = request || { url, method, mode, cache, headers: new Headers(headers) };
    const event = {
      request: req,
      respondWith(p) {
        respondWithCalled = true;
        responsePromise = Promise.resolve(p);
      },
      waitUntil(p) {
        waitUntilCalled = true;
        waitPromises.push(Promise.resolve(p));
      }
    };
    if (preloadResponse !== undefined) event.preloadResponse = preloadResponse;
    if (typeof fetchListener === "function") fetchListener(event);
    const waitUntilPromise = Promise.all(waitPromises);
    if (wait) {
      return (async () => {
        const res = responsePromise ? await responsePromise : null;
        await waitUntilPromise;
        return res;
      })();
    }
    return { responsePromise, waitUntilPromise, respondWithCalled, waitUntilCalled };
  };

  const dispatchClick = (notifData, { action, close = () => {} } = {}) =>
    dispatchEvent("notificationclick", {
      ...(action !== undefined ? { action } : {}),
      notification: { close, data: notifData }
    });

  const seedCache = (cacheName, entries) => seedMockCache(cacheStore.caches, cacheName, entries);

  return {
    listeners,
    store: cacheStore,
    shownNotifs,
    seedCache,
    context,
    result,
    dispatchEvent,
    dispatchMessage,
    dispatchPush,
    dispatchFetch,
    dispatchClick
  };
}

export function runThemeBootSandbox({
  pathname = "/",
  search = "",
  protocol,
  storageEntries = null,
  themeMetaContent = "#F5FBF8",
  captureHeadAppends = false,
  navigator,
  fetch,
  bootSrc = null
} = {}) {
  const attrs = new Map();
  const styleProps = new Map();
  const appended = [];
  const root = {
    dataset: {},
    style: { setProperty(k, v) { styleProps.set(k, v); } },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    removeAttribute(k) { attrs.delete(k); }
  };
  const themeMeta = { content: themeMetaContent };
  const store = storageEntries instanceof Map
    ? new Map(storageEntries)
    : new Map(Object.entries(storageEntries || {}));

  const sandbox = {
    ...STANDARD_VM_GLOBALS,
    document: {
      documentElement: root,
      head: { appendChild(el) { if (captureHeadAppends) appended.push(el); } },
      getElementById(id) { return id === "themeMeta" ? themeMeta : null; },
      querySelectorAll() { return []; },
      addEventListener() {},
      createElement(tag) { return { tagName: String(tag || "").toUpperCase() }; }
    },
    localStorage: { getItem(k) { return store.has(k) ? store.get(k) : null; } },
    location: { pathname, search, ...(protocol !== undefined ? { protocol } : {}) },
    ...(navigator !== undefined ? { navigator } : {}),
    ...(fetch !== undefined ? { fetch } : {}),
    addEventListener() {},
    setTimeout: () => 0,
    clearTimeout() {}
  };
  sandbox.window = sandbox;
  const src = typeof bootSrc === "string" ? bootSrc : readText("assets/js/theme-boot.js");
  runInVmSandbox(src, sandbox, { filename: "assets/js/theme-boot.js" });

  return {
    theme: root.getAttribute("data-theme"),
    readerSurface: root.getAttribute("data-reader-surface"),
    themeMeta: themeMeta.content,
    attrs,
    styleProps,
    appended,
    window: sandbox
  };
}

// --- Composable DOM mock primitives ---

function dataAttrToCamel(attrName) {
  return attrName
    .slice(5)
    .replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
}

function hasOrMatchesAttr(el, attrName, expectedValue) {
  let actual = el.getAttribute(attrName);
  if (actual === null && attrName.startsWith("data-") && el.dataset) {
    const camel = dataAttrToCamel(attrName);
    if (el.dataset[camel] !== undefined) {
      actual = String(el.dataset[camel]);
    }
  }
  if (expectedValue === undefined) {
    return actual !== null && actual !== "";
  }
  return actual === expectedValue;
}

function defaultMatchSelector(el, selector) {
  if (!el || el.nodeType !== 1 || typeof selector !== "string") return false;
  let s = selector.trim();
  if (!s) return false;
  if (s.startsWith(":scope > ")) {
    s = s.slice(9).trim();
  }
  if (s.startsWith("#")) {
    const idPart = s.slice(1).split(/[\s[.#:]/)[0];
    return el.id === idPart;
  }

  // Parse optional tag, optional .class tokens, and optional [attr] / [attr="val"] predicates
  let rest = s;
  const tagMatch = rest.match(/^([a-zA-Z][a-zA-Z0-9-]*)/);
  if (tagMatch) {
    if (el.tagName !== tagMatch[1].toUpperCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }

  let matchedAny = Boolean(tagMatch);
  while (rest.length > 0) {
    if (rest.startsWith(".")) {
      const m = rest.match(/^\.([a-zA-Z0-9_-]+)/);
      if (!m) return false;
      if (!el.classList || !el.classList.contains(m[1])) return false;
      matchedAny = true;
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith("[")) {
      const m = rest.match(/^\[([a-zA-Z0-9_-]+)(?:=["']([^"']*)["'])?\]/);
      if (!m) return false;
      if (!hasOrMatchesAttr(el, m[1], m[2])) return false;
      matchedAny = true;
      rest = rest.slice(m[0].length);
    } else {
      return false;
    }
  }
  return matchedAny;
}

export function createMockTextNode(txt) {
  const node = {
    nodeType: 3,
    nodeValue: String(txt ?? ""),
    parentNode: null,
    get previousSibling() {
      const siblings = node.parentNode?.children;
      if (!Array.isArray(siblings)) return null;
      const idx = siblings.indexOf(node);
      return idx > 0 ? siblings[idx - 1] : null;
    },
    remove() {
      if (node.parentNode && Array.isArray(node.parentNode.children)) {
        const idx = node.parentNode.children.indexOf(node);
        if (idx !== -1) node.parentNode.children.splice(idx, 1);
      }
      node.parentNode = null;
    },
    cloneNode() {
      return createMockTextNode(node.nodeValue);
    }
  };
  return node;
}

const VOID_HTML_TAGS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);

export function parseMockHtmlFragment(html, baseOptions = {}) {
  const frag = createDocumentFragment();
  const str = String(html || "");
  if (!str) return frag;
  const stack = [frag];
  const tokenRe = /<!--[\s\S]*?-->|<\/([a-zA-Z][a-zA-Z0-9:-]*)\s*>|<([a-zA-Z][a-zA-Z0-9:-]*)((?:\s+[^>"'/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>|([^<]+)/g;
  const attrRe = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = tokenRe.exec(str)) !== null) {
    const parent = stack[stack.length - 1];
    if (m[1]) {
      const closing = m[1].toUpperCase();
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tagName === closing) {
          stack.length = i;
          break;
        }
      }
    } else if (m[2]) {
      const tag = m[2];
      const attrStr = m[3] || "";
      const selfClosing = Boolean(m[4]) || VOID_HTML_TAGS.has(tag.toLowerCase());
      const node = createMockElement(tag, "", baseOptions);
      if (attrStr) {
        attrRe.lastIndex = 0;
        let am;
        while ((am = attrRe.exec(attrStr)) !== null) {
          const attrName = am[1];
          const attrVal = am[2] ?? am[3] ?? am[4] ?? "";
          node.setAttribute(attrName, attrVal);
        }
      }
      parent.appendChild(node);
      if (!selfClosing) stack.push(node);
    } else if (m[5]) {
      if (parent.nodeType === 1) {
        parent.textContent = (parent.textContent || "") + m[5];
      } else {
        parent.appendChild(createMockTextNode(m[5]));
      }
    }
  }
  return frag;
}

function createDocumentFragment() {
  const children = [];
  const frag = {
    nodeType: 11,
    __isFragment: true,
    children,
    appendChild(child) {
      if (!child) return child;
      if (child.__isFragment || child.nodeType === 11) {
        for (const c of [...child.children]) {
          children.push(c);
          if (c && typeof c === "object") c.parentNode = frag;
        }
        child.children.length = 0;
      } else {
        if (child.parentNode && child.parentNode !== frag && typeof child.remove === "function") {
          child.remove();
        }
        children.push(child);
        if (typeof child === "object") child.parentNode = frag;
      }
      return child;
    },
    get firstElementChild() {
      return children.find(c => c && c.nodeType === 1) || null;
    },
    get lastElementChild() {
      for (let i = children.length - 1; i >= 0; i--) {
        if (children[i] && children[i].nodeType === 1) return children[i];
      }
      return null;
    },
    cloneNode(deep = false) {
      const copy = createDocumentFragment();
      if (deep) {
        for (const ch of children) {
          if (ch && typeof ch.cloneNode === "function") copy.appendChild(ch.cloneNode(true));
        }
      }
      return copy;
    }
  };
  return frag;
}

const CLONE_SCALAR_PROPS = ["type", "hidden", "disabled", "inert", "open", "checked", "tabIndex", "value", "title"];

export function createMockElement(tagName = "div", id = "", options = {}) {
  const classes = new Set(
    Array.isArray(options.classes)
      ? options.classes.filter(Boolean)
      : typeof options.classes === "string"
        ? options.classes.split(/\s+/).filter(Boolean)
        : []
  );
  const attrs = new Map();
  const styles = new Map();
  const listeners = new Map();
  const children = [];
  let _innerHTML = "";
  let _textContent = "";

  const matchNode = (node, sel) => {
    if (typeof options.matchSelector === "function") {
      const custom = options.matchSelector(node, sel);
      if (typeof custom === "boolean") return custom;
    }
    return defaultMatchSelector(node, sel);
  };

  const style = {
    setProperty(k, v) { styles.set(k, String(v)); },
    getPropertyValue(k) { return styles.get(k) || ""; },
    removeProperty(k) { styles.delete(k); }
  };

  const upperTag = String(tagName || "div").toUpperCase();
  const isTemplate = upperTag === "TEMPLATE";

  const findElementSibling = step => {
    const siblings = el.parentNode?.children;
    if (!Array.isArray(siblings)) return null;
    const idx = siblings.indexOf(el);
    if (idx === -1) return null;
    for (let i = idx + step; i >= 0 && i < siblings.length; i += step) {
      if (siblings[i]?.nodeType === 1) return siblings[i];
    }
    return null;
  };

  const el = {
    tagName: upperTag,
    nodeType: 1,
    id: String(id || ""),
    type: "",
    hidden: false,
    disabled: false,
    inert: false,
    open: false,
    checked: false,
    tabIndex: 0,
    value: "",
    title: "",
    content: isTemplate ? createDocumentFragment() : "",
    dataset: {},
    style,
    children,
    childNodes: children,
    listeners,
    parentNode: null,
    onclick: null,
    onchange: null,
    oninput: null,
    innerHTMLWrites: 0,
    focusCalls: 0,
    scrollIntoViewCalls: 0,
    classList: {
      add(...names) { for (const n of names) if (n) classes.add(n); },
      remove(...names) { for (const n of names) classes.delete(n); },
      toggle(name, force) {
        const shouldAdd = force === undefined ? !classes.has(name) : Boolean(force);
        if (shouldAdd) classes.add(name);
        else classes.delete(name);
        return shouldAdd;
      },
      contains(name) { return classes.has(name); }
    },
    setAttribute(name, val) {
      const strVal = String(val);
      attrs.set(name, strVal);
      if (name === "class") {
        classes.clear();
        strVal.split(/\s+/).filter(Boolean).forEach(c => classes.add(c));
      } else if (name === "id") {
        el.id = strVal;
      } else if (name.startsWith("data-")) {
        el.dataset[dataAttrToCamel(name)] = strVal;
      }
    },
    getAttribute(name) { return attrs.has(name) ? attrs.get(name) : null; },
    removeAttribute(name) {
      attrs.delete(name);
      if (name === "class") classes.clear();
      else if (name.startsWith("data-")) delete el.dataset[dataAttrToCamel(name)];
    },
    hasAttribute(name) { return attrs.has(name); },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      const idx = list ? list.indexOf(fn) : -1;
      if (idx !== -1) list.splice(idx, 1);
    },
    dispatchEvent(evt) {
      for (const fn of listeners.get(evt.type) || []) fn(evt);
    },
    remove() {
      const siblings = el.parentNode?.children;
      if (Array.isArray(siblings)) {
        const idx = siblings.indexOf(el);
        if (idx !== -1) siblings.splice(idx, 1);
      }
      el.parentNode = null;
    },
    appendChild(child) {
      if (!child) return child;
      const list = el.children;
      if (child.__isFragment || child.nodeType === 11) {
        for (const c of [...child.children]) {
          if (c?.parentNode && c.parentNode !== el && c.parentNode !== child) c.remove?.();
          list.push(c);
          if (c && typeof c === "object") c.parentNode = el;
        }
        child.children.length = 0;
        return child;
      }
      if (child.parentNode && child.parentNode !== el) child.remove?.();
      list.push(child);
      if (typeof child === "object") child.parentNode = el;
      return child;
    },
    replaceChildren(...nodes) {
      const list = el.children;
      for (const ch of list) if (ch && typeof ch === "object") ch.parentNode = null;
      list.length = 0;
      for (const node of nodes) {
        if (node === null || node === undefined) continue;
        el.appendChild(typeof node === "string" ? createMockTextNode(node) : node);
      }
    },
    cloneNode(deep = false) {
      const clone = createMockElement(el.tagName, el.id, options);
      for (const prop of CLONE_SCALAR_PROPS) clone[prop] = el[prop];
      for (const [k, v] of attrs.entries()) clone.setAttribute(k, v);
      for (const c of classes) clone.classList.add(c);
      for (const [k, v] of styles.entries()) clone.style.setProperty(k, v);
      Object.assign(clone.dataset, el.dataset);
      if (_textContent) clone.textContent = _textContent;
      if (deep) {
        const srcList = isTemplate && el.content ? el.content.children : el.children;
        const dst = isTemplate && el.content ? clone.content : clone;
        for (const ch of srcList) {
          if (ch && typeof ch.cloneNode === "function") dst.appendChild(ch.cloneNode(true));
          else if (!isTemplate && ch?.nodeType === 3) dst.appendChild(createMockTextNode(ch.nodeValue));
        }
      }
      return clone;
    },
    insertBefore(child, ref) {
      if (!child) return child;
      const list = el.children;
      if (child.parentNode) child.remove?.();
      const idx = ref ? list.indexOf(ref) : -1;
      if (idx === -1) list.push(child);
      else list.splice(idx, 0, child);
      if (typeof child === "object") child.parentNode = el;
      return child;
    },
    insertAdjacentElement(pos, target) {
      if (!target) return target;
      if ((pos === "afterend" || pos === "beforebegin") && Array.isArray(el.parentNode?.children)) {
        if (target.parentNode) target.remove?.();
        const idx = el.parentNode.children.indexOf(el);
        if (idx !== -1) {
          el.parentNode.children.splice(idx + (pos === "afterend" ? 1 : 0), 0, target);
          target.parentNode = el.parentNode;
        }
      } else if (pos === "afterbegin") {
        el.insertBefore(target, children[0] || null);
      } else if (pos === "beforeend") {
        el.appendChild(target);
      }
      return target;
    },
    insertAdjacentHTML() {},
    contains(node) {
      if (node === el) return true;
      return children.some(ch => ch === node || Boolean(ch?.contains?.(node)));
    },
    closest(selector) {
      if (typeof options.closest === "function") return options.closest(el, selector);
      if (matchNode(el, selector)) return el;
      return el.parentNode?.closest?.(selector) || null;
    },
    focus() {
      el.focusCalls += 1;
      if (typeof options.onFocus === "function") options.onFocus(el);
    },
    blur() {},
    select() {},
    showModal() { el.open = true; },
    close() { el.open = false; },
    showPopover() { el._popoverOpen = true; },
    hidePopover() { el._popoverOpen = false; },
    matches(sel) { return sel === ":popover-open" ? Boolean(el._popoverOpen) : matchNode(el, sel); },
    click() { if (typeof el.onclick === "function") el.onclick(); },
    scrollIntoView() { el.scrollIntoViewCalls += 1; },
    querySelector(sel) {
      if (typeof options.querySelector === "function") {
        const custom = options.querySelector(el, sel);
        if (custom !== undefined) return custom;
      }
      return el.querySelectorAll(sel)[0] || null;
    },
    querySelectorAll(sel) {
      const out = [];
      const isDirectScope = typeof sel === "string" && sel.trim().startsWith(":scope > ");
      const walk = node => {
        if (!Array.isArray(node?.children)) return;
        for (const ch of node.children) {
          if (matchNode(ch, sel)) out.push(ch);
          if (!isDirectScope) walk(ch);
        }
      };
      walk(el);
      return out;
    },
    get childElementCount() { return el.children.length; },
    get firstElementChild() { return el.children.find(c => c?.nodeType === 1) || null; },
    get lastElementChild() {
      for (let i = el.children.length - 1; i >= 0; i--) {
        if (el.children[i]?.nodeType === 1) return el.children[i];
      }
      return null;
    },
    get firstChild() { return el.children[0] || null; },
    get previousSibling() {
      const siblings = el.parentNode?.children;
      if (!Array.isArray(siblings)) return null;
      const idx = siblings.indexOf(el);
      return idx > 0 ? siblings[idx - 1] : null;
    },
    get previousElementSibling() { return findElementSibling(-1); },
    get nextElementSibling() { return findElementSibling(1); },
    get isConnected() { return Boolean(el.parentNode); },
    get innerHTML() { return _innerHTML; },
    set innerHTML(val) {
      el.innerHTMLWrites += 1;
      _innerHTML = String(val ?? "");
      children.length = 0;
      if (isTemplate && Array.isArray(el.content?.children) && typeof el.content.appendChild === "function") {
        el.content.children.length = 0;
        el.content.appendChild(parseMockHtmlFragment(_innerHTML, options));
      }
      options.onInnerHTML?.(el, _innerHTML);
    },
    get textContent() { return _textContent; },
    set textContent(val) { _textContent = String(val ?? ""); }
  };

  Object.defineProperty(el, "className", {
    get() { return Array.from(classes).join(" "); },
    set(v) {
      classes.clear();
      String(v || "").split(/\s+/).filter(Boolean).forEach(c => classes.add(c));
    }
  });

  if (options.props && typeof options.props === "object") Object.assign(el, options.props);
  return el;
}

function findInSubtree(root, id) {
  if (!root || !Array.isArray(root.children)) return null;
  for (const ch of root.children) {
    if (ch && ch.id === id) return ch;
    const found = findInSubtree(ch, id);
    if (found) return found;
  }
  return null;
}

export const SHARED_CHROME_PRESETS = Object.freeze({
  snack: Object.freeze([
    ["snack", "div", { hidden: true }],
    ["snackIcon", "svg"],
    ["snackMsg", "span"],
    ["snackActionBtn", "button", { hidden: true }],
    ["snackCloseBtn", "button", { hidden: true }],
    ["a11yStatus", "div"]
  ]),
  modal: Object.freeze([
    ["modalRoot", "dialog", { hidden: true }],
    ["modalDialog", "div"],
    ["dlgTitle", "h3"],
    ["dlgBody", "div"],
    ["dlgFoot", "div", { hidden: true }],
    ["dlgCloseBtn", "button"],
    ["dlgSourceBtn", "button", { hidden: true }],
    ["dlgSourcePopover", "div", { hidden: true }]
  ]),
  hijri: Object.freeze([
    ["hijriOffsetBtn", "button"],
    ["hijriDateLabel", "span"],
    ["hijriOffsetBadge", "span"],
    ["hijriDlgPreviewDate", "div"],
    ["hijriDlgPreviewGreg", "div"],
    ["hijriDlgPreviewBadge", "span"],
    ["hijriCustomDecBtn", "button"],
    ["hijriCustomIncBtn", "button"],
    ["hijriCustomOffsetInput", "input"],
    ["hijriDlgResetBtn", "button"],
    ["hijriDlgApplyBtn", "button"]
  ]),
  notif: Object.freeze([
    ["notifBtn", "button"],
    ["notifBtnLabel", "span"],
    ["notifBtnDot", "span"],
    ["notifIcon", "svg"],
    ["notifStateBadge", "span"],
    ["notifStatusText", "p"],
    ["notifRecoverySteps", "ol", { hidden: true }],
    ["notifDefaultLocWarn", "div", { hidden: true }],
    ["notifEnableBtn", "button", { hidden: true }],
    ["notifDisableBtn", "button"],
    ["adhanBanner", "div", { hidden: true }],
    ["adhanBannerText", "span"],
    ["adhanBannerPlayBtn", "button", { hidden: true }],
    ["adhanStopBtn", "button"],
    ["adhanBannerCloseBtn", "button"]
  ]),
  tracker: Object.freeze([
    ["trackerChecklistCard", "section"],
    ["trackerChecklistTitleText", "span"],
    ["trackerSelectedDateLabel", "span"],
    ["trackerPastDayBadge", "span", { hidden: true }],
    ["trackerPrevDayBtn", "button"],
    ["trackerNextDayBtn", "button"],
    ["trackerReturnTodayBtn", "button", { hidden: true }],
    ["trackerExcusedBanner", "div", { hidden: true }],
    ["trackerObligatoryGrid", "div"],
    ["trackerTodayObligatoryBadge", "span"],
    ["qadaLedgerCategoryList", "div"]
  ]),
  locationHub: Object.freeze([
    "locCurrentCard", "locCurrentCity", "locCurrentBadge", "locCurrentCoords",
    "locSearchInput", "locSearchClear", "locGpsBtn", "locGpsLabel", "locGpsError",
    "locIpStatus", "locOfflineNotice", "locOfflineNoticeText", "locSearchResultsSection",
    "locSearchResultsLabel", "locRemoteLoading", "locCityStatus", "locCityList", "locRemoteList",
    "locManualDetails", "locManualForm", "locLatInput", "locLngInput", "locLabelInput", "locManualError", "locManualSaveBtn"
  ])
});

export function createMockDocument(options = {}) {
  const byId = new Map();
  const bySelector = new Map();
  const dynamicEls = new Map();
  const eventTarget = createMockEventTarget();
  const baseElOpts = options.elementOptions || {};

  const make = (tagName = "div", id = "", elOpts = {}) => {
    const mergedOpts = { ...baseElOpts, ...elOpts };
    const el = createMockElement(tagName, id, mergedOpts);
    if (id) {
      byId.set(id, el);
      bySelector.set(`#${id}`, el);
    }
    return el;
  };

  const addSpecs = (specs) => {
    if (!Array.isArray(specs)) return;
    for (const spec of specs) {
      if (typeof spec === "string") {
        make("div", spec);
      } else if (Array.isArray(spec)) {
        const [id, tag = "div", props] = spec;
        make(tag, id, props ? { props } : {});
      }
    }
  };

  const presetList = typeof options.presets === "string"
    ? [options.presets]
    : (Array.isArray(options.presets) ? options.presets : []);
  for (const presetName of presetList) {
    if (SHARED_CHROME_PRESETS[presetName]) addSpecs(SHARED_CHROME_PRESETS[presetName]);
  }
  addSpecs(options.elements);

  const docEl = options.documentElement || createMockElement("html", "html", baseElOpts);
  const body = options.body || createMockElement("body", "body", baseElOpts);
  if (options.page) {
    body.dataset.page = options.page;
  }

  const dynamicIdSet = options.dynamicIds ? new Set(options.dynamicIds) : null;
  const dynamicContainers = Array.isArray(options.dynamicContainers) ? options.dynamicContainers : [];
  const treeRoots = Array.isArray(options.treeRoots) ? options.treeRoots : [];

  const lookupById = id => {
    if (byId.has(id)) return byId.get(id);
    for (const rootId of treeRoots) {
      const root = byId.get(rootId);
      const found = findInSubtree(root, id);
      if (found) return found;
    }
    if (dynamicIdSet && dynamicIdSet.has(id)) {
      const html = dynamicContainers
        .map(cid => byId.get(cid)?.innerHTML || "")
        .join("\n");
      if (html.includes(`id="${id}"`)) {
        if (!dynamicEls.has(id)) {
          dynamicEls.set(id, createMockElement("div", id, baseElOpts));
        }
        return dynamicEls.get(id);
      }
    }
    return null;
  };

  const resolveHashSelector = (sel, all) => {
    if (typeof sel !== "string" || !sel.startsWith("#")) return undefined;
    const spaceIdx = sel.indexOf(" ");
    if (spaceIdx === -1) {
      const hit = lookupById(sel.slice(1));
      return all ? (hit ? [hit] : []) : (hit || undefined);
    }
    const root = lookupById(sel.slice(1, spaceIdx));
    const subSel = sel.slice(spaceIdx + 1);
    return root ? (all ? root.querySelectorAll(subSel) : root.querySelector(subSel)) : (all ? [] : null);
  };

  const doc = {
    hidden: Boolean(options.hidden),
    visibilityState: options.visibilityState ?? (options.hidden ? "hidden" : "visible"),
    ...(options.readyState !== undefined ? { readyState: options.readyState } : {}),
    activeElement: null,
    documentElement: docEl,
    body,
    getElementById(id) { return lookupById(id); },
    querySelector(sel) {
      const hashHit = resolveHashSelector(sel, false);
      if (hashHit !== undefined) return hashHit;
      return typeof options.querySelector === "function"
        ? options.querySelector(sel, { byId, bySelector, dynamicEls, doc })
        : null;
    },
    querySelectorAll(sel) {
      const hashHit = resolveHashSelector(sel, true);
      if (hashHit !== undefined) return hashHit;
      return typeof options.querySelectorAll === "function"
        ? options.querySelectorAll(sel, { byId, bySelector, dynamicEls, doc })
        : [];
    },
    createElement(tag) { return createMockElement(tag, "", baseElOpts); },
    createTextNode(txt) { return createMockTextNode(txt); },
    createDocumentFragment() { return createDocumentFragment(); },
    addEventListener(type, fn, opts) { eventTarget.addEventListener(type, fn, opts); },
    removeEventListener(type, fn) { eventTarget.removeEventListener(type, fn); },
    dispatch(type, ev = {}) { eventTarget.dispatch(type, ev); },
    listenerCount(type) { return eventTarget.listenerCount(type); }
  };

  return { doc, byId, bySelector, docEl, body, dynamicEls, make };
}

export function createNotificationMockDocument(options = {}) {
  const {
    page = "times",
    extraElements = [],
    ...rest
  } = options;

  return createMockDocument({
    ...rest,
    page,
    presets: ["notif"],
    elements: extraElements
  });
}

export function createTasbihMockDocument(options = {}) {
  const {
    page = "times",
    modalHidden = true,
    extraElements = [],
    ...rest
  } = options;

  const baseElements = [
    ["tasbihModalRoot", "dialog", { hidden: modalHidden }],
    ["tasbihModalDialog", "div"],
    ["tasbihResetModalRoot", "dialog", { hidden: true }],
    ["tasbihResetModalDialog", "div"],
    ["tasbihResetConfirmText", "p"],
    ["tasbihResetCancelBtn", "button"],
    ["tasbihResetConfirmBtn", "button"],
    ["tasbihCustomModalRoot", "dialog", { hidden: true }],
    ["tasbihCustomModalDialog", "div"],
    ["tasbihCustomDlgTitle", "h3"],
    ["tasbihCustomSaveLabel", "span"],
    ["tasbihCustomLabelInput", "input"],
    ["tasbihCustomTargetInput", "input"],
    ["tasbihCustomTargetGroup", "div"],
    ["tasbihCustomStagesList", "div", { hidden: true }],
    ["tasbihCustomAddStageBtn", "button"],
    ["tasbihPresetSelect", "button"],
    ["tasbihPresetLabel", "span"],
    ["tasbihPresetMenu", "div", { hidden: true }],
    ["tasbihSavedList", "div", { hidden: true }],
    ["tasbihStages", "div", { hidden: true }],
    ["tasbihCompleteBanner", "div", { hidden: true }],
    ["tasbihCompleteMsg", "span"],
    ["tasbihDhikrLabel", "div"],
    ["tasbihTapBtn", "button"],
    ["tasbihCountMain", "span"],
    ["tasbihCountSub", "span"],
    ["tasbihTotalLine", "div", { hidden: true }],
    ["tasbihRingFill", "circle"],
    ["tasbihUndoBtn", "button"],
    ["tasbihResetBtn", "button"],
    ["tasbihAddCustomBtn", "button"],
    ["tasbihDailyTotal", "span"],
    ["a11yStatus", "div"]
  ];

  return createMockDocument({
    ...rest,
    page,
    elements: [...baseElements, ...extraElements]
  });
}

export function createMockEventTarget(props = {}) {
  const listeners = new Map();
  const target = {
    listeners,
    addEventListener(type, fn, opts) {
      if (!listeners.has(type)) listeners.set(type, []);
      const list = listeners.get(type);
      if (!list.some(entry => entry.fn === fn)) list.push({ fn, opts });
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (!list) return;
      const idx = list.findIndex(entry => entry.fn === fn);
      if (idx >= 0) list.splice(idx, 1);
      if (list.length === 0) listeners.delete(type);
    },
    dispatch(type, event) {
      for (const entry of [...(listeners.get(type) || [])]) {
        if (entry.opts?.once) this.removeEventListener(type, entry.fn);
        entry.fn(event);
      }
    },
    listenerCount(type) {
      if (type !== undefined) return (listeners.get(type) || []).length;
      let total = 0;
      for (const list of listeners.values()) total += list.length;
      return total;
    }
  };
  return Object.defineProperties(target, Object.getOwnPropertyDescriptors(props));
}

export function createMockMatchMedia(initialMatches = false, { withListeners = true } = {}) {
  let matches = Boolean(initialMatches);
  let calls = 0;
  let removed = false;
  let lastQuery = "";
  const target = withListeners ? createMockEventTarget() : null;
  const mql = {
    get media() { return lastQuery; },
    get matches() { return matches; },
    set matches(val) { matches = Boolean(val); }
  };
  if (target) {
    mql.addEventListener = (type, fn, opts) => target.addEventListener(type, fn, opts);
    mql.removeEventListener = (type, fn) => {
      if (type === "change" && target.listenerCount("change") > 0) removed = true;
      target.removeEventListener(type, fn);
    };
  }
  const matchMedia = query => {
    calls++;
    lastQuery = String(query ?? "");
    return mql;
  };
  return {
    matchMedia,
    mql,
    get calls() { return calls; },
    get removed() { return removed; },
    setMatches(val) { matches = Boolean(val); },
    dispatchChange(val = matches) {
      matches = Boolean(val);
      target?.dispatch("change", { matches, media: lastQuery });
    },
    listenerCount() { return target ? target.listenerCount("change") : 0; }
  };
}

export function createNullQueryDoc(props = {}) {
  return {
    querySelector: () => null,
    querySelectorAll: () => [],
    getElementById: () => null,
    ...props
  };
}
