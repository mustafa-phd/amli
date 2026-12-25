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

  for (let i = 0; i < rules.length; i++) {
    const r = rules[i];
    if (!r || typeof r !== "object") continue;
    const isEve = r.is_eve === true;
    const incEve = r.include_eve === true;

    if (r.type === "hijri_date") {
      if (validate && (!Number.isInteger(r.month) || r.month < 1 || r.month > 12)) {
        errors.push(`ID ${id} rule[${i}]: hijri_date invalid month ${JSON.stringify(r.month)}`);
        continue;
      }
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
        if (validate && (!Number.isInteger(d) || d < 1 || d > 30)) {
          errors.push(`ID ${id} rule[${i}]: hijri_date invalid day ${JSON.stringify(d)}`);
          continue;
        }
        addToBucket(buckets.hijri, `${r.month}-${d}`, id, isEve, incEve);
      }
    } else if (r.type === "hijri_month") {
      if (validate && (!Number.isInteger(r.month) || r.month < 1 || r.month > 12)) {
        errors.push(`ID ${id} rule[${i}]: hijri_month invalid month ${JSON.stringify(r.month)}`);
        continue;
      }
      addToBucket(buckets.hijri_month, String(r.month), id, isEve, incEve);
    } else if (r.type === "hijri_last_day") {
      if (validate && (!Number.isInteger(r.month) || r.month < 1 || r.month > 12)) {
        errors.push(`ID ${id} rule[${i}]: hijri_last_day invalid month ${JSON.stringify(r.month)}`);
        continue;
      }
      addToBucket(buckets.hijri_last_day, String(r.month), id, isEve, incEve);
    } else if (r.type === "hijri_monthly") {
      if (Array.isArray(r.days)) {
        for (const d of r.days) {
          if (validate && (!Number.isInteger(d) || d < 1 || d > 30)) {
            errors.push(`ID ${id} rule[${i}]: hijri_monthly invalid day ${JSON.stringify(d)}`);
            continue;
          }
          addToBucket(buckets.monthly_day, String(d), id, isEve, incEve);
        }
      }
      if (r.last_day === true) {
        addToPhaseBucket(buckets.monthly_last_day, id, isEve, incEve);
      }
    } else if (r.type === "weekday") {
      if (!Array.isArray(r.days_of_week) || r.days_of_week.length === 0) {
        if (validate) {
          errors.push(`ID ${id} rule[${i}]: weekday requires non-empty days_of_week[]`);
        }
        continue;
      }
      for (const dow of r.days_of_week) {
        if (validate && (!Number.isInteger(dow) || dow < 0 || dow > 6)) {
          errors.push(`ID ${id} rule[${i}]: weekday invalid day_of_week ${JSON.stringify(dow)}`);
          continue;
        }
        addToBucket(buckets.weekday, String(dow), id, isEve, incEve);
      }
    } else if (r.type === "hijri_month_weekday") {
      if (validate && (!Number.isInteger(r.month) || r.month < 1 || r.month > 12)) {
        errors.push(`ID ${id} rule[${i}]: hijri_month_weekday invalid month ${JSON.stringify(r.month)}`);
        continue;
      }
      if (validate && (!Number.isInteger(r.day_of_week) || r.day_of_week < 0 || r.day_of_week > 6)) {
        errors.push(`ID ${id} rule[${i}]: hijri_month_weekday invalid day_of_week ${JSON.stringify(r.day_of_week)}`);
        continue;
      }
      if (r.occurrence != null) {
        if (validate && (!Number.isInteger(r.occurrence) || r.occurrence < 1 || r.occurrence > 5)) {
          errors.push(`ID ${id} rule[${i}]: hijri_month_weekday invalid occurrence ${JSON.stringify(r.occurrence)}`);
          continue;
        }
        addToBucket(buckets.hijri_month_weekday_occ, `${r.month}-${r.day_of_week}-${r.occurrence}`, id, isEve, incEve);
      } else {
        addToBucket(buckets.hijri_month_weekday, `${r.month}-${r.day_of_week}`, id, isEve, incEve);
      }
    } else if (r.type === "solar_date") {
      const hasRangeFields =
        r.start_month !== undefined ||
        r.start_day !== undefined ||
        r.end_month !== undefined ||
        r.end_day !== undefined;
      if (hasRangeFields) {
        const validRange =
          Number.isInteger(r.start_month) && r.start_month >= 1 && r.start_month <= 12 &&
          Number.isInteger(r.start_day) && r.start_day >= 1 && r.start_day <= 31 &&
          Number.isInteger(r.end_month) && r.end_month >= 1 && r.end_month <= 12 &&
          Number.isInteger(r.end_day) && r.end_day >= 1 && r.end_day <= 31;
        if (!validRange) {
          if (validate) {
            errors.push(
              `ID ${id} rule[${i}]: solar_date range requires valid integer start_month/end_month (1..12) and start_day/end_day (1..31)`
            );
          }
          continue;
        }
        addToBucket(
          buckets.solar_range,
          `${r.start_month}-${r.start_day}..${r.end_month}-${r.end_day}`,
          id,
          isEve,
          incEve
        );
        continue;
      }
      if (validate && (!Number.isInteger(r.month) || r.month < 1 || r.month > 12)) {
        errors.push(`ID ${id} rule[${i}]: solar_date invalid month ${JSON.stringify(r.month)}`);
        continue;
      }
      if (r.day != null) {
        if (validate && (!Number.isInteger(r.day) || r.day < 1 || r.day > 31)) {
          errors.push(`ID ${id} rule[${i}]: solar_date invalid day ${JSON.stringify(r.day)}`);
          continue;
        }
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
        tokens.push({
          type: isHead ? "template" : "template_tail",
          value: src.slice(start, i),
          nlBefore: isHead ? nlBefore : false,
          line: startLine
        });
        if (isHead) nlBefore = false;
        return;
      }
      if (ch === "$" && src[i + 1] === "{") {
        i += 2;
        tokens.push({
          type: isHead ? "template_head" : "template_middle",
          value: src.slice(start, i),
          nlBefore: isHead ? nlBefore : false,
          line: startLine
        });
        if (isHead) nlBefore = false;
        templateBraceDepths.push(0);
        return;
      }
      if (ch === "\n") line++;
      i++;
    }
    tokens.push({
      type: isHead ? "template" : "template_tail",
      value: src.slice(start, i),
      nlBefore: isHead ? nlBefore : false,
      line: startLine
    });
    if (isHead) nlBefore = false;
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
