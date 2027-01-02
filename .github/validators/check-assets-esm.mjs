/**
 * Consolidated ESM Imports, Static Assets, SW Cache Safety & Performance Validator.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { execFile } from "node:child_process";
import { availableParallelism } from "node:os";
import { dirname, resolve } from "node:path";
import { promisify } from "node:util";
import { gzipSync } from "node:zlib";
import {
  INLINE_BOOT_HTML_PAGES, buildInlineBoot, buildMinAssets, extractInlineScripts
} from "./build-min-assets.mjs";
import {
  HTML_PAGES, VERSIONED_HTML_PAGES, REPO_ROOT, SHARED_CHROME_PRESETS, collectPatternBindings, createAssert, createRelativeResolver, extractRelativeStaticImports, withPatched, findMatchingDelim, isNonPropertyIdent, isPunct, isSpreadPunct, loadAssetsIgnore, mockResponse, normalizeAssetRelPath, parseJsBindingPattern, parseMockHtmlFragment, parseSwCacheInfo, parseSwManifest, readJson, readText, repoPath, runCli, runSourceChecks, skipDeclaratorInit, tokenizeJs, validatorResult, walkFiles,
  withMockEnv, loadSwSandbox, createMockCaches, createMockServiceWorker, jsonResponse, createDeferred,
  createMockElement, createMockDocument, createTasbihMockDocument, createMockStorage, createMockIndexedDB, createFakeFrameScheduler, runInVmSandbox, runThemeBootSandbox, stripEsmSyntax, createMockEventTarget, createMockMatchMedia, createNullQueryDoc, BAGHDAD_COORDS, CITY_PRESETS, applyCityState
} from "./lib/harness.mjs";
import { lookupDayBucketIds, cloneDefaultCalcSettings, CARRIED_EVENING_COMPLETION_STATION_IDS, resolveCombinedPrayerStarts, buildCivilDayScheduleContext } from "../../assets/js/tz-calc.js";
import { state, coreHooks, lazyHooks, WORSHIP_HISTORY_KEY, TASBIH_STATE_KEY, normalizeTimerFilters } from "../../assets/js/state.js";
import { NAWAFIL_ALERT_STATION_IDS, NAWAFIL_TIMED_DEED_IDS } from "../../assets/js/alert-rules.js";
import { DETAIL_CACHE_NAME, OFFLINE_CHUNK_CONCURRENCY, resetDetailCacheHandle, inspectCachedBuckets, downloadOfflineLibraryPack, clearOfflineLibraryPack, revalidateCachedDetails, readCachedDetailKeysFromIdb } from "../../assets/js/catalog-sync.js";
import { ensureCitationsLoaded } from "../../assets/js/provenance-popover.js";
import { prefersReducedMotion } from "../../assets/js/ui-helpers.js";
import { normAr, normArSearch, getCanonicalShelf, getItemTemporalLabel, getItemSearchFields, precomputeSearchFields, addHijriDays, resolveCivilHijriDate, getHijriDateKey, loadWorshipHistory, flushPendingTasbihPersistence, resetWorshipHistory, loadCatalogInBackground as coreLoadCatalogInBackground, itemDetailCache } from "../../assets/js/core-app.js";
import { isCompositeBleedMain, getSafeMainSearchText, createChunkedIdlePrecomputer, getSearchQuerySpec, matchesItemSearchQuery, titleMatchTierExpanded } from "../../assets/js/search-helpers.js";
import WorshipSchedule, { classifyWorshipItem } from "../../assets/js/worship-engine.js";
import { TASBIH_PRESET_ORDER, saveTasbihState, loadTasbihState } from "../../assets/js/tasbih-state.js";
import { renderTrackerHistory } from "../../assets/js/pages/tracker.js";
import { renderTasbihUI, tapTasbih, undoTasbih, resetTasbih, selectTasbihPreset, closeTasbihModal } from "../../assets/js/tasbih-modal.js";
import { openLocationModal, openCalcSettingsModal, ensureCitiesLoaded } from "../../assets/js/location-hub.js";
import { loadCatalogInBackground, loadCatalogIndex } from "../../assets/js/catalog-store.js";
import { scheduleCooperativeIdleTasks } from "../../assets/js/shell-dom.js";

function createRecordingInstallSandbox(swSrc, options = {}) {
  const { origin = "https://amli.mustafa-phd.workers.dev", clients = [] } = Array.isArray(options) ? { clients: options } : options;
  const fetchCalls = [];
  const sandbox = loadSwSandbox(swSrc, {
    origin,
    clients,
    fetchImpl: async (input, init = {}) => {
      const urlStr = typeof input === "string" ? input : input.url;
      fetchCalls.push({ url: urlStr, cache: init.cache || "default" });
      return new Response(`body:${urlStr}`, {
        status: 200,
        headers: { "content-type": "text/javascript; charset=utf-8" }
      });
    }
  });
  return { sandbox, fetchCalls };
}

const NOOP_IDB_DETAIL_HOOKS = Object.freeze({
  readCachedDetailKeysFromIdb: async () => [],
  deleteDetailKeysFromIdb: async () => {}
});

// --- ESM Import & Export Graph Validator ---

function extractExports(tokens) {
  const named = new Set();
  let hasDefault = false;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type !== "ident" || t.value !== "export") continue;
    const next = tokens[i + 1];
    if (!next) continue;

    if (next.type === "punct" && next.value === "{") {
      let j = i + 2;
      while (j < tokens.length && !(tokens[j].type === "punct" && tokens[j].value === "}")) {
        if (tokens[j].type === "ident") {
          const first = tokens[j].value;
          if (
            tokens[j + 1]?.type === "ident" &&
            tokens[j + 1].value === "as" &&
            tokens[j + 2]?.type === "ident"
          ) {
            const exportedName = tokens[j + 2].value;
            if (exportedName === "default") hasDefault = true;
            else named.add(exportedName);
            j += 3;
            continue;
          }
          named.add(first);
        }
        j++;
      }
      i = j;
      continue;
    }

    if (next.type === "ident") {
      if (next.value === "default") {
        hasDefault = true;
      } else if (next.value === "async" && tokens[i + 2]?.value === "function" && tokens[i + 3]?.type === "ident") {
        named.add(tokens[i + 3].value);
      } else if (
        (next.value === "function" || next.value === "class" || next.value === "const" || next.value === "let" || next.value === "var") &&
        tokens[i + 2]?.type === "ident"
      ) {
        named.add(tokens[i + 2].value);
      }
    }
  }
  return { named, hasDefault };
}

function extractImports(tokens) {
  const importedLocals = new Set();
  const namedImportsBySpec = new Map();
  const defaultImportsBySpec = new Map();
  const importedSpecs = [];
  const importedBindings = [];
  const importTokenRanges = [];

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type !== "ident" || t.value !== "import") continue;
    // Skip dynamic import(...) and import.meta
    const next = tokens[i + 1];
    if (!next || (next.type === "punct" && (next.value === "(" || next.value === "."))) continue;

    const startIdx = i;
    const named = [];
    const locals = [];
    const bindings = [];
    let defaultImport = null;
    let j = i + 1;

    // Side-effect import: import "./foo.js";
    if (tokens[j]?.type === "string") {
      importedSpecs.push({ specifier: tokens[j].value, line: tokens[j].line });
      importTokenRanges.push([startIdx, j]);
      i = j;
      continue;
    }

    // Default import: import Foo ...
    if (tokens[j]?.type === "ident") {
      defaultImport = { local: tokens[j].value, line: tokens[j].line };
      locals.push(tokens[j].value);
      bindings.push({ local: tokens[j].value, line: tokens[j].line });
      j++;
      if (tokens[j]?.type === "punct" && tokens[j].value === ",") j++;
    }

    // Namespace import: * as Foo
    if (tokens[j]?.type === "punct" && tokens[j].value === "*") {
      if (tokens[j + 1]?.value === "as" && tokens[j + 2]?.type === "ident") {
        locals.push(tokens[j + 2].value);
        bindings.push({ local: tokens[j + 2].value, line: tokens[j + 2].line });
        j += 3;
      }
    }

    // Named imports: { a, b as c }
    if (tokens[j]?.type === "punct" && tokens[j].value === "{") {
      j++;
      while (j < tokens.length && !(tokens[j].type === "punct" && tokens[j].value === "}")) {
        if (tokens[j].type === "ident") {
          const imported = tokens[j].value;
          const line = tokens[j].line;
          if (
            tokens[j + 1]?.type === "ident" &&
            tokens[j + 1].value === "as" &&
            tokens[j + 2]?.type === "ident"
          ) {
            const local = tokens[j + 2].value;
            named.push({ imported, local, line });
            locals.push(local);
            bindings.push({ local, line });
            j += 3;
            continue;
          }
          named.push({ imported, local: imported, line });
          locals.push(imported);
          bindings.push({ local: imported, line });
        }
        j++;
      }
      if (tokens[j]?.value === "}") j++;
    }

    // Expect: from "<specifier>"
    if (tokens[j]?.type === "ident" && tokens[j].value === "from" && tokens[j + 1]?.type === "string") {
      const specifier = tokens[j + 1].value;
      importedSpecs.push({ specifier, line: tokens[j + 1].line });
      for (const local of locals) importedLocals.add(local);
      for (const b of bindings) importedBindings.push({ ...b, specifier });
      if (defaultImport) {
        if (!defaultImportsBySpec.has(specifier)) defaultImportsBySpec.set(specifier, []);
        defaultImportsBySpec.get(specifier).push(defaultImport);
      }
      if (named.length > 0) {
        if (!namedImportsBySpec.has(specifier)) namedImportsBySpec.set(specifier, []);
        namedImportsBySpec.get(specifier).push(...named);
      }
      importTokenRanges.push([startIdx, j + 1]);
      i = j + 1;
    }
  }

  return { importedLocals, namedImportsBySpec, defaultImportsBySpec, importedSpecs, importedBindings, importTokenRanges };
}

function extractLocalDeclarations(tokens) {
  const decls = new Set();

  for (let i = 0; i < tokens.length; i++) {
    if (!isNonPropertyIdent(tokens, i)) continue;
    const t = tokens[i];

    if (t.value === "function" || t.value === "class") {
      let j = i + 1;
      if (isPunct(tokens[j], "*")) j++;
      if (tokens[j]?.type === "ident") {
        decls.add(tokens[j].value);
        j++;
      }
      if (t.value === "function" && isPunct(tokens[j], "(")) {
        const closeP = findMatchingDelim(tokens, j, "(", ")");
        if (closeP !== -1) {
          let p = j + 1;
          while (p < closeP) {
            if (isSpreadPunct(tokens, p)) p++;
            p = collectPatternBindings(tokens, p, decls);
            p = skipDeclaratorInit(tokens, p, closeP, { stopOnSemi: false });
            if (p < closeP && isPunct(tokens[p], ",")) p++;
          }
        }
      }
      continue;
    }

    if (isPunct(tokens[i + 1], "=>")) {
      decls.add(t.value);
      continue;
    }

    if (t.value === "const" || t.value === "let" || t.value === "var") {
      let j = i + 1;
      while (j < tokens.length) {
        j = collectPatternBindings(tokens, j, decls);
        // Skip initializer up to `,` or `;` at depth 0
        j = skipDeclaratorInit(tokens, j, tokens.length, { stopOnInOf: true });
        if (isPunct(tokens[j], ",")) {
          j++;
          continue;
        }
        break;
      }
      continue;
    }

    if (t.value === "catch" && isPunct(tokens[i + 1], "(")) {
      collectPatternBindings(tokens, i + 2, decls);
    }
  }

  return decls;
}

function isInRanges(idx, ranges) {
  for (let i = 0; i < ranges.length; i++) {
    if (idx >= ranges[i][0] && idx <= ranges[i][1]) return true;
  }
  return false;
}

function extractTopLevelObjectKeys(tokens, openBraceIdx) {
  const keys = [];
  const closeIdx = findMatchingDelim(tokens, openBraceIdx, "{", "}");
  if (closeIdx === -1) return { keys, closeIdx: openBraceIdx };
  let depth = 0;
  let expectingKey = true;
  for (let i = openBraceIdx + 1; i < closeIdx; i++) {
    const t = tokens[i];
    if (t.type === "punct") {
      if (t.value === "{" || t.value === "[" || t.value === "(") {
        depth++;
        expectingKey = false;
        continue;
      }
      if (t.value === "}" || t.value === "]" || t.value === ")") {
        depth--;
        continue;
      }
      if (depth === 0 && t.value === ",") {
        expectingKey = true;
        continue;
      }
      if (depth === 0 && t.value === ":") {
        expectingKey = false;
        continue;
      }
    }
    if (depth === 0 && expectingKey) {
      if (t.type === "ident" || t.type === "string") {
        const next = tokens[i + 1];
        if (
          next?.type === "punct" &&
          (next.value === ":" || next.value === "," || next.value === "}" || next.value === "(")
        ) {
          keys.push({ name: t.value, line: t.line });
          expectingKey = false;
        }
      }
    }
  }
  return { keys, closeIdx };
}

function parseObjectDestructureKeys(tokens, openBraceIdx) {
  const keys = [];
  const closeIdx = findMatchingDelim(tokens, openBraceIdx, "{", "}");
  if (closeIdx === -1) return { keys, closeIdx: openBraceIdx };
  parseJsBindingPattern(tokens, openBraceIdx, {
    recurseObjectValues: false,
    onObjectKey: tok => { if (tok.type === "ident") keys.push({ name: tok.value, line: tok.line }); }
  });
  return { keys, closeIdx };
}

function parseArrayDestructureBindings(tokens, openBracketIdx) {
  const bindings = new Map();
  const closeIdx = findMatchingDelim(tokens, openBracketIdx, "[", "]");
  if (closeIdx === -1) return { bindings, closeIdx: openBracketIdx };
  parseJsBindingPattern(tokens, openBracketIdx, {
    recurseArrayElements: false,
    onArrayElement: (elemIdx, kind, tok, tokIdx) => {
      if (kind === "ident") bindings.set(elemIdx, { kind: "ident", name: tok.value, line: tok.line });
      else if (kind === "object") bindings.set(elemIdx, { kind: "object", keys: parseObjectDestructureKeys(tokens, tokIdx).keys, line: tok.line });
    }
  });
  return { bindings, closeIdx };
}

function extractDynamicLoaders(tokens, resolveRelativeTarget) {
  const loaders = new Map();
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].type !== "ident" || tokens[i].value !== "function") continue;
    const nameTok = tokens[i + 1];
    if (!nameTok || nameTok.type !== "ident") continue;
    const parenIdx = i + 2;
    if (tokens[parenIdx]?.type !== "punct" || tokens[parenIdx].value !== "(") continue;
    const parenClose = findMatchingDelim(tokens, parenIdx, "(", ")");
    if (parenClose === -1) continue;
    const braceOpen = parenClose + 1;
    if (tokens[braceOpen]?.type !== "punct" || tokens[braceOpen].value !== "{") continue;
    const braceClose = findMatchingDelim(tokens, braceOpen, "{", "}");
    if (braceClose === -1) continue;

    for (let j = braceOpen + 1; j < braceClose; j++) {
      if (
        tokens[j].type === "ident" &&
        tokens[j].value === "import" &&
        tokens[j + 1]?.type === "punct" &&
        tokens[j + 1].value === "(" &&
        tokens[j + 2]?.type === "string"
      ) {
        const target = resolveRelativeTarget(tokens[j + 2].value);
        if (target) {
          loaders.set(nameTok.value, target);
          break;
        }
      }
    }
  }
  return loaders;
}

function extractAssignedCoreHookKeys(tokens) {
  const assigned = new Set();

  // Map top-level const object literals for Object.entries(obj) loop detection
  const objectLiteralKeys = new Map();
  for (let i = 0; i < tokens.length; i++) {
    if (
      tokens[i].type === "ident" &&
      (tokens[i].value === "const" || tokens[i].value === "let" || tokens[i].value === "var") &&
      tokens[i + 1]?.type === "ident" &&
      tokens[i + 2]?.type === "punct" &&
      tokens[i + 2].value === "=" &&
      tokens[i + 3]?.type === "punct" &&
      tokens[i + 3].value === "{"
    ) {
      const { keys } = extractTopLevelObjectKeys(tokens, i + 3);
      objectLiteralKeys.set(tokens[i + 1].value, keys.map(k => k.name));
    }
  }

  for (let i = 0; i < tokens.length; i++) {
    // 1. Object.assign(coreHooks, { ... })
    if (
      tokens[i].type === "ident" &&
      tokens[i].value === "Object" &&
      tokens[i + 1]?.type === "punct" &&
      tokens[i + 1].value === "." &&
      tokens[i + 2]?.type === "ident" &&
      tokens[i + 2].value === "assign" &&
      tokens[i + 3]?.type === "punct" &&
      tokens[i + 3].value === "(" &&
      tokens[i + 4]?.type === "ident" &&
      tokens[i + 4].value === "coreHooks" &&
      tokens[i + 5]?.type === "punct" &&
      tokens[i + 5].value === "," &&
      tokens[i + 6]?.type === "punct" &&
      tokens[i + 6].value === "{"
    ) {
      const { keys } = extractTopLevelObjectKeys(tokens, i + 6);
      for (const k of keys) assigned.add(k.name);
      continue;
    }

    // 2. Direct assignment: coreHooks.foo = ...
    if (
      tokens[i].type === "ident" &&
      tokens[i].value === "coreHooks" &&
      !(tokens[i - 1]?.type === "punct" && (tokens[i - 1].value === "." || tokens[i - 1].value === "?.")) &&
      tokens[i + 1]?.type === "punct" &&
      tokens[i + 1].value === "." &&
      tokens[i + 2]?.type === "ident" &&
      tokens[i + 3]?.type === "punct" &&
      tokens[i + 3].value === "="
    ) {
      assigned.add(tokens[i + 2].value);
      continue;
    }

    // 3. Loop assignment: for (const [k, ...] of Object.entries(obj)) { ... coreHooks[k] = ... }
    //    or for (const k of ["a", "b"]) { ... coreHooks[k] = ... }
    if (
      tokens[i].type === "ident" &&
      tokens[i].value === "for" &&
      tokens[i + 1]?.type === "punct" &&
      tokens[i + 1].value === "("
    ) {
      const parenClose = findMatchingDelim(tokens, i + 1, "(", ")");
      if (parenClose === -1) continue;
      const bodyOpen = parenClose + 1;
      if (tokens[bodyOpen]?.type !== "punct" || tokens[bodyOpen].value !== "{") continue;
      const bodyClose = findMatchingDelim(tokens, bodyOpen, "{", "}");
      if (bodyClose === -1) continue;

      // Verify body assigns coreHooks[...] = ...
      let assignsCoreHooks = false;
      for (let b = bodyOpen + 1; b < bodyClose; b++) {
        if (
          tokens[b].type === "ident" &&
          tokens[b].value === "coreHooks" &&
          tokens[b + 1]?.type === "punct" &&
          tokens[b + 1].value === "["
        ) {
          const brClose = findMatchingDelim(tokens, b + 1, "[", "]");
          if (brClose !== -1 && tokens[brClose + 1]?.type === "punct" && tokens[brClose + 1].value === "=") {
            assignsCoreHooks = true;
            break;
          }
        }
      }
      if (!assignsCoreHooks) continue;

      // Find `of` inside for(...)
      for (let h = i + 2; h < parenClose; h++) {
        if (tokens[h].type === "ident" && tokens[h].value === "of") {
          // Case 3a: of ["a", "b", ...]
          if (tokens[h + 1]?.type === "punct" && tokens[h + 1].value === "[") {
            const arrClose = findMatchingDelim(tokens, h + 1, "[", "]");
            for (let a = h + 2; a < arrClose; a++) {
              if (tokens[a].type === "string") assigned.add(tokens[a].value);
            }
          }
          // Case 3b: of Object.entries(objName)
          if (
            tokens[h + 1]?.type === "ident" &&
            tokens[h + 1].value === "Object" &&
            tokens[h + 2]?.value === "." &&
            tokens[h + 3]?.value === "entries" &&
            tokens[h + 4]?.value === "(" &&
            tokens[h + 5]?.type === "ident"
          ) {
            const objKeys = objectLiteralKeys.get(tokens[h + 5].value);
            if (objKeys) {
              for (const k of objKeys) assigned.add(k);
            }
          }
          break;
        }
      }
    }
  }

  return assigned;
}

function findEnclosingBlockEnd(tokens, startIdx) {
  let depth = 0;
  for (let i = startIdx; i < tokens.length; i++) {
    if (tokens[i].type === "punct") {
      if (tokens[i].value === "{") depth++;
      else if (tokens[i].value === "}") {
        if (depth === 0) return i;
        depth--;
      }
    }
  }
  return tokens.length - 1;
}

function findCallbackBodyRange(tokens, arrowIdx) {
  const next = tokens[arrowIdx + 1];
  if (!next) return null;
  if (next.type === "punct" && next.value === "{") {
    const closeIdx = findMatchingDelim(tokens, arrowIdx + 1, "{", "}");
    return closeIdx !== -1 ? [arrowIdx + 2, closeIdx - 1] : null;
  }
  let depth = 0;
  for (let i = arrowIdx + 1; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === "punct") {
      if (t.value === "(" || t.value === "[" || t.value === "{") depth++;
      else if (t.value === ")" || t.value === "]" || t.value === "}") {
        if (depth === 0) return [arrowIdx + 1, i - 1];
        depth--;
      } else if ((t.value === "," || t.value === ";") && depth === 0) {
        return [arrowIdx + 1, i - 1];
      }
    }
  }
  return [arrowIdx + 1, tokens.length - 1];
}

function resolveDynamicLoaderCall(tokens, idx, resolveRelativeTarget, dynamicLoaders) {
  // import("./spec.js")
  if (
    tokens[idx]?.type === "ident" &&
    tokens[idx].value === "import" &&
    tokens[idx + 1]?.type === "punct" &&
    tokens[idx + 1].value === "(" &&
    tokens[idx + 2]?.type === "string"
  ) {
    const closeParen = findMatchingDelim(tokens, idx + 1, "(", ")");
    const target = resolveRelativeTarget(tokens[idx + 2].value);
    if (target && closeParen !== -1) {
      return { target, endIdx: closeParen };
    }
  }

  // loaderName(...)
  if (
    tokens[idx]?.type === "ident" &&
    !(tokens[idx - 1]?.type === "punct" && (tokens[idx - 1].value === "." || tokens[idx - 1].value === "?.")) &&
    dynamicLoaders.has(tokens[idx].value) &&
    tokens[idx + 1]?.type === "punct" &&
    tokens[idx + 1].value === "("
  ) {
    const closeParen = findMatchingDelim(tokens, idx + 1, "(", ")");
    if (closeParen !== -1) {
      return { target: dynamicLoaders.get(tokens[idx].value), endIdx: closeParen };
    }
  }

  // coreHooks.loaderName(...)
  if (
    tokens[idx]?.type === "ident" &&
    tokens[idx].value === "coreHooks" &&
    tokens[idx + 1]?.type === "punct" &&
    tokens[idx + 1].value === "." &&
    tokens[idx + 2]?.type === "ident" &&
    dynamicLoaders.has(tokens[idx + 2].value) &&
    tokens[idx + 3]?.type === "punct" &&
    tokens[idx + 3].value === "("
  ) {
    const closeParen = findMatchingDelim(tokens, idx + 3, "(", ")");
    if (closeParen !== -1) {
      return { target: dynamicLoaders.get(tokens[idx + 2].value), endIdx: closeParen };
    }
  }

  return null;
}

function parsePromiseAllLoaderTargets(tokens, idx, resolveRelativeTarget, dynamicLoaders) {
  // Promise.all([ ... ])
  if (
    tokens[idx]?.type === "ident" &&
    tokens[idx].value === "Promise" &&
    tokens[idx + 1]?.type === "punct" &&
    tokens[idx + 1].value === "." &&
    tokens[idx + 2]?.type === "ident" &&
    tokens[idx + 2].value === "all" &&
    tokens[idx + 3]?.type === "punct" &&
    tokens[idx + 3].value === "(" &&
    tokens[idx + 4]?.type === "punct" &&
    tokens[idx + 4].value === "["
  ) {
    const arrClose = findMatchingDelim(tokens, idx + 4, "[", "]");
    const callClose = findMatchingDelim(tokens, idx + 3, "(", ")");
    if (arrClose === -1 || callClose === -1) return null;

    const targetsByIndex = new Map();
    let elemIdx = 0;
    let depth = 0;
    let atElemStart = true;
    for (let i = idx + 5; i < arrClose; i++) {
      const t = tokens[i];
      if (atElemStart && depth === 0) {
        const resolved = resolveDynamicLoaderCall(tokens, i, resolveRelativeTarget, dynamicLoaders);
        if (resolved) {
          targetsByIndex.set(elemIdx, resolved.target);
          i = resolved.endIdx;
          atElemStart = false;
          continue;
        }
        atElemStart = false;
      }
      if (t.type === "punct") {
        if (t.value === "(" || t.value === "[" || t.value === "{") depth++;
        else if (t.value === ")" || t.value === "]" || t.value === "}") depth--;
        else if (t.value === "," && depth === 0) {
          elemIdx++;
          atElemStart = true;
        }
      }
    }
    return { targetsByIndex, endIdx: callClose };
  }
  return null;
}

function validateEsmGraph(jsFiles, { isMinified }) {
  const { errors, assert, check } = createAssert();
  const tokensByFile = new Map();
  const exportsByFile = new Map();
  const allExportedSymbols = new Map(); // symbol -> Set<relPath>
  const dynamicLoaders = new Map(); // loaderFnName -> targetRelPath
  const assignedCoreHooks = new Set();

  for (const relPath of jsFiles) {
    const tokens = tokenizeJs(readText(relPath), { unquoteStrings: true });
    tokensByFile.set(relPath, tokens);
    const exp = extractExports(tokens);
    exportsByFile.set(relPath, exp);
    for (const name of exp.named) {
      if (!allExportedSymbols.has(name)) allExportedSymbols.set(name, new Set());
      allExportedSymbols.get(name).add(relPath);
    }

    const resolveRelativeTarget = createRelativeResolver(relPath);
    for (const [loaderName, target] of extractDynamicLoaders(tokens, resolveRelativeTarget).entries()) {
      dynamicLoaders.set(loaderName, target);
    }
    for (const key of extractAssignedCoreHookKeys(tokens)) {
      assignedCoreHooks.add(key);
    }
  }

  const corePath = isMinified ? "assets/js/core-app.min.js" : "assets/js/core-app.js";
  const coreExports = exportsByFile.get(corePath);
  assert(!(!coreExports || coreExports.named.size === 0), `${corePath} has 0 parsed exports`);

  let totalCheckedImports = 0;
  let totalCheckedDynamicAccesses = 0;
  let totalCheckedCoreHookReads = 0;

  for (const relPath of jsFiles) {
    const tokens = tokensByFile.get(relPath);
    const {
      importedLocals,
      namedImportsBySpec,
      defaultImportsBySpec,
      importedSpecs,
      importedBindings,
      importTokenRanges
    } = extractImports(tokens);
    const localDecls = extractLocalDeclarations(tokens);

    const resolveRelativeTarget = createRelativeResolver(relPath);

    // 1. Verify every relative static import resolves to an existing module in the same graph
    const missingSpecReported = new Set();
    for (const { specifier, line } of importedSpecs) {
      const target = resolveRelativeTarget(specifier);
      if (!target) continue;
      if (!check(!(isMinified && target.endsWith(".js") && !target.endsWith(".min.js")), `${relPath}:${line} imports unminified module "${specifier}" inside minified graph`)) continue;
      if (!check(!(!isMinified && target.endsWith(".min.js")), `${relPath}:${line} imports minified module "${specifier}" inside readable source graph`)) continue;
      if (!exportsByFile.has(target) && !missingSpecReported.has(specifier)) {
        missingSpecReported.add(specifier);
        errors.push(`${relPath}:${line} imports "${specifier}", which does not resolve to a module under assets/js/`);
      }
    }

    const forEachRelativeImport = (importsBySpec, onItem) => {
      for (const [spec, list] of importsBySpec.entries()) {
        const target = resolveRelativeTarget(spec);
        if (!target) continue;
        const targetExports = exportsByFile.get(target);
        if (!targetExports) continue;
        for (const item of list) {
          totalCheckedImports++;
          onItem(item, spec, target, targetExports);
        }
      }
    };

    const isPropertyOrObjectKeyToken = (idx) => {
      const prev = tokens[idx - 1];
      const next = tokens[idx + 1];
      if (prev?.type === "punct" && (prev.value === "." || prev.value === "?.")) return true;
      return next?.type === "punct" && next.value === ":" && prev?.type === "punct" && (prev.value === "{" || prev.value === ",");
    };

    // 2. Verify every named import resolves to an export of the target module
    forEachRelativeImport(namedImportsBySpec, (item, spec, target, targetExports) => {
      assert(targetExports.named.has(item.imported), `${relPath}:${item.line} imports "${item.imported}" from ${spec} (${target}), which is not exported`);
    });

    // 3. Verify every default import targets a module with a default export
    forEachRelativeImport(defaultImportsBySpec, (item, spec, target, targetExports) => {
      assert(targetExports.hasDefault, `${relPath}:${item.line} default-imports "${item.local}" from ${spec} (${target}), which has no default export`);
    });

    // 4. Verify every referenced exported symbol from another module and *Mod namespace alias is imported or locally declared (source graph)
    if (!isMinified) {
    const reported = new Set();
    const modIdentRe = /^[A-Z][A-Za-z0-9]*Mod$/;
    for (let i = 0; i < tokens.length; i++) {
      if (isInRanges(i, importTokenRanges)) continue;
      const tok = tokens[i];
      if (tok.type !== "ident") continue;
      const name = tok.value;
      const isModRef = modIdentRe.test(name);
      const exporters = allExportedSymbols.get(name);
      if (!exporters && !isModRef) continue;
      if (exporters?.has(relPath)) continue;
      if (importedLocals.has(name) || localDecls.has(name)) continue;
      if (isPropertyOrObjectKeyToken(i)) continue;

      if (!reported.has(name)) {
        reported.add(name);
        if (exporters) {
          errors.push(
            `${relPath}:${tok.line} references "${name}" (exported by ${Array.from(exporters).join(", ")}) without importing or declaring it`
          );
        } else {
          errors.push(
            `${relPath}:${tok.line} references unbound namespace "${name}" without importing or declaring it`
          );
        }
      }
    }
    }

    // 5. Verify every static imported binding is referenced outside import declarations
    if (importedBindings.length > 0) {
      const referencedIdents = new Set();
      for (let i = 0; i < tokens.length; i++) {
        if (isInRanges(i, importTokenRanges)) continue;
        const tok = tokens[i];
        if (tok.type !== "ident" || isPropertyOrObjectKeyToken(i)) continue;
        referencedIdents.add(tok.value);
      }
      for (const binding of importedBindings) {
        assert(referencedIdents.has(binding.local),  `${relPath}:${binding.line} has unused static import "${binding.local}" from "${binding.specifier}"` );
      }
    }

    // 6 & 7. Dynamic namespace accesses and coreHooks checks depend on unmangled identifiers (verified on source graph)
    if (isMinified) continue;

    // 6. Verify dynamic module namespace property accesses against target module exports
    const verifyDynamicProp = (target, propName, line, contextDesc) => {
      const targetExports = exportsByFile.get(target);
      if (!targetExports) return;
      if (propName === "then" || propName === "catch" || propName === "finally" || propName === "__esModule") return;
      totalCheckedDynamicAccesses++;
      const ok = propName === "default" ? targetExports.hasDefault : targetExports.named.has(propName);
      assert(ok,  `${relPath}:${line} accesses "${propName}" on dynamic module ${target} (${contextDesc}), which is not exported` );
    };

    const checkNamespaceVarInRange = (varName, target, startIdx, endIdx, contextDesc) => {
      for (let k = startIdx; k <= endIdx && k < tokens.length; k++) {
        const tk = tokens[k];
        if (tk.type !== "ident" || tk.value !== varName) continue;
        const prev = tokens[k - 1];
        if (prev?.type === "punct" && (prev.value === "." || prev.value === "?.")) continue;
        if (
          tokens[k + 1]?.type === "punct" &&
          tokens[k + 1].value === ":" &&
          prev?.type === "punct" &&
          (prev.value === "{" || prev.value === ",")
        ) {
          continue;
        }
        if (
          tokens[k + 1]?.type === "punct" &&
          (tokens[k + 1].value === "." || tokens[k + 1].value === "?.") &&
          tokens[k + 2]?.type === "ident"
        ) {
          verifyDynamicProp(target, tokens[k + 2].value, tokens[k + 2].line, contextDesc);
        }
      }
    };

    const checkThenCallback = (thenCallOpenIdx, targetOrIndexMap, contextDesc) => {
      const thenClose = findMatchingDelim(tokens, thenCallOpenIdx, "(", ")");
      if (thenClose === -1) return;
      const firstArgIdx = thenCallOpenIdx + 1;
      const firstArg = tokens[firstArgIdx];
      if (!firstArg) return;

      // Single identifier arrow: .then(m => ...)
      if (
        firstArg.type === "ident" &&
        tokens[firstArgIdx + 1]?.type === "punct" &&
        tokens[firstArgIdx + 1].value === "=>"
      ) {
        const range = findCallbackBodyRange(tokens, firstArgIdx + 1);
        if (range && typeof targetOrIndexMap === "string") {
          checkNamespaceVarInRange(firstArg.value, targetOrIndexMap, range[0], range[1], contextDesc);
        }
        return;
      }

      // Parenthesized arrow: .then((m) => ...) or .then(([m, ...]) => ...) or .then(({ a, b }) => ...)
      if (firstArg.type === "punct" && firstArg.value === "(") {
        const paramClose = findMatchingDelim(tokens, firstArgIdx, "(", ")");
        if (paramClose === -1 || tokens[paramClose + 1]?.value !== "=>") return;
        const range = findCallbackBodyRange(tokens, paramClose + 1);
        if (!range) return;
        const inner = tokens[firstArgIdx + 1];
        if (!inner) return;
        if (inner.type === "ident" && typeof targetOrIndexMap === "string") {
          checkNamespaceVarInRange(inner.value, targetOrIndexMap, range[0], range[1], contextDesc);
        } else if (inner.type === "punct" && inner.value === "{" && typeof targetOrIndexMap === "string") {
          const { keys } = parseObjectDestructureKeys(tokens, firstArgIdx + 1);
          for (const k of keys) verifyDynamicProp(targetOrIndexMap, k.name, k.line, contextDesc);
        } else if (inner.type === "punct" && inner.value === "[" && targetOrIndexMap instanceof Map) {
          const { bindings } = parseArrayDestructureBindings(tokens, firstArgIdx + 1);
          for (const [elemIdx, target] of targetOrIndexMap.entries()) {
            const b = bindings.get(elemIdx);
            if (!b) continue;
            if (b.kind === "ident") {
              checkNamespaceVarInRange(b.name, target, range[0], range[1], contextDesc);
            } else if (b.kind === "object") {
              for (const k of b.keys) verifyDynamicProp(target, k.name, k.line, contextDesc);
            }
          }
        }
      }
    };

    for (let i = 0; i < tokens.length; i++) {
      if (isInRanges(i, importTokenRanges)) continue;

      // 6a. _lazyCall(loaderName, "exportName")
      if (
        tokens[i].type === "ident" &&
        tokens[i].value === "_lazyCall" &&
        tokens[i + 1]?.type === "punct" &&
        tokens[i + 1].value === "(" &&
        tokens[i + 2]?.type === "ident" &&
        dynamicLoaders.has(tokens[i + 2].value) &&
        tokens[i + 3]?.type === "punct" &&
        tokens[i + 3].value === "," &&
        tokens[i + 4]?.type === "string"
      ) {
        verifyDynamicProp(
          dynamicLoaders.get(tokens[i + 2].value),
          tokens[i + 4].value,
          tokens[i + 4].line,
          `_lazyCall(${tokens[i + 2].value})`
        );
        continue;
      }

      // 6b. (await loaderCall()).prop
      if (
        tokens[i].type === "punct" &&
        tokens[i].value === "(" &&
        tokens[i + 1]?.type === "ident" &&
        tokens[i + 1].value === "await"
      ) {
        const resolved = resolveDynamicLoaderCall(tokens, i + 2, resolveRelativeTarget, dynamicLoaders);
        if (resolved && tokens[resolved.endIdx + 1]?.type === "punct" && tokens[resolved.endIdx + 1].value === ")") {
          const dotIdx = resolved.endIdx + 2;
          if (
            tokens[dotIdx]?.type === "punct" &&
            (tokens[dotIdx].value === "." || tokens[dotIdx].value === "?.") &&
            tokens[dotIdx + 1]?.type === "ident"
          ) {
            verifyDynamicProp(resolved.target, tokens[dotIdx + 1].value, tokens[dotIdx + 1].line, "await dynamic import");
          }
        }
      }

      // 6c. const/let/var binding = await loaderCall() | await Promise.all([...])
      if (
        tokens[i].type === "ident" &&
        (tokens[i].value === "const" || tokens[i].value === "let" || tokens[i].value === "var")
      ) {
        const patStart = i + 1;
        let eqIdx = -1;
        let patKind = null;
        let patName = null;
        let patObjKeys = null;
        let patArrBindings = null;

        if (tokens[patStart]?.type === "ident") {
          patKind = "ident";
          patName = tokens[patStart].value;
          eqIdx = patStart + 1;
        } else if (tokens[patStart]?.type === "punct" && tokens[patStart].value === "{") {
          const { keys, closeIdx } = parseObjectDestructureKeys(tokens, patStart);
          patKind = "object";
          patObjKeys = keys;
          eqIdx = closeIdx + 1;
        } else if (tokens[patStart]?.type === "punct" && tokens[patStart].value === "[") {
          const { bindings, closeIdx } = parseArrayDestructureBindings(tokens, patStart);
          patKind = "array";
          patArrBindings = bindings;
          eqIdx = closeIdx + 1;
        }

        if (
          eqIdx !== -1 &&
          tokens[eqIdx]?.type === "punct" &&
          tokens[eqIdx].value === "=" &&
          tokens[eqIdx + 1]?.type === "ident" &&
          tokens[eqIdx + 1].value === "await"
        ) {
          const rhsIdx = eqIdx + 2;
          const singleResolved = resolveDynamicLoaderCall(tokens, rhsIdx, resolveRelativeTarget, dynamicLoaders);
          if (singleResolved) {
            const blockEnd = findEnclosingBlockEnd(tokens, singleResolved.endIdx + 1);
            if (patKind === "ident") {
              checkNamespaceVarInRange(patName, singleResolved.target, singleResolved.endIdx + 1, blockEnd, "await dynamic import");
            } else if (patKind === "object") {
              for (const k of patObjKeys) verifyDynamicProp(singleResolved.target, k.name, k.line, "await dynamic import");
            }
          } else if (patKind === "array") {
            const allResolved = parsePromiseAllLoaderTargets(tokens, rhsIdx, resolveRelativeTarget, dynamicLoaders);
            if (allResolved) {
              const blockEnd = findEnclosingBlockEnd(tokens, allResolved.endIdx + 1);
              for (const [elemIdx, target] of allResolved.targetsByIndex.entries()) {
                const b = patArrBindings.get(elemIdx);
                if (!b) continue;
                if (b.kind === "ident") {
                  checkNamespaceVarInRange(b.name, target, allResolved.endIdx + 1, blockEnd, "await Promise.all");
                } else if (b.kind === "object") {
                  for (const k of b.keys) verifyDynamicProp(target, k.name, k.line, "await Promise.all");
                }
              }
            }
          }
        }
      }

      // 6d. loaderCall().then(...)
      const singleCall = resolveDynamicLoaderCall(tokens, i, resolveRelativeTarget, dynamicLoaders);
      if (
        singleCall &&
        tokens[singleCall.endIdx + 1]?.type === "punct" &&
        tokens[singleCall.endIdx + 1].value === "." &&
        tokens[singleCall.endIdx + 2]?.type === "ident" &&
        tokens[singleCall.endIdx + 2].value === "then" &&
        tokens[singleCall.endIdx + 3]?.type === "punct" &&
        tokens[singleCall.endIdx + 3].value === "("
      ) {
        checkThenCallback(singleCall.endIdx + 3, singleCall.target, ".then dynamic import");
      }

      // 6e. Promise.all([loaderCall(), ...]).then(([m, ...]) => ...)
      const promiseAll = parsePromiseAllLoaderTargets(tokens, i, resolveRelativeTarget, dynamicLoaders);
      if (
        promiseAll &&
        tokens[promiseAll.endIdx + 1]?.type === "punct" &&
        tokens[promiseAll.endIdx + 1].value === "." &&
        tokens[promiseAll.endIdx + 2]?.type === "ident" &&
        tokens[promiseAll.endIdx + 2].value === "then" &&
        tokens[promiseAll.endIdx + 3]?.type === "punct" &&
        tokens[promiseAll.endIdx + 3].value === "("
      ) {
        checkThenCallback(promiseAll.endIdx + 3, promiseAll.targetsByIndex, "Promise.all().then");
      }
    }

    // 7. Verify coreHooks destructuring and unguarded property reads against assigned coreHooks keys
    for (let i = 0; i < tokens.length; i++) {
      if (isInRanges(i, importTokenRanges)) continue;

      // 7a. Destructuring: const/let/var { a, b } = coreHooks
      if (
        tokens[i].type === "ident" &&
        (tokens[i].value === "const" || tokens[i].value === "let" || tokens[i].value === "var") &&
        tokens[i + 1]?.type === "punct" &&
        tokens[i + 1].value === "{"
      ) {
        const { keys, closeIdx } = parseObjectDestructureKeys(tokens, i + 1);
        if (
          tokens[closeIdx + 1]?.type === "punct" &&
          tokens[closeIdx + 1].value === "=" &&
          tokens[closeIdx + 2]?.type === "ident" &&
          tokens[closeIdx + 2].value === "coreHooks" &&
          !(tokens[closeIdx + 3]?.type === "punct" && (tokens[closeIdx + 3].value === "." || tokens[closeIdx + 3].value === "?."))
        ) {
          for (const k of keys) {
            totalCheckedCoreHookReads++;
            assert(assignedCoreHooks.has(k.name), `${relPath}:${k.line} destructures unassigned key "${k.name}" from coreHooks`);
          }
        }
        continue;
      }

      // 7b. Property reads: coreHooks.prop (skipping assignments and optional-chaining fallbacks)
      if (
        tokens[i].type === "ident" &&
        tokens[i].value === "coreHooks" &&
        !(tokens[i - 1]?.type === "punct" && (tokens[i - 1].value === "." || tokens[i - 1].value === "?.")) &&
        tokens[i + 1]?.type === "punct" &&
        tokens[i + 1].value === "." &&
        tokens[i + 2]?.type === "ident"
      ) {
        const propTok = tokens[i + 2];
        const afterProp = tokens[i + 3];
        // Ignore assignment targets: coreHooks.prop = ...
        if (afterProp?.type === "punct" && afterProp.value === "=") continue;
        // Allow guarded optional-chaining fallbacks: coreHooks.prop?.(...)
        if (afterProp?.type === "punct" && afterProp.value === "?.") continue;
        totalCheckedCoreHookReads++;
        assert(assignedCoreHooks.has(propTok.value), `${relPath}:${propTok.line} reads unassigned key "${propTok.value}" on coreHooks`);
        continue;
      }

      // 7c. bindHooks([...required], [...optional]) static hook name validation
      if (
        tokens[i].type === "ident" &&
        tokens[i].value === "bindHooks" &&
        !(tokens[i - 1]?.type === "ident" && tokens[i - 1].value === "function") &&
        !(tokens[i - 1]?.type === "punct" && (tokens[i - 1].value === "." || tokens[i - 1].value === "?.")) &&
        tokens[i + 1]?.type === "punct" &&
        tokens[i + 1].value === "("
      ) {
        let depth = 0;
        for (let j = i + 1; j < tokens.length; j++) {
          const tok = tokens[j];
          if (tok.type === "punct" && tok.value === "(") {
            depth++;
          } else if (tok.type === "punct" && tok.value === ")") {
            depth--;
            if (depth === 0) break;
          } else if (depth === 1 && tok.type === "string") {
            totalCheckedCoreHookReads++;
            assert(assignedCoreHooks.has(tok.value), `${relPath}:${tok.line} binds unassigned key "${tok.value}" via bindHooks`);
          }
        }
      }
    }
  }

  return {
    errors,
    fileCount: jsFiles.length,
    exportedCount: allExportedSymbols.size,
    totalCheckedImports,
    totalCheckedDynamicAccesses,
    totalCheckedCoreHookReads
  };
}

export function validateEsmImports() {
  const allJsFiles = walkFiles("assets/js").filter(f => f.endsWith(".js"));
  const sourceFiles = allJsFiles.filter(f => !f.endsWith(".min.js"));
  const minFiles = allJsFiles.filter(f => f.endsWith(".min.js"));

  const srcRes = validateEsmGraph(sourceFiles, { isMinified: false });
  const minRes = validateEsmGraph(minFiles, { isMinified: true });
  const errors = [...srcRes.errors, ...minRes.errors];

  return validatorResult(
    "esm-imports",
    errors,
    `${srcRes.fileCount} source + ${minRes.fileCount} minified JS modules verified (${srcRes.totalCheckedImports}+${minRes.totalCheckedImports} static imports, ${srcRes.totalCheckedDynamicAccesses} dynamic accesses, ${srcRes.totalCheckedCoreHookReads} coreHooks reads checked)`
  );
}

// --- Static Assets & Service Worker Cache Safety Validator ---

const execFileAsync = promisify(execFile);

const FORBIDDEN_PATHS = ["src", "scripts", "tests", "package.json"];
const REQUIRED_PATHS = [
  ...["base", "times", "calendar", "library", "tracker", "settings", "aml"].map(n => `assets/css/${n}.css`),
  "assets/js/core-app.js",
  "assets/js/worship-engine.js",
  ...["times", "calendar", "library", "tracker", "settings", "aml"].map(n => `assets/js/pages/${n}.js`)
];
const EXPECTED_SW_VERSIONED_ASSETS = ["./assets/icons/sprite.svg", "./assets/css/base.min.css", "./assets/css/times.min.css", "./assets/js/pages/times.min.js"];
const PRELOAD_HEADER_ROUTES = ["/", "/index.html", "/aml", "/aml.html", "/calendar", "/calendar.html", "/library", "/library.html", "/tracker", "/tracker.html", "/settings", "/settings.html"];
const NO_CACHE = "public, max-age=0, must-revalidate";
const NO_STORE = "no-cache, no-store, must-revalidate";
const REQUIRED_CACHE_CONTROL_RULES = [
  ...["/", "/index.html", "/calendar.html", "/library.html", "/tracker.html", "/settings.html", "/aml.html", "/calendar", "/library", "/tracker", "/settings", "/aml", "/manifest.json", "/assets/css/*", "/assets/js/*", "/data/*"].map(p => [p, NO_CACHE]),
  ["/sw.js", NO_STORE],
  ["/assets/fonts/*", "public, max-age=31536000, immutable"],
  ["/assets/audio/*", "public, max-age=2592000"],
  ["/assets/icons/*", "public, max-age=2592000"]
];
const REQUIRED_PERMISSIONS_TOKENS = ["geolocation=(self)", "camera=()", "microphone=()", "payment=()", "usb=()"];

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

const HEX8_RE = /^[0-9a-f]{8}$/;
const HEX16_RE = /^[0-9a-f]{16}$/;

const normalizeHashLookupKey = rawPath => `./${normalizeAssetRelPath(String(rawPath || "").split(/[?#]/)[0])}`;

function getExpectedHash8(precacheHashes, assetPath) {
  if (!precacheHashes) return null;
  const key = normalizeHashLookupKey(assetPath);
  const full = Object.hasOwn(precacheHashes, key) ? precacheHashes[key] : "";
  return HEX16_RE.test(full) ? full.slice(0, 8) : null;
}

function scanVersionedQueryTags(text, precacheHashes, onMismatch) {
  const re = /(["'])([^"']+\?v=([0-9A-Za-z._-]+)(?:#[^"']*)?)\1/g;
  let count = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    count++;
    const refPath = m[2];
    const token = m[3];
    const expected = getExpectedHash8(precacheHashes, refPath);
    if (!expected || !HEX8_RE.test(token) || token !== expected) {
      onMismatch(refPath, token, expected);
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
  const { version: cacheVer } = cacheInfo;
  assert(Number.isInteger(cacheVer) && cacheVer > 0, `sw.js CACHE_NAME version must be a positive integer (got ${cacheVer})`);

  const detailCacheVer = parseDetailCacheVersion(swSrc);
  assert(Number.isInteger(detailCacheVer) && detailCacheVer > 0, `sw.js missing valid DETAIL_CACHE_NAME declaration matching amli-details-v<N> (got ${detailCacheVer ?? "none"})`);
  const stateJs = readText("assets/js/state.js");
  const stateDetailVer = parseDetailCacheVersion(stateJs);
  assert(stateDetailVer !== null && stateDetailVer === detailCacheVer, `assets/js/state.js DETAIL_CACHE_NAME (amli-details-v${stateDetailVer ?? "none"}) must match sw.js (amli-details-v${detailCacheVer ?? 0})`);

  const swManifest = parseSwManifest(swSrc);
  assert(Boolean(swManifest.sharedShell), "sw.js missing SHARED_SHELL_ASSETS_LIST array");
  assert(Boolean(swManifest.routeAssets), "sw.js missing ROUTE_ASSETS manifest");
  assert(Boolean(swManifest.overlayWarmup), "sw.js missing OVERLAY_WARMUP_ASSETS array");
  assert(Boolean(swManifest.precacheHashes), "sw.js missing PRECACHE_HASHES manifest");
  runSourceChecks(assert, { "sw.js": swSrc }, [{
    file: "sw.js",
    mustInclude: [["const STATIC_IMMUTABLE_CACHE = 'amli-static-v2'", "sw.js must preserve STATIC_IMMUTABLE_CACHE = 'amli-static-v2'"]],
    mustExclude: [["CORE_ASSETS.slice(", "sw.js must not use fragile CORE_ASSETS.slice(...) indexing"]]
  }]);

  const precacheHashes = swManifest.precacheHashes || {};
  for (const [k, v] of Object.entries(precacheHashes)) {
    assert(HEX16_RE.test(v), `sw.js PRECACHE_HASHES['${k}'] must be a 16-char lowercase hex SHA-256 prefix (got "${v}")`);
  }
  const expectedQueryFor = assetPath => {
    const h = getExpectedHash8(precacheHashes, assetPath);
    return h ? `?v=${h}` : "?v=<missing>";
  };

  const swManifestBody = `${swManifest.rawBlocks.sharedShell || ""}\n${swManifest.rawBlocks.routeAssets || ""}\n${swManifest.rawBlocks.overlayWarmup || ""}`;
  let swVersionedCount = 0;
  if (swManifest.sharedShell && swManifest.routeAssets && swManifest.overlayWarmup) {
    swVersionedCount = scanVersionedQueryTags(swManifestBody, precacheHashes, (assetPath, token, expected) => {
      errors.push(`sw.js manifest entry "${assetPath}" has ?v=${token}, expected ?v=${expected || "<missing-hash>"}`);
    });
    for (const baseAsset of EXPECTED_SW_VERSIONED_ASSETS) {
      const expectedEntry = `${baseAsset}${expectedQueryFor(baseAsset)}`;
      assert(swManifestBody.includes(`'${expectedEntry}'`) || swManifestBody.includes(`"${expectedEntry}"`), `sw.js manifest missing expected versioned entry ${expectedEntry}`);
    }
  }
  const sharedShellSet = new Set(swManifest.sharedShell || []);
  const routeAssetsMap = swManifest.routeAssets || new Map();

  let htmlTagCount = 0;
  const htmlSourceRules = [];
  for (const { file, pageCss, pageJs, extraCss } of VERSIONED_HTML_PAGES) {
    const htmlSrc = readText(file);
    htmlTagCount += scanVersionedQueryTags(htmlSrc, precacheHashes, (refPath, token, expected) => {
      errors.push(`${file} references "${refPath}" (?v=${token}), expected ?v=${expected || "<missing-hash>"}`);
    });
    const expectedPageAssets = [
      `./assets/icons/sprite.svg${expectedQueryFor("./assets/icons/sprite.svg")}`,
      `./assets/css/base.min.css${expectedQueryFor("./assets/css/base.min.css")}`,
      ...extraCss.map(css => `${css}${expectedQueryFor(css)}`),
      `${pageCss}${expectedQueryFor(pageCss)}`,
      `${pageJs}${expectedQueryFor(pageJs)}`
    ];
    htmlSourceRules.push({
      file,
      mustInclude: expectedPageAssets.map(asset => [asset, `${file} missing expected versioned asset ${asset}`]),
      mustNotMatch: [
        [/<link\b[^>]*\brel=["']preload["'][^>]*sprite\.svg/i, `${file} must not declare a rel="preload" link for sprite.svg (SVG <use> fetches as initiatorType "other", causing duplicate fetches)`],
        [/<link\b[^>]*sprite\.svg[^>]*\brel=["']preload["']/i, `${file} must not declare a rel="preload" link for sprite.svg (SVG <use> fetches as initiatorType "other", causing duplicate fetches)`]
      ]
    });
    const routeKey = `./${file}`;
    const routeSet = routeAssetsMap.get(routeKey);
    assert(Boolean(routeSet), `sw.js ROUTE_ASSETS missing route key ${routeKey}`);
    if (routeSet) {
      for (const m of htmlSrc.matchAll(/<(?:link|script)\b[^>]*(?:href|src)="(\.\/assets\/(?:css|js)\/[^"]+)"/g)) {
        const assetRef = m[1];
        assert(sharedShellSet.has(assetRef) || routeSet.has(assetRef), `${file} asset "${assetRef}" must be covered by sw.js SHARED_SHELL_ASSETS_LIST or ROUTE_ASSETS['${routeKey}']`);
      }
    }
  }
  runSourceChecks(assert, htmlSourceRules);
  htmlTagCount += scanVersionedQueryTags(readText("404.html"), precacheHashes, (refPath, token, expected) => {
    errors.push(`404.html references "${refPath}" (?v=${token}), expected ?v=${expected || "<missing-hash>"}`);
  });
  const headersSrc = existsSync(repoPath("_headers")) ? readText("_headers") : "";
  let headersTagCount = 0;
  for (const m of headersSrc.matchAll(/<([^>]+\?v=([0-9A-Za-z._-]+)(?:#[^>]*)?)>/g)) {
    headersTagCount++;
    const refPath = m[1];
    const token = m[2];
    const expected = getExpectedHash8(precacheHashes, refPath);
    assert(Boolean(expected) && HEX8_RE.test(token) && token === expected, `_headers Link header "${refPath}" has ?v=${token}, expected ?v=${expected || "<missing-hash>"}`);
  }

  const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const constRe = (name, val) => new RegExp(`const\\s+${name}\\s*=\\s*["']${escRe(val)}["']`);
  const expectedOverlaysHref = `./assets/css/overlays.min.css${expectedQueryFor("./assets/css/overlays.min.css")}`;
  const expectedDeedSharedHref = `./assets/css/deed-shared.min.css${expectedQueryFor("./assets/css/deed-shared.min.css")}`;
  const expectedSpriteHref = `./assets/icons/sprite.svg${expectedQueryFor("./assets/icons/sprite.svg")}`;
  runSourceChecks(assert, { "assets/js/core-app.js": coreJs, "assets/js/state.js": stateJs }, [
    {
      file: "assets/js/core-app.js",
      mustMatch: [
        [constRe("OVERLAYS_CSS_HREF", expectedOverlaysHref), `assets/js/core-app.js OVERLAYS_CSS_HREF must equal "${expectedOverlaysHref}"`],
        [constRe("DEED_SHARED_CSS_HREF", expectedDeedSharedHref), `assets/js/core-app.js DEED_SHARED_CSS_HREF must equal "${expectedDeedSharedHref}"`]
      ]
    },
    {
      file: "assets/js/state.js",
      mustMatch: [[constRe("SVG_SPRITE_HREF", expectedSpriteHref), `assets/js/state.js SVG_SPRITE_HREF must equal "${expectedSpriteHref}"`]]
    }
  ]);
  const coreTagCount = scanVersionedQueryTags(coreJs, precacheHashes, (refPath, token, expected) => {
    errors.push(`assets/js/core-app.js references "${refPath}" (?v=${token}), expected ?v=${expected || "<missing-hash>"}`);
  });
  const stateTagCount = scanVersionedQueryTags(stateJs, precacheHashes, (refPath, token, expected) => {
    errors.push(`assets/js/state.js references "${refPath}" (?v=${token}), expected ?v=${expected || "<missing-hash>"}`);
  });

  const totalTags = swVersionedCount + htmlTagCount + headersTagCount + coreTagCount + stateTagCount;
  return {
    summary: `amli-v${cacheVer} (${totalTags} per-asset ?v=<8-hex> refs, amli-details-v${detailCacheVer})`,
    expectedQueryFor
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

function checkSecurityHeaders({ errors, assert, check }, appJsFiles) {
  if (!check(existsSync(repoPath("_headers")), "Missing required _headers file at repository root")) return;
  const { routes, parseErrors } = parseHeadersFile(readText("_headers"));
  errors.push(...parseErrors);
  const { hash: expectedBootHash } = buildInlineBoot();

  const globalHeaders = routes.get("/*");
  if (check(globalHeaders, '_headers must define a global "/*" rule with HTTP security headers')) {
    const cspValues = globalHeaders.get("content-security-policy");
    if (check(cspValues && cspValues.length > 0, '_headers "/*" rule is missing Content-Security-Policy')) {
      const directives = parseCspDirectives(cspValues[0]);
      const requireDirectiveSources = (name, expectedSources) => {
        const sources = directives.get(name);
        if (!check(sources, `Content-Security-Policy is missing required directive "${name}"`)) return null;
        for (const src of expectedSources) {
          assert(sources.includes(src), `Content-Security-Policy directive "${name}" must include "${src}"`);
        }
        return sources;
      };

      requireDirectiveSources("default-src", ["'self'"]);
      for (const dirName of ["script-src", "style-src"]) {
        const srcs = requireDirectiveSources(dirName, ["'self'"]);
        if (srcs) {
          for (const forbidden of ["'unsafe-inline'", "'unsafe-eval'", "*"]) {
            assert(!(srcs.includes(forbidden)), `Content-Security-Policy directive "${dirName}" must not allow ${forbidden}`);
          }
          if (dirName === "script-src") {
            assert(srcs.includes(expectedBootHash) && srcs.length === 2, `Content-Security-Policy directive "script-src" must be exactly "'self' ${expectedBootHash}" (got "${srcs.join(" ")}")`);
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
      assert(objectSrc && objectSrc.length === 1 && objectSrc[0] === "'none'", `Content-Security-Policy directive "object-src" must be "'none'"`);
      const frameAncestors = directives.get("frame-ancestors");
      assert(frameAncestors && frameAncestors.length === 1 && frameAncestors[0] === "'none'", `Content-Security-Policy directive "frame-ancestors" must be "'none'"`);
    }

    const hsts = globalHeaders.get("strict-transport-security");
    if (check(hsts && hsts.length > 0, '_headers "/*" rule is missing Strict-Transport-Security')) {
      const hstsParts = hsts[0].split(";").map(s => s.trim()).filter(Boolean);
      const maxAgePart = hstsParts.find(p => /^max-age=\d+$/i.test(p));
      const maxAge = maxAgePart ? Number(maxAgePart.split("=")[1]) : 0;
      const hasIncludeSubDomains = hstsParts.some(p => p.toLowerCase() === "includesubdomains");
      assert(maxAgePart && maxAge >= 31536000, '_headers "/*" Strict-Transport-Security must include "max-age=31536000" (or higher)');
      assert(hasIncludeSubDomains, '_headers "/*" Strict-Transport-Security must include "includeSubDomains"');
    }

    for (const [hdrKey, hdrLabel, expectedVal] of [
      ["x-frame-options", "X-Frame-Options", "DENY"],
      ["x-content-type-options", "X-Content-Type-Options", "nosniff"],
      ["referrer-policy", "Referrer-Policy", "strict-origin-when-cross-origin"]
    ]) {
      const vals = globalHeaders.get(hdrKey);
      assert(vals && vals.includes(expectedVal), `_headers "/*" rule must set "${hdrLabel}: ${expectedVal}"`);
    }
    const pp = globalHeaders.get("permissions-policy");
    if (check(pp && pp.length > 0, '_headers "/*" rule is missing Permissions-Policy')) {
      const tokens = new Set(pp[0].split(",").map(s => s.trim()).filter(Boolean));
      for (const requiredToken of REQUIRED_PERMISSIONS_TOKENS) {
        assert(tokens.has(requiredToken), `Permissions-Policy must include "${requiredToken}"`);
      }
    }
  }

  for (const [route, expectedCacheControl] of REQUIRED_CACHE_CONTROL_RULES) {
    const routeHeaders = routes.get(route);
    if (!check(routeHeaders, `_headers is missing route rule "${route}"`)) continue;
    const cacheValues = routeHeaders.get("cache-control") || [];
    assert(cacheValues.includes(expectedCacheControl), `_headers route "${route}" must set "Cache-Control: ${expectedCacheControl}"`);
  }

  const expectedFontLink = "</assets/fonts/noto-kufi-arabic-core.woff2>; rel=preload; as=font; type=font/woff2; crossorigin";
  for (const route of PRELOAD_HEADER_ROUTES) {
    const routeHeaders = routes.get(route);
    if (!routeHeaders) continue;
    const links = routeHeaders.get("link") || [];
    assert(links.includes(expectedFontLink), `_headers route "${route}" must set "Link: ${expectedFontLink}"`);
    assert(!(links.some(link => /sprite\.svg/i.test(link) && /rel=preload/i.test(link))), `_headers route "${route}" must not preload sprite.svg via Link header`);
  }

  const inlineStyleAttrRe = /\bstyle\s*=\s*["']/i;
  const cssTextRe = /\.style\.cssText\b/;
  const setAttrStyleRe = /\bsetAttribute\s*\(\s*["']style["']/i;
  for (const relPath of [...HTML_PAGES, ...appJsFiles]) {
    if (!existsSync(repoPath(relPath))) continue;
    const lines = readText(relPath).split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      assert(!(inlineStyleAttrRe.test(line)), `${relPath}:${i + 1} contains forbidden inline style="..." attribute (blocked by style-src 'self')`);
      assert(!(cssTextRe.test(line)), `${relPath}:${i + 1} contains forbidden .style.cssText assignment (use individual CSSOM properties)`);
      assert(!(setAttrStyleRe.test(line)), `${relPath}:${i + 1} contains forbidden setAttribute("style", ...) call (blocked by style-src 'self')`);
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
  for (const rel of res.htmlChromeMissing) {
    errors.push(`Missing shared HTML chrome slot in ${rel} (run: node .github/validators/build-min-assets.mjs)`);
  }
  for (const rel of res.htmlChromeStale) {
    errors.push(`Stale shared HTML chrome out of sync with build-min-assets.mjs in ${rel} (run: node .github/validators/build-min-assets.mjs)`);
  }
  for (const rel of res.calendarSearchGridMissing || []) {
    errors.push(`Missing pre-rendered calendar search grid slot in ${rel} (run: node .github/validators/build-min-assets.mjs)`);
  }
  for (const rel of res.calendarSearchGridStale || []) {
    errors.push(`Stale pre-rendered calendar search grid out of sync with data/mafatih_index.json in ${rel} (run: node .github/validators/build-min-assets.mjs)`);
  }
  for (const rel of res.assetHashStale || []) {
    errors.push(`Stale per-asset ?v=<8-hex> hash out of sync in ${rel} (run: node .github/validators/build-min-assets.mjs)`);
  }
  assert(!(res.headersHashStale), `Stale CSP script-src hash in _headers (expected ${res.inlineBootHash}; run: node .github/validators/build-min-assets.mjs)`);
  assert(!(res.swPrecacheHashesStale), "Stale PRECACHE_HASHES manifest in sw.js (run: node .github/validators/build-min-assets.mjs)");
  assert(!existsSync(repoPath("assets/js/theme-boot.min.js")), "Orphaned assets/js/theme-boot.min.js must remain deleted (inlined into HTML shells)");
  const { code: expectedBootCode } = buildInlineBoot();
  for (const htmlRel of INLINE_BOOT_HTML_PAGES) {
    const html = readText(htmlRel);
    assert(!html.includes("theme-boot.min.js"), `${htmlRel} must not reference external theme-boot.min.js`);
    const inlineScripts = extractInlineScripts(html);
    assert(inlineScripts.length === 1 && inlineScripts[0].code === expectedBootCode, `${htmlRel} must contain exactly 1 inline <script> byte-identical to minified assets/js/theme-boot.js`);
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
  const { errors, assert, check } = createAssert();

  const appJsFiles = walkFiles("assets/js").filter(p => p.endsWith(".js"));
  const workerJsFiles = existsSync(repoPath("worker")) ? walkFiles("worker").filter(p => p.endsWith(".js")) : [];
  const jsFiles = [
    "sw.js",
    ...appJsFiles,
    ...workerJsFiles,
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
    assert(wrangler.main === "worker/index.js" && existsSync(repoPath(wrangler.main)), "wrangler.jsonc must define main as existing worker/index.js");
    assert(Boolean(wrangler.assets?.directory), "wrangler.jsonc must define assets.directory");
    const rwf = wrangler.assets?.run_worker_first;
    assert(Array.isArray(rwf) && rwf.length === 1 && rwf[0] === "/api/push/*", 'wrangler.jsonc assets.run_worker_first must be ["/api/push/*"] to preserve zero-Worker-invocation static asset serving');
    assert(Array.isArray(wrangler.triggers?.crons) && wrangler.triggers.crons.includes("* * * * *"), 'wrangler.jsonc triggers.crons must include "* * * * *" for per-minute Adhan dispatch');
    if (wrangler.d1_databases !== undefined) {
      assert(Array.isArray(wrangler.d1_databases) && wrangler.d1_databases.some(db => db?.binding === "DB"), 'wrangler.jsonc d1_databases, when defined, must bind "DB"');
      assert(!wrangler.d1_databases.some(db => typeof db?.database_id === "string" && /REPLACE_WITH/i.test(db.database_id)), "wrangler.jsonc d1_databases must not contain a placeholder database_id");
    }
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

  const ignoreLines = loadAssetsIgnore().lines;
  for (const rule of [".github", "worker", "migrations", "docs", "assets/m3-opus", "مصادر.txt", "assets/js/**/*.js", "!assets/js/**/*.min.js", "assets/css/**/*.css", "!assets/css/**/*.min.css"]) {
    assert(ignoreLines.has(rule), `.assetsignore must contain ${rule}`);
  }
  assert(!ignoreLines.has("sw.js"), ".assetsignore must keep sw.js published");

  for (const page of HTML_PAGES) {
    const html = readText(page);
    for (const m of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      checkPath(page, m[1]);
    }
  }

  const sw = readText("sw.js");
  const swManifest = parseSwManifest(sw);
  if (!swManifest.sharedShell || !swManifest.routeAssets) {
    errors.push("sw.js missing SHARED_SHELL_ASSETS_LIST or ROUTE_ASSETS");
  } else {
    for (const entry of swManifest.sharedShell) {
      if (entry.startsWith("./")) checkPath("sw.js:ROUTE_ASSETS", entry);
    }
    for (const [routeKey, assets] of swManifest.routeAssets.entries()) {
      if (routeKey.startsWith("./")) checkPath("sw.js:ROUTE_ASSETS", routeKey);
      for (const entry of assets) {
        if (entry.startsWith("./")) checkPath("sw.js:ROUTE_ASSETS", entry);
      }
    }
  }

  try {
    const manifest = readJson("manifest.json");
    if (manifest.name !== "إعمالي") errors.push(`manifest.json: name must be "إعمالي" (found ${JSON.stringify(manifest.name)})`);
    if (manifest.short_name !== "إعمالي") errors.push(`manifest.json: short_name must be "إعمالي" (found ${JSON.stringify(manifest.short_name)})`);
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

  // 4 & 5. Orphaned module removal, dialog display guards, cache-bust lockstep, security headers & minified asset freshness
  assert(!existsSync(repoPath("assets/js/timetable-export.js")), "Orphaned assets/js/timetable-export.js must remain deleted");
  assert(!existsSync(repoPath("assets/js/hijri-tools.js")), "Orphaned assets/js/hijri-tools.js must remain deleted");
  const coreJs = readText("assets/js/core-app.js");
  runSourceChecks(assert, [
    { file: "sw.js", mustExclude: ["timetable-export.js", "hijri-tools.js"] },
    { file: "assets/js/core-app.js", mustExclude: ["loadTimetableExportModule", "timetable-export.js", "getDateCompletedCount"] },
    { file: "assets/js/pages/times.js", mustExclude: ["imsakiyahIcsBtn", "imsakiyahCsvBtn", "imsakiyahShareBtn", "loadTimetableExportModule"], mustNotMatch: [[/style\s*:\s*\{\s*minWidth\b/, "assets/js/pages/times.js must not emit inline style: { minWidth: ... } in card markup"]] },
    { file: "calendar.html", mustExclude: ['id="upcomingOccExportIcsBtn"'] },
    { file: "assets/js/pages/calendar.js", mustExclude: ["upcomingOccExportIcsBtn"] },
    ...HTML_PAGES.map(file => ({ file, mustExclude: ["timetable-export.js", "hijri-tools.js"] })),
    { file: "assets/css/overlays.css", mustMatch: [[/\.modal-root(?::not\(\[open\]\)\s*\{[^}]*display\s*:\s*none|\[open\]\s*\{[^}]*display\s*:\s*flex)\b/, "assets/css/overlays.css must hide closed .modal-root dialogs"]] },
    { file: "assets/css/aml.css", mustMatch: [[/\.reader-sheet-root(?::not\(\[open\]\)\s*\{[^}]*display\s*:\s*none|\[open\]\s*\{[^}]*display\s*:\s*flex)\b/, "assets/css/aml.css must hide closed .reader-sheet-root dialogs"]] }
  ]);
  const cacheBust = checkCacheBust(errors, assert, sw, coreJs);
  const cacheBustSummary = typeof cacheBust === "string" ? cacheBust : cacheBust.summary;
  checkSecurityHeaders({ errors, assert, check }, appJsFiles);
  const minSummary = checkMinAssets(errors, assert, appJsFiles);

  await syntaxPromise;

  return validatorResult(
    "static-assets",
    errors,
    `Syntax (${jsFiles.length} JS/MJS), JSON (${jsonFiles.length}), ${HTML_PAGES.length} HTML, wrangler, sw.js, ${cacheBustSummary}, 6 security headers + ${REQUIRED_CACHE_CONTROL_RULES.length} Cache-Control rules + 0 inline styles, and ${minSummary} verified`
  );
}


// === Service Worker Cache Safety & Offline Pack Resilience (merged from check-sw-cache-safety.mjs) ===

const ORIGIN = "https://amli.mustafa-phd.workers.dev";
const htmlRes = (body, status = 200) => mockResponse(body, { status, contentType: "text/html; charset=utf-8" });
const mp3Res = (body, status = 200, extra = {}) => mockResponse(body, { status, contentType: "audio/mpeg", headers: extra });
const bumpSwCacheName = (src, fromName, toName) => src.replace(`const CACHE_NAME = '${fromName}';`, `const CACHE_NAME = '${toName}';`);

async function withOfflinePackEnv({ caches, navigator = {}, fetch, location, coreHooks: hookOverrides = {}, data, sourcesById = new Map() }, fn) {
  const mockCaches = caches ? null : createMockCaches({ stateful: true });
  const globals = { caches: caches || mockCaches.cacheApi, navigator };
  if (fetch) globals.fetch = (url, opts) => fetch(url, opts, mockCaches);
  if (location) globals.location = location;
  const statePatch = {
    offlinePack: { totalBuckets: 0, cachedBuckets: new Set(), probed: false, downloading: false, error: false, abortController: null },
    sourcesById,
    citationsById: null,
    citationsLoaded: false
  };
  if (data !== undefined) statePatch.data = data;
  await withMockEnv(
    {
      globals,
      state: statePatch,
      coreHooks: {
        ensureCitationsLoaded,
        isManifestFileStale: () => false,
        recordManifestFileHash: () => {},
        flushManifestHashes: () => {},
        ...NOOP_IDB_DETAIL_HOOKS,
        ...hookOverrides
      },
      cleanup() {
        resetDetailCacheHandle();
      }
    },
    async () => {
      resetDetailCacheHandle();
      await fn(mockCaches);
    }
  );
}

export async function validateSwCacheSafety() {
  const { errors, assert } = createAssert();
  const swSrc = readText("sw.js");
  const mkRes = (body, contentType = "text/plain; charset=utf-8", status = 200, extra = {}) =>
    mockResponse(body, { status, contentType: contentType || undefined, headers: extra });
  const createSw = (opts = {}, src = swSrc) => loadSwSandbox(src, { origin: ORIGIN, ...opts });
  const activateSw = async (src, store, opts = {}) => {
    const s = createSw({ store, ...opts }, src);
    await s.dispatchEvent("activate");
    return s;
  };
  const fetchText = async (sandbox, url, options = {}) => {
    const res = await sandbox.dispatchFetch(url, { ...options, wait: true });
    return { res, body: await res.clone().text() };
  };
  const readCacheBody = async (cache, key) => {
    const hit = await cache.match(key);
    return hit ? hit.clone().text() : "";
  };
  const sendWarmMsg = async sb => {
    const replies = [];
    await sb.dispatchMessage({ type: "WARM_SECONDARY_ROUTES" }, [{ postMessage(m) { replies.push(m); } }]);
    return replies;
  };
  const runTrackedConcurrency = (label, fn) => {
    let inFlight = 0;
    let peak = 0;
    return {
      track: async (delayMs = 1) => {
        inFlight++;
        if (inFlight > peak) peak = inFlight;
        await new Promise(resolve => setTimeout(resolve, delayMs));
        inFlight--;
      },
      getPeak: () => peak,
      assertBounded: (extraOk = true) => assert(extraOk && peak > 3 && peak <= 10, `${label} must run above concurrency 3 up to 10 (peak=${peak})`)
    };
  };

  // 0. Static deployment safety: sw.js must never reference .assetsignore-excluded files
  //    (such as data/timing_windows.json), and must keep data/mafatih_index.json out of CORE_ASSETS.
  runSourceChecks(assert, [
    {
      file: "sw.js",
      mustInclude: [["isUnversionedJs ? fetch(e.request, { cache: 'no-cache' }) : fetch(e.request)", "sw.js static-asset fetch handler must fetch unversioned JS with { cache: 'no-cache' } to bypass 24h HTTP cache"]],
      mustExclude: [
        ["timing_windows.json", "sw.js must contain zero runtime references to undeployed data/timing_windows.json"],
        ...["synthesizeDeedResponse", "expandSynthesizedCitation", "getMemoizedIndexById", "getMemoizedSourcesById", "x-amli-deed-source", "CLEAR_DETAIL_MEMO"]
          .map(sym => [sym, `sw.js must not retain removed ${sym}`])
      ]
    },
    {
      file: "assets/js/pages/times.js",
      mustInclude: ["getCachedChromeHeights", "syncChromeHeights"],
      mustNotMatch: [
        [/import\s*\{[^}]*\bgetCachedChromeHeights\b[^}]*\}\s*from\s*["']\.\.\/state\.js["']/, "assets/js/pages/times.js must not statically import getCachedChromeHeights by name from ../state.js"],
        [/import\s*\{[^}]*\bautoDisableAlertsForOptionalOptions\b[^}]*\}\s*from\s*["']\.\.\/state\.js["']/, "assets/js/pages/times.js must not statically import autoDisableAlertsForOptionalOptions by name from ../state.js"],
        [/import\s*\{[^}]*\bbindModalWarmup\b[^}]*\}\s*from\s*["']\.\.\/core-app\.js["']/, "assets/js/pages/times.js must not statically import bindModalWarmup by name from ../core-app.js"]
      ]
    },
    {
      file: "assets/js/pages/library.js",
      mustNotMatch: [[/import\s*\{[^}]*\bsetItemMembershipInCollections\b[^}]*\}\s*from\s*["']\.\.\/collections-prefs\.js["']/, "assets/js/pages/library.js must not statically import setItemMembershipInCollections by name from ../collections-prefs.js"]]
    },
    {
      file: "assets/js/core-app.js",
      mustMatch: [
        [/"provenance-popover":\s*\{\s*fns:\s*\[\(\)\s*=>\s*import\("\.\/provenance-popover\.js"\)\]\s*\}/, "core-app.js LAZY_REGISTRY must map provenance-popover to unified ./provenance-popover.js"],
        [/const ensureCitationsLoaded\s*=\s*\(opts\s*=\s*\{\}\)\s*=>\s*\(opts\?\.cacheOnly\s*===\s*true\s*\?\s*_loadLazy\("provenance-popover"\)\s*:\s*loadProvenancePopoverModule\(\)\)\.then\(/, "core-app.js ensureCitationsLoaded must use _loadLazy('provenance-popover') when opts?.cacheOnly === true without loading deed-shared.css"]
      ],
      mustNotMatch: [[/import\("\.\/deed-modal\.js"\)/, "core-app.js must not import deleted deed-modal.js"]]
    },
    {
      file: "assets/js/pages/settings.js",
      mustInclude: ["inspectCachedBuckets(buckets)", "preInspected", "if (!res.aborted && !controller.signal.aborted)", "getKnownDetailBuckets", "requestAnimationFrame"],
      mustExclude: ["DEFAULT_DETAIL_BUCKET_COUNT = 29"],
      mustMatch: [[/Promise\.all\(\[\s*loadCatalogInBackground\(\{\s*index:\s*true,\s*schedule:\s*false,\s*buckets:\s*false\s*\}\),\s*downloadOfflineLibraryPack\(\{/, "settings.js must run loadCatalogInBackground and downloadOfflineLibraryPack concurrently via Promise.all"]]
    },
    {
      file: "assets/js/catalog-sync.js",
      mustInclude: ["const OFFLINE_CHUNK_CONCURRENCY = 10;", "concurrency: OFFLINE_CHUNK_CONCURRENCY"],
      mustExclude: ["DETAIL_CHUNK_COUNT = 15"]
    },
    {
      file: "assets/js/provenance-popover.js",
      mustExclude: ["DETAIL_CHUNK_COUNT"],
      mustNotMatch: [[/import\s+[^;]*from\s*["']\.\/catalog-sync\.js["']/, "provenance-popover.js must not statically import ./catalog-sync.js"]]
    },
    {
      file: "settings.html",
      mustExclude: ['aria-valuemax="15"']
    }
  ]);
  const swManifest = parseSwManifest(swSrc);
  const { isExcluded: isExcludedByAssetsIgnore } = loadAssetsIgnore();
  assert(Boolean(swManifest.sharedShell && swManifest.routeAssets), "sw.js must declare SHARED_SHELL_ASSETS_LIST and ROUTE_ASSETS");
  if (swManifest.sharedShell && swManifest.routeAssets) {
    assert(!swManifest.rawBlocks.sharedShell.includes("mafatih_index.json") && !swManifest.rawBlocks.routeAssets.includes("mafatih_index.json"), "sw.js precache manifest must keep data/mafatih_index.json out of cold-boot precache");
  }
  const swRuntimeRefRe = /['"`](?:\.?\/)?((?:data|assets)\/[A-Za-z0-9_./-]+\.[a-z0-9]+)(?:\?[^'"`]*)?['"`]/g;
  const swRuntimePaths = new Set();
  for (const m of swSrc.matchAll(swRuntimeRefRe)) {
    const p = m[1];
    if (!p.includes("${")) swRuntimePaths.add(p);
  }
  for (const relPath of swRuntimePaths) {
    assert(!isExcludedByAssetsIgnore(relPath), `sw.js runtime URL '${relPath}' is excluded by .assetsignore and will 404 in production`);
  }

  // 0b. Shipped minified JS manifest coverage: every assets/js/**/*.min.js not excluded by .assetsignore
  //     must appear in CORE_ASSETS (SHARED_SHELL_ASSETS_LIST / ROUTE_ASSETS / DEFERRED_FRESH_ASSETS)
  //     or OVERLAY_WARMUP_ASSETS, and have an entry in PRECACHE_HASHES.
  assert(Boolean(swManifest.overlayWarmup && swManifest.deferredFresh && swManifest.precacheHashes), "sw.js must declare OVERLAY_WARMUP_ASSETS, DEFERRED_FRESH_ASSETS, and PRECACHE_HASHES");
  if (swManifest.sharedShell && swManifest.routeAssets && swManifest.overlayWarmup && swManifest.deferredFresh && swManifest.precacheHashes) {
    const stripQuery = u => {
      const q = u.indexOf("?");
      return q >= 0 ? u.slice(0, q) : u;
    };
    const coreTrackedKeys = new Set();
    for (const u of swManifest.sharedShell) if (u.startsWith("./")) coreTrackedKeys.add(stripQuery(u));
    for (const [routeKey, assets] of swManifest.routeAssets.entries()) {
      if (routeKey.startsWith("./")) coreTrackedKeys.add(stripQuery(routeKey));
      for (const u of assets) if (u.startsWith("./")) coreTrackedKeys.add(stripQuery(u));
    }
    for (const u of swManifest.deferredFresh) if (u.startsWith("./")) coreTrackedKeys.add(stripQuery(u));
    const overlayTrackedKeys = new Set(swManifest.overlayWarmup.filter(u => u.startsWith("./")).map(stripQuery));
    const manifestHashes = swManifest.precacheHashes;
    const shippedMinJs = walkFiles("assets/js")
      .filter(rel => rel.endsWith(".min.js") && !isExcludedByAssetsIgnore(rel))
      .sort();
    assert(shippedMinJs.length > 0, "Expected shipped *.min.js files under assets/js");
    for (const rel of shippedMinJs) {
      const swKey = `./${rel}`;
      assert(
        coreTrackedKeys.has(swKey) || overlayTrackedKeys.has(swKey),
        `Shipped JS module '${swKey}' must be tracked in sw.js CORE_ASSETS or OVERLAY_WARMUP_ASSETS`
      );
      assert(
        Object.hasOwn(manifestHashes, swKey) && typeof manifestHashes[swKey] === "string" && manifestHashes[swKey].length > 0,
        `Shipped JS module '${swKey}' must have a content hash entry in sw.js PRECACHE_HASHES`
      );
    }
  }

  const cacheInfo = parseSwCacheInfo(swSrc);
  assert(Boolean(cacheInfo), "sw.js must declare CACHE_NAME = 'amli-v<N>'");
  const cacheName = cacheInfo ? cacheInfo.name : "";
  const cacheVer = cacheInfo ? cacheInfo.version : 0;
  const prevVer = Math.max(1, cacheVer - 1);
  const precacheHashes = swManifest.precacheHashes || {};
  const verUrl = baseKey => {
    const h = getExpectedHash8(precacheHashes, baseKey);
    assert(Boolean(h), `sw.js PRECACHE_HASHES missing valid hash for ${baseKey}`);
    return `${baseKey}?v=${h || "00000000"}`;
  };
  const mismatchHash = h => (h === "deadbeef" ? "cafebabe" : "deadbeef");

  // 1a. Behavioral test: UPGRADE install uses route-scoped precaching + content-hash delta carry-over (0 fetches for unchanged assets, safe fallback when prior hash metadata is missing)
  const secondaryVersionedAssets = [
    "./assets/css/calendar.min.css", "./assets/js/pages/calendar.min.js", "./assets/css/library.min.css", "./assets/js/pages/library.min.js",
    "./assets/css/tracker.min.css", "./assets/js/pages/tracker.min.js", "./assets/css/settings.min.css", "./assets/js/pages/settings.min.js",
    "./assets/css/deed-shared.min.css", "./assets/css/aml.min.css", "./assets/js/pages/aml.min.js"
  ].map(verUrl);
  const secondaryUnversionedJs = ["collections-prefs", "search-helpers", "worship-history", "tasbih-state", "notif-ui"].map(n => `./assets/js/${n}.min.js`);
  const overlayWarmupVersioned = [verUrl("./assets/css/overlays.min.css")];
  const overlayWarmupUnversionedJs = [
    "tasbih-modal", "location-hub", "location-ip", "imsakiyah-modal", "qibla", "backup",
    "provenance-popover", "adhan-audio", "catalog-sync", "pages/times-interactions", "alert-sync", "cross-tab-sync"
  ].map(n => `./assets/js/${n}.min.js`);
  const overlayWarmupAll = [...overlayWarmupVersioned, ...overlayWarmupUnversionedJs];
  const allCleanHtmlRoutes = ["./", "./calendar", "./library", "./tracker", "./settings", "./aml"];

  // 1a-i. Upgrade with populated prior cache & matching/changed PRECACHE_HASHES on active '/' client
  {
    const { sandbox: deltaSandbox, fetchCalls: deltaFetchCalls } = createRecordingInstallSandbox(swSrc, [{ url: `${ORIGIN}/` }]);
    assert(Boolean(swManifest.precacheHashes), "sw.js must embed build-generated PRECACHE_HASHES = Object.freeze({...})");
    const prevHashes = { ...(swManifest.precacheHashes || {}) };
    // Simulate changed active-route files: core-app.min.js, index.html, times.min.js
    prevHashes["./assets/js/core-app.min.js"] = "0000000000000000";
    prevHashes["./index.html"] = "0000000000000000";
    prevHashes["./assets/js/pages/times.min.js"] = "0000000000000000";
    // Simulate changed secondary-route & overlay lazy module files (must NOT be fetched or carried over stale during upgrade install)
    prevHashes["./calendar.html"] = "0000000000000000";
    prevHashes["./assets/js/provenance-popover.min.js"] = "0000000000000000";

    const baseCssVerUrl = verUrl("./assets/css/base.min.css");
    const libraryCssVerUrl = verUrl("./assets/css/library.min.css");
    const timesJsVerUrl = verUrl("./assets/js/pages/times.min.js");

    await deltaSandbox.seedCache(`amli-v${prevVer}`, [
      ["./__precache_hashes__.json", mkRes(JSON.stringify(prevHashes), "application/json")],
      // Populate prior cache with unchanged active-route & secondary/data assets (matching per-asset hash)
      [baseCssVerUrl, mkRes("carried-base-css", "text/css")],
      ["./assets/js/state.min.js", mkRes("carried-state-js", "text/javascript")],
      ["./data/mafatih_home_index.json", mkRes("carried-home-index", "application/json")],
      ["./data/cities.json", mkRes("carried-cities", "application/json")],
      ["./library.html", mkRes("carried-library-html", "text/html")],
      [libraryCssVerUrl, mkRes("carried-library-css", "text/css")],
      ["./assets/js/qibla.min.js", mkRes("carried-qibla-js", "text/javascript")],
      ["./assets/js/alert-sync.min.js", mkRes("carried-alert-sync-js", "text/javascript")],
      ["./assets/js/cross-tab-sync.min.js", mkRes("carried-cross-tab-sync-js", "text/javascript")],
      ["./assets/js/provenance-popover.min.js", mkRes("stale-provenance-popover-js", "text/javascript")]
    ]);

    const installHandlers = deltaSandbox.listeners.get("install") || [];
    assert(installHandlers.length === 1, "sw.js must register an install listener");
    await deltaSandbox.dispatchEvent("install");

    const deltaByUrl = new Map(deltaFetchCalls.map(c => [c.url, c.cache]));
    // Unchanged active-route assets must have 0 network fetches and be carried over
    for (const [u, label] of [
      [baseCssVerUrl, "unchanged versioned base.min.css"],
      ["./assets/js/state.min.js", "unchanged state.min.js"],
      ["./data/mafatih_home_index.json", "unchanged mafatih_home_index.json"]
    ]) {
      assert(!deltaByUrl.has(u), `Upgrade install must carry over ${label} with 0 network fetches`);
    }
    // Changed active-route assets must be fetched with no-cache (unversioned/HTML) or default (?v=)
    for (const [u, mode, label] of [
      ["./", "no-cache", "Changed active HTML route ./"],
      ["./assets/js/core-app.min.js", "no-cache", "Changed unversioned core-app.min.js"],
      [timesJsVerUrl, "default", "Changed versioned times.min.js"]
    ]) {
      assert(deltaByUrl.get(u) === mode, `${label} must be fetched with ${mode} (got ${deltaByUrl.get(u)})`);
    }
    // Secondary routes & deferred data must NEVER be fetched over the network during route-scoped upgrade install
    for (const secRoute of ["./calendar", "./library", "./tracker", "./settings", "./aml"]) {
      assert(!deltaByUrl.has(secRoute), `Route-scoped upgrade install on / must not network-fetch secondary route ${secRoute}`);
    }
    assert(!deltaByUrl.has("./data/cities.json") && !deltaByUrl.has("./data/sources_catalog.json"), "Route-scoped upgrade install on / must not network-fetch deferred data/cities.json or sources_catalog.json");

    // Carried-over assets (both active-route and unchanged secondary/data/overlay) must exist in the new cache
    const newCache = await deltaSandbox.store.caches.open(cacheName);
    for (const [key, expected, msg, noFetch] of [
      [baseCssVerUrl, "carried-base-css", "Carried-over base.min.css must be stored under per-asset ?v=<8-hex> URL"],
      ["./assets/js/state.min.js", "carried-state-js", "Carried-over state.min.js must exist in new cache"],
      ["./data/mafatih_home_index.json", "carried-home-index", "Carried-over mafatih_home_index.json must exist in new cache"],
      ["./data/cities.json", "carried-cities", "Unchanged deferred data/cities.json must be carried over locally"],
      ["./library.html", "carried-library-html", "Unchanged secondary route library.html must be carried over locally"],
      [libraryCssVerUrl, "carried-library-css", "Unchanged secondary versioned library.min.css must be carried over under per-asset ?v=<8-hex> URL"],
      ["./assets/js/qibla.min.js", "carried-qibla-js", "Unchanged overlay qibla.min.js must be carried over locally"],
      ["./assets/js/alert-sync.min.js", "carried-alert-sync-js", "Unchanged lazy alert-sync.min.js must carry over locally with 0 network fetches", true],
      ["./assets/js/cross-tab-sync.min.js", "carried-cross-tab-sync-js", "Unchanged lazy cross-tab-sync.min.js must carry over locally with 0 network fetches", true]
    ]) {
      const hit = await newCache.match(key);
      assert((!noFetch || !deltaByUrl.has(key)) && (await hit?.text()) === expected, msg);
    }
    assert(!deltaByUrl.has("./assets/js/provenance-popover.min.js") && !(await newCache.match("./assets/js/provenance-popover.min.js")), "Changed lazy provenance-popover.min.js must skip stale carry-over with 0 install fetches");
    assert(!(await newCache.match("./calendar.html")), "Changed secondary route calendar.html must NOT be carried over from stale prior cache");
    const persistedHashesRes = await newCache.match("./__precache_hashes__.json");
    assert(Boolean(persistedHashesRes && persistedHashesRes.ok), "Install must persist ./__precache_hashes__.json in CACHE_NAME");
  }

  // 1a-ii. Legacy upgrade fallback (prior cache lacks ./__precache_hashes__.json) -> safely fetches active route with no-cache/default
  {
    const { sandbox: legacySandbox, fetchCalls: legacyFetchCalls } = createRecordingInstallSandbox(swSrc, [{ url: `${ORIGIN}/` }]);
    await legacySandbox.seedCache(`amli-v${prevVer}`, [["./assets/js/core-app.min.js", mkRes("legacy-stale", "text/javascript")]]);
    await legacySandbox.dispatchEvent("install");
    const legacyByUrl = new Map(legacyFetchCalls.map(c => [c.url, c.cache]));
    const baseCssVerUrl = verUrl("./assets/css/base.min.css");
    assert(legacyByUrl.get("./") === "no-cache", `Legacy upgrade without hash metadata must fetch ./ with no-cache (got ${legacyByUrl.get("./")})`);
    assert(legacyByUrl.get("./assets/js/core-app.min.js") === "no-cache", `Legacy upgrade without hash metadata must fetch unversioned core-app.min.js with no-cache (got ${legacyByUrl.get("./assets/js/core-app.min.js")})`);
    assert(legacyByUrl.get(baseCssVerUrl) === "default", `Legacy upgrade without hash metadata must fetch versioned base.min.css with default (got ${legacyByUrl.get(baseCssVerUrl)})`);
    for (const secRoute of ["./calendar", "./library", "./tracker", "./settings", "./aml"]) {
      assert(!legacyByUrl.has(secRoute), `Legacy upgrade on / must stay route-scoped and skip ${secRoute}`);
    }
  }

  // 1b–1e. Behavioral tests: FRESH installs across /settings, no clients, /aml, and /
  const freshInstallCases = [
    {
      label: "on /settings",
      clients: [{ url: `${ORIGIN}/settings` }],
      expectedHtmlRoutes: ["./settings"],
      excludedHtmlRoutes: ["./", "./calendar", "./library", "./tracker", "./aml"],
      forceCache: ["./assets/js/core-app.min.js", "./assets/js/state.min.js", "./assets/js/tasbih-state.min.js", "./assets/js/notif-ui.min.js", "./assets/js/collections-prefs.min.js"],
      defaultCache: [verUrl("./assets/css/base.min.css"), verUrl("./assets/css/settings.min.css"), verUrl("./assets/js/pages/settings.min.js"), "./assets/fonts/noto-kufi-arabic-core.woff2", "./assets/icons/icon-192.png", "./assets/icons/favicon.svg"],
      excluded: [verUrl("./assets/js/pages/times.min.js"), verUrl("./assets/css/calendar.min.css"), "./assets/js/worship-engine.min.js", "./data/mafatih_home_index.json", "./data/sources_catalog.json", "./data/cities.json", ...overlayWarmupAll]
    },
    {
      label: "with no window clients",
      clients: [],
      expectedHtmlRoutes: allCleanHtmlRoutes,
      excludedHtmlRoutes: [],
      forceCache: ["./data/mafatih_home_index.json"],
      excluded: ["./data/sources_catalog.json", "./data/cities.json"]
    },
    {
      label: "on /aml",
      clients: [{ url: `${ORIGIN}/aml?id=1` }],
      expectedHtmlRoutes: ["./aml"],
      excludedHtmlRoutes: ["./", "./calendar", "./library", "./tracker", "./settings"],
      forceCache: ["./data/sources_catalog.json", "./assets/js/tasbih-state.min.js"],
      defaultCache: [verUrl("./assets/css/deed-shared.min.css"), verUrl("./assets/css/aml.min.css"), verUrl("./assets/js/pages/aml.min.js")],
      excluded: [verUrl("./assets/js/pages/times.min.js"), verUrl("./assets/css/settings.min.css"), "./assets/js/worship-engine.min.js", "./data/mafatih_home_index.json", "./data/cities.json", ...overlayWarmupAll]
    },
    {
      label: "on /",
      clients: [{ url: `${ORIGIN}/` }],
      expectedHtmlRoutes: ["./"],
      excludedHtmlRoutes: ["./calendar", "./library", "./tracker", "./settings", "./aml"],
      forceCache: ["./data/mafatih_home_index.json"],
      defaultCache: [verUrl("./assets/css/times.min.css"), verUrl("./assets/js/pages/times.min.js")],
      excluded: ["./data/cities.json", "./data/sources_catalog.json", ...secondaryVersionedAssets, ...secondaryUnversionedJs, ...overlayWarmupAll]
    }
  ];
  for (const fc of freshInstallCases) {
    const { sandbox, fetchCalls } = createRecordingInstallSandbox(swSrc, fc.clients);
    await sandbox.dispatchEvent("install");
    const byUrl = new Map(fetchCalls.map(c => [c.url, c.cache]));
    for (const route of fc.expectedHtmlRoutes) {
      assert(byUrl.get(route) === "force-cache", `sw.js fresh install ${fc.label} must precache active HTML shell ${route} with { cache: 'force-cache' } (got ${byUrl.get(route)})`);
    }
    for (const route of fc.excludedHtmlRoutes) {
      assert(!byUrl.has(route), `sw.js fresh install ${fc.label} must exclude unvisited HTML route ${route}`);
    }
    for (const asset of fc.forceCache || []) {
      assert(byUrl.get(asset) === "force-cache", `sw.js fresh install ${fc.label} must fetch ${asset} with { cache: 'force-cache' } (got ${byUrl.get(asset)})`);
    }
    for (const asset of fc.defaultCache || []) {
      assert(byUrl.get(asset) === "default", `sw.js fresh install ${fc.label} must fetch versioned/immutable ${asset} with { cache: 'default' } (got ${byUrl.get(asset)})`);
    }
    for (const asset of fc.excluded || []) {
      assert(!byUrl.has(asset), `sw.js fresh install ${fc.label} must not precache unrelated/deferred asset ${asset}`);
    }
  }

  // 1f. Behavioral test: WARM_SECONDARY_ROUTES uses single cache.keys(), cache:'default' for unversioned JS, deduplicates concurrent calls, retries partial failures, and performs zero I/O on repeat
  {
    const { sandbox: warmSandbox, fetchCalls: warmFetchCalls } = createRecordingInstallSandbox(swSrc, [{ url: `${ORIGIN}/` }]);
    await warmSandbox.dispatchEvent("install");
    assert((warmSandbox.listeners.get("message") || []).length === 1, "sw.js must register a message listener");
    const beforeWarmCount = warmFetchCalls.length;
    const keysBefore = warmSandbox.store.stats.keys;
    const matchBefore = warmSandbox.store.stats.match;
    const replies = await sendWarmMsg(warmSandbox);
    assert(warmSandbox.store.stats.keys - keysBefore === 1, `WARM_SECONDARY_ROUTES must perform exactly 1 cache.keys() call (got ${warmSandbox.store.stats.keys - keysBefore})`);
    assert(warmSandbox.store.stats.match - matchBefore === 0, `WARM_SECONDARY_ROUTES must perform 0 cache.match() calls (got ${warmSandbox.store.stats.match - matchBefore})`);
    assert(replies.length === 1 && replies[0]?.ok === true && replies[0]?.cacheName === cacheName, `WARM_SECONDARY_ROUTES must reply { ok: true, cacheName: '${cacheName}' } on completion (got ${JSON.stringify(replies)})`);
    const warmedByUrl = new Map(warmFetchCalls.slice(beforeWarmCount).map(c => [c.url, c.cache]));
    assert(!warmedByUrl.has("./"), "WARM_SECONDARY_ROUTES must skip already-cached active route ./");
    for (const [list, label] of [
      [["./calendar", "./library", "./tracker", "./settings", "./aml"], "missing route"],
      [[...secondaryVersionedAssets, ...overlayWarmupVersioned], "versioned secondary/overlay asset"],
      [[...secondaryUnversionedJs, ...overlayWarmupUnversionedJs], "unversioned secondary/overlay JS"]
    ]) {
      for (const item of list) assert(warmedByUrl.get(item) === "default", `WARM_SECONDARY_ROUTES must fetch ${label} ${item} with { cache: 'default' } (got ${warmedByUrl.get(item)})`);
    }
    const warmCache = await warmSandbox.store.caches.open(cacheName);
    for (const key of [...HTML_PAGES.map(p => `./${p}`), ...secondaryVersionedAssets, ...secondaryUnversionedJs, ...overlayWarmupAll]) {
      const hit = await warmCache.match(key);
      assert(Boolean(hit && hit.ok), `WARM_SECONDARY_ROUTES must populate ${key} in ${cacheName}`);
    }
    const afterFirstWarmCount = warmFetchCalls.length;
    const keysBeforeRepeat = warmSandbox.store.stats.keys;
    const matchBeforeRepeat = warmSandbox.store.stats.match;
    const repeatReplies = await sendWarmMsg(warmSandbox);
    assert(warmFetchCalls.length === afterFirstWarmCount, `Second WARM_SECONDARY_ROUTES must issue 0 fetches when completed (got ${warmFetchCalls.length - afterFirstWarmCount})`);
    assert(warmSandbox.store.stats.keys === keysBeforeRepeat && warmSandbox.store.stats.match === matchBeforeRepeat, `Second WARM_SECONDARY_ROUTES must perform 0 cache.keys()/match() calls after completion`);
    assert(repeatReplies.length === 1 && repeatReplies[0]?.ok === true, "Repeat WARM_SECONDARY_ROUTES must still reply { ok: true }");

    // Concurrent WARM_SECONDARY_ROUTES deduplication (2 messages in flight -> 1 scan, 0 duplicate fetches)
    const concFetches = [];
    const concSandbox = createSw({
      fetchImpl: async input => {
        const urlStr = typeof input === "string" ? input : input.url;
        concFetches.push(urlStr);
        await new Promise(r => setTimeout(r, 2));
        return mkRes(`ok:${urlStr}`, "text/plain; charset=utf-8");
      }
    });
    const concReplies = (await Promise.all([sendWarmMsg(concSandbox), sendWarmMsg(concSandbox)])).flat();
    assert(concSandbox.store.stats.keys === 1, `Concurrent WARM_SECONDARY_ROUTES must perform exactly 1 cache.keys() scan (got ${concSandbox.store.stats.keys})`);
    assert(new Set(concFetches).size === concFetches.length, `Concurrent WARM_SECONDARY_ROUTES must issue 0 duplicate fetches (total=${concFetches.length}, unique=${new Set(concFetches).size})`);
    assert(concReplies.length === 2 && concReplies.every(r => r?.ok === true), "Both concurrent WARM_SECONDARY_ROUTES callers must receive { ok: true }");

    // Partial failure tolerance & retry: failing 1 asset keeps secondaryWarmCompleted=false and retries only missing asset
    let failOnceDone = false;
    const retryFetches = [];
    const retrySandbox = createSw({
      fetchImpl: async input => {
        const urlStr = typeof input === "string" ? input : input.url;
        retryFetches.push(urlStr);
        if (!failOnceDone && urlStr === "./assets/js/qibla.min.js") {
          failOnceDone = true;
          throw new Error("Transient offline");
        }
        return mkRes(`ok:${urlStr}`, "text/plain; charset=utf-8");
      }
    });
    const partialReplies = await sendWarmMsg(retrySandbox);
    assert(partialReplies.length === 1 && partialReplies[0]?.ok === false, "Partial WARM_SECONDARY_ROUTES failure must reply { ok: false }");
    const retryBefore = retryFetches.length;
    const retryReplies = await sendWarmMsg(retrySandbox);
    const retried = retryFetches.slice(retryBefore);
    assert(retried.length === 1 && retried[0] === "./assets/js/qibla.min.js" && retryReplies[0]?.ok === true, `Retry after partial failure must fetch only missing ./assets/js/qibla.min.js and reply { ok: true } (got ${JSON.stringify(retried)})`);
  }

  // 2. Behavioral test: static asset fetch handler must NOT serve stale ?v= via ignoreSearch when online
  const timesHash = getExpectedHash8(precacheHashes, "./assets/js/pages/times.min.js") || "00000000";
  const oldTimesHash = mismatchHash(timesHash);
  const futureTimesHash = timesHash === "f00dbabe" ? "12345678" : "f00dbabe";
  const oldAssetUrl = `${ORIGIN}/assets/js/pages/times.min.js?v=${oldTimesHash}`;
  const newAssetUrl = `${ORIGIN}/assets/js/pages/times.min.js?v=${timesHash}`;
  const JS_CT = "text/javascript; charset=utf-8";

  let onlineNetworkHits = 0;
  let forceOffline = false;
  const fetchInitLog = [];
  const fetchSandbox = createSw({
    fetchImpl: async (input, init = {}) => {
      if (forceOffline) throw new Error("Network offline");
      onlineNetworkHits++;
      const urlStr = typeof input === "string" ? input : input.url;
      fetchInitLog.push({ url: urlStr, cache: init.cache || (typeof input === "object" && input && input.cache) || "default" });
      return mkRes(`fresh:${urlStr}`, JS_CT);
    }
  });
  const activeCache = await fetchSandbox.seedCache(cacheName, [[oldAssetUrl, mkRes(`stale:v${prevVer}`, JS_CT)]]);

  const fetchHandlers = fetchSandbox.listeners.get("fetch") || [];
  assert(fetchHandlers.length === 1, "sw.js must register a fetch listener");

  if (fetchHandlers.length > 0) {
    const assertSwFetch = async (url, { offline = false, options = {}, expectedDelta = null, expectedStatus = 200, expectedBody = null, expectedCacheInit = null, message }) => {
      forceOffline = offline;
      const hitsBefore = onlineNetworkHits;
      const { res, body } = await fetchText(fetchSandbox, url, options);
      const delta = onlineNetworkHits - hitsBefore;
      const lastInit = fetchInitLog[fetchInitLog.length - 1];
      const statusOk = expectedStatus === null || res.status === expectedStatus;
      const deltaOk = expectedDelta === null || delta === expectedDelta;
      const bodyOk = expectedBody === null
        ? true
        : typeof expectedBody === "function"
          ? expectedBody(body, res)
          : body === expectedBody;
      const cacheInitOk = expectedCacheInit === null || (lastInit?.url === url && lastInit.cache === expectedCacheInit);
      assert(statusOk && deltaOk && bodyOk && cacheInitOk, `${message} (status=${res.status}, hits=${delta}, cache=${lastInit?.cache}, body=${body})`);
      return { res, body, delta, lastInit };
    };

    // 2a–2d. Online/offline versioned ?v= isolation, unversioned JS caching, HTML navigation network-first, and navigation preload
    const futureAssetUrl = `${ORIGIN}/assets/js/pages/times.min.js?v=${futureTimesHash}`;
    const unversionedJsUrl = `${ORIGIN}/assets/js/tasbih-modal.js`;
    const navHtmlUrl = `${ORIGIN}/tracker.html`;
    const preloadHtml = "<!doctype html><html><body>preloaded-tracker</body></html>";
    const rejectedPreload = Promise.reject(new Error("Preload aborted"));
    rejectedPreload.catch(() => {});
    await activeCache.put("./tracker.html", htmlRes("<html>cached-tracker</html>"));

    const swFetchScenarios = [
      [newAssetUrl, { expectedDelta: 1, expectedBody: `fresh:${newAssetUrl}`, message: `sw.js fetch handler must fetch current ?v=${timesHash} from network instead of serving stale ?v=${oldTimesHash} via ignoreSearch` }],
      [futureAssetUrl, { offline: true, expectedBody: b => b === `fresh:${newAssetUrl}` || b === `stale:v${prevVer}`, message: "sw.js fetch handler must fall back to cached version via ignoreSearch when offline" }],
      [unversionedJsUrl, { expectedDelta: 1, expectedCacheInit: "no-cache", expectedBody: `fresh:${unversionedJsUrl}`, message: "sw.js must fetch uncached unversioned JS from network with { cache: 'no-cache' }" }],
      [unversionedJsUrl, { expectedDelta: 0, expectedBody: `fresh:${unversionedJsUrl}`, message: `sw.js must serve cached unversioned JS cache-first from ${cacheName} with 0 network fetches` }],
      [unversionedJsUrl, { options: { cache: "reload" }, expectedDelta: 1, expectedBody: `fresh:${unversionedJsUrl}`, message: "sw.js must revalidate unversioned JS on forceRefresh reload" }],
      [unversionedJsUrl, { offline: true, expectedBody: `fresh:${unversionedJsUrl}`, message: "sw.js must fall back to cached unversioned JS when offline" }],
      [navHtmlUrl, { options: { mode: "navigate" }, expectedDelta: 1, expectedCacheInit: "no-cache", expectedBody: `fresh:${navHtmlUrl}`, message: "sw.js must fetch HTML navigation network-first with { cache: 'no-cache' } when online", cacheCheck: ["./tracker.html", `fresh:${navHtmlUrl}`, "sw.js must update cached HTML after same-version network-first navigation"] }],
      [navHtmlUrl, { offline: true, options: { mode: "navigate" }, expectedBody: `fresh:${navHtmlUrl}`, message: "sw.js must serve cached HTML on navigation when offline" }],
      [navHtmlUrl, { options: { mode: "navigate", preloadResponse: Promise.resolve(htmlRes(preloadHtml)) }, expectedDelta: 0, expectedBody: preloadHtml, message: "sw.js must reuse resolved e.preloadResponse with 0 extra fetch() calls", cacheCheck: ["./tracker.html", preloadHtml, "sw.js must update cached HTML from same-version e.preloadResponse"] }],
      [navHtmlUrl, { options: { mode: "navigate", preloadResponse: Promise.resolve(undefined) }, expectedDelta: 1, expectedCacheInit: "no-cache", expectedBody: `fresh:${navHtmlUrl}`, message: "sw.js must fall back to fetch(e.request, { cache: 'no-cache' }) when e.preloadResponse resolves to undefined" }],
      [navHtmlUrl, { options: { mode: "navigate", preloadResponse: rejectedPreload }, expectedDelta: 1, expectedCacheInit: "no-cache", expectedBody: `fresh:${navHtmlUrl}`, message: "sw.js must fall back to fetch(e.request, { cache: 'no-cache' }) when e.preloadResponse rejects" }]
    ];
    for (const [url, spec] of swFetchScenarios) {
      await assertSwFetch(url, spec);
      if (spec.cacheCheck) {
        const [cacheKey, expectedCached, cacheMsg] = spec.cacheCheck;
        const cachedBody = await readCacheBody(activeCache, cacheKey);
        assert(cachedBody === expectedCached, `${cacheMsg} (cache has ${cachedBody})`);
      }
    }

    // 2d-preload mismatch: skip cache overwrite + trigger registration.update() on mismatched asset hashes in preloaded HTML
    {
      let preloadUpdateCalls = 0, preloadNetHits = 0;
      const preloadMismatchSw = createSw({ fetchImpl: async () => { preloadNetHits++; return htmlRes("<html>should-not-fetch</html>"); } });
      preloadMismatchSw.context.self.registration.update = () => { preloadUpdateCalls++; return Promise.resolve(); };
      const preloadMismatchCache = await preloadMismatchSw.seedCache(cacheName, [["./tracker.html", htmlRes("<html>cached-same-ver</html>")]]);
      const mismatchedPreloadHtml = `<!doctype html><script src="./assets/js/pages/times.min.js?v=${futureTimesHash}"></script>`;
      const { body: mismatchPreloadBody } = await fetchText(preloadMismatchSw, navHtmlUrl, { mode: "navigate", preloadResponse: Promise.resolve(htmlRes(mismatchedPreloadHtml)) });
      const afterMismatchBody = await readCacheBody(preloadMismatchCache, "./tracker.html");
      assert(
        preloadNetHits === 0 && mismatchPreloadBody === mismatchedPreloadHtml && afterMismatchBody === "<html>cached-same-ver</html>" && preloadUpdateCalls === 1,
        `sw.js must serve mismatched e.preloadResponse without extra fetch, preserve existing cache, and trigger registration.update() (netHits=${preloadNetHits}, updateCalls=${preloadUpdateCalls}, cache=${afterMismatchBody})`
      );
    }

    // 2d-ii. Activate broadcasts SW_ACTIVATED with CACHE_VERSION and SKIP_WAITING message calls self.skipWaiting()
    {
      const postedMsgs = [];
      let skipWaitingCalls = 0;
      const lifecycleSw = createSw();
      lifecycleSw.context.self.clients.matchAll = async () => [{ url: `${ORIGIN}/`, postMessage(m) { postedMsgs.push(m); } }];
      lifecycleSw.context.self.skipWaiting = () => { skipWaitingCalls++; return Promise.resolve(); };
      await lifecycleSw.dispatchEvent("activate");
      assert(postedMsgs.some(m => m?.type === "SW_ACTIVATED" && String(m.version) === String(cacheVer)), `sw.js activate must broadcast SW_ACTIVATED with version ${cacheVer} (got ${JSON.stringify(postedMsgs)})`);
      await lifecycleSw.dispatchMessage({ type: "SKIP_WAITING" });
      assert(skipWaitingCalls === 1, `sw.js SKIP_WAITING message must call self.skipWaiting() (got ${skipWaitingCalls})`);
    }

    // 2e. Mid-upgrade mismatch guard: requesting a mismatched ?v=<8-hex> asset activates pendingUpgradeDetected synchronously,
    //     switching unversioned JS and non-detail JSON data to network-first (bypassing stale vN cache) while still falling back offline
    {
      const syncDeferred = createDeferred();
      let syncUpdateCalls = 0;
      const syncFetchLog = [];
      const syncSw = createSw({
        fetchImpl: async (input, init = {}) => {
          const urlStr = typeof input === "string" ? input : input.url;
          syncFetchLog.push({ url: urlStr, cache: init.cache || (typeof input === "object" && input && input.cache) || "default" });
          return urlStr.includes(`?v=${futureTimesHash}`) ? syncDeferred.promise : mkRes(`fresh:${urlStr}`, JS_CT);
        }
      });
      syncSw.context.self.registration.update = () => { syncUpdateCalls++; return Promise.resolve(); };
      const syncCache = await syncSw.store.caches.open(cacheName);
      const syncStateUrl = `${ORIGIN}/assets/js/state.min.js`;
      await syncCache.put(syncStateUrl, mkRes("stale:state:sync", JS_CT));
      const mismatchEv = syncSw.dispatchFetch(`${ORIGIN}/assets/js/pages/times.min.js?v=${futureTimesHash}`);
      assert(syncUpdateCalls === 1, `sw.js must trigger update() synchronously on mismatched ?v=<8-hex> asset (updateCalls=${syncUpdateCalls})`);
      const { body: syncStateBody } = await fetchText(syncSw, syncStateUrl);
      const stateInit = syncFetchLog.find(c => c.url === syncStateUrl);
      assert(syncStateBody === `fresh:${syncStateUrl}` && stateInit?.cache === "no-cache", `sw.js must synchronously activate pendingUpgradeDetected so unversioned state.min.js bypasses stale cache with no-cache (body=${syncStateBody}, cache=${stateInit?.cache})`);
      syncDeferred.resolve(mkRes("fresh:mismatched-times", JS_CT));
      await mismatchEv.responsePromise;
    }

    const staleStateUrl = `${ORIGIN}/assets/js/state.min.js`;
    const staleHomeDataUrl = `${ORIGIN}/data/mafatih_home_index.json`;
    const nextVerAssetUrl = `${ORIGIN}/assets/js/pages/times.min.js?v=${futureTimesHash}`;
    await activeCache.put(staleStateUrl, mkRes(`stale:state:v${cacheVer}`, JS_CT));
    await activeCache.put(staleHomeDataUrl, mkRes(`stale:home:v${cacheVer}`, "application/json"));
    for (const [url, spec] of [
      [nextVerAssetUrl, { expectedBody: `fresh:${nextVerAssetUrl}`, message: `sw.js must fetch newer ?v=${futureTimesHash} asset online` }],
      [staleStateUrl, { expectedBody: `fresh:${staleStateUrl}`, message: `sw.js must serve fresh network state.min.js after observing mismatched ?v=${futureTimesHash} asset online` }],
      [staleHomeDataUrl, { expectedCacheInit: "no-cache", expectedBody: `fresh:${staleHomeDataUrl}`, message: `sw.js must serve fresh network JSON data after observing mismatched ?v=${futureTimesHash} asset online` }],
      [staleStateUrl, { offline: true, expectedBody: `stale:state:v${cacheVer}`, message: "sw.js must still fall back to cached state.min.js when offline during upgrade" }],
      [staleHomeDataUrl, { offline: true, expectedBody: `stale:home:v${cacheVer}`, message: "sw.js must still fall back to cached JSON data when offline during upgrade" }]
    ]) {
      await assertSwFetch(url, spec);
    }

    // 2f. Streaming navigation HTML on cache misses: e.respondWith() must resolve before res.clone().text() and self.registration.update() finish,
    // while e.waitUntil() still caches same-version HTML and skips caching while calling self.registration.update() on version mismatch.
    const encoder = new TextEncoder();
    const createStreamingHtmlResponse = ({ redirected = false, status = 200 } = {}) => {
      let streamController = null;
      const stream = new ReadableStream({
        start(controller) {
          streamController = controller;
        }
      });
      const res = new Response(stream, {
        status,
        headers: { "content-type": "text/html; charset=utf-8" }
      });
      if (redirected) {
        Object.defineProperty(res, "redirected", { value: true, configurable: true });
      }
      return {
        res,
        finish(html) {
          streamController.enqueue(encoder.encode(html));
          streamController.close();
        }
      };
    };

    let nextNavResponse = null;
    let updateCalls = 0;
    let updateDeferred = null;
    const navStreamSandbox = createSw({ fetchImpl: async () => nextNavResponse });
    navStreamSandbox.context.self.registration.update = () => {
      updateCalls++;
      return updateDeferred ? updateDeferred.promise : Promise.resolve();
    };
    const navStreamCache = await navStreamSandbox.store.caches.open(cacheName);
    const navStreamFetch = (navStreamSandbox.listeners.get("fetch") || [])[0];
    assert(typeof navStreamFetch === "function", "sw.js must register a fetch listener for navigation streaming test");

    if (typeof navStreamFetch === "function") {
      const dispatchNavFetch = route => {
        const ev = navStreamSandbox.dispatchFetch(`${ORIGIN}${route}`, {
          mode: "navigate",
          preloadResponse: Promise.resolve(undefined)
        });
        const state = { waitDone: false };
        ev.waitUntilPromise.then(() => { state.waitDone = true; });
        return { ev, state };
      };

      // Same-version cache miss (/calendar): respondWith resolves before HTML body finishes streaming; waitUntil caches it afterward
      const baseCssHash = getExpectedHash8(precacheHashes, "./assets/css/base.min.css") || "00000000";
      const libraryCssHash = getExpectedHash8(precacheHashes, "./assets/css/library.min.css") || "00000000";
      const sameVerStream = createStreamingHtmlResponse();
      const sameVerHtml = `<!doctype html><link rel="stylesheet" href="./assets/css/base.min.css?v=${baseCssHash}"><title>Calendar</title>`;
      nextNavResponse = sameVerStream.res;
      const { ev: sameVerEvent, state: sameVerState } = dispatchNavFetch("/calendar");
      const sameVerRes = await sameVerEvent.responsePromise;
      await new Promise(resolve => setTimeout(resolve, 10));
      assert(sameVerRes.status === 200 && sameVerRes.bodyUsed === false && !sameVerState.waitDone, `sw.js must resolve e.respondWith() before streaming HTML body finishes decoding on same-version cache miss (status=${sameVerRes.status}, bodyUsed=${sameVerRes.bodyUsed}, waitDone=${sameVerState.waitDone})`);
      assert(!(await navStreamCache.match("./calendar.html")), "sw.js must not cache navigation HTML before body version inspection finishes");

      sameVerStream.finish(sameVerHtml);
      const sameVerBody = await sameVerRes.text();
      await sameVerEvent.waitUntilPromise;
      const cachedSameVerBody = await readCacheBody(navStreamCache, "./calendar.html");
      assert(sameVerBody === sameVerHtml && cachedSameVerBody === sameVerHtml && updateCalls === 0, `sw.js must deliver streamed same-version HTML and cache it in e.waitUntil() without calling registration.update() (bodyMatch=${sameVerBody === sameVerHtml}, cacheMatch=${cachedSameVerBody === sameVerHtml}, updateCalls=${updateCalls})`);

      // Version-mismatch cache miss (/library): first asset matches while second asset mismatches; waitUntil triggers update() and skips caching
      const mismatchStream = createStreamingHtmlResponse();
      const mismatchHtml = `<!doctype html><link rel="stylesheet" href="./assets/css/base.min.css?v=${baseCssHash}"><link rel="stylesheet" href="./assets/css/library.min.css?v=${mismatchHash(libraryCssHash)}"><title>Library</title>`;
      nextNavResponse = mismatchStream.res;
      updateDeferred = createDeferred();
      const { ev: mismatchEvent, state: mismatchState } = dispatchNavFetch("/library");
      const mismatchRes = await mismatchEvent.responsePromise;
      await new Promise(resolve => setTimeout(resolve, 10));
      assert(mismatchRes.status === 200 && mismatchRes.bodyUsed === false && updateCalls === 0 && !mismatchState.waitDone, `sw.js must resolve e.respondWith() before res.clone().text() and self.registration.update() on version-mismatch cache miss (status=${mismatchRes.status}, bodyUsed=${mismatchRes.bodyUsed}, updateCalls=${updateCalls}, waitDone=${mismatchState.waitDone})`);

      mismatchStream.finish(mismatchHtml);
      const mismatchBody = await mismatchRes.text();
      await new Promise(resolve => setTimeout(resolve, 20));
      assert(updateCalls === 1 && !mismatchState.waitDone, `sw.js e.waitUntil() must invoke and await self.registration.update() on version mismatch (updateCalls=${updateCalls}, waitDone=${mismatchState.waitDone})`);

      updateDeferred.resolve();
      await mismatchEvent.waitUntilPromise;
      const cachedMismatch = await navStreamCache.match("./library.html");
      assert(mismatchBody === mismatchHtml && !cachedMismatch && mismatchState.waitDone, `sw.js must skip caching version-mismatched HTML while still delivering the response (bodyMatch=${mismatchBody === mismatchHtml}, cached=${Boolean(cachedMismatch)}, waitDone=${mismatchState.waitDone})`);

      // Redirected 200 navigation response (/settings) & Non-200 navigation response (/aml)
      const redirectedRes = htmlRes(`<!doctype html><link rel="stylesheet" href="./assets/css/base.min.css?v=${baseCssHash}"><title>Settings</title>`);
      Object.defineProperty(redirectedRes, "redirected", { value: true, configurable: true });
      for (const navCase of [
        {
          route: "/settings",
          cacheKey: "./settings.html",
          response: redirectedRes,
          check: (res, cached) => res.status === 200 && !res.redirected && Boolean(cached),
          msg: (res, cached) => `sw.js must sanitize redirected navigation responses before returning and still cache same-version HTML (redirected=${res.redirected}, cached=${Boolean(cached)})`
        },
        {
          route: "/aml",
          cacheKey: "./aml.html",
          response: htmlRes("Server Error", 500),
          check: (res, cached) => res.status === 500 && !cached,
          msg: (res, cached) => `sw.js must return non-200 navigation responses without caching (status=${res.status}, cached=${Boolean(cached)})`
        }
      ]) {
        nextNavResponse = navCase.response;
        const { ev } = dispatchNavFetch(navCase.route);
        const res = await ev.responsePromise;
        await ev.waitUntilPromise;
        const cached = await navStreamCache.match(navCase.cacheKey);
        assert(navCase.check(res, cached), navCase.msg(res, cached));
      }
    }

    // 2g. /assets/audio/ cache-on-miss (200 OK), non-caching for 206 Partial Content / non-200, concurrent request coalescing, and quota-error resilience
    {
      let audioFetchCalls = 0;
      const audioFetchUrls = [];
      let audioFetchHandler = async () => mp3Res("mp3-default");
      const audioSandbox = createSw({
        fetchImpl: async (input, init) => {
          audioFetchCalls++;
          const urlStr = typeof input === "string" ? input : input.url;
          audioFetchUrls.push(urlStr);
          return audioFetchHandler(urlStr, input, init);
        }
      });
      // 2g-0. Verify all Adhan MP3 audio assets exist and are genuine full-length recordings (> 500 KB, valid MP3/ID3 header)
      for (const mp3Name of ["adhan-najaf.mp3", "adhan-hijaz.mp3", "adhan-mashhad.mp3"]) {
        const mp3Path = repoPath("assets", "audio", mp3Name);
        assert(existsSync(mp3Path), `Missing Adhan audio asset: assets/audio/${mp3Name}`);
        if (existsSync(mp3Path)) {
          const buf = readFileSync(mp3Path);
          const isId3 = buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33;
          const isMp3Sync = buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
          assert(buf.length >= 500_000, `assets/audio/${mp3Name} must be a genuine full-length Adhan recording (>= 500 KB, got ${buf.length} B)`);
          assert(isId3 || isMp3Sync, `assets/audio/${mp3Name} must start with a valid MP3/ID3 header`);
        }
      }

      const audioCache = await audioSandbox.store.caches.open("amli-audio-v3");
      const audioFetchListener = (audioSandbox.listeners.get("fetch") || [])[0];
      assert(typeof audioFetchListener === "function", "sw.js must register a fetch listener for /assets/audio/ test");

      if (typeof audioFetchListener === "function") {
        // 2g-i. 200 OK audio miss is cached in amli-audio-v3 and warm hit skips network
        const najafUrl = `${ORIGIN}/assets/audio/adhan-najaf.mp3`;
        audioFetchHandler = async () => mp3Res("mp3-najaf");
        const { res: missAudioRes, body: missAudioBody } = await fetchText(audioSandbox, najafUrl, { mode: "no-cors" });
        const cachedAudioBody = await readCacheBody(audioCache, najafUrl);
        assert(missAudioRes.status === 200 && missAudioBody === "mp3-najaf" && audioFetchCalls === 1 && cachedAudioBody === "mp3-najaf", `sw.js must cache 200 OK /assets/audio/ miss into amli-audio-v3 (status=${missAudioRes.status}, fetchCalls=${audioFetchCalls}, cachedBody=${cachedAudioBody})`);

        const { res: warmAudioRes, body: warmAudioBody } = await fetchText(audioSandbox, najafUrl, { mode: "no-cors" });
        assert(warmAudioRes.status === 200 && warmAudioBody === "mp3-najaf" && audioFetchCalls === 1, `sw.js must serve cached /assets/audio/ warm hit with 0 network fetches (fetchCalls=${audioFetchCalls})`);

        // 2g-ii. Redirected 200 OK audio response is sanitized before caching
        const hijazUrl = `${ORIGIN}/assets/audio/adhan-hijaz.mp3`;
        audioFetchHandler = async () => {
          const r = mp3Res("mp3-hijaz");
          Object.defineProperty(r, "redirected", { value: true, configurable: true });
          return r;
        };
        const redirAudioRes = await audioSandbox.dispatchFetch(hijazUrl, { mode: "no-cors", wait: true });
        const cachedHijaz = await audioCache.match(hijazUrl);
        assert(redirAudioRes.status === 200 && !redirAudioRes.redirected && Boolean(cachedHijaz) && !cachedHijaz.redirected, `sw.js must sanitize redirected 200 OK audio responses before caching (resRedirected=${redirAudioRes.redirected}, cached=${Boolean(cachedHijaz)})`);

        // 2g-iii. 206 Partial Content and non-200 audio responses must NOT be cached
        for (const [label, url, handler, opts, expectedStatus, expectedBody] of [
          ["206 Partial Content", `${ORIGIN}/assets/audio/adhan-mashhad.mp3`, async () => mp3Res("partial-bytes", 206, { "content-range": "bytes 0-12/87684" }), { mode: "no-cors", headers: { range: "bytes=0-12" } }, 206, "partial-bytes"],
          ["non-200", `${ORIGIN}/assets/audio/adhan-missing.mp3`, async () => mkRes("Server Error", "", 500), { mode: "no-cors" }, 500, null]
        ]) {
          audioFetchHandler = handler;
          const res = await audioSandbox.dispatchFetch(url, { ...opts, wait: true });
          const cached = await audioCache.match(url);
          assert(res.status === expectedStatus && (expectedBody === null || (await res.text()) === expectedBody) && !cached, `sw.js must not cache ${label} audio responses (status=${res.status}, cached=${Boolean(cached)})`);
        }

        // 2g-iv. Concurrent uncached requests for the same /assets/audio/ URL coalesce into 1 network fetch
        const coalesceUrl = `${ORIGIN}/assets/audio/adhan-coalesce.mp3`;
        const coalesceDeferred = createDeferred();
        const fetchesBeforeCoalesce = audioFetchCalls;
        audioFetchHandler = async () => { await coalesceDeferred.promise; return mp3Res("mp3-coalesced"); };
        const [concurrentEv1, concurrentEv2] = [audioSandbox.dispatchFetch(coalesceUrl, { mode: "no-cors" }), audioSandbox.dispatchFetch(coalesceUrl, { mode: "no-cors" })];
        await new Promise(resolve => setTimeout(resolve, 10));
        coalesceDeferred.resolve();
        const [concurrentRes1, concurrentRes2] = await Promise.all([concurrentEv1.responsePromise, concurrentEv2.responsePromise]);
        await Promise.all([concurrentEv1.waitUntilPromise, concurrentEv2.waitUntilPromise]);
        const [concurrentBody1, concurrentBody2] = await Promise.all([concurrentRes1.text(), concurrentRes2.clone().text()]);
        const cachedCoalesced = await audioCache.match(coalesceUrl);
        assert(audioFetchCalls === fetchesBeforeCoalesce + 1 && concurrentRes1.status === 200 && concurrentRes2.status === 200 && concurrentBody1 === "mp3-coalesced" && concurrentBody2 === "mp3-coalesced" && Boolean(cachedCoalesced), `sw.js must coalesce concurrent uncached /assets/audio/ fetches into 1 network fetch (deltaFetches=${audioFetchCalls - fetchesBeforeCoalesce}, cached=${Boolean(cachedCoalesced)})`);

        // 2g-v. Cache Storage quota error inside e.waitUntil must not interrupt 200 OK playback
        let quotaPutAttempts = 0;
        const quotaSandbox = createSw({
          store: {
            caches: {
              async open() { return { async match() { return undefined; }, async put() { quotaPutAttempts++; throw new Error("QuotaExceededError"); }, async delete() { return false; } }; },
              async keys() { return []; },
              async delete() { return false; }
            }
          },
          fetchImpl: async () => mp3Res("mp3-quota")
        });
        const { res: quotaRes, body: quotaBody } = await fetchText(quotaSandbox, `${ORIGIN}/assets/audio/adhan-quota.mp3`, { mode: "no-cors" });
        assert(quotaRes.status === 200 && quotaBody === "mp3-quota" && quotaPutAttempts === 1, `sw.js must catch Cache Storage quota errors in e.waitUntil without interrupting audio playback (status=${quotaRes.status}, body=${quotaBody}, putAttempts=${quotaPutAttempts})`);

        // 2g-vi. Audio Range synthesis: warm hits, open-ended, suffix, 416 unsatisfiable, malformed/multi-range fallback, and 200 miss + coalesced Range slicing
        const rangeBytes = new Uint8Array(2048);
        for (let i = 0; i < rangeBytes.length; i++) rangeBytes[i] = i & 0xff;
        const rangeUrl = `${ORIGIN}/assets/audio/adhan-range.mp3`;
        await audioCache.put(rangeUrl, mp3Res(rangeBytes, 200, { "content-encoding": "gzip" }));
        const fetchesBeforeWarmRange = audioFetchCalls;

        for (const [rangeHeader, expCR, expLen, firstByte, lastByte, checkNoEnc] of [
          ["bytes=0-1023", "bytes 0-1023/2048", 1024, 0, 1023 & 0xff, true],
          ["bytes=0-", "bytes 0-2047/2048", 2048, null, null, false],
          ["bytes=1500-", "bytes 1500-2047/2048", 548, 1500 & 0xff, 2047 & 0xff, false],
          ["bytes=-256", "bytes 1792-2047/2048", 256, 1792 & 0xff, 2047 & 0xff, false]
        ]) {
          const r = await audioSandbox.dispatchFetch(rangeUrl, { headers: { range: rangeHeader }, wait: true });
          const buf = new Uint8Array(await r.arrayBuffer());
          assert(r.status === 206 && r.headers.get("content-range") === expCR && r.headers.get("content-length") === String(expLen) && r.headers.get("accept-ranges") === "bytes" && (!checkNoEnc || !r.headers.has("content-encoding")) && buf.length === expLen && (firstByte === null || (buf[0] === firstByte && buf[expLen - 1] === lastByte)) && audioFetchCalls === fetchesBeforeWarmRange, `sw.js must synthesize 206 for warm ${rangeHeader} (status=${r.status}, cr=${r.headers.get("content-range")}, len=${buf.length})`);
        }

        // Unsatisfiable ranges -> 416 Range Not Satisfiable with Content-Range: bytes */2048
        for (const badRange of ["bytes=2048-2100", "bytes=500-100", "bytes=-0"]) {
          const r416 = await audioSandbox.dispatchFetch(rangeUrl, { headers: { range: badRange }, wait: true });
          assert(r416.status === 416 && r416.headers.get("content-range") === "bytes */2048" && r416.headers.get("accept-ranges") === "bytes", `sw.js must return 416 with Content-Range: bytes */2048 for unsatisfiable range '${badRange}' (status=${r416.status}, cr=${r416.headers.get("content-range")})`);
        }

        // Malformed and multi-range headers -> full 200 OK with Accept-Ranges: bytes
        for (const fallbackRange of ["items=0-10", "bytes=abc", "bytes=-", "bytes=0-10, 20-30"]) {
          const r200 = await audioSandbox.dispatchFetch(rangeUrl, { headers: { range: fallbackRange }, wait: true });
          const r200Buf = new Uint8Array(await r200.arrayBuffer());
          assert(r200.status === 200 && r200.headers.get("accept-ranges") === "bytes" && r200Buf.length === 2048, `sw.js must return full 200 OK with Accept-Ranges: bytes for malformed/multi-range '${fallbackRange}' (status=${r200.status}, ar=${r200.headers.get("accept-ranges")}, len=${r200Buf.length})`);
        }

        // Cache miss on Range-capable origin (returns 206 if Range/If-Range is forwarded, 200 OK when stripped) + concurrent coalesced waiter with distinct Range headers
        const missRangeUrl = `${ORIGIN}/assets/audio/adhan-range-miss.mp3`;
        const missRangeDeferred = createDeferred();
        const fetchesBeforeMissRange = audioFetchCalls;
        let sawRangeOnMiss = false;
        let sawIfRangeOnMiss = false;
        audioFetchHandler = async (req, init) => {
          const reqHeaders = init?.headers ? new Headers(init.headers) : (req?.headers ? new Headers(req.headers) : new Headers());
          if (reqHeaders.has("range")) sawRangeOnMiss = true;
          if (reqHeaders.has("if-range")) sawIfRangeOnMiss = true;
          await missRangeDeferred.promise;
          if (reqHeaders.has("range") || reqHeaders.has("if-range")) {
            return mp3Res(rangeBytes.slice(0, 1024), 206, { "content-range": "bytes 0-1023/2048" });
          }
          return mp3Res(rangeBytes, 200);
        };
        const missEv1 = audioSandbox.dispatchFetch(missRangeUrl, { headers: { range: "bytes=0-1023", "if-range": "\"etag-v1\"" } });
        const missEv2 = audioSandbox.dispatchFetch(missRangeUrl, { headers: { range: "bytes=-128" } });
        await new Promise(resolve => setTimeout(resolve, 10));
        missRangeDeferred.resolve();
        const [missRes1, missRes2] = await Promise.all([missEv1.responsePromise, missEv2.responsePromise]);
        await Promise.all([missEv1.waitUntilPromise, missEv2.waitUntilPromise]);
        const [missBuf1, missBuf2] = await Promise.all([
          missRes1.arrayBuffer().then(b => new Uint8Array(b)),
          missRes2.arrayBuffer().then(b => new Uint8Array(b))
        ]);
        const cachedFullMiss = await audioCache.match(missRangeUrl);
        const cachedFullLen = cachedFullMiss ? (await cachedFullMiss.clone().arrayBuffer()).byteLength : 0;
        assert(!sawRangeOnMiss && !sawIfRangeOnMiss && audioFetchCalls === fetchesBeforeMissRange + 1 && missRes1.status === 206 && missRes1.headers.get("content-range") === "bytes 0-1023/2048" && missBuf1.length === 1024 && missRes2.status === 206 && missRes2.headers.get("content-range") === "bytes 1920-2047/2048" && missBuf2.length === 128 && cachedFullLen === 2048, `sw.js must strip Range/If-Range on audio cache miss, cache full 200 OK (2048B) in amli-audio-v3, and coalesce concurrent Range waits (sawRange=${sawRangeOnMiss}, sawIfRange=${sawIfRangeOnMiss}, fetches=${audioFetchCalls - fetchesBeforeMissRange}, s1=${missRes1.status}/${missBuf1.length}, s2=${missRes2.status}/${missBuf2.length}, cachedLen=${cachedFullLen})`);

        // 2-byte bytes=0-1 probe must slice via Blob.slice() without calling arrayBuffer() on cached audio response
        let cachedArrayBufferCalls = 0;
        const probeUrl = `${ORIGIN}/assets/audio/adhan-blob-probe.mp3`;
        const origAudioMatch = audioCache.match.bind(audioCache);
        await audioCache.put(probeUrl, mp3Res(rangeBytes, 200));
        await withPatched(audioCache, {
          match: async req => {
            const hit = await origAudioMatch(req);
            if (hit && (typeof req === "string" ? req : req?.url) === probeUrl) {
              hit.arrayBuffer = async () => { cachedArrayBufferCalls++; throw new Error("buildAudioRangeResponse must not call arrayBuffer()"); };
            }
            return hit;
          }
        }, async () => {
          const probeRes = await audioSandbox.dispatchFetch(probeUrl, { headers: { range: "bytes=0-1" }, wait: true });
          const probeBuf = new Uint8Array(await probeRes.arrayBuffer());
          assert(cachedArrayBufferCalls === 0 && probeRes.status === 206 && probeRes.headers.get("content-range") === "bytes 0-1/2048" && probeRes.headers.get("content-length") === "2" && probeBuf.length === 2 && probeBuf[0] === rangeBytes[0] && probeBuf[1] === rangeBytes[1], `sw.js buildAudioRangeResponse must slice cached audio with Blob.slice() without calling arrayBuffer() (abCalls=${cachedArrayBufferCalls}, status=${probeRes.status}, cr=${probeRes.headers.get("content-range")}, len=${probeBuf.length})`);
        });

        // Bounded active-clip Blob reuse: blob() runs once across sequential & concurrent Range requests, evicts on clip switch, and invalidates after cache deletion
        {
          const clipAUrl = `${ORIGIN}/assets/audio/adhan-reuse-a.mp3`;
          const clipBUrl = `${ORIGIN}/assets/audio/adhan-reuse-b.mp3`;
          const clipABytes = new Uint8Array(4096);
          const clipBBytes = new Uint8Array(4096);
          for (let i = 0; i < 4096; i++) {
            clipABytes[i] = (i * 3) & 0xff;
            clipBBytes[i] = (i * 7 + 1) & 0xff;
          }
          const reuseStore = createMockCaches({ stateful: true, origin: ORIGIN });
          const blobCallsByUrl = { [clipAUrl]: 0, [clipBUrl]: 0 };
          let bodyCancelCalls = 0;
          const instrumentedReuseCaches = {
            async open(name) {
              const inner = await reuseStore.caches.open(name);
              return {
                async match(req, opts) {
                  const hit = await inner.match(req, opts);
                  const u = typeof req === "string" ? req : req?.url;
                  if (hit && (u === clipAUrl || u === clipBUrl)) {
                    const origBlob = hit.blob.bind(hit);
                    hit.blob = async () => { blobCallsByUrl[u]++; return origBlob(); };
                    if (hit.body && typeof hit.body.cancel === "function") {
                      const origCancel = hit.body.cancel.bind(hit.body);
                      hit.body.cancel = (...args) => { bodyCancelCalls++; return origCancel(...args); };
                    }
                  }
                  return hit;
                },
                put: (req, res) => inner.put(req, res),
                delete: (req, opts) => inner.delete(req, opts),
                keys: () => inner.keys()
              };
            },
            keys: () => reuseStore.caches.keys(),
            delete: k => reuseStore.caches.delete(k)
          };
          let reuseFetchCalls = 0;
          const reuseSandbox = createSw({
            store: { caches: instrumentedReuseCaches },
            fetchImpl: async () => {
              reuseFetchCalls++;
              return mp3Res(clipABytes, 200, { etag: '"clip-a-v1"', "content-length": "4096" });
            }
          });
          const reuseAudioCache = await reuseStore.caches.open("amli-audio-v3");
          await reuseAudioCache.put(clipAUrl, mp3Res(clipABytes, 200, { etag: '"clip-a-v1"', "content-length": "4096" }));
          await reuseAudioCache.put(clipBUrl, mp3Res(clipBBytes, 200, { etag: '"clip-b-v1"', "content-length": "4096" }));

          // Sequential + concurrent Range requests for clip A must materialize blob() only once
          const [c1, c2, c3] = await Promise.all([
            reuseSandbox.dispatchFetch(clipAUrl, { headers: { range: "bytes=0-511" }, wait: true }),
            reuseSandbox.dispatchFetch(clipAUrl, { headers: { range: "bytes=512-1023" }, wait: true }),
            reuseSandbox.dispatchFetch(clipAUrl, { headers: { range: "bytes=1024-1535" }, wait: true })
          ]);
          const seqRes = await reuseSandbox.dispatchFetch(clipAUrl, { headers: { range: "bytes=2048-2559" }, wait: true });
          const [b1, b2, b3, b4] = await Promise.all([c1, c2, c3, seqRes].map(r => r.arrayBuffer().then(b => new Uint8Array(b))));
          assert(
            blobCallsByUrl[clipAUrl] === 1 && bodyCancelCalls >= 3 &&
            c1.status === 206 && b1.length === 512 && b1[0] === clipABytes[0] &&
            c2.status === 206 && b2.length === 512 && b2[0] === clipABytes[512] &&
            c3.status === 206 && b3.length === 512 && b3[0] === clipABytes[1024] &&
            seqRes.status === 206 && b4.length === 512 && b4[0] === clipABytes[2048],
            `sw.js must reuse one active-clip Blob across concurrent & sequential Range requests (blobCallsA=${blobCallsByUrl[clipAUrl]}, cancels=${bodyCancelCalls})`
          );

          // Switching to clip B evicts clip A (capped at 1 clip), so returning to clip A re-materializes once
          const rB = await reuseSandbox.dispatchFetch(clipBUrl, { headers: { range: "bytes=0-255" }, wait: true });
          const bB = new Uint8Array(await rB.arrayBuffer());
          const rA2 = await reuseSandbox.dispatchFetch(clipAUrl, { headers: { range: "bytes=0-255" }, wait: true });
          const bA2 = new Uint8Array(await rA2.arrayBuffer());
          assert(
            blobCallsByUrl[clipBUrl] === 1 && blobCallsByUrl[clipAUrl] === 2 &&
            bB.length === 256 && bB[0] === clipBBytes[0] &&
            bA2.length === 256 && bA2[0] === clipABytes[0],
            `sw.js active-clip Blob cache must evict prior clip on clip switch (blobCallsA=${blobCallsByUrl[clipAUrl]}, blobCallsB=${blobCallsByUrl[clipBUrl]})`
          );

          // Deleting clip A from AUDIO_CACHE_NAME invalidates active-clip Blob on cache miss
          await reuseAudioCache.delete(clipAUrl);
          const missAfterDel = await reuseSandbox.dispatchFetch(clipAUrl, { headers: { range: "bytes=0-127" }, wait: true });
          assert(reuseFetchCalls === 1 && missAfterDel.status === 206 && missAfterDel.headers.get("content-range") === "bytes 0-127/4096", `sw.js must refetch & serve fresh 206 after cache deletion invalidates active-clip Blob (fetches=${reuseFetchCalls}, status=${missAfterDel.status})`);
        }
      }
    }
  }

  // 4. Detail cache ownership delegation: controlled pages delegate to sw.js (0 page cache.put / cache.match),
  // uncontrolled pages use 1 memoized caches.open + skipCacheMatch, and clearOfflineLibraryPack resets the handle.
  {
    const sampleData = [{ id: 0 }, { id: 50 }, { id: 100 }];
    const sampleSources = new Map([["s1", { id: "s1", title: "Source 1" }]]);
    const samplePayloadFor = url => String(url).includes("mafatih_index") ? [{ id: 0, title: "عمل" }] : { "0": { arabic_text: "ok", citations: [{ source_id: "s1" }] } };
    const makeMockResponse = (payload, onCancel = null) => ({
      ok: true,
      status: 200,
      body: { cancel: async () => { if (typeof onCancel === "function") onCancel(); } },
      clone() { return makeMockResponse(payload); },
      async json() { return payload; }
    });

    // 4a. Controlled page: sw.js owns all 4 combined chunk + index cache.put calls; page does 0 put, 0 match, <=1 open
    let swPutCount = 0;
    let bodyCancelCount = 0;
    const recordedHashes = new Set();
    await withOfflinePackEnv(
      {
        data: sampleData,
        sourcesById: sampleSources,
        navigator: { serviceWorker: createMockServiceWorker() },
        fetch: async (url, _opts, controlled) => {
          const s = String(url);
          const res = makeMockResponse(samplePayloadFor(s), () => { bodyCancelCount += 1; });
          if (s.includes("/data/details/") || s.includes("/data/mafatih_index.json")) {
            swPutCount += 1;
            if (!controlled.store.has(DETAIL_CACHE_NAME)) controlled.store.set(DETAIL_CACHE_NAME, new Map());
            controlled.store.get(DETAIL_CACHE_NAME).set(s, res.clone());
          }
          return res;
        },
        coreHooks: { recordManifestFileHash: key => recordedHashes.add(key) }
      },
      async controlled => {
        const packRes = await downloadOfflineLibraryPack();
        assert(packRes.complete === true, `Controlled downloadOfflineLibraryPack failed: ${JSON.stringify(packRes)}`);
        assert(swPutCount === 4 && controlled.stats.put === 0 && controlled.stats.match === 0 && controlled.stats.open <= 1, `Controlled page cache stats mismatch (swPut=${swPutCount}, put=${controlled.stats.put}, match=${controlled.stats.match}, open=${controlled.stats.open})`);
        assert(bodyCancelCount === 4 && recordedHashes.size === 4 && recordedHashes.has("mafatih_index.json"), `Controlled cacheOnly loads expected 4 body cancels & 4 manifest hashes (cancels=${bodyCancelCount}, hashes=${recordedHashes.size})`);
      }
    );

    // 4b. Uncontrolled page: 1 memoized caches.open, 0 pre-fetch cache.match, 4 page cache.put (incl. mafatih_index.json), and clear resets handle
    await withOfflinePackEnv(
      {
        data: sampleData,
        sourcesById: sampleSources,
        fetch: async url => jsonResponse(samplePayloadFor(url))
      },
      async uncontrolled => {
        const packRes1 = await downloadOfflineLibraryPack();
        assert(packRes1.complete === true && uncontrolled.stats.open === 1 && uncontrolled.stats.match === 0 && uncontrolled.stats.put === 4, `Uncontrolled download mismatch (complete=${packRes1.complete}, open=${uncontrolled.stats.open}, match=${uncontrolled.stats.match}, put=${uncontrolled.stats.put})`);
        assert(uncontrolled.store.get(DETAIL_CACHE_NAME)?.has("./data/mafatih_index.json"), "Uncontrolled downloadOfflineLibraryPack must store ./data/mafatih_index.json in DETAIL_CACHE_NAME");

        await clearOfflineLibraryPack();
        assert(uncontrolled.stats.delete === 1, `clearOfflineLibraryPack expected 1 caches.delete call, got ${uncontrolled.stats.delete}`);
        uncontrolled.stats.open = 0;
        uncontrolled.stats.put = 0;
        const packRes2 = await downloadOfflineLibraryPack();
        assert(packRes2.complete === true && uncontrolled.stats.open === 1 && uncontrolled.stats.put === 4, `Post-clear download mismatch (complete=${packRes2.complete}, open=${uncontrolled.stats.open}, put=${uncontrolled.stats.put})`);
      }
    );

    // 4c. preInspected reuse skips duplicate inspectCachedBuckets scan (0 caches.has, 0 IDB key reads),
    // and stale bucket or stale mafatih_index.json discovered during overlapping catalog hydration is downloaded in a delta pass.
    let idbKeyReads = 0;
    const staleBucketSet = new Set();
    const fetchedUrls = [];
    const fetchedOpts = [];
    await withOfflinePackEnv(
      {
        data: sampleData,
        sourcesById: sampleSources,
        fetch: async (url, opts = {}) => {
          const s = String(url);
          fetchedUrls.push(s);
          fetchedOpts.push({ url: s, cache: opts?.cache || "default" });
          return jsonResponse(samplePayloadFor(s));
        },
        coreHooks: {
          isManifestFileStale: key => staleBucketSet.has(key),
          recordManifestFileHash: key => staleBucketSet.delete(key),
          readCachedDetailKeysFromIdb: async () => { idbKeyReads += 1; return []; }
        }
      },
      async pipelined => {
        const buckets = [0, 1, 2];
        const preInspected = await inspectCachedBuckets(buckets);
        assert(idbKeyReads === 1 && preInspected.indexCached === false, `Initial inspectCachedBuckets mismatch (idbReads=${idbKeyReads}, indexCached=${preInspected.indexCached})`);
        pipelined.stats.has = 0;
        idbKeyReads = 0;
        fetchedUrls.length = 0;
        fetchedOpts.length = 0;

        const firstPass = await downloadOfflineLibraryPack({ buckets, preInspected });
        assert(firstPass.complete === true && pipelined.stats.has === 0 && idbKeyReads === 0, `Pipelined pass mismatch (complete=${firstPass.complete}, has=${pipelined.stats.has}, idb=${idbKeyReads})`);
        assert(fetchedUrls.filter(u => u.includes("/data/details/")).length === 3 && fetchedUrls.some(u => u.includes("/data/mafatih_index.json")), `Initial offline pack download must fetch 3 combined chunks + mafatih_index.json`);
        assert((await inspectCachedBuckets(buckets)).indexCached === true, "inspectCachedBuckets must report indexCached=true after download");

        staleBucketSet.add("details/chunk_1.json");
        state.offlinePack.cachedBuckets.delete(1);
        fetchedUrls.length = 0;
        fetchedOpts.length = 0;
        const deltaPass = await downloadOfflineLibraryPack({ buckets });
        assert(deltaPass.complete === true && fetchedUrls.some(u => u.includes("details/chunk_1.json")) && !fetchedUrls.some(u => u.includes("details/chunk_0.json")) && !fetchedUrls.some(u => u.includes("mafatih_index.json")), `Delta pass must fetch only newly stale bucket 1 detail chunk (fetched: ${fetchedUrls.join(", ")})`);

        staleBucketSet.add("mafatih_index.json");
        assert((await inspectCachedBuckets(buckets)).indexCached === false, "inspectCachedBuckets must report indexCached=false when mafatih_index.json is stale");
        fetchedUrls.length = 0;
        fetchedOpts.length = 0;
        const indexDeltaPass = await downloadOfflineLibraryPack({ buckets });
        const indexReloadCall = fetchedOpts.find(c => c.url.includes("mafatih_index.json"));
        assert(indexDeltaPass.complete === true && Boolean(indexReloadCall) && indexReloadCall.cache === "reload", `Stale mafatih_index.json must be re-fetched with cache: 'reload' (got ${JSON.stringify(indexReloadCall)})`);
      }
    );

    // 4d. In-memory citation reuse (0 chunk fetches), manifest-driven ensureCitationsLoaded({ all: true }) across all 143 chunks,
    //     and downloadOfflineLibraryPack concurrency = 10 (> 3 in-flight).
    {
      assert(OFFLINE_CHUNK_CONCURRENCY === 10, `OFFLINE_CHUNK_CONCURRENCY must be 10 (got ${OFFLINE_CHUNK_CONCURRENCY})`);

      const hadDetail58 = itemDetailCache.has(58);
      const prevDetail58 = itemDetailCache.get(58);
      const inMemFetched = [];
      await withMockEnv({
        state: ["sourcesCatalog", "citationsLoaded", "citationsById", "catalogManifest", "dataLoaded"],
        cleanup: () => {
          if (hadDetail58) itemDetailCache.set(58, prevDetail58);
          else itemDetailCache.delete(58);
        }
      }, async () => {
        itemDetailCache.set(58, {
          id: 58,
          title: "دعاء كميل",
          verification_status: "verified",
          citations: [{ source_id: "misbah_al_mutahajjid", page: 12 }]
        });
        await withOfflinePackEnv(
          {
            data: [],
            sourcesById: new Map(),
            fetch: async url => {
              const s = String(url);
              inMemFetched.push(s);
              if (s.includes("sources_catalog.json")) {
                return jsonResponse([{ source_id: "misbah_al_mutahajjid", book_title: "مصباح المتهجد", author: "الشيخ الطوسي" }]);
              }
              return jsonResponse({});
            },
            coreHooks: { isManifestFileStale: () => false }
          },
          async () => {
            state.sourcesCatalog = [];
            state.citationsById = null;
            state.citationsLoaded = false;
            const res = await ensureCitationsLoaded({ itemId: 58, refresh: false });
            assert(res.complete === true && res.sourcesLoaded === true && res.failedBuckets.length === 0, `In-memory citation reuse must succeed without chunk fetch (res=${JSON.stringify(res)})`);
            assert(inMemFetched.some(u => u.includes("sources_catalog.json")) && !inMemFetched.some(u => u.includes("details/chunk_")), `In-memory citation reuse must fetch only sources_catalog.json and zero detail chunks (fetched=${inMemFetched.join(", ")})`);
            assert(Array.isArray(state.citationsById?.["58"]?.citations) && state.citationsById["58"].citations.length === 1, "In-memory citation reuse must seed state.citationsById['58']");
          }
        );

        // Manifest-driven ensureCitationsLoaded({ all: true }) covering all 143 chunks at concurrency 10
        const manifestFiles = Object.fromEntries(Array.from({ length: 143 }, (_, i) => [`details/chunk_${i}.json`, `h${i}`]));
        const chunkBucketsFetched = new Set();
        const allConc = runTrackedConcurrency("ensureCitationsLoaded({ all: true })");
        await withOfflinePackEnv(
          {
            data: [],
            sourcesById: new Map(),
            fetch: async url => {
              const s = String(url);
              if (s.includes("catalog_manifest.json")) return jsonResponse({ version: 1, files: manifestFiles });
              if (s.includes("sources_catalog.json")) return jsonResponse([{ source_id: "misbah_al_mutahajjid", book_title: "مصباح المتهجد" }]);
              const m = /details\/chunk_(\d+)\.json/.exec(s);
              if (m) {
                const b = Number(m[1]);
                chunkBucketsFetched.add(b);
                await allConc.track(1);
                return jsonResponse({ [String(b * 5)]: { verification_status: "verified", citations: [{ source_id: "misbah_al_mutahajjid" }] } });
              }
              return jsonResponse({});
            },
            coreHooks: { isManifestFileStale: () => false }
          },
          async () => {
            Object.assign(state, { dataLoaded: false, catalogManifest: null, sourcesCatalog: [], citationsById: null, citationsLoaded: false });
            const allRes = await ensureCitationsLoaded({ all: true, refresh: false });
            assert(allRes.complete === true && state.citationsLoaded === true && chunkBucketsFetched.size === 143, `ensureCitationsLoaded({ all: true }) must cover all 143 manifest chunks (complete=${allRes.complete}, citationsLoaded=${state.citationsLoaded}, fetched=${chunkBucketsFetched.size})`);
            allConc.assertBounded();
          }
        );

        // downloadOfflineLibraryPack concurrency = 10
        const packConc = runTrackedConcurrency("downloadOfflineLibraryPack");
        const packBuckets = Array.from({ length: 16 }, (_, i) => i);
        await withOfflinePackEnv(
          {
            data: packBuckets.map(b => ({ id: b * 5 })),
            sourcesById: sampleSources,
            fetch: async url => {
              const s = String(url);
              if (s.includes("details/chunk_")) await packConc.track(2);
              return jsonResponse(samplePayloadFor(s));
            }
          },
          async () => {
            const packRes = await downloadOfflineLibraryPack({ buckets: packBuckets });
            packConc.assertBounded(packRes.complete === true);
          }
        );
      });
    }
  }

  // 5. Behavioral tests: favicon.svg immutable caching, /data/details/ combined chunk routing to DETAIL_CACHE_NAME,
  //    release-upgrade persistence, and end-to-end Offline Library Pack durability.
  {
    let deedOffline = false;
    const deedSandbox = createSw({
      fetchImpl: async input => {
        const urlStr = typeof input === "string" ? input : input.url;
        if (deedOffline) throw new Error("Network offline");
        if (urlStr.endsWith("/assets/icons/favicon.svg")) return mkRes('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"></svg>', "image/svg+xml");
        if (urlStr.endsWith("/data/details/chunk_2.json")) {
          return jsonResponse({
            "58": { id: 58, title: "دعاء كميل", arabic_text: "اللهم إني أسألك", verification_status: "verified", citations: [{ source_id: "misbah_al_mutahajjid" }] }
          });
        }
        return mkRes("not found", "", 404);
      }
    });

    // 5a. favicon.svg routes to STATIC_IMMUTABLE_CACHE (amli-static-v2), not release cache
    const faviconUrl = `${ORIGIN}/assets/icons/favicon.svg`;
    const favRes = await deedSandbox.dispatchFetch(faviconUrl, { wait: true });
    assert(favRes.status === 200, `favicon.svg fetch must return 200 (got ${favRes.status})`);
    const immutableCache = await deedSandbox.store.caches.open("amli-static-v2");
    const releaseCache = await deedSandbox.store.caches.open(cacheName);
    assert(Boolean(await immutableCache.match(faviconUrl)) && !(await releaseCache.match(faviconUrl)), "favicon.svg must be cached in amli-static-v2 (STATIC_IMMUTABLE_CACHE) and not in release CACHE_NAME");
    deedOffline = true;
    const favOfflineRes = await deedSandbox.dispatchFetch(faviconUrl, { wait: true });
    assert(favOfflineRes.status === 200, `favicon.svg must be served from amli-static-v2 offline (got ${favOfflineRes.status})`);

    // 5b. /data/details/chunk_2.json routes to DETAIL_CACHE_NAME and survives CACHE_NAME release upgrade,
    //     while legacy /data/deeds/ and /data/citations/ entries are evicted on activate
    deedOffline = false;
    const chunk2Url = `${ORIGIN}/data/details/chunk_2.json`;
    const chunk2Res = await deedSandbox.dispatchFetch(chunk2Url, { wait: true });
    assert(chunk2Res.status === 200, `/data/details/chunk_2.json fetch must return 200 (got ${chunk2Res.status})`);
    const legacyDeedUrl = `${ORIGIN}/data/deeds/10.json`;
    const legacyCitUrl = `${ORIGIN}/data/citations/chunk_0.json`;
    const detailCache = await deedSandbox.seedCache(DETAIL_CACHE_NAME, [
      [legacyDeedUrl, jsonResponse({ id: 10 })],
      [legacyCitUrl, jsonResponse({ "10": { citations: [] } })]
    ]);
    assert(Boolean(await detailCache.match(chunk2Url)) && !(await releaseCache.match(chunk2Url)), `/data/details/chunk_2.json must be stored in ${DETAIL_CACHE_NAME} and not in ${cacheName}`);

    await activateSw(bumpSwCacheName(swSrc, cacheName, `amli-v${cacheVer + 1}`), deedSandbox.store);
    const remainingCaches = await deedSandbox.store.caches.keys();
    assert(!remainingCaches.includes(cacheName) && remainingCaches.includes(DETAIL_CACHE_NAME), `Release upgrade activate must delete ${cacheName} while preserving ${DETAIL_CACHE_NAME} (remaining: ${remainingCaches.join(", ")})`);
    const upgradedDetailCache = await deedSandbox.store.caches.open(DETAIL_CACHE_NAME);
    assert(Boolean(await upgradedDetailCache.match(chunk2Url)), "/data/details/chunk_2.json must survive release upgrade in DETAIL_CACHE_NAME");
    assert(!(await upgradedDetailCache.match(legacyDeedUrl)) && !(await upgradedDetailCache.match(legacyCitUrl)), "Legacy /data/deeds/ and /data/citations/ entries must be evicted on activate");
  }

  // 5c. End-to-end Offline Library Pack durability through SW before and after release upgrade
  {
    let e2eOffline = false;
    const fullIndexRows = [
      { id: 190, title: "دعاء يوم عرفة", type: "أدعية", book: "الباب الثاني" },
      { id: 191, title: "دعاء غير موجود في الرئيسية", type: "أدعية", book: "الباب الثاني" }
    ];
    const sourcesRows = [
      {
        source_id: "iqbal_al_amal",
        book_title: "إقبال الأعمال",
        author: "السيد ابن طاووس",
        edition: "تحقيق القيومي",
        source_tier: "primary"
      }
    ];
    const combinedChunk7 = {
      "190": {
        id: 190,
        title: "دعاء يوم عرفة",
        arabic_text: "الحمد لله الذي ليس لقضائه دافع",
        book: "الباب الثاني",
        part: "ذي الحجة",
        subtemporal: "يوم عرفة • التاسع من ذي الحجة",
        execution_window: {
          recurrence: "hijri_date",
          label_ar: "سنوي • يوم عرفة من الزوال حتى الغروب"
        },
        verification_status: "verified",
        citations: [{ source_id: "iqbal_al_amal", narrator: "بشر وبشير", narrator_specificity: "specific" }]
      },
      "191": {
        id: 191,
        title: "دعاء غير موجود في الرئيسية",
        arabic_text: "نص عمل ١٩١ الكامل",
        book: "الباب الثاني",
        part: "ذي الحجة",
        subtemporal: "أعمال عشر ذي الحجة",
        execution_window: {
          recurrence: "hijri_date",
          label_ar: "سنوي • عشر ذي الحجة"
        },
        verification_status: "verified",
        citations: [{ source_id: "iqbal_al_amal", narrator: "بشر وبشير", narrator_specificity: "specific" }]
      }
    };

    const e2eOriginFetch = async input => {
      const urlStr = typeof input === "string" ? input : input.url;
      if (e2eOffline) throw new Error("Network offline");
      if (urlStr.includes("timing_windows.json") || urlStr.includes("offline_fallback_cities.json")) return mkRes("Not Found", "", 404);
      if (urlStr.endsWith("mafatih_index.json")) return jsonResponse(fullIndexRows);
      if (urlStr.endsWith("sources_catalog.json")) return jsonResponse(sourcesRows);
      if (urlStr.endsWith("details/chunk_3.json")) return jsonResponse(combinedChunk7);
      return mkRes("ok");
    };

    const e2eSandbox = createSw({ fetchImpl: e2eOriginFetch });
    await e2eSandbox.dispatchEvent("install");
    await e2eSandbox.dispatchEvent("activate");

    await withOfflinePackEnv(
      {
        data: [{ id: 190 }, { id: 191 }],
        caches: e2eSandbox.store.caches,
        location: { href: `${ORIGIN}/settings` },
        navigator: { serviceWorker: createMockServiceWorker() },
        fetch: async (input, opts = {}) => {
          const absUrl = new URL(String(input), `${ORIGIN}/`).href;
          const swRes = await e2eSandbox.dispatchFetch(absUrl, { cache: opts?.cache || "default", wait: true });
          return new Response(await swRes.clone().arrayBuffer(), { status: swRes.status, statusText: swRes.statusText, headers: swRes.headers });
        }
      },
      async () => {
        const packRes = await downloadOfflineLibraryPack({ buckets: [3] });
        assert(packRes.complete === true, `E2E downloadOfflineLibraryPack failed: ${JSON.stringify(packRes)}`);
      }
    );

    const e2eDetailCache = await e2eSandbox.store.caches.open(DETAIL_CACHE_NAME);
    const e2eReleaseCache = await e2eSandbox.store.caches.open(cacheName);
    assert(Boolean(await e2eDetailCache.match(`${ORIGIN}/data/mafatih_index.json`)) && !(await e2eReleaseCache.match(`${ORIGIN}/data/mafatih_index.json`)) && Boolean(await e2eDetailCache.match(`${ORIGIN}/data/details/chunk_3.json`)), "downloadOfflineLibraryPack() through SW must cache data/mafatih_index.json and data/details/chunk_3.json in DETAIL_CACHE_NAME");

    // Simulate SW release upgrade and verify combined chunk 7 remains readable offline
    const nextCacheName = `amli-v${cacheVer + 1}`;
    const e2eUpgradedSandbox = createSw({ store: e2eSandbox.store, fetchImpl: e2eOriginFetch }, bumpSwCacheName(swSrc, cacheName, nextCacheName));
    await e2eUpgradedSandbox.dispatchEvent("install");
    await e2eUpgradedSandbox.dispatchEvent("activate");
    const postUpgradeKeys = await e2eSandbox.store.caches.keys();
    assert(!postUpgradeKeys.includes(cacheName) && postUpgradeKeys.includes(nextCacheName) && postUpgradeKeys.includes(DETAIL_CACHE_NAME), `Upgraded SW must delete ${cacheName} and preserve ${nextCacheName} + ${DETAIL_CACHE_NAME} (got ${postUpgradeKeys.join(", ")})`);

    e2eOffline = true;
    const offlineChunk3Res = await e2eUpgradedSandbox.dispatchFetch(`${ORIGIN}/data/details/chunk_3.json`, { wait: true });
    assert(offlineChunk3Res.status === 200, `Post-upgrade offline /data/details/chunk_3.json must return 200 (got ${offlineChunk3Res.status})`);
    const offlineChunk3 = await offlineChunk3Res.json();
    assert(offlineChunk3["191"]?.title === "دعاء غير موجود في الرئيسية" && offlineChunk3["191"]?.citations?.[0]?.source_id === "iqbal_al_amal", `Post-upgrade offline combined chunk_3.json missing expected deed 191 payload`);
  }

  // 6. Behavioral test: Unrecognized nested navigations pass through to 404 without calling respondWith,
  //    while known routes serve cached HTML cache-first with zero network refetches/rewrites and preserve offline fallback.
  {
    let nav404Offline = false;
    let nav404NetworkCalls = 0;
    const nav404Sandbox = createSw({
      fetchImpl: async input => {
        nav404NetworkCalls++;
        if (nav404Offline) throw new Error("Network offline");
        return htmlRes(`<html>net:${typeof input === "string" ? input : input.url}</html>`);
      }
    });
    const nav404Cache = await nav404Sandbox.seedCache(cacheName, [
      ["./index.html", htmlRes("<html>cached-index</html>")],
      ["./calendar.html", htmlRes("<html>cached-calendar</html>")],
      ["./aml.html", htmlRes("<html>cached-aml</html>")]
    ]);
    const dispatchNavigate = async url => {
      const { responsePromise, waitUntilPromise, respondWithCalled, waitUntilCalled } = nav404Sandbox.dispatchFetch(url, { mode: "navigate", preloadResponse: Promise.resolve(undefined) });
      const res = responsePromise ? await responsePromise : null;
      await waitUntilPromise;
      return { respondWithCalled, waitUntilCalled, res };
    };

    for (const unknownPath of ["/foo/bar", "/nonexistent/path"]) {
      const result = await dispatchNavigate(`${ORIGIN}${unknownPath}`);
      assert(!result.respondWithCalled && !result.waitUntilCalled, `Unknown navigation ${unknownPath} must pass through without respondWith/waitUntil`);
    }
    const indexAfterUnknown = await nav404Cache.match("./index.html");
    assert((indexAfterUnknown ? await indexAfterUnknown.clone().text() : "") === "<html>cached-index</html>", "Unknown navigations must not overwrite cached ./index.html");

    for (const knownPath of ["/", "/calendar", "/aml?id=10"]) {
      const expectedFresh = `<html>net:${ORIGIN}${knownPath}</html>`;
      nav404Offline = false; nav404NetworkCalls = 0;
      const putsBefore = nav404Sandbox.store.stats.put;
      const onlineKnown = await dispatchNavigate(`${ORIGIN}${knownPath}`);
      const onlineBody = onlineKnown.res ? await onlineKnown.res.clone().text() : "";
      assert(onlineKnown.respondWithCalled && onlineKnown.res?.status === 200 && onlineBody === expectedFresh && nav404NetworkCalls === 1 && (nav404Sandbox.store.stats.put - putsBefore) === 1, `Known navigation ${knownPath} must fetch fresh HTML network-first and refresh cache`);
      nav404Offline = true;
      const offlineKnown = await dispatchNavigate(`${ORIGIN}${knownPath}`);
      const offlineBody = offlineKnown.res ? await offlineKnown.res.clone().text() : "";
      assert(offlineKnown.respondWithCalled && offlineKnown.res?.status === 200 && offlineBody === expectedFresh, `Known cached navigation ${knownPath} must serve cached page offline`);
    }

    nav404Offline = true;
    const offlineMiss = await dispatchNavigate(`${ORIGIN}/tracker`);
    const offlineMissBody = offlineMiss.res ? await offlineMiss.res.clone().text() : "";
    assert(offlineMiss.respondWithCalled && offlineMiss.res?.status === 200 && offlineMissBody === `<html>net:${ORIGIN}/</html>`, "Offline cache miss on known route /tracker must fall back to ./index.html");
  }

  // 7. Behavioral verification: clearOfflineLibraryPack() deletes DETAIL_CACHE_NAME cleanly without posting CLEAR_DETAIL_MEMO.
  {
    const postedSwMessages = [];
    let deletedCacheName = null;
    await withMockEnv(
      {
        globals: {
          caches: { delete: async name => { deletedCacheName = name; return true; } },
          navigator: { serviceWorker: createMockServiceWorker({ onPostMessage: msg => postedSwMessages.push(msg) }) }
        },
        coreHooks: { ...NOOP_IDB_DETAIL_HOOKS }
      },
      async () => { await clearOfflineLibraryPack(); }
    );
    assert(deletedCacheName === DETAIL_CACHE_NAME && postedSwMessages.length === 0, `clearOfflineLibraryPack() must delete ${DETAIL_CACHE_NAME} without posting CLEAR_DETAIL_MEMO (deleted=${deletedCacheName}, msgs=${JSON.stringify(postedSwMessages)})`);
  }

  // 8. Behavioral test: Post-claim bounded legacy deed/citation cache cleanup (concurrency <= 4),
  //    one-time persistent migration marker skip on subsequent upgrades, and retry after mid-scan error.
  {
    const orderEvents = [];
    let keysCallCount = 0;
    let inFlightDeleteOps = 0;
    let peakDeleteConcurrency = 0;
    let failOnDeleteUrl = null;

    const cleanupSandbox = createSw();
    const rawCleanupOpen = cleanupSandbox.store.caches.open.bind(cleanupSandbox.store.caches);
    cleanupSandbox.store.caches.open = async name => {
      const c = await rawCleanupOpen(name);
      if (name !== DETAIL_CACHE_NAME) return c;
      const origKeys = c.keys.bind(c);
      const origMatch = c.match.bind(c);
      const origDelete = c.delete.bind(c);
      return {
        ...c,
        async keys() {
          keysCallCount++;
          orderEvents.push("detailCache.keys");
          return origKeys();
        },
        async match(reqOrUrl, opts) {
          return origMatch(reqOrUrl, opts);
        },
        async delete(reqOrUrl) {
          const urlStr = typeof reqOrUrl === "string" ? reqOrUrl : reqOrUrl.url;
          const p = new URL(urlStr, `${ORIGIN}/sw.js`).pathname;
          const isLegacy = p.includes("/data/deeds/") || p.includes("/data/citations/") || p.endsWith("/__deed_source_migration_v1__.json");
          if (isLegacy) {
            orderEvents.push("detailCache.delete.legacy");
            inFlightDeleteOps++;
            if (inFlightDeleteOps > peakDeleteConcurrency) peakDeleteConcurrency = inFlightDeleteOps;
            await new Promise(r => setTimeout(r, 10));
            try {
              if (failOnDeleteUrl && urlStr.endsWith(failOnDeleteUrl)) {
                throw new Error("Simulated Cache.delete failure");
              }
              return await origDelete(reqOrUrl);
            } finally {
              inFlightDeleteOps--;
            }
          }
          return origDelete(reqOrUrl);
        }
      };
    };

    cleanupSandbox.context.self.registration.navigationPreload = {
      async disable() { orderEvents.push("navigationPreload.disable"); },
      async enable() { orderEvents.push("navigationPreload.enable"); }
    };
    cleanupSandbox.context.self.clients.claim = async () => {
      orderEvents.push("clients.claim");
    };

    // Seed obsolete cache + 8 legacy deeds + 2 legacy citation chunks + v1 marker + 1 combined chunk
    await rawCleanupOpen("amli-v1");
    const seedDetailCache = await rawCleanupOpen(DETAIL_CACHE_NAME);
    for (let i = 1; i <= 8; i++) await seedDetailCache.put(`${ORIGIN}/data/deeds/${i}.json`, jsonResponse({ id: i }));
    for (let i = 0; i <= 1; i++) await seedDetailCache.put(`${ORIGIN}/data/citations/chunk_${i}.json`, jsonResponse("{}"));
    await seedDetailCache.put(`${ORIGIN}/__deed_source_migration_v1__.json`, jsonResponse('{"ok":true}'));
    await seedDetailCache.put(`${ORIGIN}/data/details/chunk_0.json`, jsonResponse("{}"));

    // 8a. First upgrade: claim before cleanup, concurrency <= 4, all legacy deeds/citations/v1 marker evicted, chunk preserved, v2 marker written
    await cleanupSandbox.dispatchEvent("activate");
    const claimIdx = orderEvents.indexOf("clients.claim");
    const preloadDisableIdx = orderEvents.indexOf("navigationPreload.disable");
    const preloadEnableIdx = orderEvents.indexOf("navigationPreload.enable");
    const keysIdx = orderEvents.indexOf("detailCache.keys");
    assert(preloadDisableIdx === -1 && preloadEnableIdx !== -1 && claimIdx !== -1 && keysIdx !== -1 && preloadEnableIdx < claimIdx && claimIdx < keysIdx, `navigationPreload.enable must run before clients.claim and detailCache.keys without disabling navigationPreload (order: ${orderEvents.slice(0, 6).join(" -> ")})`);
    assert(peakDeleteConcurrency >= 2 && peakDeleteConcurrency <= 4, `Legacy detail cleanup concurrency must be bounded to PRECACHE_CONCURRENCY (4), got peak=${peakDeleteConcurrency}`);
    for (let i = 1; i <= 8; i++) {
      assert(!(await seedDetailCache.match(`${ORIGIN}/data/deeds/${i}.json`)), `Legacy /data/deeds/${i}.json must be deleted`);
    }
    for (let i = 0; i <= 1; i++) {
      assert(!(await seedDetailCache.match(`${ORIGIN}/data/citations/chunk_${i}.json`)), `Legacy /data/citations/chunk_${i}.json must be deleted`);
    }
    assert(!(await seedDetailCache.match(`${ORIGIN}/__deed_source_migration_v1__.json`)), "Legacy v1 migration marker must be deleted");
    assert(Boolean(await seedDetailCache.match(`${ORIGIN}/data/details/chunk_0.json`)), "Combined detail chunk must be preserved");
    assert(Boolean(await seedDetailCache.match(`${ORIGIN}/__legacy_deed_citation_cleanup_v2__.json`)), "One-time cleanup marker ./__legacy_deed_citation_cleanup_v2__.json must be written after full cleanup");

    // 8b. Second upgrade skips detailCache.keys() when v2 marker is present
    keysCallCount = 0;
    const secondUpgradeSwSrc = bumpSwCacheName(swSrc, cacheName, `amli-v${cacheVer + 1}`);
    await activateSw(secondUpgradeSwSrc, cleanupSandbox.store);
    assert(keysCallCount === 0, `Second SW upgrade must skip detailCache.keys() when v2 cleanup marker exists (got keysCallCount=${keysCallCount})`);

    // 8c. Mid-scan delete error skips writing v2 marker so next activate retries cleanup
    await seedDetailCache.delete(`${ORIGIN}/__legacy_deed_citation_cleanup_v2__.json`);
    await seedDetailCache.put(`${ORIGIN}/data/deeds/99.json`, jsonResponse({ id: 99 }));
    failOnDeleteUrl = "/data/deeds/99.json";
    await activateSw(secondUpgradeSwSrc, cleanupSandbox.store);
    assert(!(await seedDetailCache.match(`${ORIGIN}/__legacy_deed_citation_cleanup_v2__.json`)), "Cleanup marker must NOT be written when mid-scan error occurs");
    assert(Boolean(await seedDetailCache.match(`${ORIGIN}/data/deeds/99.json`)), "Legacy deed 99 remains pending retry after mid-scan error");

    failOnDeleteUrl = null;
    await activateSw(secondUpgradeSwSrc, cleanupSandbox.store);
    assert(!(await seedDetailCache.match(`${ORIGIN}/data/deeds/99.json`)) && Boolean(await seedDetailCache.match(`${ORIGIN}/__legacy_deed_citation_cleanup_v2__.json`)), "Subsequent activate after mid-scan error must retry cleanup, evict legacy deed 99, and write v2 cleanup marker");
  }

  return validatorResult(
    "sw-cache-safety",
    errors,
    "SW route-scoped upgrade precaching, content-hash delta carry-over, legacy fallback, WARM_SECONDARY_ROUTES, online/offline ignoreSearch isolation, and resilient times.js state.js import verified"
  );
}

// --- Performance Validator (Runtime + Budgets & Preloads) ---

const ASSET_SIZE_BUDGETS = Object.freeze({ coreAppBytes: 115000, stateBytes: 50000, stateMinBytes: 35000, baseCssBytes: 45000, baseCssGzBytes: 9500 });

function assertCoreAssetBudgets(assert, { checkGzip = false, baseCss = null } = {}) {
  const coreAppBytes = statSync(repoPath("assets/js/core-app.js")).size;
  const stateBytes = statSync(repoPath("assets/js/state.js")).size;
  const stateMinBytes = statSync(repoPath("assets/js/state.min.js")).size;
  const baseCssBytes = statSync(repoPath("assets/css/base.css")).size;
  assert(coreAppBytes < ASSET_SIZE_BUDGETS.coreAppBytes, `assets/js/core-app.js exceeds 115,000 B budget: ${coreAppBytes}`);
  assert(stateBytes < ASSET_SIZE_BUDGETS.stateBytes, `assets/js/state.js exceeds 50,000 B raw budget: ${stateBytes}`);
  assert(stateMinBytes < ASSET_SIZE_BUDGETS.stateMinBytes, `assets/js/state.min.js exceeds 35,000 B minified budget: ${stateMinBytes}`);
  assert(baseCssBytes < ASSET_SIZE_BUDGETS.baseCssBytes, `assets/css/base.css exceeds 45,000 B raw budget: ${baseCssBytes}`);
  let baseCssGzBytes = null;
  if (checkGzip) {
    const cssText = typeof baseCss === "string" ? baseCss : readText("assets/css/base.css");
    baseCssGzBytes = gzipSync(Buffer.from(cssText, "utf8"), { level: 9 }).length;
    assert(baseCssGzBytes < ASSET_SIZE_BUDGETS.baseCssGzBytes, `assets/css/base.css exceeds ${ASSET_SIZE_BUDGETS.baseCssGzBytes.toLocaleString()} B gz9 budget: ${baseCssGzBytes}`);
  }
  return { coreAppBytes, stateBytes, stateMinBytes, baseCssBytes, baseCssGzBytes };
}

// === PART 1: Hydration & Classifier Memoization ===
function loadWorshipScheduleInVm() {
  const coreSrc = stripEsmSyntax(readText("assets/js/worship-core.js"));
  const fullSrc = readText("assets/js/worship-engine.js");
  const scheduleSliceEnd = fullSrc.indexOf("\nconst EW_ANCHOR_TO_STATION_ANCHOR");
  const engineSrc = stripEsmSyntax(scheduleSliceEnd > 0 ? fullSrc.slice(0, scheduleSliceEnd) : fullSrc);
  const src = `${coreSrc}\n${engineSrc}`;

  const compiledPatterns = [];
  const NativeRegExp = RegExp;
  function TrackedRegExp(pattern, flags) {
    compiledPatterns.push({ pattern: String(pattern), flags: flags || "" });
    return new NativeRegExp(pattern, flags);
  }
  TrackedRegExp.prototype = NativeRegExp.prototype;
  Object.setPrototypeOf(TrackedRegExp, NativeRegExp);

  const sandbox = {
    RegExp: TrackedRegExp,
    Map,
    Set,
    WeakMap,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    Boolean,
    Intl,
    console,
    TzDate: null,
    SunsetBoundary: null,
    coreHooks: {},
    isValidDateObj: d => d instanceof Date && !Number.isNaN(d.getTime()),
    pickValidSunset: () => null,
    tzResolveIslamicDayContext: () => null,
    computeNightBoundaries: () => null,
    getOrComputeItemNormField: (it, _key, field) => normAr(it?.[field] || ""),
    OBLIGATORY_PRAYER_IDS: ["subh", "dhuhr", "asr", "maghrib", "isha"],
    getFastingDayRuling: () => "allowed",
    getFastingDayInfo: () => null,
    normalizeUiDigits: s => String(s ?? ""),
    lookupDayBucketIds,
    CARRIED_EVENING_COMPLETION_STATION_IDS,
    resolveCombinedPrayerStarts,
    buildCivilDayScheduleContext,
    NAWAFIL_ALERT_STATION_IDS,
    NAWAFIL_TIMED_DEED_IDS,
    normAr,
    normalizeTimerFilters
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;

  const { result: exportsObj } = runInVmSandbox(`${src}\n;WorshipSchedule;`, sandbox, { filename: "assets/js/worship-engine.js" });
  return { WorshipScheduleVm: exportsObj, compiledPatterns };
}

function validateHydrationPerf(datasets) {
  const { errors, assert, check } = createAssert();
  const index = datasets?.index ?? readJson("data/mafatih_index.json");
  const homeIndex = datasets?.homeIndex ?? readJson("data/mafatih_home_index.json");

  if (!check(!(!Array.isArray(index) || index.length === 0), "data/mafatih_index.json must be a non-empty array")) return { name: "hydration-perf", ok: false, errors, summary: "empty catalog" };
  if (!check(!(!Array.isArray(homeIndex) || homeIndex.length === 0), "data/mafatih_home_index.json must be a non-empty array")) return { name: "hydration-perf", ok: false, errors, summary: "empty home catalog" };

  // 1. Verify single-pass precomputeSearchFields byte-for-byte parity across all items
  const hydrated = index.map(it => ({ ...it }));
  precomputeSearchFields(hydrated);

  for (let i = 0; i < index.length; i++) {
    const raw = index[i];
    const h = hydrated[i];

    const expTitle = normArSearch(raw.title);
    const rawMain = typeof raw.main === "string" ? raw.main.trim() : "";
    const rawAbout = typeof raw.about === "string" ? raw.about : "";
    const cleanedAbout = isCompositeBleedMain(rawMain) && rawMain && rawAbout.includes(rawMain)
      ? rawAbout.split(rawMain).join(" ")
      : rawAbout;
    const expAbout = cleanedAbout
      ? normArSearch(cleanedAbout)
        .replace(/(?:^|\s)من مفاتيح الجنان(?=\s|$)/g, " ")
        .replace(/(?:^|\s)مجموعه اعمال واذكار ماثوره(?=\s|$)/g, " ")
        .replace(/(?:^|\s)بلا\s+[\u0621-\u064a]+(?:\s+ولا\s+[\u0621-\u064a]+)*/g, " ")
        .replace(/\s+/g, " ")
        .trim()
      : "";
    const rawTemporal = typeof raw.temporal === "string" && raw.temporal.trim() && !raw.temporal.includes("بدون تاريخ أو وقت محدد") ? raw.temporal : "";
    const expTemporal = `${getItemTemporalLabel(raw)} ${rawTemporal}`;
    const expTags = Array.isArray(raw.tags) && raw.tags.length ? raw.tags.join(" ") : "";
    const expSafeMain = getSafeMainSearchText(raw, normArSearch(raw.main));
    const ATOMIC_TYPES = new Set(["أدعية", "تعقيبات", "صلاة", "صلوات ركعتية", "صلوات على المعصومين", "مناجاة"]);
    const COMPOUND_SHELVES = new Set([
      "التعقيبات والأذكار",
      "أدعية الحوائج والفرج",
      "أعمال ومناسك",
      "الأحراز والعوذات",
      "أدعية الآلام والأسقام",
      "الاستخارة والتفاؤل",
      "خواص السور والآيات",
      "آداب وأدعية الموت"
    ]);
    const BROAD_TAGS = new Set(["السور والآيات", "الفرج", "قضاء الحوائج"]);
    const rawType = typeof raw.type === "string" ? raw.type.trim() : "";
    const expTypeGlobal = ATOMIC_TYPES.has(rawType) ? rawType : "";
    const expShelf = getCanonicalShelf(raw);
    const expShelfGlobal = COMPOUND_SHELVES.has(expShelf) ? "" : expShelf;
    const expGlobal = normArSearch(`${raw.title || ""} ${expAbout} ${expSafeMain} ${expTypeGlobal} ${expShelfGlobal} ${expTemporal} ${expTags}`);
    const hasBroadTag = Array.isArray(raw.tags) && raw.tags.some(t => BROAD_TAGS.has(t));
    const isNonBroad = !hasBroadTag;

    const sf = getItemSearchFields(h);
    if (!sf || sf._normTitle !== normAr(raw.title) || sf._normMain !== normAr(raw.main)) {
      if (errors.length < 25) errors.push(`item ${raw.id}: _normTitle/_normMain mismatch`);
    }
    if (!sf || sf._sTitle !== expTitle || sf._sGlobal !== expGlobal || typeof sf._sSpecificGlobal !== "string") {
      if (errors.length < 25) errors.push(`item ${raw.id}: search field mismatch (_sTitle/_sGlobal/_sSpecificGlobal)`);
    }
    if (sf && ("_sCal" in sf || "_sOther" in sf)) {
      if (errors.length < 25) errors.push(`item ${raw.id}: dead _sCal/_sOther fields must not be allocated on search fields`);
    }
    if (sf && isNonBroad && sf._sSpecificGlobal !== sf._sGlobal) {
      if (errors.length < 25) errors.push(`item ${raw.id}: _sSpecificGlobal must reuse _sGlobal for non-broad items`);
    }
    if ("_sTitle" in h || "_sCal" in h || "_sOther" in h || "_sGlobal" in h || "_sSpecificGlobal" in h || "_normTitle" in h || "_normMain" in h) {
      if (errors.length < 25) errors.push(`item ${raw.id}: derived search fields must stay in WeakMap instead of mutating raw item`);
    }
  }

  // 2. Verify worship classifier parity between hydrated items and plain unhydrated objects (on mafatih_home_index.json)
  const hydratedHome = homeIndex.map(it => ({ ...it }));
  precomputeSearchFields(hydratedHome);
  for (let i = 0; i < homeIndex.length; i++) {
    const raw = homeIndex[i];
    const h = hydratedHome[i];
    const plain = { ...raw };
    const clsHydrated = classifyWorshipItem(h);
    const clsPlain = classifyWorshipItem(plain);
    if (JSON.stringify(clsHydrated) !== JSON.stringify(clsPlain)) {
      if (errors.length < 25) errors.push(`item ${raw.id}: classifyWorshipItem parity mismatch`);
    }

    const parentHydrated = WorshipSchedule.resolveParentStationId(h, clsHydrated.mode, clsHydrated.anchor, clsHydrated, true, false);
    const parentPlain = WorshipSchedule.resolveParentStationId(plain, clsPlain.mode, clsPlain.anchor, clsPlain, true, false);
    if (parentHydrated !== parentPlain) {
      if (errors.length < 25) errors.push(`item ${raw.id}: resolveParentStationId parity mismatch`);
    }
  }

  // 3. Edge cases: empty, null, whitespace-only fields must join without leading/trailing/double spaces
  const edgeItems = [
    { id: -1, title: "", about: "", main: "", temporal: "" },
    { id: -2, title: null, about: undefined, main: "   ", temporal: "   " },
    { id: -3, title: "  دعاء   الصباح  ", about: "   ", main: "  تعقيبات  ", temporal: "" },
    { id: -4, title: "", about: "شرح   مختصر", main: "", temporal: "يومي" }
  ];
  precomputeSearchFields(edgeItems);
  for (const it of edgeItems) {
    const sf = getItemSearchFields(it) || {};
    for (const key of ["_sTitle", "_sGlobal", "_sSpecificGlobal"]) {
      const v = sf[key];
      assert(!(typeof v !== "string" || v !== v.trim() || /\s{2,}/.test(v)), `edge item ${it.id} ${key} has malformed whitespace: ${JSON.stringify(v)}`);
    }
  }

  // 3b. Rare-pattern parity in normArSearch (guarded regexes must still match rare Arabic patterns)
  for (const [input, expected] of [
    ["دعاء ١٢٣٤٥٦٧٨٩٠", "دعا 1234567890"],
    ["زيارة علي ابن الحسين", "زياره علي بن الحسين"],
    ["دعاء داوود عليه السلام", "دعا داود عليه السلام"],
    ["زيارة ابوعبدالله الحسين", "زياره ابو عبد الله الحسين"],
    ["دعاء عبدالله بن مسعود", "دعا عبد الله بن مسعود"],
    ["زيارة ابوالحسن الرضا", "زياره ابو الحسن الرضا"],
    ["زيارة ابي طالب واباذر وابوحمزه", "زياره ابي طالب واباذر وابوحمزه"],
    ["ابيطالب و اباذر و ابوحمزه", "ابي طالب و ابا ذر و ابو حمزه"]
  ]) {
    const actual = normArSearch(input);
    assert(actual === expected, `normArSearch(${JSON.stringify(input)}) expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }

  // 3c. Hoisted query-invariant flags in getSearchQuerySpec + parity with synthetic flagless specs
  {
    const sorcerySpec = getSearchQuerySpec("دعاء للسحر");
    assert(sorcerySpec && sorcerySpec.useSpecificGlobal === true && sorcerySpec.hasProcliticSorcery === true && sorcerySpec.firstTok === "دعا" && sorcerySpec.hasLeadingType === true, "getSearchQuerySpec('دعاء للسحر') must precompute hoisted query flags");
    const broadSpec = getSearchQuerySpec("خواص السور");
    assert(broadSpec && broadSpec.useSpecificGlobal === false && broadSpec.hasProcliticSorcery === false && broadSpec.firstTok === "خواص" && broadSpec.hasLeadingType === false, "getSearchQuerySpec('خواص السور') must precompute useSpecificGlobal=false");
    const singleSpec = getSearchQuerySpec("كميل");
    assert(singleSpec && singleSpec.useSpecificGlobal === true && singleSpec.firstTok === "" && singleSpec.hasLeadingType === false, "getSearchQuerySpec('كميل') must precompute single-token flags");

    const sampleItem = hydrated.find(it => /سحر|كميل/.test(it.title || "")) || hydrated[0];
    const sampleSf = getItemSearchFields(sampleItem);
    for (const q of ["دعاء للسحر", "زيارة عاشوراء", "خواص السور", "دعاء كميل"]) {
      const fullSpec = getSearchQuerySpec(q);
      const syntheticSpec = {
        queryNorm: fullSpec.queryNorm,
        tokens: fullSpec.tokens,
        phraseStrings: fullSpec.phraseStrings,
        phraseAlts: fullSpec.phraseAlts,
        tokenGroups: fullSpec.tokenGroups
      };
      assert(matchesItemSearchQuery(sampleSf, fullSpec) === matchesItemSearchQuery(sampleSf, syntheticSpec), `matchesItemSearchQuery parity mismatch for "${q}" between hoisted and synthetic querySpec`);
      assert(titleMatchTierExpanded(sampleSf._sTitle, fullSpec) === titleMatchTierExpanded(sampleSf._sTitle, syntheticSpec), `titleMatchTierExpanded parity mismatch for "${q}" between hoisted and synthetic querySpec`);
    }
  }

  // 3d. Library getLibrarySearchFields skips redundant it.category when equal to getCanonicalShelf(it) while indexing subtitle & custom category
  {
    const libraryJs = readText("assets/js/pages/library.js");
    const fnMatch = libraryJs.match(/const libraryCategoryNormCache\s*=\s*new Map\(\);[\s\S]*?function getLibrarySearchFields\(it\)[\s\S]*?\n\}/);
    assert(Boolean(fnMatch), "library.js must define libraryCategoryNormCache and getLibrarySearchFields(it)");
    if (fnMatch) {
      let normCalls = 0;
      const sandbox = {
        librarySearchFieldCache: new WeakMap(),
        computeItemSearchFields: it => ({ _sGlobal: `global ${normArSearch(getCanonicalShelf(it))}`, _sSpecificGlobal: "specific", _sTitle: normArSearch(it.title) }),
        getCanonicalShelf,
        normArSearch: s => { normCalls++; return normArSearch(s); }
      };
      const fn = runInVmSandbox(`${fnMatch[0]}; getLibrarySearchFields;`, sandbox, { filename: "assets/js/pages/library.js#getLibrarySearchFields" }).result;
      const canonicalShelf = getCanonicalShelf(hydrated[0]);
      const sameCatItem = { id: 1001, title: "دعاء كميل", category: canonicalShelf, type: hydrated[0].type };
      const r1 = fn(sameCatItem);
      assert(normCalls === 0 && r1.hay.includes(normArSearch(canonicalShelf)), `getLibrarySearchFields must skip normArSearch when it.category matches canonical shelf (normCalls=${normCalls})`);
      const customItem = { id: 1002, title: "دعاء", category: "تصنيف خاص", subtitle: "عنوان فرعي", type: "أدعية" };
      const r2 = fn(customItem);
      assert(r2.hay.includes("تصنيف خاص") && r2.hay.includes("عنوان فرعي") && r2.specificHay.includes("عنوان فرعي"), "getLibrarySearchFields must still index custom subtitle and differing category");
    }
  }

  // 4. Verify hasArWord RegExp caching and edge cases inside an isolated VM context
  const { WorshipScheduleVm, compiledPatterns } = loadWorshipScheduleInVm();
  if (
    WorshipScheduleVm.hasArWord("", "فجر") !== false ||
    WorshipScheduleVm.hasArWord(null, "فجر") !== false ||
    WorshipScheduleVm.hasArWord(undefined, "فجر") !== false
  ) {
    errors.push("hasArWord must return false for empty/falsy text");
  }
  assert(compiledPatterns.length === 0, `hasArWord compiled ${compiledPatterns.length} RegExp(s) on falsy text`);

  const testStems = ["فجر", "صباح", "عهد", "ليله", "ليالي", "يوم", "غفيله", "مخصص_اختبار"];
  for (let round = 0; round < 3; round++) {
    for (const stem of testStems) {
      WorshipScheduleVm.hasArWord(`دعاء ${stem} المبارك`, stem);
    }
  }
  for (let i = 0; i < hydrated.length; i++) {
    WorshipScheduleVm.resolveParentStationId(hydrated[i], "timed", "fajr", null, true, false);
  }

  const uniquePatterns = new Set(compiledPatterns.map(p => p.pattern));
  assert(compiledPatterns.length === uniquePatterns.size,  `hasArWord RegExp cache miss: compiled ${compiledPatterns.length} RegExps for ${uniquePatterns.size} unique stems` );
  for (const entry of compiledPatterns) {
    assert(!(entry.flags.includes("g") || entry.flags.includes("y")), `hasArWord cached stateful RegExp flags: ${entry.flags}`);
  }
  assert(!(!WorshipScheduleVm.hasArWord("عمل مخصص_اختبار اليوم", "مخصص_اختبار")), "hasArWord failed to match non-standard stem");

  // 5. Verify classifyWorshipItem WeakMap memoization, zero extra RegExp.prototype.test calls, non-mutation, and invalidation on field mutation
  {
    const memoSample = { ...homeIndex[0] };
    const keysBefore = Object.keys(memoSample).sort().join(",");
    const firstCls = classifyWorshipItem(memoSample);
    const keysAfter = Object.keys(memoSample).sort().join(",");
    assert(keysBefore === keysAfter, "classifyWorshipItem must not mutate raw item keys when caching");

    const origRegExpTest = RegExp.prototype.test;
    let regexCallsOnHit = 0;
    withPatched(RegExp.prototype, {
      test(...args) {
        regexCallsOnHit++;
        return origRegExpTest.apply(this, args);
      }
    }, () => {
      for (let i = 0; i < 5; i++) {
        const hitCls = classifyWorshipItem(memoSample);
        if (hitCls !== firstCls) {
          errors.push("classifyWorshipItem cache hit must return identical memoized result object");
          break;
        }
      }
    });
    assert(regexCallsOnHit === 0, `classifyWorshipItem repeated calls executed ${regexCallsOnHit} RegExp.prototype.test calls (expected 0)`);

    const mutableItem = { id: -101, title: "عمل عام", main: "أعمال عامة", type: "دعاء" };
    const clsInitial = classifyWorshipItem(mutableItem);
    assert(clsInitial.mode === "anytime", `mutableItem initial mode expected 'anytime', got ${clsInitial.mode}`);
    mutableItem.title = "دعاء الصباح";
    const clsAfterTitle = classifyWorshipItem(mutableItem);
    assert(!(clsAfterTitle.mode !== "timed" || clsAfterTitle.anchor !== "fajr"), `mutableItem title mutation did not invalidate cache (got ${JSON.stringify(clsAfterTitle)})`);
    mutableItem.title = "عمل عام";
    mutableItem.main = "أعمال المساء";
    const clsAfterMain = classifyWorshipItem(mutableItem);
    assert(!(clsAfterMain.mode !== "timed" || clsAfterMain.anchor !== "sunset"), `mutableItem main mutation did not invalidate cache (got ${JSON.stringify(clsAfterMain)})`);
    mutableItem.type = "أحراز وعوذات";
    const clsAfterType = classifyWorshipItem(mutableItem);
    assert(!(!clsAfterType.isTalisman || clsAfterType.heroEligible !== false), `mutableItem type mutation did not invalidate cache (got ${JSON.stringify(clsAfterType)})`);

    for (const nonObj of [null, undefined, "plain-string"]) {
      const fallbackCls = classifyWorshipItem(nonObj);
      assert(!(!fallbackCls || fallbackCls.mode !== "anytime"), `classifyWorshipItem(${String(nonObj)}) fallback failed`);
    }
  }

  return validatorResult(
    "hydration-perf",
    errors,
    `${index.length} items verified (0 search/classifier diffs, ${compiledPatterns.length} RegExps compiled for ${uniquePatterns.size} unique stems)`
  );
}

// === PART 2: Tasbih Tap Hot-Path Performance ===
function buildMockDom() {
  return createTasbihMockDocument({
    page: "tracker",
    extraElements: [
      ["tasbihFab", "button"],
      "trackerHistoryGrid",
      ["trackerCurrentStreakVal", "span"],
      ["trackerLongestStreakVal", "span"],
      ["trackerTodayDhikrVal", "span"],
      ["trackerHistoryRangeBtn", "button"]
    ],
    elementOptions: {
      onInnerHTML(el, html) {
        if (!html) return;
        const frag = parseMockHtmlFragment(html);
        for (const ch of frag.children) {
          if (ch?.nodeType !== 1) continue;
          if (el.id === "tasbihPresetMenu" && !ch.classList.contains("tasbih-dropdown-item")) continue;
          el.children.push(ch);
          ch.parentNode = el;
        }
      }
    }
  });
}

function validateTasbihTapPerf() {
  const { errors, assert } = createAssert();
  const origComputeStreaks = coreHooks.computeWorshipStreaks;
  const { doc, byId } = buildMockDom();
  const mockStorage = createMockStorage();
  let streakScanCalls = 0;

  withMockEnv(
    {
      storage: mockStorage,
      dom: { doc },
      timers: true,
      coreHooks: ["computeWorshipStreaks"]
    },
    ({ timers: timerScheduler }) => {

    coreHooks.computeWorshipStreaks = (...args) => {
      streakScanCalls += 1;
      return origComputeStreaks(...args);
    };

    // Seed a realistic 90-day worshipHistory payload in localStorage
    const todayHijri = resolveCivilHijriDate();
    state.hijri = { ...todayHijri };
    state.activeTab = "tracker";
    state.renderedTabs = { times: false, calendar: false, other: false, library: false, tracker: true };
    state.historyRangeDays = 30;
    state.tasbih = { presetId: "zahra", stage: 0, count: 0, completed: false, customTarget: null, haptic: false };

    const seededHistory = {};
    for (let i = 1; i <= 89; i++) {
      const key = getHijriDateKey(addHijriDays(todayHijri, -i));
      seededHistory[key] = {
        stations: {
          subh: { done: true, steps: [0, 1] },
          dhuhr: { done: true, steps: [0, 1] },
          asr: { done: true, steps: [0, 1] },
          maghrib: { done: true, steps: [0, 1] },
          isha: { done: true, steps: [0, 1] }
        },
        dhikrTotal: 100,
        tasbihSessions: 1
      };
    }
    mockStorage.setItem(WORSHIP_HISTORY_KEY, JSON.stringify(seededHistory));
    loadWorshipHistory();

    // Initial full render (structural)
    renderTrackerHistory();
    renderTasbihUI({ forceRebuild: true });

    const presetMenu = byId.get("tasbihPresetMenu");
    const stagesEl = byId.get("tasbihStages");
    const historyGrid = byId.get("trackerHistoryGrid");

    assert(presetMenu.hidden === true && presetMenu.childElementCount === 0, `Initial hidden render must leave #tasbihPresetMenu empty (got ${presetMenu.childElementCount})`);
    presetMenu.hidden = false;
    renderTasbihUI();
    assert(presetMenu.childElementCount === TASBIH_PRESET_ORDER.length, `Opened dropdown render expected ${TASBIH_PRESET_ORDER.length} preset options, got ${presetMenu.childElementCount}`);
    assert(stagesEl.childElementCount === 3, `Initial render expected 3 Zahra stage pills, got ${stagesEl.childElementCount}`);
    assert(historyGrid.childElementCount === 30, `Initial render expected 30 history cells, got ${historyGrid.childElementCount}`);

    // Reset counters before measuring rapid tap burst
    presetMenu.innerHTMLWrites = 0;
    stagesEl.innerHTMLWrites = 0;
    historyGrid.innerHTMLWrites = 0;
    mockStorage.resetWriteCount();
    streakScanCalls = 0;
    const historyObjBeforeTaps = state.worshipHistory;

    // 1. Perform 25 rapid consecutive taps (within stage 0 of Zahra, target 34)
    for (let i = 0; i < 25; i++) {
      tapTasbih();
    }

    assert(byId.get("tasbihCountMain").textContent === "25", `Expected counter 25 after 25 taps, got ${byId.get("tasbihCountMain").textContent}`);
    assert(byId.get("trackerTodayDhikrVal").textContent === "25", `Expected #trackerTodayDhikrVal=25, got ${byId.get("trackerTodayDhikrVal").textContent}`);
    assert(byId.get("tasbihDailyTotal").textContent === "تسبيح اليوم: 25", `Expected daily pill 'تسبيح اليوم: 25', got '${byId.get("tasbihDailyTotal").textContent}'`);
    const stage0Num = stagesEl.children[0]?.querySelector(".tasbih-stage-num")?.textContent;
    assert(stage0Num === "25/34", `Expected stage 0 pill '25/34', got '${stage0Num}'`);
    assert(presetMenu.innerHTMLWrites === 0, `Rapid taps rebuilt presetMenu via innerHTML (${presetMenu.innerHTMLWrites} writes)`);
    assert(stagesEl.innerHTMLWrites === 0, `Rapid taps rebuilt stagesEl via innerHTML (${stagesEl.innerHTMLWrites} writes)`);
    assert(historyGrid.innerHTMLWrites === 0, `Rapid taps rebuilt #trackerHistoryGrid via innerHTML (${historyGrid.innerHTMLWrites} writes)`);
    assert(mockStorage.getWriteCount(WORSHIP_HISTORY_KEY) === 0, `Rapid taps wrote worshipHistory synchronously ${mockStorage.getWriteCount(WORSHIP_HISTORY_KEY)} time(s)`);
    assert(mockStorage.getWriteCount(TASBIH_STATE_KEY) === 0, `Rapid taps wrote tasbih state synchronously ${mockStorage.getWriteCount(TASBIH_STATE_KEY)} time(s)`);
    assert(state.worshipHistory === historyObjBeforeTaps, "Rapid taps triggered redundant pruneWorshipHistory reallocation");
    assert(streakScanCalls <= 1, `Rapid 25 taps ran ${streakScanCalls} full streak scans (expected <= 1 on 0->1 transition only)`);

    // 1b. Direct renderTrackerHistory() calls after subsequent dhikr taps must hit trackerStreaksMemo with 0 recomputations while updating todayDhikrTotal
    const scansBeforeDirectSync = streakScanCalls;
    tapTasbih();
    renderTrackerHistory();
    tapTasbih();
    renderTrackerHistory();
    assert(streakScanCalls === scansBeforeDirectSync, `Subsequent dhikr taps + renderTrackerHistory() triggered ${streakScanCalls - scansBeforeDirectSync} streak recomputation(s) (expected 0)`);
    assert(byId.get("trackerTodayDhikrVal").textContent === "27", `Expected #trackerTodayDhikrVal=27 on streak memo cache hit, got ${byId.get("trackerTodayDhikrVal").textContent}`);
    historyGrid.innerHTMLWrites = 0;

    // 2. Tap 7 more times to complete stage 0 (34/34 -> transition to stage 1: Alhamdulillah 0/33)
    let stageResult = null;
    for (let i = 0; i < 7; i++) {
      stageResult = tapTasbih();
    }
    assert(!(stageResult?.event !== "stage" || state.tasbih.stage !== 1 || state.tasbih.count !== 0), `Stage transition failed at tap 34: event=${stageResult?.event}, stage=${state.tasbih.stage}, count=${state.tasbih.count}`);
    assert(!(stagesEl.innerHTMLWrites !== 0 || historyGrid.innerHTMLWrites !== 0 || presetMenu.innerHTMLWrites !== 0), "Stage transition triggered full innerHTML rebuild instead of in-place update");
    assert(!(!stagesEl.children[0]?.classList.contains("done") || !stagesEl.children[1]?.classList.contains("active")), "Stage transition did not update stage pill done/active classes in place");
    const todayKey = getHijriDateKey(todayHijri);
    const savedHistAtStage = JSON.parse(mockStorage.getItem(WORSHIP_HISTORY_KEY) || "{}");
    const savedTasbihAtStage = JSON.parse(mockStorage.getItem(TASBIH_STATE_KEY) || "{}");
    assert(!(savedHistAtStage[todayKey]?.dhikrTotal !== 34), `Stage completion did not flush worshipHistory (expected 34, got ${savedHistAtStage[todayKey]?.dhikrTotal})`);
    assert(!(savedTasbihAtStage.stage !== 1 || savedTasbihAtStage.count !== 0), `Stage completion did not flush tasbih state (got stage=${savedTasbihAtStage.stage}, count=${savedTasbihAtStage.count})`);
    assert(state.worshipHistory === historyObjBeforeTaps, "Same-day flush redundantly re-pruned 90-day worshipHistory");

    // 3. Tap 5 more times (buffered), then flush deterministically (simulating pagehide/visibilitychange)
    mockStorage.resetWriteCount();
    for (let i = 0; i < 5; i++) tapTasbih();
    assert(mockStorage.getWriteCount(WORSHIP_HISTORY_KEY) === 0, "Post-stage incremental taps should be debounced, not synchronously persisted");
    const didFlush = flushPendingTasbihPersistence();
    assert(didFlush, "flushPendingTasbihPersistence() returned false despite pending taps");
    const savedAfterFlush = JSON.parse(mockStorage.getItem(WORSHIP_HISTORY_KEY) || "{}");
    const savedTasbihAfterFlush = JSON.parse(mockStorage.getItem(TASBIH_STATE_KEY) || "{}");
    assert(!(savedAfterFlush[todayKey]?.dhikrTotal !== 39 || savedTasbihAfterFlush.count !== 5), `Flush persisted wrong values (dhikr=${savedAfterFlush[todayKey]?.dhikrTotal}, count=${savedTasbihAfterFlush.count})`);

    // 4. Undo once + tap twice, then preset switch must flush history & save new preset
    undoTasbih();
    tapTasbih();
    tapTasbih();
    selectTasbihPreset("istighfar70", { forceReset: true });
    const savedAfterPreset = JSON.parse(mockStorage.getItem(WORSHIP_HISTORY_KEY) || "{}");
    const savedTasbihAfterPreset = JSON.parse(mockStorage.getItem(TASBIH_STATE_KEY) || "{}");
    assert(!(savedAfterPreset[todayKey]?.dhikrTotal !== 40 || savedTasbihAfterPreset.presetId !== "istighfar70"), `Preset switch failed to flush accurately (dhikr=${savedAfterPreset[todayKey]?.dhikrTotal}, preset=${savedTasbihAfterPreset.presetId})`);

    // 5. Tap twice then reset must subtract those 2 taps from today's dhikrTotal, flush history, & persist reset count=0
    tapTasbih();
    tapTasbih();
    resetTasbih();
    const savedAfterReset = JSON.parse(mockStorage.getItem(WORSHIP_HISTORY_KEY) || "{}");
    const savedTasbihAfterReset = JSON.parse(mockStorage.getItem(TASBIH_STATE_KEY) || "{}");
    assert(!(savedAfterReset[todayKey]?.dhikrTotal !== 40 || savedTasbihAfterReset.count !== 0), `Reset failed to subtract cleared taps & flush accurately (dhikr=${savedAfterReset[todayKey]?.dhikrTotal}, count=${savedTasbihAfterReset.count})`);
    assert(byId.get("tasbihDailyTotal").textContent === "تسبيح اليوم: 40", `Expected daily pill 'تسبيح اليوم: 40' after reset, got '${byId.get("tasbihDailyTotal").textContent}'`);
    assert(byId.get("trackerTodayDhikrVal").textContent === "40", `Expected #trackerTodayDhikrVal=40 after reset, got ${byId.get("trackerTodayDhikrVal").textContent}`);

    // 6. Tap once then closeTasbihModal must flush pending writes
    tapTasbih();
    closeTasbihModal();
    const savedAfterClose = JSON.parse(mockStorage.getItem(WORSHIP_HISTORY_KEY) || "{}");
    assert(!(savedAfterClose[todayKey]?.dhikrTotal !== 41), `closeTasbihModal failed to flush pending tap (expected 41, got ${savedAfterClose[todayKey]?.dhikrTotal})`);

    // 6b. No-op Tasbih save skips redundant localStorage.setItem, and single-tab counter save does not re-parse unchanged storage
    loadTasbihState();
    saveTasbihState();
    mockStorage.resetCounters();
    saveTasbihState();
    assert(mockStorage.getWriteCount(TASBIH_STATE_KEY) === 0, `Unchanged saveTasbihState() performed ${mockStorage.getWriteCount(TASBIH_STATE_KEY)} redundant write(s)`);
    const origJsonParse = JSON.parse;
    let tasbihParseCalls = 0;
    withPatched(JSON, { parse: (...args) => { tasbihParseCalls += 1; return origJsonParse(...args); } }, () => {
      mockStorage.resetCounters();
      tapTasbih();
      flushPendingTasbihPersistence();
    });
    assert(tasbihParseCalls === 0, `Single-tab Tasbih flush parsed storage JSON ${tasbihParseCalls} time(s) despite unchanged raw guard`);
    assert(mockStorage.getReadCount(TASBIH_STATE_KEY) <= 1, `Single-tab Tasbih flush read ${TASBIH_STATE_KEY} ${mockStorage.getReadCount(TASBIH_STATE_KEY)} times (expected <= 1)`);

    // 7. Static pagehide/visibilitychange & tasbih-modal checks are verified in PERF_SOURCE_CHECKS
    resetWorshipHistory();
    }
  );

  // 8. Verify createChunkedIdlePrecomputer respects IdleDeadline budgets, didTimeout micro-batches, pause/resume, and full 705-item coverage
  {
    const items = Array.from({ length: 705 }, (_, i) => i);
    const seen = [];
    const queue = [];
    const runPrecomp = createChunkedIdlePrecomputer(
      (arr, start, end) => {
        for (let i = start; i < end; i++) seen.push(arr[i]);
      },
      {
        chunkSize: 100,
        microBatchSize: 6,
        maxSliceMs: 12,
        minTimeRemainingMs: 4,
        scheduleFn: fn => {
          const entry = { fn, cancelled: false };
          queue.push(entry);
          return () => { entry.cancelled = true; };
        }
      }
    );
    runPrecomp(items);
    if (queue.length !== 1) errors.push(`Expected 1 initial idle task, got ${queue.length}`);
    // didTimeout: true must run at most 1 micro-batch (6 items) instead of 100
    queue.shift().fn({ didTimeout: true, timeRemaining: () => 0 });
    if (seen.length !== 6) errors.push(`didTimeout idle callback must process 1 micro-batch (6 items), got ${seen.length}`);
    // Budgeted deadline that drops below 4ms after 2 micro-batches (12 items) must yield
    let rem = 10;
    queue.shift().fn({ didTimeout: false, timeRemaining: () => { const cur = rem; rem -= 4; return cur; } });
    if (seen.length !== 18) errors.push(`IdleDeadline budget must yield once timeRemaining <= 4ms (expected 18 total, got ${seen.length})`);
    // pause() must cancel pending callback and resume() must continue without skipping
    runPrecomp.pause();
    const pausedTail = queue.splice(0);
    if (!pausedTail.every(e => e.cancelled)) errors.push("createChunkedIdlePrecomputer.pause() must cancel pending idle callback");
    runPrecomp.resume();
    while (queue.length) {
      const next = queue.shift();
      if (!next.cancelled) next.fn({ didTimeout: false, timeRemaining: () => 20 });
    }
    assert(!(seen.length !== 705 || seen[0] !== 0 || seen[704] !== 704), `createChunkedIdlePrecomputer must process all 705 items in order (got ${seen.length})`);
  }

  return validatorResult(
    "tasbih-tap-perf",
    errors,
    `25-tap burst: 0 innerHTML rebuilds, 0 sync storage writes, 0 redundant 90-day prunes, ${streakScanCalls} streak scan(s); stage/flush/preset/reset persistence verified`
  );
}

// === PART 3: Location Hub Performance ===
function createLocationHubMockDom() {
  const dom = createMockDocument({
    page: "settings",
    presets: ["modal", "notif", "snack"],
    treeRoots: ["dlgBody"],
    dynamicIds: [
      ...SHARED_CHROME_PRESETS.locationHub,
      "calcDirtyGuard", "calcDirtySaveBtn", "calcDirtyDiscardBtn", "calcDirtyKeepBtn",
      "calcSettingsForm", "calcLivePreview", "calcSwitchToLocBtn", "calcPreviewGrid", "calcPreviewStatus",
      "calcMethodSelect", "calcMethodAnglesHint", "calcCustomAnglesSection",
      "calcFajrAngle", "calcMaghribAngle", "calcIshaAngle", "calcHighLatSelect", "calcMadhabSelect",
      "calcValidationError", "calcSaveBtn", "calcResetBtn", "calcCancelBtn",
      "calcOffset_fajr", "calcOffset_sunrise", "calcOffset_dhuhr", "calcOffset_asr",
      "calcOffset_maghrib", "calcOffset_isha", "calcOffset_nightPrayer"
    ],
    dynamicContainers: ["dlgBody"]
  });

  const defaults = {
    "#calcMethodSelect": "Jafari", "#calcHighLatSelect": "recommended", "#calcMadhabSelect": "Shafi",
    "#calcFajrAngle": "16", "#calcMaghribAngle": "4.5", "#calcIshaAngle": "14"
  };
  const origQuerySelector = dom.doc.querySelector.bind(dom.doc);
  dom.doc.querySelector = sel => {
    const found = origQuerySelector(sel);
    if (found && !found.value) {
      if (sel in defaults) found.value = defaults[sel];
      else if (sel.startsWith("#calcOffset_")) found.value = "0";
    }
    return found;
  };
  return dom;
}

async function validateLocationHubPerf() {
  const { errors, assert } = createAssert();

  // 1. Sub-block check on createCatalogCityRow (other static checks in PERF_SOURCE_CHECKS)
  const src = readText("assets/js/location-hub.js");
  assert(!/function createCatalogCityRow\([^)]*\)\s*\{[\s\S]*?\n\}/.exec(src)?.[0]?.includes("btn.onclick"), "location-hub.js must handle #locCityList row clicks via one delegated click listener instead of per-row btn.onclick");

  // 2. Runtime behavior checks
  await withMockEnv(
    {
      presets: ["browserTimers", "location"],
      storage: true,
      dom: createLocationHubMockDom(),
      frames: true,
      timers: true,
      globalKeys: ["fetch"],
      state: [
        "cities", "citiesLoaded", "citiesPromise",
        "locationStatus", "locationDialogOpen",
        "calcDialogOpen", "calcSettingsDraft",
        "onlineGeocodingEnabled"
      ],
      cleanup: () => lazyHooks.cancelPendingNominatimSearch?.()
    },
    async ({ setGlobal, dom: { byId, dynamicEls }, frames: frameScheduler, timers: timerScheduler }) => {
      const { canceledIds: canceledRafIds, flush: flushRafs } = frameScheduler;
      const flushNextRaf = () => {
        for (const entry of frameScheduler.queue.splice(0, frameScheduler.queue.length)) entry.cb();
      };
      const { timers, canceledIds: canceledTimerIds, flushUpTo: flushTimersUpTo } = timerScheduler;

      const origNormArSearch = coreHooks.normArSearch;
      const origGetBaseTimes = coreHooks.getBaseTimes;

      await withPatched(coreHooks, {
        isManifestFileStale: undefined,
        recordManifestFileHash: undefined,
        normArSearch: origNormArSearch,
        getBaseTimes: origGetBaseTimes
      }, async () => {
          // 2a. Guarded manifest hooks allow ensureCitiesLoaded() to succeed on settings.html
          state.cities = [];
          state.citiesLoaded = false;
          state.citiesPromise = null;
          setGlobal("fetch", async () => jsonResponse([
            { id: "najaf", cityAr: "النجف الأشرف", countryAr: "العراق", lat: 32.0259, lng: 44.3462, tz: "Asia/Baghdad", aliases: ["Najaf"] },
            { id: "karbala", cityAr: "كربلاء المقدسة", countryAr: "العراق", lat: 32.616, lng: 44.0249, tz: "Asia/Baghdad", aliases: ["Karbala"] }
          ]));
          const loadedCities = await ensureCitiesLoaded();
          assert(Array.isArray(loadedCities) && loadedCities.length === 2 && loadedCities[0]._search, "ensureCitiesLoaded() must load and index cities.json cleanly when manifest hooks are absent (settings.html)");

          // 2b. Memoized pre-indexed cities.json + unified debounced rAF search + pooled row reuse
          state.cities = [];
          state.citiesLoaded = false;
          state.citiesPromise = null;
          state.onlineGeocodingEnabled = true;
          applyCityState(CITY_PRESETS.najaf, { source: "catalog" });
          const fallbackCitiesFixture = readJson("data/cities.json");
          let fallbackFetchCount = 0;
          let lastRemoteSignal = null;
          let remoteFetchCount = 0;
          const fastJsonRes = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data });
          setGlobal("fetch", async (url, init) => {
            const u = String(url);
            if (u.includes("cities.json")) {
              fallbackFetchCount += 1;
              return fastJsonRes(fallbackCitiesFixture);
            }
            if (u.includes("nominatim.openstreetmap.org/search")) {
              remoteFetchCount += 1;
              lastRemoteSignal = init && init.signal ? init.signal : null;
              return fastJsonRes([{
                place_id: "remote-1",
                lat: String(BAGHDAD_COORDS.lat),
                lon: String(BAGHDAD_COORDS.lng),
                display_name: "بغداد، العراق",
                address: { city: "بغداد", country: "العراق" }
              }]);
            }
            return fastJsonRes(null, 404);
          });

          let normCalls = 0;
          coreHooks.normArSearch = (...args) => {
            normCalls += 1;
            return origNormArSearch(...args);
          };

          openLocationModal(createMockElement("button"));
          // Drain modal open/focus rAFs
          flushRafs();
          // Wait for cities.json load to settle
          for (let i = 0; i < 8; i++) await Promise.resolve();
          flushRafs();
          assert(fallbackFetchCount === 1, `Cities catalog JSON must be fetched lazily once (got ${fallbackFetchCount})`);

          const searchInput = dynamicEls.get("locSearchInput");
          const clearBtn = dynamicEls.get("locSearchClear");
          const cityList = dynamicEls.get("locCityList");
          const remoteList = dynamicEls.get("locRemoteList");
          const remoteLoading = dynamicEls.get("locRemoteLoading");
          const offlineNotice = dynamicEls.get("locOfflineNotice");
          const resultsSection = dynamicEls.get("locSearchResultsSection");
          assert(Boolean(searchInput && clearBtn && cityList && remoteList && remoteLoading && offlineNotice && resultsSection), "Location modal must render #locSearchInput, #locSearchClear, #locCityList, #locRemoteList, #locRemoteLoading, #locOfflineNotice, and #locSearchResultsSection");

          // Instrument cityList.appendChild to verify single DocumentFragment insert & track innerHTML writes
          let listAppendCalls = 0;
          let lastAppendWasFragment = false;
          const origAppendChild = cityList.appendChild.bind(cityList);
          cityList.appendChild = child => {
            listAppendCalls += 1;
            lastAppendWasFragment = Boolean(child && (child.__isFragment || child.nodeType === 11));
            return origAppendChild(child);
          };
          cityList.innerHTMLWrites = 0;
          remoteList.innerHTMLWrites = 0;

          // Rapid keystrokes produce ZERO synchronous mutations to local/remote result DOM while clearBtn.hidden updates immediately
          searchInput.value = "ب";
          searchInput.oninput();
          assert(clearBtn.hidden === false, "clearBtn.hidden must update immediately on searchInput.oninput");
          searchInput.value = "بغ";
          searchInput.oninput();
          assert(listAppendCalls === 0 && cityList.innerHTMLWrites === 0 && remoteList.innerHTMLWrites === 0 && remoteLoading.hidden === true && remoteList.hidden === true && offlineNotice.hidden === true && resultsSection.hidden === true && frameScheduler.getPendingCount() === 0, `Rapid typing must produce 0 synchronous mutations to local/remote DOM and defer to debounce timers (appends=${listAppendCalls}, remoteLoading.hidden=${remoteLoading.hidden}, resultsSection.hidden=${resultsSection.hidden}, rafs=${frameScheduler.getPendingCount()})`);
          const pendingLocalTimers = Array.from(timers.values()).filter(t => t.ms >= 60 && t.ms <= 80);
          const pendingRemoteTimers = Array.from(timers.values()).filter(t => t.ms === 400);
          assert(pendingLocalTimers.length === 1 && pendingRemoteTimers.length === 1, `Rapid typing must coalesce to 1 local debounce timer (60-80ms) and 1 remote debounce timer (400ms) (local=${pendingLocalTimers.length}, remote=${pendingRemoteTimers.length})`);

          // Fire local debounce -> schedules 1 rAF -> commits in 1 DocumentFragment
          normCalls = 0;
          flushTimersUpTo(100);
          assert(frameScheduler.getPendingCount() === 1 && listAppendCalls === 0, `Local debounce firing must schedule 1 rAF before DOM commit (rafs=${frameScheduler.getPendingCount()}, appends=${listAppendCalls})`);
          flushNextRaf();
          assert(listAppendCalls === 1 && lastAppendWasFragment && cityList.innerHTMLWrites === 0, `appendCatalogCityItems must insert all items in 1 DocumentFragment call with 0 innerHTML writes (calls=${listAppendCalls}, isFragment=${lastAppendWasFragment}, innerHTMLWrites=${cityList.innerHTMLWrites})`);
          assert(cityList.children.length >= 1, `Expected matching cities for 'بغ', got ${cityList.children.length}`);
          const initialRowLi = cityList.children[0];
          const initialRowBtn = initialRowLi && initialRowLi.children[0];
          assert(initialRowBtn && initialRowBtn.innerHTMLWrites === 0 && initialRowBtn.classList.contains("loc-item") && initialRowBtn.onclick === null, "Location list buttons must be built with DOM nodes/textContent without btn.innerHTML or per-row btn.onclick");

          // Broaden query to 'ال' to populate multiple rows, then refine 'بغ' -> 'بغد' to verify pooled row reuse & trimming
          searchInput.value = "ال";
          searchInput.oninput();
          flushTimersUpTo(100);
          flushNextRaf();
          const broadCount = cityList.children.length;
          assert(broadCount > 2, `Expected >2 cities for 'ال', got ${broadCount}`);
          const pooledLi0 = cityList.children[0];
          const pooledBtn0 = pooledLi0.children[0];

          const appendsBeforeRefine = listAppendCalls;
          searchInput.value = "بغ";
          searchInput.oninput();
          flushTimersUpTo(100);
          flushNextRaf();
          const countAfterBagh = cityList.children.length;
          assert(cityList.children[0] === pooledLi0 && cityList.children[0].children[0] === pooledBtn0 && listAppendCalls === appendsBeforeRefine && cityList.innerHTMLWrites === 0, `Narrowing query from 'ال' to 'بغ' must reuse existing <li>/<button> nodes in place without wiping innerHTML (appends=${listAppendCalls - appendsBeforeRefine}, innerHTMLWrites=${cityList.innerHTMLWrites})`);

          // Refine 'بغ' -> 'بغد' (same or fewer rows) reuses existing nodes and reuses pre-indexed catalog
          normCalls = 0;
          searchInput.value = "بغد";
          searchInput.oninput();
          flushTimersUpTo(100);
          flushNextRaf();
          assert(cityList.children[0] === pooledLi0 && cityList.children[0].children[0] === pooledBtn0 && cityList.children.length <= countAfterBagh && cityList.innerHTMLWrites === 0, "Refining query from 'بغ' to 'بغد' must reuse pooled <li> and <button class='loc-item'> nodes without innerHTML writes");
          assert(normCalls <= 3, `Second search on fallback catalog must reuse pre-indexed fields instead of re-normalizing all cities (normCalls=${normCalls})`);

          // Remote search fires ONLY when 400ms timer elapses; repeated lookup uses in-memory geocode cache without JSON.parse
          assert(remoteFetchCount === 0 && remoteLoading.hidden === true, "Remote fetch and #locRemoteLoading must remain deferred until NOMINATIM_DEBOUNCE_MS fires");
          flushTimersUpTo(400);
          for (let i = 0; i < 6; i++) await Promise.resolve();
          assert(remoteFetchCount === 1 && remoteList.hidden === false && remoteList.children.length === 1 && remoteLoading.hidden === true, `400ms timer must trigger remote search and render results (fetches=${remoteFetchCount}, hidden=${remoteList.hidden}, count=${remoteList.children.length})`);

          // Repeated cached remote query must NOT call JSON.parse on localStorage or hit fetch again
          const origJsonParse = JSON.parse;
          let geocodeParseCalls = 0;
          await withPatched(JSON, { parse: (...args) => { geocodeParseCalls += 1; return origJsonParse(...args); } }, async () => {
            searchInput.value = "بغد ";
            searchInput.oninput();
            flushTimersUpTo(100);
            flushNextRaf();
            flushTimersUpTo(400);
            for (let i = 0; i < 4; i++) await Promise.resolve();
          });
          assert(remoteFetchCount === 1 && geocodeParseCalls === 0, `Cached remote geocode lookup must hit in-memory cache with 0 JSON.parse calls and 0 extra fetches (fetches=${remoteFetchCount}, parses=${geocodeParseCalls})`);

          // Delegated click listener on #locCityList selects the clicked city
          const clickedBtn = cityList.children[0].children[0];
          const clickedCityId = clickedBtn.dataset.cityId;
          assert(Boolean(clickedCityId), "Pooled city button must carry dataset.cityId");
          cityList.dispatchEvent({ type: "click", target: clickedBtn });
          assert(state.location && state.location.source === "catalog", "Delegated click listener on #locCityList must select the clicked catalog city");

          // Re-open modal to test cancellation on clear and modal close (clear any toast snackbar timers first)
          timers.clear();
          openLocationModal(createMockElement("button"));
          flushRafs();

          // Clear button cancels pending local debounce timer + remote debounce timer
          searchInput.value = "النجف";
          searchInput.oninput();
          const prevCanceledTimers = canceledTimerIds.length;
          clearBtn.onclick();
          assert(timers.size === 0 && frameScheduler.getPendingCount() === 0 && canceledTimerIds.length > prevCanceledTimers && cityList.hidden === true && resultsSection.hidden === true, "#locSearchClear must cancel pending debounce timers and clear results immediately");

          // Clear button also cancels pending rAF after local debounce fires
          searchInput.value = "النجف";
          searchInput.oninput();
          flushTimersUpTo(100);
          assert(frameScheduler.getPendingCount() === 1, "Expected pending search rAF after local debounce");
          const prevCanceledRafs = canceledRafIds.length;
          clearBtn.onclick();
          assert(frameScheduler.getPendingCount() === 0 && canceledRafIds.length > prevCanceledRafs && cityList.hidden === true, "#locSearchClear must cancel pending search rAF and clear results immediately");

          // Empty-query oninput clears immediately without scheduling debounce timers
          searchInput.value = "كربلاء";
          searchInput.oninput();
          flushTimersUpTo(100);
          flushNextRaf();
          assert(cityList.hidden === false, "Expected visible city list before empty-query oninput");
          searchInput.value = "";
          searchInput.oninput();
          assert(clearBtn.hidden === true && cityList.hidden === true && resultsSection.hidden === true && timers.size === 0 && frameScheduler.getPendingCount() === 0, "Empty-query oninput must clear results immediately with 0 pending timers/rAFs");

          // Modal close (cancelPendingNominatimSearch) cancels pending rAF and aborts in-flight remote request
          lastRemoteSignal = null;
          setGlobal("fetch", async (url, init) => {
            if (String(url).includes("nominatim.openstreetmap.org/search")) {
              lastRemoteSignal = init && init.signal ? init.signal : null;
              return new Promise((resolve, reject) => {
                if (lastRemoteSignal) {
                  lastRemoteSignal.addEventListener("abort", () => {
                    const err = new Error("Aborted");
                    err.name = "AbortError";
                    reject(err);
                  }, { once: true });
                }
              });
            }
            return { ok: false };
          });
          searchInput.value = "كربلاء المقدسة";
          searchInput.oninput();
          flushTimersUpTo(100);
          // Trigger 400ms remote timer (starts fetch with AbortController) while rAF is still pending
          flushTimersUpTo(400);
          // Flush min-interval wait timer if scheduled
          flushTimersUpTo(1000);
          for (let i = 0; i < 6; i++) await Promise.resolve();
          const prevCanceledBeforeClose = canceledRafIds.length;
          state.locationDialogOpen = false;
          byId.get("modalRoot").hidden = true;
          lazyHooks.cancelPendingNominatimSearch();
          for (let i = 0; i < 4; i++) await Promise.resolve();
          assert(frameScheduler.getPendingCount() === 0 && timers.size === 0 && canceledRafIds.length > prevCanceledBeforeClose && Boolean(lastRemoteSignal && lastRemoteSignal.aborted), "Modal close must cancel pending search rAF/timers and abort in-flight remote AbortController");

          // 2c. Calculation settings modal: single-fire deduplicated preview + reused DOM rows
          let baseTimesCalls = 0;
          coreHooks.getBaseTimes = (...args) => {
            baseTimesCalls += 1;
            return origGetBaseTimes(...args);
          };
          state.calcSettings = cloneDefaultCalcSettings();
          state.calcSettingsDraft = null;

          openCalcSettingsModal(createMockElement("button"));
          flushNextRaf();
          const previewGrid = dynamicEls.get("calcPreviewGrid");
          const formEl = dynamicEls.get("calcSettingsForm");
          const methodEl = dynamicEls.get("calcMethodSelect");
          const resetBtn = dynamicEls.get("calcResetBtn");
          assert(Boolean(previewGrid && formEl && methodEl && resetBtn), "Calc modal must render preview grid, form, method select, and reset button");
          assert(previewGrid.innerHTMLWrites === 0 && previewGrid.children.length === 7, `openCalcSettingsModal must build 7 preview rows via DOM nodes with 0 innerHTML writes (writes=${previewGrid.innerHTMLWrites}, rows=${previewGrid.children.length})`);
          const initialFajrRow = previewGrid.children[0];
          const initialFajrTimeEl = initialFajrRow.children[1];
          assert(initialFajrTimeEl && initialFajrTimeEl.id === "calcPreview_fajr" && Boolean(initialFajrTimeEl.textContent), "Preview row must preserve #calcPreview_fajr ID and formatted time textContent");

          // Consecutive input + change events for the same edit must run getBaseTimes() only ONCE
          baseTimesCalls = 0;
          methodEl.value = "Tehran";
          formEl.dispatchEvent({ type: "input" });
          formEl.dispatchEvent({ type: "change" });
          assert(baseTimesCalls === 1, `Consecutive input+change events for identical draft must call getBaseTimes once (got ${baseTimesCalls})`);
          assert(previewGrid.innerHTMLWrites === 0 && previewGrid.children[0] === initialFajrRow && previewGrid.children[0].children[1] === initialFajrTimeEl, "Updating preview must reuse existing .calc-preview-item and #calcPreview_<key> DOM nodes");

          // Reset button must force-refresh preview
          baseTimesCalls = 0;
          resetBtn.onclick();
          assert(baseTimesCalls === 1 && methodEl.value === "Jafari", `#calcResetBtn must reset to defaults and refresh preview once (calls=${baseTimesCalls}, method=${methodEl.value})`);

          // 2d. Unresolved preview states (resolving shimmer -> unset placeholders -> live refresh on resolution)
          previewGrid.children.length = 0;
          state.coords = null;
          state.location = { lat: null, lng: null, cityAr: "", countryAr: "", tz: "", source: "unset" };
          state.locationStatus = "resolving";
          openCalcSettingsModal(createMockElement("button"));
          flushNextRaf();
          const unresolvedGrid = dynamicEls.get("calcPreviewGrid");
          const unresolvedStatus = dynamicEls.get("calcPreviewStatus");
          assert(Boolean(unresolvedGrid && unresolvedStatus) && unresolvedGrid.innerHTMLWrites === 0 && unresolvedGrid.children.length === 7, "Calc modal must render 7 preview rows and #calcPreviewStatus with 0 innerHTML writes while location resolves");
          const unresolvedRows = unresolvedGrid.children.map(row => row.children[1]);
          assert(unresolvedRows.every(el => el.getAttribute("data-sk") === "" && el.getAttribute("aria-hidden") === "true" && el.textContent === "\u00A0" && !el.classList.contains("is-placeholder")), "Resolving location state must render [data-sk] shimmer spans with aria-hidden='true' and non-breaking space");
          assert(unresolvedStatus.hidden === false && unresolvedStatus.textContent === "جارٍ تحديد الموقع لمعاينة الأوقات...", `Resolving state must show Arabic loading status in #calcPreviewStatus (hidden=${unresolvedStatus.hidden}, text=${unresolvedStatus.textContent})`);

          // Transition to unset/failed location while modal remains open
          state.locationStatus = "unset";
          coreHooks.syncLocationUI();
          assert(unresolvedGrid.innerHTMLWrites === 0 && unresolvedRows.every(el => el.getAttribute("data-sk") === null && el.getAttribute("aria-hidden") === null && el.classList.contains("is-placeholder") && el.textContent === "--:--"), "Unset location state must render '--:--' placeholders with .is-placeholder and clear [data-sk]/aria-hidden");
          assert(unresolvedStatus.hidden === false && unresolvedStatus.textContent === "اختر مدينتك لمعاينة أوقات الصلاة اليوم.", `Unset state must show Arabic guidance in #calcPreviewStatus (hidden=${unresolvedStatus.hidden}, text=${unresolvedStatus.textContent})`);

          // Live refresh when location resolves while modal stays open
          applyCityState(CITY_PRESETS.najaf, { source: "catalog" });
          state.locationStatus = "ready";
          coreHooks.syncLocationUI();
          assert(unresolvedGrid.innerHTMLWrites === 0 && unresolvedRows.every(el => el.getAttribute("data-sk") === null && el.getAttribute("aria-hidden") === null && !el.classList.contains("is-placeholder") && Boolean(el.textContent) && el.textContent !== "--:--" && el.textContent !== "\u00A0"), "Resolving location while calc modal is open must refresh all 7 preview spans with formatted times and reuse DOM rows");
          assert(unresolvedStatus.hidden === true && unresolvedStatus.textContent === "", `Resolved location must hide #calcPreviewStatus (hidden=${unresolvedStatus.hidden}, text=${unresolvedStatus.textContent})`);
      });
    }
  );

  return validatorResult(
    "location-hub-perf",
    errors,
    "DocumentFragment city list batching (0 btn.innerHTML), rAF search coalescing + cancel on clear/close, memoized indexed fallback catalog, guarded manifest hooks, and deduplicated calc preview row reuse verified"
  );
}

// === PART 4: Reader Auto-Scroll & Reduced-Motion / AppBar Caching ===
function validateReaderAutoScrollPerf() {
  const { errors, assert } = createAssert();
  const readerJs = readText("assets/js/pages/aml.js");
  const stateJs = readText("assets/js/state.js");

  // 1. Sub-block checks in reader.js and state.js (other static checks in PERF_SOURCE_CHECKS)
  const stepAutoScrollSrc = readerJs.match(/function stepReaderAutoScroll\(ts\)\s*\{[\s\S]*?\n\}/)?.[0] || "";
  const appBarBlock = stateJs.match(/const appBar = \$\("#appBar"\);[\s\S]*?\n\}/)?.[0] || "";
  runSourceChecks(assert, { stepAutoScrollSrc, appBarBlock }, [
    {
      file: "stepAutoScrollSrc",
      mustInclude: [['scrollReaderTo(reachedBottom ? maxScroll : nextTop, "instant")', "stepReaderAutoScroll must pass 'instant' to scrollReaderTo and read cached #readerView instead of querying $('#readerView') per frame"]],
      mustExclude: [['$("#readerView")', "stepReaderAutoScroll must pass 'instant' to scrollReaderTo and read cached #readerView instead of querying $('#readerView') per frame"]]
    },
    {
      file: "appBarBlock",
      mustInclude: [['addEventListener("scroll"', "state.js must resolve const appBar = $('#appBar') once and skip registering the scroll listener when #appBar is absent"]],
      mustExclude: [['$("#appBar")?.classList', "state.js must resolve const appBar = $('#appBar') once and skip registering the scroll listener when #appBar is absent"]],
      mustMatch: [[/if \(appBar && typeof addEventListener === "function"\)/, "state.js must resolve const appBar = $('#appBar') once and skip registering the scroll listener when #appBar is absent"]]
    }
  ]);

  // 2. Runtime: prefersReducedMotion() MediaQueryList caching, change listener, matchMedia swap guard, and listener-less mocks
  withMockEnv({ globalKeys: ["window", "matchMedia"] }, ({ setGlobal }) => {
    const installMql = (initialMatches, opts) => {
      const m = createMockMatchMedia(initialMatches, opts);
      setGlobal("window", { matchMedia: m.matchMedia });
      setGlobal("matchMedia", m.matchMedia);
      return m;
    };

    const m1 = installMql(false);
    for (let i = 0; i < 10; i++) {
      assert(prefersReducedMotion() === false, "prefersReducedMotion() must return false when initial MQL matches is false");
    }
    assert(m1.calls === 1, `prefersReducedMotion() must cache MediaQueryList across repeated calls (got ${m1.calls} matchMedia calls)`);
    assert(m1.listenerCount() === 1, "prefersReducedMotion() must attach a 'change' listener to the cached MediaQueryList");

    for (const val of [true, false]) {
      m1.dispatchChange(val);
      assert(prefersReducedMotion() === val && m1.calls === 1, `prefersReducedMotion() must update cached boolean to ${val} without re-calling matchMedia`);
    }

    const m2 = installMql(true);
    assert(prefersReducedMotion() === true, "prefersReducedMotion() must detect replaced window.matchMedia function reference");
    assert(m1.removed === true, "prefersReducedMotion() must detach listener from previous MediaQueryList when matchMedia is replaced");
    assert(m2.calls === 1 && m2.listenerCount() === 1, "prefersReducedMotion() must attach a 'change' listener to replacement MediaQueryList");
    m2.dispatchChange(false);
    assert(prefersReducedMotion() === false && m2.calls === 1, "prefersReducedMotion() must update via standard change listener without extra matchMedia calls");

    const m3 = installMql(true, { withListeners: false });
    assert(prefersReducedMotion() === true && m2.removed === true && m3.calls === 1, "prefersReducedMotion() must detach previous listener and handle listener-less MediaQueryList mocks without throwing");
  });

  // 3. Runtime: #appBar scroll listener registration skipped when absent (/aml) and bound once when present
  if (appBarBlock) {
    const runAppBarCheck = hasAppBar => {
      let queryCalls = 0;
      const toggled = [];
      const mockBar = createMockElement("header", "appBar");
      const origToggle = mockBar.classList.toggle;
      mockBar.classList.toggle = (cls, force) => {
        toggled.push({ cls, force });
        return origToggle(cls, force);
      };
      const target = createMockEventTarget();
      const sandbox = {
        $: sel => {
          if (sel === "#appBar") queryCalls++;
          return hasAppBar && sel === "#appBar" ? mockBar : null;
        },
        addEventListener: target.addEventListener,
        scrollY: 0
      };
      runInVmSandbox(appBarBlock, sandbox, { filename: "assets/js/state.js#appBar" });
      return { queryCalls, scrollListeners: target.listeners.get("scroll") || [], toggled, sandbox };
    };

    const amlRes = runAppBarCheck(false);
    assert(amlRes.queryCalls === 1 && amlRes.scrollListeners.length === 0, `When #appBar is absent (/aml), state.js must register 0 scroll listeners (got ${amlRes.scrollListeners.length})`);

    const appRes = runAppBarCheck(true);
    assert(appRes.queryCalls === 1 && appRes.scrollListeners.length === 1 && appRes.scrollListeners[0].opts?.passive === true, "When #appBar is present, state.js must register exactly 1 passive scroll listener");
    appRes.sandbox.scrollY = 20;
    appRes.scrollListeners[0].fn();
    appRes.sandbox.scrollY = 0;
    appRes.scrollListeners[0].fn();
    assert(appRes.queryCalls === 1 && appRes.toggled.length === 2 && appRes.toggled[0].force === true && appRes.toggled[1].force === false, `#appBar scroll handler must reuse cached element with 0 per-scroll DOM queries (got ${appRes.queryCalls} total queries)`);
  }

  // 4. Runtime: reader auto-scroll loop uses behavior:"instant", 0 per-frame #readerView queries, 0 per-frame matchMedia calls, and stops on reduced-motion change
  {
    const strippedReader = stripEsmSyntax(readerJs);

    let readerViewQueries = 0;
    const scrollCalls = [];
    const frames = createFakeFrameScheduler();
    let scrollYVal = 0;

    const readerViewEl = createMockElement("div", "readerView");
    const autoScrollBtn = createMockElement("button", "readerAutoScrollBtn");
    const mqlMock = createMockMatchMedia(false);

    const mockWin = createMockEventTarget({
      innerHeight: 800,
      get scrollY() { return scrollYVal; },
      scrollTo(opts) {
        scrollCalls.push(opts);
        if (opts && typeof opts.top === "number") scrollYVal = opts.top;
      },
      matchMedia: mqlMock.matchMedia
    });
    const mockDoc = createNullQueryDoc({
      hidden: false,
      documentElement: { scrollHeight: 4000, clientHeight: 800, scrollTop: 0 },
      querySelector(sel) {
        if (sel === "#readerView") {
          readerViewQueries++;
          return readerViewEl;
        }
        if (sel === "#readerAutoScrollBtn") return autoScrollBtn;
        return null;
      }
    });

    let cachedMqlInit = false, cachedReduced = false;
    const noop = () => {}, idFn = s => s;
    const sandbox = {
      window: mockWin, document: mockDoc, navigator: {},
      URL, URLSearchParams, Map, Set, Date, Math, Number, String, Array, Object, Boolean, console,
      setTimeout: () => 1, clearTimeout: noop, cancelAnimationFrame: frames.cancelAnimationFrame,
      requestAnimationFrame: frames.requestAnimationFrame,
      $: (sel, root) => (root || mockDoc).querySelector(sel), $$: () => [], el: () => ({}),
      bindHooks: (req = [], opt = []) => {
        const out = Object.create(null);
        for (const n of req) out[n] = (...args) => sandbox.coreHooks[n](...args);
        for (const n of opt) out[n] = (...args) => sandbox.coreHooks[n]?.(...args);
        return out;
      },
      createLazyModuleLoader: fn => ({ load: fn, get: () => null }),
      clearTimer: id => { if (id != null) sandbox.clearTimeout(id); return null; },
      coreHooks: { itemDetailCache: new Map(), normalizeReaderAutoScrollSpeed: () => 60, isWakeLockSupported: () => false, toast: noop },
      lazyHooks: {}, sharedRefs: {},
      BOOKMARKS_KEY: "b", COLLECTIONS_KEY: "c", READING_PROGRESS_KEY: "r",
      DEFAULT_COLLECTION_ID: "favorites", FAVORITES_TAG: "fav",
      READING_PROGRESS_MIN_CHARS: 400, READING_PROGRESS_DEBOUNCE_MS: 250,
      state: { readerAutoScrollSpeed: 60, activeReader: null },
      ic: () => "", setSvgIcon: noop, announceStatus: noop, hideAndMoveFocus: noop,
      formatArCount: String, stripArabicTashkeel: idFn, normalizeUiDigits: idFn,
      copyTextFallback: async () => false,
      prefersReducedMotion: () => {
        if (!cachedMqlInit) {
          cachedMqlInit = true;
          const q = mockWin.matchMedia("(prefers-reduced-motion: reduce)");
          cachedReduced = Boolean(q.matches);
          q.addEventListener("change", e => { cachedReduced = Boolean(e.matches); });
        }
        return cachedReduced;
      },
      readLocalStorageJson: () => null, writeLocalStorageJson: noop, notifyBackupDataChanged: noop,
      syncSavedDeedMetaCache: noop, focusElementSafely: noop, syncDisclosureTrigger: noop,
      preserveFocusAcrossRender: noop, escapeAttrVal: idFn, escapeIdSelector: idFn,
      syncChecklistAccordionSteps: noop, bindChecklistAccordionToggles: noop,
      bindClick: (sel, fn) => { const n = sandbox.$(sel); if (n) n.onclick = fn; return n; },
      isItemInAnyCollection: () => false, hasCustomCollections: () => false,
      toggleFavoriteCollectionItem: () => ({ ok: true, saved: true }),
      getItemReadingTextLengthLight: () => 0, getSavedReadingProgress: () => null,
      openNativeDialog: noop, closeNativeDialog: noop, bindDialogBackdropDismiss: noop,
      bindModalWarmup: noop, toast: noop, openTasbihModal: noop, loadDeedModalModule: async () => ({}),
      cancelRaf: id => { if (id != null && typeof sandbox.cancelAnimationFrame === "function") sandbox.cancelAnimationFrame(id); return null; }
    };
    sandbox.globalThis = sandbox;

    const { result: api } = runInVmSandbox(
      `${strippedReader}\n;({ startReaderAutoScroll, stopReaderAutoScroll, isRunning: () => readerAutoScrollRunning });`,
      sandbox,
      { filename: "assets/js/pages/aml.js#autoscroll" }
    );

    const started = api.startReaderAutoScroll();
    assert(started === true, "startReaderAutoScroll() must start when reader is visible and scrollable");
    const queriesAfterStart = readerViewQueries;
    const matchMediaAfterStart = mqlMock.calls;

    // Run 30 frames (500 ms at ~16.67 ms/frame, speed 60 px/s -> ~30 px)
    let ts = 1000;
    for (let f = 0; f < 30; f++) {
      if (!frames.flushNext(ts)) break;
      ts += 16.67;
    }

    assert(scrollCalls.length > 0 && scrollCalls.every(c => c && c.behavior === "instant"), `Auto-scroll frames must call window.scrollTo with behavior:'instant' (got ${JSON.stringify(scrollCalls.slice(0, 3))})`);
    assert(scrollYVal >= 25, `Auto-scroll over 500 ms at 60 px/s must advance scrollY smoothly (got ${scrollYVal} px)`);
    assert(readerViewQueries === queriesAfterStart, `stepReaderAutoScroll must perform 0 #readerView queries per frame (got ${readerViewQueries - queriesAfterStart} extra queries)`);
    assert(mqlMock.calls === matchMediaAfterStart && mqlMock.calls === 1, `stepReaderAutoScroll must perform 0 extra matchMedia calls per frame (got ${mqlMock.calls} total)`);

    // Toggling reduced-motion mid-scroll stops on the next frame
    mqlMock.dispatchChange(true);
    frames.flushNext(ts + 16.67);
    assert(api.isRunning() === false, "Auto-scroll must stop on the next frame when prefers-reduced-motion changes to reduce");
  }

  return validatorResult(
    "reader-autoscroll-perf",
    errors,
    "instant auto-scroll steps, 0 per-frame #readerView/matchMedia lookups, cached MQL change/swap guard, and guarded #appBar scroll listener verified"
  );
}

async function validatePerfRuntime(datasets) {
  const results = [
    validateHydrationPerf(datasets),
    validateTasbihTapPerf(),
    await validateLocationHubPerf(),
    validateReaderAutoScrollPerf()
  ];
  return validatorResult("perf-runtime", results.flatMap(r => r.errors), results.map(r => r.summary).join(" | "));
}



const LAZY_ONLY_MODULES = new Set([
  "./assets/js/location-hub.min.js",
  "./assets/js/location-ip.min.js",
  "./assets/js/qibla.min.js",
  "./assets/js/backup.min.js",
  "./assets/js/adhan-audio.min.js",
  "./assets/js/provenance-popover.min.js",
  "./assets/js/imsakiyah-modal.min.js",
  "./assets/js/alert-sync.min.js",
  "./assets/js/tasbih-modal.min.js",
  "./assets/js/catalog-sync.min.js"
]);

function computeTransitiveStaticGraph(entryRelFile) {
  const visited = new Set();
  const stack = [entryRelFile];
  while (stack.length > 0) {
    const cur = stack.pop();
    if (visited.has(cur)) continue;
    visited.add(cur);
    for (const dep of extractRelativeStaticImports(cur)) {
      if (!visited.has(dep)) stack.push(dep);
    }
  }
  return visited;
}

function parseUnicodeRange(rangeStr) {
  const ranges = [];
  for (const part of rangeStr.split(",")) {
    const m = /^U\+([0-9A-Fa-f]+)(?:-([0-9A-Fa-f]+))?$/.exec(part.trim());
    if (m) ranges.push([Number.parseInt(m[1], 16), m[2] ? Number.parseInt(m[2], 16) : Number.parseInt(m[1], 16)]);
  }
  return ranges;
}

async function validatePerfBudgets() {
  const { errors, assert } = createAssert();
  const timesJs = readText("assets/js/pages/times.js");
  const coreJs = readText("assets/js/core-app.js");
  const catalogStoreJs = readText("assets/js/catalog-store.js");
  const baseCss = readText("assets/css/base.css");
  const overlaysCss = readText("assets/css/overlays.css");
  const deedSharedCss = readText("assets/css/deed-shared.css");
  const calendarHtml = readText("calendar.html");
  const skeletonBootJs = readText("assets/js/skeleton-boot.js");
  const swJs = readText("sw.js");
  const swPrecacheHashes = parseSwManifest(swJs).precacheHashes || {};

  // 1. Sub-block & filesystem static assertions (other static checks in PERF_SOURCE_CHECKS)
  const hydrateFnSrc = catalogStoreJs.match(/function hydrateCatalogState\(bundle\) \{[\s\S]*?\n\}/)?.[0] || "";
  assert(Boolean(hydrateFnSrc), "catalog-store.js hydrateCatalogState must NOT unconditionally call ensureCitationsLoaded()");
  assert(!existsSync(resolve(REPO_ROOT, "data/offline_fallback_cities.json")) && existsSync(resolve(REPO_ROOT, "data/cities.json")) && existsSync(resolve(REPO_ROOT, "assets/js/location-ip.js")) && existsSync(resolve(REPO_ROOT, "assets/js/pages/times-interactions.js")), "data/offline_fallback_cities.json must be removed and cities.json, location-ip.js, and times-interactions.js must exist");
  for (const modPath of ["assets/js/imsakiyah-modal.js", "assets/js/adhan-audio.js", "assets/js/catalog-sync.js", "assets/js/provenance-popover.js", "assets/js/catalog-store.js", "assets/js/worship-history.js", "assets/js/search-helpers.js"]) {
    assert(existsSync(resolve(REPO_ROOT, modPath)), `Missing extracted module ${modPath}`);
  }
  const calendarHtmlNoInline = calendarHtml.replace(/<script>[\s\S]*?<\/script>/gi, "");
  const adhanAudioDeps = computeTransitiveStaticGraph("assets/js/adhan-audio.js");
  assert(!adhanAudioDeps.has("assets/js/catalog-sync.js") && !adhanAudioDeps.has("assets/js/catalog-store.js"), `assets/js/adhan-audio.js must not statically import catalog-sync.js or catalog-store.js (got: ${Array.from(adhanAudioDeps).join(", ")})`);
  assert(extractRelativeStaticImports("assets/js/state.js").length === 0, "assets/js/state.js must remain a zero-import leaf module");
  const fetchColdSrc = catalogStoreJs.match(/const fetchColdBundle = \(\) => \{[\s\S]*?return Promise\.all\(\[[\s\S]*?\]\)/)?.[0] || "";
  assert(Boolean(fetchColdSrc), "catalog-store.js fetchColdBundle must omit forceRefresh: true so cold fetches can hit SW CacheStorage");
  {
    const renderFnSrc = timesJs.match(/function renderWorshipTimes\(\) \{[\s\S]*?\n\}/)?.[0] || "";
    const barrierGuardIdx = renderFnSrc.indexOf("if (worshipBootState.sectionsBarrierActive)");
    assert(barrierGuardIdx > 0 && renderFnSrc.indexOf("paintHeroFromCoreStations(", barrierGuardIdx) > barrierGuardIdx && renderFnSrc.indexOf("buildWorshipStations(") > barrierGuardIdx && renderFnSrc.indexOf("renderWorshipSections(") > barrierGuardIdx && renderFnSrc.includes("worshipBootState.pendingPostBarrierRender = true;") && renderFnSrc.includes("state.dirtyTabs.tracker = true;"), "times.js renderWorshipTimes must paint hero clock via paintHeroFromCoreStations and short-circuit sections when worshipBootState.sectionsBarrierActive is true before buildWorshipStations/renderWorshipSections");
  }
  const precacheFn = swJs.match(/async function precacheAssets[\s\S]*?\n\}/)?.[0] || "";
  const ensureOverlaysSrc = coreJs.match(/function ensureOverlaysCss\(\)\s*\{[\s\S]*?\n\}/)?.[0] || "";
  assert(Boolean(ensureOverlaysSrc), "ensureOverlaysCss() must load only OVERLAYS_CSS_HREF and not secondary stylesheets");
  const bootPageSrc = coreJs.match(/function bootPage\(pageConfig = \{\}\) \{[\s\S]*?const runInit = \(\) => \{/)?.[0] || "";
  runSourceChecks(assert, { hydrateFnSrc, calendarHtmlNoInline, fetchColdSrc, precacheFn, ensureOverlaysSrc, bootPageSrc }, [
    { file: "hydrateFnSrc", mustExclude: [["ensureCitationsLoaded", "catalog-store.js hydrateCatalogState must NOT unconditionally call ensureCitationsLoaded()"]] },
    {
      file: "calendarHtmlNoInline",
      mustInclude: [['<link rel="preload" as="fetch" crossorigin="anonymous" fetchpriority="high" href="./data/mafatih_index.json">', "calendar.html must declare high-priority fetch preload for mafatih_index.json and exclude calendar_schedule.json/hijri_day_buckets.json"]],
      mustExclude: ["calendar_schedule.json", "hijri_day_buckets.json"].map(t => [t, "calendar.html must declare high-priority fetch preload for mafatih_index.json and exclude calendar_schedule.json/hijri_day_buckets.json"])
    },
    { file: "fetchColdSrc", mustExclude: [["forceRefresh: true", "catalog-store.js fetchColdBundle must omit forceRefresh: true so cold fetches can hit SW CacheStorage"]] },
    {
      file: "precacheFn",
      mustInclude: ["cache: 'default'", "cache: 'no-cache'", "HTML_CLEAN_ROUTES"].map(t => [t, "sw.js precacheAssets must use 'default'/'no-cache' (never 'reload') and HTML_CLEAN_ROUTES"]),
      mustExclude: [["cache: 'reload'", "sw.js precacheAssets must use 'default'/'no-cache' (never 'reload') and HTML_CLEAN_ROUTES"]]
    },
    { file: "ensureOverlaysSrc", mustExclude: ["typography-controls.css", "DEED_SHARED_CSS_HREF"].map(t => [t, "ensureOverlaysCss() must load only OVERLAYS_CSS_HREF and not secondary stylesheets"]) },
    {
      file: "bootPageSrc",
      mustInclude: ["IP_GEOLOCATION_ENDPOINT", "autoDetectLocationByIpIfUnset", "prefetchedResponsePromise"].map(t => [t, "core-app.js bootPage() must use strict opt-in parallelIpGeo === true and start IP geolocation fetch in parallel before DOMContentLoaded"]),
      mustExclude: [['p !== "aml"', "core-app.js bootPage() must use strict opt-in parallelIpGeo === true and start IP geolocation fetch in parallel before DOMContentLoaded"]],
      mustMatch: [[/pageConfig\??\.parallelIpGeo\s*===\s*true/, "core-app.js bootPage() must use strict opt-in parallelIpGeo === true and start IP geolocation fetch in parallel before DOMContentLoaded"]]
    }
  ]);
  const barrierMatch = timesJs.match(/const BOOT_IP_BARRIER_MS\s*=\s*(\d+);/);
  assert(Boolean(barrierMatch) && Number(barrierMatch[1]) <= 350, `times.js BOOT_IP_BARRIER_MS must be capped at 350ms (got ${barrierMatch ? barrierMatch[1] : "none"})`);

  // 2. Runtime: WorshipSchedule.filterWorshipSchedule memoization
  {
    const sampleCore = [
      { id: "subh", category: "prayer", isCore: true, time: new Date(2026, 0, 1, 5, 0) },
      { id: "layl", category: "deed", isCore: true, time: new Date(2026, 0, 1, 3, 0) }
    ];
    const sampleGrouped = new Map([["subh", [
      { id: "m-1", name: "تعقيب صلاة الصبح", rawItem: { id: 1, type: "تعقيب", title: "تعقيب صلاة الصبح" } },
      { id: "m-2", name: "دعاء الصباح", rawItem: { id: 2, type: "دعاء", title: "دعاء الصباح" } }
    ]]]);
    const sampleAnytime = [{ id: "m-3", name: "دعاء يومي", rawItem: { id: 3, type: "دعاء", title: "دعاء يومي" } }];
    const f1 = { obligatory: true, nightPrayer: false, nawafil: false, taqibat: true, adhkar: true };
    const r1 = WorshipSchedule.filterWorshipSchedule(sampleCore, sampleGrouped, sampleAnytime, f1);
    const r2 = WorshipSchedule.filterWorshipSchedule(sampleCore, sampleGrouped, sampleAnytime, { ...f1 });
    assert(r1 === r2, "filterWorshipSchedule must return the memoized object reference for identical inputs and filters");
    const r3 = WorshipSchedule.filterWorshipSchedule(sampleCore, sampleGrouped, sampleAnytime, { ...f1, taqibat: false });
    assert(r3 !== r1 && (r3.groupedMafatih.get("subh") || []).length === 1, "filterWorshipSchedule must recompute when filter flags change");
    const hero1 = WorshipSchedule.filterWorshipSchedule(sampleCore, null, [], f1);
    const hero2 = WorshipSchedule.filterWorshipSchedule(sampleCore, null, [], { ...f1 });
    assert(hero1 === hero2, "filterWorshipSchedule must hit cache for empty array literals (updateHeroClock pattern)");
  }

  // 2b. Single-layer SW CacheStorage catalog loading (0 IndexedDB opens, 0 eager catalog_manifest.json fetches) & lean revalidateCachedDetails
  {
    const readIdb = createMockIndexedDB({ waitForReads: true });
    let fetchedUrls = [];

    await withMockEnv(
      {
        globalKeys: ["indexedDB", "localStorage", "fetch", "requestIdleCallback"],
        state: {
          data: [], dataById: new Map(), dataLoaded: false, dataPromise: null, dataError: null,
          catalogScope: null, dataMode: "static", calendarSchedule: null, hijriDayBuckets: null,
          timingWindows: null, sourcesCatalog: [], sourcesById: new Map(), citationsById: null,
          citationsLoaded: false, catalogManifest: null, manifestHashes: {}, dailyItems: [],
          activeTab: "calendar", dirtyTabs: { calendar: false, library: false, tracker: false }
        },
        coreHooks: {
          scheduleIdleWork: () => {}, getCurrentPageId: () => "calendar", getActivePageConfig: () => null,
          ensureTabRendered: () => {}, maybeOpenDeedFromUrl: () => {}, renderWorshipTimes: () => {},
          precomputeNormFields: () => {}, toast: () => {}
        },
        cleanup: () => readIdb.closeLastDb()
      },
      async ({ setGlobal }) => {
        const ls = createMockStorage();
        setGlobal("localStorage", ls);
        setGlobal("indexedDB", readIdb.indexedDB);
        setGlobal("fetch", async url => {
          const u = String(url);
          fetchedUrls.push(u);
          if (u.includes("mafatih_home_index.json")) return jsonResponse([{ id: 201, title: "home-net" }]);
          if (u.includes("mafatih_index.json")) return jsonResponse([{ id: 101, title: "full-net" }]);
          if (u.includes("calendar_schedule.json")) return jsonResponse({ rules: { "1-1": [201] }, buckets: { hijri: { "1-1": [201] } }, hijri_months: { version: 1, years: {} } });
          if (u.includes("catalog_manifest.json")) return jsonResponse({ files: { "details/chunk_0.json": "h0-new", "details/chunk_1.json": "h1-new", "details/chunk_2.json": "h2-new" } });
          return jsonResponse(null, 404);
        });

        const resetCase = () => {
          readIdb.closeLastDb();
          readIdb.state.openCount = 0;
          fetchedUrls = [];
          ls.clear();
          Object.assign(state, { data: [], dataById: new Map(), dataLoaded: false, dataPromise: null, dataError: null, catalogScope: null, calendarSchedule: null, hijriDayBuckets: null, catalogManifest: null, manifestHashes: {} });
        };

        // Case 1: home scope always consumes fetch/SW CacheStorage even if legacy IDB warm flags exist
        resetCase();
        ls.setItem("mafatih_catalog_idb_warm_v1", "1");
        ls.setItem("mafatih_catalog_idb_warm_home_v1", "1");
        const homeRes = await loadCatalogInBackground({ index: true, schedule: true, buckets: true, homeIndex: true });
        assert(readIdb.state.openCount === 0 && fetchedUrls.includes("./data/mafatih_home_index.json") && fetchedUrls.includes("./data/calendar_schedule.json") && !fetchedUrls.some(u => u.includes("catalog_manifest.json")) && homeRes[0]?.id === 201, `Home catalog load must perform 0 indexedDB.open calls and 0 manifest fetches (opens=${readIdb.state.openCount}, urls=${fetchedUrls.join(",")})`);

        // Case 2: full scope always consumes fetch/SW CacheStorage with 0 IDB opens and 0 manifest fetches
        resetCase();
        ls.setItem("mafatih_catalog_idb_warm_full_v1", "1");
        const fullRes = await loadCatalogInBackground({ index: true, schedule: false, buckets: false, homeIndex: false });
        assert(readIdb.state.openCount === 0 && fetchedUrls.includes("./data/mafatih_index.json") && !fetchedUrls.some(u => u.includes("catalog_manifest.json")) && fullRes[0]?.id === 101, `Full catalog load must perform 0 indexedDB.open calls and 0 manifest fetches (opens=${readIdb.state.openCount}, urls=${fetchedUrls.join(",")})`);

        // Case 3: on-demand revalidateCachedDetails only flags locally stored stale chunks and never seeds uncached chunks into localStorage
        resetCase();
        ls.setItem("mafatih_manifest_hashes_v1", JSON.stringify({ "details/chunk_0.json": "h0-old" }));
        const reval = await revalidateCachedDetails();
        const storedAfter = JSON.parse(ls.getItem("mafatih_manifest_hashes_v1") || "{}");
        assert(reval.staleBuckets.length === 1 && reval.staleBuckets[0] === 0 && !("details/chunk_1.json" in storedAfter) && !("details/chunk_2.json" in storedAfter), `revalidateCachedDetails must detect stale chunk 0 without seeding uncached chunks (stale=${JSON.stringify(reval.staleBuckets)}, stored=${JSON.stringify(storedAfter)})`);

        // Case 4: prefetched response handoff consumes prefetchedResponsePromise with 0 duplicate fetches, bypasses on conditional headers / forceRefresh, and preserves error fallback
        resetCase();
        const prefetchedIdx = Promise.resolve(jsonResponse([{ id: 301, title: "prefetched-home" }], 200, { etag: '"et-pre"' }));
        const prefetchedSched = Promise.resolve(jsonResponse({ rules: { "1-1": [301] }, buckets: { hijri: { "1-1": [301] } }, hijri_months: { version: 1, years: {} } }));
        const preRes = await loadCatalogInBackground({ index: true, schedule: true, buckets: true, homeIndex: true }, { indexPromise: prefetchedIdx, schedulePromise: prefetchedSched });
        assert(fetchedUrls.length === 0 && preRes[0]?.id === 301 && state.calendarSchedule?.["1-1"]?.[0] === 301, `loadCatalogInBackground must consume prefetched promises with 0 extra fetches (urls=${fetchedUrls.join(",")}, id=${preRes[0]?.id})`);

        // Conditional header & forceRefresh must bypass prefetchedResponsePromise
        fetchedUrls = [];
        const unusedPrefetch = Promise.resolve(jsonResponse([{ id: 999, title: "stale-prefetch" }]));
        const condRes = await loadCatalogIndex({ withMeta: true, homeIndex: true, etag: '"et-1"', prefetchedResponsePromise: unusedPrefetch });
        const forceRes = await loadCatalogIndex({ withMeta: true, homeIndex: true, forceRefresh: true, prefetchedResponsePromise: unusedPrefetch });
        assert(fetchedUrls.length === 2 && condRes.data?.[0]?.id === 201 && forceRes.data?.[0]?.id === 201, `Conditional headers and forceRefresh must bypass prefetchedResponsePromise (urls=${fetchedUrls.length})`);

        // Rejected prefetched response must trigger state.dataError and toast fallback
        resetCase();
        let toastCount = 0;
        await withPatched(coreHooks, { toast: () => { toastCount++; } }, async () => {
          const failedPrefetch = Promise.reject(new Error("offline-prefetch"));
          failedPrefetch.catch(() => {});
          const errRes = await loadCatalogInBackground({ index: true, schedule: false, buckets: false, homeIndex: true }, { indexPromise: failedPrefetch, schedulePromise: null });
          assert(Array.isArray(errRes) && errRes.length === 0 && Boolean(state.dataError) && state.dataLoaded === false && toastCount === 1, `Rejected prefetched response must set state.dataError and trigger toast fallback (toasts=${toastCount})`);
        });

        // Case 5: core-app.js loadCatalogInBackground starts JSON fetches synchronously in parallel with catalog-store dynamic import and deduplicates concurrent calls
        resetCase();
        const p1 = coreLoadCatalogInBackground({ index: true, schedule: true, buckets: true, homeIndex: true });
        const syncUrlsAfterFirst = fetchedUrls.slice();
        const p2 = coreLoadCatalogInBackground({ index: true, schedule: true, buckets: true, homeIndex: true });
        const [r1, r2] = await Promise.all([p1, p2]);
        assert(syncUrlsAfterFirst.includes("./data/mafatih_home_index.json") && syncUrlsAfterFirst.includes("./data/calendar_schedule.json") && fetchedUrls.length === 2 && r1[0]?.id === 201 && r2[0]?.id === 201, `core-app.js loadCatalogInBackground must prefetch JSONs synchronously and deduplicate concurrent calls with 0 duplicate fetches (syncUrls=${syncUrlsAfterFirst.join(",")}, totalUrls=${fetchedUrls.join(",")})`);
      }
    );
  }

  // 2c. Runtime check: scheduleCooperativeIdleTasks yields across separate idle/macrotask turns when timeRemaining is low
  {
    const ricQueue = [];
    await withMockEnv(
      {
        timers: true,
        globalKeys: ["requestIdleCallback", "cancelIdleCallback", "requestAnimationFrame", "cancelAnimationFrame"],
        globals: {
          requestIdleCallback: (cb, opts) => { ricQueue.push({ cb, opts }); return ricQueue.length; },
          cancelIdleCallback: () => {},
          requestAnimationFrame: cb => { cb(); return 1; },
          cancelAnimationFrame: () => {}
        }
      },
      ({ timers }) => {
        const ran = [];
        const cancel = scheduleCooperativeIdleTasks([() => ran.push(1), () => ran.push(2), () => ran.push(3)], { timeoutMs: 1500, minRemainingMs: 8 });
        assert(ricQueue.length === 1 && ran.length === 0, "scheduleCooperativeIdleTasks must schedule first idle turn");
        ricQueue.shift().cb({ didTimeout: false, timeRemaining: () => 2 });
        assert(ran.join(",") === "1" && timers.timers.size === 1, `Low timeRemaining must yield after 1 task (ran=${ran.join(",")}, timers=${timers.timers.size})`);
        timers.flushAll();
        assert(ricQueue.length === 1, "Yielded turn must schedule next idle turn");
        ricQueue.shift().cb({ didTimeout: true, timeRemaining: () => 50 });
        assert(ran.join(",") === "1,2" && timers.timers.size === 1, "didTimeout must yield after 1 task");
        cancel();
        timers.flushAll();
        while (ricQueue.length) ricQueue.shift().cb({ didTimeout: false, timeRemaining: () => 50 });
        assert(ran.join(",") === "1,2", "Cancelling cooperative idle queue must prevent remaining tasks from running");
      }
    );
  }

  // 3. Runtime simulation of two-stage boot barrier (location hero gate + catalog sections gate)
  {
    const runBarrierScenario = async ({ hasSavedLocation }) => {
      let heroPaintCalls = 0, buildStationsCalls = 0, renderSectionsCalls = 0, invalidations = 0;
      let locationResolved = hasSavedLocation;
      const bootState = { locationGateActive: !hasSavedLocation, sectionsBarrierActive: true, pendingPostBarrierRender: false };
      let resolveIp, resolveCatalog;
      const ipWait = hasSavedLocation ? null : new Promise(r => { resolveIp = r; });
      const catalogWait = new Promise(r => { resolveCatalog = r; });
      const blockingTasks = [ipWait, catalogWait].filter(Boolean);
      const simRenderWorshipTimes = () => {
        if (!locationResolved) return;
        bootState.locationGateActive = false;
        if (bootState.sectionsBarrierActive) {
          bootState.pendingPostBarrierRender = true;
          heroPaintCalls++;
          return;
        }
        buildStationsCalls++;
        heroPaintCalls++;
        renderSectionsCalls++;
      };
      const simOnCatalogHydrated = () => {
        if (bootState.sectionsBarrierActive) { bootState.pendingPostBarrierRender = true; return; }
        invalidations++;
        simRenderWorshipTimes();
      };
      const simTickWorshipClock = () => {
        if (!locationResolved || bootState.locationGateActive) return;
        if (bootState.sectionsBarrierActive) { heroPaintCalls++; return; }
        simRenderWorshipTimes();
      };
      const locationGateDone = ipWait ? ipWait.then(() => {
        if (!bootState.locationGateActive) return;
        bootState.locationGateActive = false;
        if (bootState.sectionsBarrierActive) simRenderWorshipTimes();
      }) : null;
      const unifiedTask = blockingTasks.length === 1 ? blockingTasks[0] : Promise.all(blockingTasks);
      const barrierDone = unifiedTask.then(() => {
        if (!bootState.sectionsBarrierActive) return;
        bootState.locationGateActive = false;
        bootState.sectionsBarrierActive = false;
        bootState.pendingPostBarrierRender = false;
        invalidations++;
        simRenderWorshipTimes();
      });
      if (!hasSavedLocation) {
        simRenderWorshipTimes();
        simTickWorshipClock();
        assert(heroPaintCalls === 0 && buildStationsCalls === 0 && renderSectionsCalls === 0, "Unresolved location must not paint hero or sections");
        locationResolved = true;
        resolveIp();
        await locationGateDone;
      } else {
        simRenderWorshipTimes();
      }
      simTickWorshipClock();
      simOnCatalogHydrated();
      assert(bootState.locationGateActive === false && bootState.sectionsBarrierActive === true && bootState.pendingPostBarrierRender === true && heroPaintCalls === 2 && buildStationsCalls === 0 && renderSectionsCalls === 0, `Pre-catalog events after location resolution (savedLoc=${hasSavedLocation}) must paint/tick hero immediately while triggering 0 section renders (got hero=${heroPaintCalls}, build=${buildStationsCalls}, sections=${renderSectionsCalls})`);
      resolveCatalog();
      await barrierDone;
      assert(bootState.locationGateActive === false && bootState.sectionsBarrierActive === false && bootState.pendingPostBarrierRender === false && invalidations === 1 && buildStationsCalls === 1 && renderSectionsCalls === 1 && heroPaintCalls === 3, `Post-barrier settlement (savedLoc=${hasSavedLocation}) must execute exactly 1 authoritative section render pass and reconcile hero clock (got invalidations=${invalidations}, build=${buildStationsCalls}, sections=${renderSectionsCalls}, hero=${heroPaintCalls})`);
    };
    await runBarrierScenario({ hasSavedLocation: false });
    await runBarrierScenario({ hasSavedLocation: true });
  }

  // 3b. Readonly IndexedDB request helper fallback regression tests (req.onerror, tx.onabort, missing store.get / store.getAllKeys)
  {
    const makeReadonlyIdb = mode => {
      let lastDb = null;
      const open = () => {
        const req = { result: null, onsuccess: null, onerror: null, onupgradeneeded: null };
        queueMicrotask(() => {
          const db = {
            objectStoreNames: { contains: () => true },
            createObjectStore: () => ({}),
            close: () => { if (typeof db.onclose === "function") db.onclose(); },
            transaction: (_storeName, txMode) => {
              const tx = { oncomplete: null, onerror: null, onabort: null };
              tx.objectStore = () => {
                if (txMode === "readwrite") {
                  return {
                    put: () => {},
                    delete: () => {}
                  };
                }
                if (mode === "missing-methods") {
                  return {};
                }
                const makeReq = () => {
                  const r = { result: undefined, onsuccess: null, onerror: null };
                  queueMicrotask(() => {
                    if (mode === "error") {
                      if (typeof r.onerror === "function") r.onerror();
                    } else if (mode === "abort") {
                      if (typeof tx.onabort === "function") tx.onabort();
                    } else if (mode === "ok-keys") {
                      r.result = ["11", "22"];
                      if (typeof r.onsuccess === "function") r.onsuccess();
                    }
                  });
                  return r;
                };
                return { get: makeReq, getAllKeys: makeReq };
              };
              if (txMode === "readwrite") {
                queueMicrotask(() => { if (typeof tx.oncomplete === "function") tx.oncomplete(); });
              }
              return tx;
            }
          };
          lastDb = db;
          req.result = db;
          if (typeof req.onsuccess === "function") req.onsuccess();
        });
        return req;
      };
      return {
        indexedDB: { open },
        closeLastDb: () => { if (lastDb) { lastDb.close(); lastDb = null; } }
      };
    };

    const runIdbFallbackEnv = async (mode, fn) => {
      const mock = makeReadonlyIdb(mode);
      await withMockEnv(
        { globalKeys: ["indexedDB", "localStorage"], cleanup: () => mock.closeLastDb() },
        async ({ setGlobal }) => {
          const ls = createMockStorage();
          ls.setItem("mafatih_detail_idb_warm_v1", "1");
          setGlobal("localStorage", ls);
          setGlobal("indexedDB", mock.indexedDB);
          await fn();
        }
      );
    };
    for (const mode of ["error", "abort", "missing-methods"]) {
      await runIdbFallbackEnv(mode, async () => {
        const detail = await coreHooks.readDetailFromIdb(58);
        assert(detail === null, `readDetailFromIdb (${mode}) must fall back to null (got ${JSON.stringify(detail)})`);
        const keys1 = await readCachedDetailKeysFromIdb();
        const keys2 = await readCachedDetailKeysFromIdb();
        assert(Array.isArray(keys1) && keys1.length === 0 && Array.isArray(keys2) && keys2.length === 0 && keys1 !== keys2, `readCachedDetailKeysFromIdb (${mode}) must return a fresh [] per call without caching failures`);
      });
    }

    // Verify cachedIdbDetailKeys was not poisoned by the earlier failures and populates cleanly on success
    await runIdbFallbackEnv("ok-keys", async () => {
      const keys = await readCachedDetailKeysFromIdb();
      assert(Array.isArray(keys) && keys.length === 2 && keys[0] === "11" && keys[1] === "22", `readCachedDetailKeysFromIdb must recover and return ["11","22"] after prior fallback modes (got ${JSON.stringify(keys)})`);
      await coreHooks.deleteDetailKeysFromIdb(["11"]);
    });
  }

  // 4. Asset budgets, modulepreload graph parity, and merged WOFF2 unicode-range coverage
  const { coreAppBytes: coreBytes, baseCssBytes, baseCssGzBytes: baseCssGzip } = assertCoreAssetBudgets(assert, { checkGzip: true, baseCss });
  const overlaysCssBytes = Buffer.byteLength(overlaysCss, "utf8");
  const deedSharedCssBytes = Buffer.byteLength(deedSharedCss, "utf8");
  assert(overlaysCssBytes + deedSharedCssBytes > 40000 && overlaysCssBytes > 30000 && deedSharedCssBytes > 8000, `assets/css/overlays.css (${overlaysCssBytes} B) + assets/css/deed-shared.css (${deedSharedCssBytes} B) must contain extracted modal/overlay and shared deed rules`);
  const pageEntries = [
    { html: "index.html", entry: "assets/js/pages/times.min.js", expectedCount: 7 },
    { html: "calendar.html", entry: "assets/js/pages/calendar.min.js", expectedCount: 9 },
    { html: "library.html", entry: "assets/js/pages/library.min.js", expectedCount: 8 },
    { html: "tracker.html", entry: "assets/js/pages/tracker.min.js", expectedCount: 8 },
    { html: "settings.html", entry: "assets/js/pages/settings.min.js", expectedCount: 11 },
    { html: "aml.html", entry: "assets/js/pages/aml.min.js", expectedCount: 6, allowReaderModules: true }
  ];
  runSourceChecks(assert, pageEntries.map(({ html }) => ({
    file: html,
    mustInclude: [['<link rel="preload" href="./assets/fonts/noto-kufi-arabic-core.woff2" as="font" type="font/woff2" crossorigin>', `${html} must preload ./assets/fonts/noto-kufi-arabic-core.woff2`]],
    mustExclude: [
      ["overlays.css", `${html} must not include render-blocking overlays CSS link`],
      ["overlays.min.css", `${html} must not include render-blocking overlays CSS link`],
      ...(html !== "aml.html" ? [["deed-shared.css", `${html} must not include render-blocking deed-shared CSS link`], ["deed-shared.min.css", `${html} must not include render-blocking deed-shared CSS link`]] : [["skeleton-boot.min.js", "aml.html must not load unused skeleton-boot.min.js"], ["skeleton-boot.js", "aml.html must not reference unused skeleton-boot.js"]]),
      ["noto-kufi-arabic-arabic.woff2", `${html} must not reference legacy font files`],
      ["noto-kufi-arabic-latin.woff2", `${html} must not reference legacy font files`]
    ],
    ...(html !== "aml.html" ? {
      mustMatch: [[/<script src="\.\/assets\/js\/skeleton-boot\.min\.js\?v=[0-9a-f]{8}" defer fetchpriority="high"><\/script>/, `${html} must load skeleton-boot.min.js with defer fetchpriority="high"`]]
    } : {})
  })));
  for (const { html, entry, expectedCount, allowReaderModules } of pageEntries) {
    const htmlSrc = readText(html);
    const graph = computeTransitiveStaticGraph(entry);
    if (html === "index.html") {
      for (const forbidden of ["assets/js/alert-rules.min.js", "assets/js/ui-helpers.min.js", "assets/js/catalog-store.min.js", "assets/js/worship-engine.min.js", "assets/js/pages/times-sections.min.js"]) {
        assert(!graph.has(forbidden), `index.html cold static graph must not include ${forbidden}`);
      }
    }
    if (html === "calendar.html" || html === "library.html") {
      assert(!graph.has("assets/js/astro-engine.min.js"), `${html} cold static graph must not include assets/js/astro-engine.min.js`);
    }
    if (html === "aml.html") {
      for (const forbidden of ["assets/js/astro-engine.min.js", "assets/js/deed-modal.min.js", "assets/js/collections-prefs.min.js", "assets/js/tasbih-state.min.js"]) {
        assert(!graph.has(forbidden), `aml.html cold static graph must not include ${forbidden}`);
      }
    }
    const entryHash8 = getExpectedHash8(swPrecacheHashes, `./${entry}`);
    const expectedHrefs = new Set(Array.from(graph, rel => (rel === entry ? `./${rel}?v=${entryHash8 || ""}` : `./${rel}`)));
    const actualHrefs = Array.from(htmlSrc.matchAll(/<link\s+rel="modulepreload"\s+href="([^"]+)"(?:\s+fetchpriority="low")?\s*>/g), m => m[1]);
    const actualSet = new Set(actualHrefs);
    assert(actualSet.size === actualHrefs.length, `${html} contains duplicate modulepreload hrefs`);
    assert(actualSet.size === expectedCount && graph.size === expectedCount, `${html} must preload ${expectedCount} static modules (got ${actualSet.size} tags, ${graph.size} graph nodes)`);
    for (const href of expectedHrefs) assert(actualSet.has(href), `${html} missing <link rel="modulepreload" href="${href}">`);
    for (const href of actualSet) {
      assert(expectedHrefs.has(href), `${html} has extra/non-static modulepreload href="${href}"`);
      const bare = href.split("?")[0];
      if (!(allowReaderModules && bare === "./assets/js/provenance-popover.min.js")) assert(!LAZY_ONLY_MODULES.has(bare), `${html} must not modulepreload lazy module ${bare}`);
    }
    assert(!actualSet.has("./assets/js/worship-schedule.min.js"), `${html} must never preload deleted worship-schedule.min.js`);
    if (html === "aml.html") assert(!actualSet.has("./assets/js/catalog-store.min.js"), "aml.html must not modulepreload catalog-store.min.js");
    if (html === "calendar.html" || html === "library.html" || html === "tracker.html" || html === "aml.html") {
      assert(!actualSet.has("./assets/js/alert-rules.min.js"), `${html} must not statically import or modulepreload alert-rules.min.js`);
    }
    if (html === "tracker.html") {
      for (const forbidden of ["./assets/js/worship-engine.min.js", "./assets/js/day-buckets.min.js", "./assets/js/tasbih-modal.min.js"]) assert(!actualSet.has(forbidden), `tracker.html must never preload ${forbidden}`);
    }
    if (html === "settings.html") assert(!actualSet.has("./assets/js/pages/tracker.min.js"), "settings.html must never preload pages/tracker.min.js");
  }

  const coreFontPath = resolve(REPO_ROOT, "assets/fonts/noto-kufi-arabic-core.woff2");
  assert(existsSync(coreFontPath) && !existsSync(resolve(REPO_ROOT, "assets/fonts/noto-kufi-arabic-arabic.woff2")) && !existsSync(resolve(REPO_ROOT, "assets/fonts/noto-kufi-arabic-latin.woff2")), "noto-kufi-arabic-core.woff2 must exist and legacy arabic/latin woff2 files must be removed");
  const coreFontBytes = existsSync(coreFontPath) ? statSync(coreFontPath).size : 0;
  assert(coreFontBytes > 10000 && coreFontBytes < 65000, `noto-kufi-arabic-core.woff2 size (${coreFontBytes} B) must be between 10 KB and 65 KB`);
  const fontFaceMatches = baseCss.match(/@font-face\{[^}]+\}/g) || [];
  assert(fontFaceMatches.length === 1, `base.css must declare exactly 1 @font-face rule (got ${fontFaceMatches.length})`);
  const fontFaceRule = fontFaceMatches[0] || "";
  runSourceChecks(assert, { fontFaceRule }, [{
    file: "fontFaceRule",
    mustInclude: [["../fonts/noto-kufi-arabic-core.woff2", "base.css @font-face must reference ../fonts/noto-kufi-arabic-core.woff2"]]
  }]);
  const unicodeRanges = parseUnicodeRange(fontFaceRule.match(/unicode-range:([^;}\n]+)/)?.[1] || "");
  assert(unicodeRanges.length > 0, "base.css @font-face must declare unicode-range");
  const uncovered = new Set();
  for (const rel of [...HTML_PAGES, ...walkFiles("assets/js").filter(f => f.endsWith(".js")), ...walkFiles("data").filter(f => f.endsWith(".json"))]) {
    for (const ch of readText(rel)) {
      const cp = ch.codePointAt(0);
      if (cp < 0x20 || cp === 0x2500) continue;
      if (!unicodeRanges.some(([lo, hi]) => cp >= lo && cp <= hi)) uncovered.add(`U+${cp.toString(16).toUpperCase().padStart(4, "0")}`);
    }
  }
  assert(uncovered.size === 0, `Codepoints outside declared @font-face unicode-range: ${Array.from(uncovered).join(", ")}`);

  // 5. Runtime: /library conditional catalog preload via skeleton-boot.js
  const runSkeletonBootLibrary = ({ warm, saved, metaCached = false }) => {
    const storageEntries = new Map();
    if (warm) storageEntries.set("mafatih_catalog_idb_warm_v1", "1");
    if (saved) storageEntries.set("mafatih_bookmarks", JSON.stringify([58]));
    if (metaCached) storageEntries.set("mafatih_saved_deed_meta_v1", JSON.stringify({ "58": { id: 58, title: "دعاء كميل", type: "أدعية" } }));
    return runThemeBootSandbox({ pathname: "/library", storageEntries, captureHeadAppends: true, bootSrc: skeletonBootJs }).appended;
  };
  const coldSavedLinks = runSkeletonBootLibrary({ warm: false, saved: true, metaCached: false });
  const warmSavedLinks = runSkeletonBootLibrary({ warm: true, saved: true, metaCached: false });
  assert(coldSavedLinks.some(l => l.rel === "modulepreload" && l.href === "./assets/js/catalog-store.min.js") && coldSavedLinks.some(l => l.rel === "preload" && l.as === "fetch" && l.href === "./data/mafatih_index.json") && coldSavedLinks.length === 2, "skeleton-boot.js on /library (cold + uncached saved items) must inject catalog-store.min.js modulepreload and mafatih_index.json fetch preload");
  assert(warmSavedLinks.some(l => l.rel === "modulepreload" && l.href === "./assets/js/catalog-store.min.js") && warmSavedLinks.some(l => l.rel === "preload" && l.as === "fetch" && l.href === "./data/mafatih_index.json") && warmSavedLinks.length === 2, "skeleton-boot.js on /library (single-layer SW CacheStorage + uncached saved items) must still inject catalog-store.min.js modulepreload and mafatih_index.json fetch preload");
  assert(runSkeletonBootLibrary({ warm: false, saved: true, metaCached: true }).length === 0, "skeleton-boot.js on /library (saved items covered by mafatih_saved_deed_meta_v1) must inject zero preload links");
  assert(runSkeletonBootLibrary({ warm: false, saved: false, metaCached: false }).length === 0, "skeleton-boot.js on /library (empty library) must inject zero preload links");

  // 5b. Runtime: theme-boot.js cold-boot /aml shard prefetch (step 5) and Home IP geolocation prefetch
  {
    const themeBootSrc = readText("assets/js/theme-boot.js");
    const runThemePrefetch = ({ pathname, search = "", protocol = "https:", storageEntries = null }) => {
      const fetched = [];
      const res = runThemeBootSandbox({
        pathname,
        search,
        protocol,
        storageEntries,
        captureHeadAppends: true,
        navigator: { onLine: true },
        fetch: (url, opts) => {
          fetched.push({ url, opts });
          return Promise.resolve(jsonResponse({}));
        },
        bootSrc: themeBootSrc
      });
      return { fetched, appended: res.appended, window: res.window };
    };
    const amlRun = runThemePrefetch({ pathname: "/aml", search: "?id=51" });
    assert(amlRun.fetched.length === 1 && amlRun.fetched[0].url === "./data/details/chunk_10.json" && amlRun.window.__amlChunkPrefetch?.bucket === 10, `theme-boot.js on /aml?id=51 must prefetch ./data/details/chunk_10.json (got ${JSON.stringify(amlRun.fetched.map(f => f.url))})`);
    const homeColdRun = runThemePrefetch({ pathname: "/" });
    assert(homeColdRun.appended.some(l => l.rel === "modulepreload" && l.href === "./assets/js/location-ip.min.js") && homeColdRun.fetched.some(f => f.url === "https://get.geojs.io/v1/ip/geo.json") && Boolean(homeColdRun.window.__ipGeoPrefetch?.promise), "theme-boot.js on cold / without saved location must preload location-ip.min.js and prefetch geo.json");
    const homeWarmRun = runThemePrefetch({ pathname: "/", storageEntries: { mafatih_location: JSON.stringify({ lat: 33.3, lng: 44.3, source: "manual" }) } });
    assert(homeWarmRun.appended.length === 0 && homeWarmRun.fetched.length === 0 && !homeWarmRun.window.__ipGeoPrefetch, "theme-boot.js on / with saved location must not preload location-ip.min.js or fetch geo.json");
  }

  // 6. Runtime check: setHeroShimmer idempotency (0 DOM queries/writes on repeated active=false)
  {
    const setHeroShimmerMatch = timesJs.match(/function setHeroShimmer\(refs,\s*active\)\s*\{[\s\S]*?\n\}/);
    assert(Boolean(setHeroShimmerMatch), "times.js must define setHeroShimmer(refs, active)");
    if (setHeroShimmerMatch) {
      let queryCalls = 0, attrOps = 0;
      const makeNode = () => {
        const el = createMockElement("div");
        const origSet = el.setAttribute;
        const origRem = el.removeAttribute;
        el.setAttribute = (k, v) => { attrOps++; origSet(k, v); };
        el.removeAttribute = k => { attrOps++; origRem(k); };
        return el;
      };
      const refs = { heroClock: makeNode(), bigCard: makeNode(), miniBtn: makeNode(), bigName: makeNode(), bigCd: makeNode(), smallText: makeNode(), smallCd: makeNode(), shimmerActive: null };
      const { result: fn } = runInVmSandbox(`${setHeroShimmerMatch[0]}; setHeroShimmer;`, { $: () => { queryCalls++; return makeNode(); }, hasResolvedLocation: () => true, BIG_CLOCK_SHIMMER_LABEL: "big", MINI_CLOCK_SHIMMER_LABEL: "mini" }, { filename: "assets/js/pages/times.js#setHeroShimmer" });
      fn(refs, false);
      const opsAfterFirst = attrOps, queriesAfterFirst = queryCalls;
      assert(refs.shimmerActive === false && opsAfterFirst > 0 && queriesAfterFirst === 1, "First setHeroShimmer(refs, false) must clear shimmer attributes once");
      for (let i = 0; i < 5; i++) fn(refs, false);
      assert(attrOps === opsAfterFirst && queryCalls === queriesAfterFirst, `Repeated setHeroShimmer(refs, false) must perform 0 extra DOM queries or attribute mutations (got +${queryCalls - queriesAfterFirst} queries, +${attrOps - opsAfterFirst} ops)`);
      fn(refs, true);
      assert(refs.shimmerActive === true && attrOps > opsAfterFirst, "Transitioning setHeroShimmer(refs, true) must apply shimmer attributes");
    }
  }

  // 7. Runtime & source check: renderWorshipTimes decouples buildWorshipStations from renderWorshipSections across a generation-guarded macrotask boundary in browsers, batches oversized primary sections in times-sections.js, defers initStickyClockObserver out of mountHeroClock, and avoids matchMedia reads in getCssDefaultChromeHeights
  {
    const renderTimesMatch = timesJs.match(/function renderWorshipTimes\(\)\s*\{[\s\S]*?\n\}/);
    assert(Boolean(renderTimesMatch), "times.js must define renderWorshipTimes()");
    const renderTimesBody = renderTimesMatch ? renderTimesMatch[0] : "";
    const mountHeroMatch = timesJs.match(/function mountHeroClock\(heroWrap\)\s*\{[\s\S]*?\n\}/);
    assert(Boolean(mountHeroMatch), "times.js must define mountHeroClock(heroWrap)");
    const mountHeroBody = mountHeroMatch ? mountHeroMatch[0] : "";
    const timesSectionsSrc = readText("assets/js/pages/times-sections.js");
    const shellDomSrc = readText("assets/js/shell-dom.js");
    const defaultChromeMatch = shellDomSrc.match(/function getCssDefaultChromeHeights\(\)\s*\{[\s\S]*?\n\}/);
    assert(Boolean(defaultChromeMatch), "shell-dom.js must define getCssDefaultChromeHeights()");
    const defaultChromeBody = defaultChromeMatch ? defaultChromeMatch[0] : "";
    runSourceChecks(assert, { timesJs, renderTimesBody, mountHeroBody, timesSectionsSrc, defaultChromeBody }, [
      {
        file: "timesJs",
        mustExclude: [
          ["directPrimaryMount", "times.js must not bypass macrotask handoff via directPrimaryMount"],
          ["scheduleColdPaintSlice", "times.js must not wrap active LCP card paint in scheduleColdPaintSlice"],
          ["coldPaintPending", "times.js must not wrap active LCP card paint in scheduleColdPaintSlice"]
        ],
        mustMatch: [
          [/function cancelDeferredSectionMount\(\)\s*\{\s*deferredSectionRenderGen \+= 1;\s*deferredSectionTimerId = clearTimer\(deferredSectionTimerId\);\s*worshipBootState\.pendingSecondaryWork = null;\s*clearInFlightSectionRender\(\);\s*\}/, "times-sections.js must define DEFERRED_CARD_BATCH_SIZE and times.js must define generation-guarded cancelDeferredSectionMount"],
          [/const waitForBootHydration\s*=\s*\(\)\s*=>\s*\{[\s\S]*?postHeroBootCtx\?\.catalogTask[\s\S]*?postHeroHydrationPromise/, "armWorshipBootBarrier must join started catalogTask and post-hero modules into the unified boot barrier"],
          [/onAfterBoot\(\)\s*\{[\s\S]*?schedulePostPaintIdleWork\(\(\)\s*=>\s*initStickyClockObserver\(\)/, "times.js must defer initStickyClockObserver() into post-paint idle work in onAfterBoot()"]
        ]
      },
      {
        file: "mountHeroBody",
        mustExclude: [
          ["initStickyClockObserver(", "mountHeroClock must not call initStickyClockObserver() synchronously during boot"]
        ]
      },
      ...(renderTimesMatch ? [{
        file: "renderTimesBody",
        mustInclude: [
          ["if (canDeferSecondaryRender()) {", "renderWorshipTimes must decouple buildWorshipStations from renderWorshipSections across a macrotask boundary in browsers"],
          ["deferredSectionTimerId = setTimeout(", "renderWorshipTimes browser section mount must use tracked deferredSectionTimerId guarded by deferredSectionRenderGen"],
          ["renderGen !== deferredSectionRenderGen", "renderWorshipTimes browser section mount must use tracked deferredSectionTimerId guarded by deferredSectionRenderGen"],
          ["postGen !== deferredSectionRenderGen", "renderWorshipTimes post-render secondary pass must be guarded by deferredSectionRenderGen"],
          ["cancelDeferredSectionMount();", "renderWorshipTimes must cancel any pending deferred section timer before re-rendering"],
          ["deferHiddenSorts: canDeferSecondaryRender()", "renderWorshipTimes must pass deferHiddenSorts: canDeferSecondaryRender() to buildWorshipStations"]
        ],
        mustMatch: [
          [/if \(state\.locationStatus === "resolving"\)\s*\{[\s\S]*?setHeroShimmer\(refs,\s*true\);[\s\S]*?triggerPostHeroHydration\(\);/, "renderWorshipTimes must start Wave-2 triggerPostHeroHydration() while state.locationStatus === 'resolving'"],
          [/if \(canDeferSecondaryRender\(\)\)\s*\{[\s\S]*?deferredSectionTimerId = setTimeout\(\(\) => \{[\s\S]*?renderGen !== deferredSectionRenderGen[\s\S]*?renderWorshipSections\(now,\s*state\.stations,\s*\{\s*deferSecondary:\s*true\s*\}\);[\s\S]*?schedulePostRenderSecondary\(\);[\s\S]*?\},\s*0\);\s*return;\s*\}\s*renderWorshipSections\(now,\s*state\.stations,\s*\{\s*deferSecondary:\s*true\s*\}\);\s*runPostRenderSecondary\(\);/, "renderWorshipTimes must hand off buildWorshipStations to renderWorshipSections via generation-guarded setTimeout(0) in browsers while staying synchronous when canDeferSecondaryRender() is false"]
        ]
      }] : []),
      {
        file: "timesSectionsSrc",
        mustInclude: [
          ["const DEFERRED_CARD_BATCH_SIZE = 4;", "times-sections.js must define DEFERRED_CARD_BATCH_SIZE and times.js must define generation-guarded cancelDeferredSectionMount"],
          ["const deferSecondary = Boolean(allowDeferSecondary && !worshipBootState.sectionsBarrierActive && canDeferSecondaryRender());", "times-sections.js must apply deferSecondary on catalog hydration updates as well as cold swaps"],
          ["renderGenAtSchedule !== _ctx.getDeferredSectionRenderGen()", "times-sections.js must guard deferred section batches and pendingSecondaryWork with deferredSectionRenderGen"],
          ["function commitInFlightRender(", "times-sections.js must commit sectionsFastGuard and sectionsSignature atomically via commitInFlightRender"],
          ["primaryDeferredEntries", "times-sections.js must enqueue primary active-section overflow units into the deferred batch queue"]
        ]
      },
      {
        file: "defaultChromeBody",
        mustInclude: [
          ["window.innerWidth", "getCssDefaultChromeHeights must compute breakpoints from window.innerWidth"]
        ],
        mustExclude: [
          ["matchMedia", "getCssDefaultChromeHeights must avoid synchronous window.matchMedia reads during boot"],
          ["isDesktopViewport(", "getCssDefaultChromeHeights must not call isDesktopViewport() (matchMedia) during boot"]
        ]
      }
    ]);
  }

  return validatorResult(
    "perf-budgets",
    errors,
    `Perf budgets & preloads verified (core-app ${(coreBytes / 1024).toFixed(1)}KB, base.css ${(baseCssBytes / 1024).toFixed(1)}KB/${(baseCssGzip / 1024).toFixed(1)}KB gz, 6-page modulepreload parity, WOFF2 ${(coreFontBytes / 1024).toFixed(1)}KB, tick guards, scoped CSS & IP prefetch)`
  );
}

const TIMES_INTERACTION_ONLY_FNS = [
  "function renderTimerFilterBar(", "function handleTimerFilterToggle(", "function syncDeedFilterToolbar(",
  "function populateDrawerList(", "function findOccasionTimedStationWrap(", "function openAndScrollStationDrawer(",
  "function getStationGuide("
];

const PERF_SOURCE_CHECKS = [
  { file: "assets/js/tasbih-modal.js", mustInclude: ["function setSingleTextNodeValue("], mustMatch: [[/function scheduleTasbihTapAnnouncement\(\)\s*\{[\s\S]*?setTimeout\(\(\)\s*=>\s*\{[\s\S]*?announceStatus\(formatTasbihCountAnnouncement\(\)\)/, "tasbih-modal.js must defer formatTasbihCountAnnouncement() into the debounce timer"], [/commitTasbihCounterChange\(shouldFlush,\s*\{\s*info:\s*nextInfo,\s*todayDhikrTotal\s*\}\)/, "tasbih-modal.js must pass cached info and todayDhikrTotal to commitTasbihCounterChange"], [/setSingleTextNodeValue\(refs\.countMain,\s*countStr\)/, "tasbih-modal.js must update refs.countMain via setSingleTextNodeValue"]] },
  { file: "assets/js/pages/times.js", mustInclude: ["sectionsFastGuard", "filterBarSignature", "toggleSummarySignature", "worshipFilterBtnBadgeEl", 'width="16" height="16" aria-hidden="true" id="miniClockIcon"', 'import("./times-interactions.js")', 'import("../worship-engine.js")', 'import("./times-sections.js")', "function scheduleDeferredLocationReflow()", "function paintHeroFromCoreStations(", "function triggerPostHeroHydration(", "deferCatalogUntilHero: true"], mustExclude: [...TIMES_INTERACTION_ONLY_FNS, ['hasAttribute?.("data-snap-restored")\n  ? null', "times.js must adopt restored #worshipOptionsToggle in place instead of nulling it"], ["catalogBarrierActive", "times.js must not gate core prayer cards behind catalogBarrierActive"], ["yieldSections", "times.js must not delay core prayer cards behind yieldSections"], ["scheduler.yield", "times.js must not use scheduler.yield()"], ["scheduleColdPaintSlice", "times.js must not delay active LCP cards behind scheduleColdPaintSlice"]], mustNotMatch: [/onAfterBoot\(\)\s*\{[\s\S]*?warmTimesInteractions/, /^\s*import\s+[^\n]*catalog-store\.js/m, /^\s*import\s+[^\n]*worship-engine\.js/m], mustMatch: [/summarySig\s*=\s*`\$\{activeCount\}\|\$\{Boolean\(worshipOptionsToggleEl\)\}\|\$\{Boolean\(btnBadge\)\}`/, /catalogNeeds:\s*\{\s*index:\s*true,\s*schedule:\s*true,\s*buckets:\s*true\s*\}/, /const worshipBootState = \{[\s\S]*?locationGateActive:\s*false,[\s\S]*?sectionsBarrierActive:\s*false,[\s\S]*?pendingPostBarrierRender:\s*false,/, /function tickWorshipClock\(\)\s*\{\s*if \(!hasResolvedLocation\(\) \|\| worshipBootState\.locationGateActive\) return;/, /function armWorshipBootBarrier\(bootCtx\)[\s\S]*?!hasResolvedLocation\(state\.location,\s*state\.coords\)[\s\S]*?bootCtx\.ipGeoTask/, /boundedWait\(unifiedBootTask,\s*BOOT_IP_BARRIER_MS\)\.then\(\(\) => \{[\s\S]*?worshipBootState\.locationGateActive = false;[\s\S]*?worshipBootState\.sectionsBarrierActive = false;[\s\S]*?worshipBootState\.pendingPostBarrierRender = false;[\s\S]*?invalidateWorshipSections\(\);[\s\S]*?renderWorshipTimes\(\);/, /onCatalogHydrated\(\)\s*\{\s*if \(worshipBootState\.sectionsBarrierActive\)\s*\{\s*worshipBootState\.pendingPostBarrierRender = true;\s*return;\s*\}/, /const timesInteractionsLoader = createLazyModuleLoader\(\(\) => import\("\.\/times-interactions\.js"\)\);[\s\S]*?function loadTimesInteractionsModule\(\)[\s\S]*?timesInteractionsLoader\.load\(\)/, /if \(worshipOptionsOpen\) \{[\s\S]*?renderTimerFilterBar/, /handleWorshipOptionsToggleClick\(\) \{[\s\S]*?if \(worshipOptionsOpen\)/, /bindModalWarmup\(locPill,\s*"location"\)/, /bindModalWarmup\(timetableBtn,\s*"timetable"\)/, /bindModalWarmup\(qiblaBtn,\s*"qibla"\)/, /bindModalWarmup\(btn,\s*warmTimesInteractions\)/, /bootPage\(\{[\s\S]*?parallelIpGeo:\s*true/, /function getMemoizedFilteredSchedule\(/, /function updateHeroClock\([\s\S]*?getMemoizedFilteredSchedule\(/, /function renderWorshipTimes\(\)\s*\{\s*const skipAlertSync = Boolean\(arguments\[0\] && arguments\[0\]\.skipAlertSync\);/, /if \(!skipAlertSync\)/, /function scheduleWorshipToggleRender\(/, /function cancelPendingToggleRender\(/, /scheduleWorshipToggleRender\(\{[\s\S]*?skipAlertSync:\s*Boolean\(alertKey\)/, /shimmerActive:\s*null/, /function setHeroShimmer\(refs,\s*active\)\s*\{\s*if \(!refs\) return;\s*const nextActive = Boolean\(active\);\s*if \(refs\.shimmerActive === nextActive\) return;\s*refs\.shimmerActive = nextActive;/, /heroFastGuard:\s*null/, /function invalidateWorshipSections\(\)\s*\{[\s\S]*?worshipRenderState\.heroFastGuard = null;/, /function updateHeroClock\(now,\s*stations\)\s*\{[\s\S]*?const heroGuard = worshipRenderState\.heroFastGuard;[\s\S]*?nowMs >= heroGuard\.lastNowMs &&[\s\S]*?nowMs < heroGuard\.nextHeroBoundaryMs[\s\S]*?setTextIfChanged\(cachedRefs\.bigCd/, /function isSectionsFastGuardValid\([\s\S]*?nowMs < fastGuard\.lastNowMs \|\|[\s\S]*?nowMs >= fastGuard\.nextBoundaryMs[\s\S]*?fastGuard\.timerFilters !== state\.timerFilters/, /function tickWorshipClock\(\)\s*\{[\s\S]*?isSectionsFastGuardValid\(fastGuard,\s*nowMs,\s*Boolean\(state\.dataLoaded\),\s*true\)[\s\S]*?nowMs >= worshipCache\.validFromMs &&[\s\S]*?nowMs < worshipCache\.nextTransitionMs/] },
  { file: "assets/js/pages/times-sections.js", mustInclude: ["computeStationBoundaryWindow", "delete shelf.dataset.staticShell", "showDrawerShell", "isLoadingShell", "أعمال ومناسبات اليوم", ["function hydrateWorshipCardRefs(wrap)", "times-sections.js must define hydrateWorshipCardRefs"], ["function bindWorshipCardClick(", "times-sections.js must define bindWorshipCardClick"], ["function bindWorshipDrawerToggle(", "times-sections.js must define bindWorshipDrawerToggle"], ["hydrateWorshipCardRefs(wrap)", "times-sections.js syncWorshipCardWrap must hydrate restored card wrappers in place"], ["if (container.dataset) delete container.dataset.snapRestored;", "times-sections.js renderWorshipSections must clear data-snap-restored after both warm and cold renders"]], mustMatch: [/const groupSig = list => list\.map\(st => \{[\s\S]*?st\.time\.getTime\(\)/, /if \(shelf && !shelf\._refs\)[\s\S]*?delete shelf\.dataset\.staticShell/, /function ensureAnytimeShelfToolbar[\s\S]*?if \(refs\.panel\.hidden\) return;/, /function renderWorshipSections\([\s\S]*?getMemoizedFilteredSchedule\(/, /function bindWorshipCardClick\(wrap,\s*card\)[\s\S]*?bindModalWarmup\(card,\s*warmTimesInteractions\)/, /const SHELF_CHUNK_SIZE\s*=\s*6;/, /frameBudgetMs:\s*SHELF_FRAME_BUDGET_MS/, /bar\._lazyBound\s*=\s*true/, /bindModalWarmup\(toggleBtn,\s*warmTimesInteractions\)/, /function setDrawerOpenState\(wrap,\s*toggleBtn,\s*panel,\s*isOpen\)[\s\S]*?wrap\.classList\.toggle\("drawer-open",\s*isOpen\)[\s\S]*?panel\.hidden = !isOpen;/, /const interactionsMod = timesInteractionsLoader\.get\(\);\s*if \(interactionsMod\)\s*\{[\s\S]*?populateDrawerList[\s\S]*?setDrawerOpenState\(wrap,\s*toggleBtn,\s*panel,\s*true\);[\s\S]*?loadTimesInteractionsModule\(\)[\s\S]*?if \(!mod \|\| !worshipRenderState\.openDrawers\.has\(sid\)\) return;[\s\S]*?populateDrawerList[\s\S]*?setDrawerOpenState\(wrap,\s*toggleBtn,\s*panel,\s*true\);[\s\S]*?\.catch\(\(\) => \{[\s\S]*?worshipRenderState\.openDrawers\.delete\(sid\)/, /function renderWorshipSections\(now,\s*stations(?:,\s*\{[^}]*\}\s*=\s*\{\})?\)\s*\{[\s\S]*?const fastGuard = worshipRenderState\.sectionsFastGuard;[\s\S]*?isSectionsFastGuardValid\(fastGuard,\s*nowMs,\s*dataLoadedFlag,\s*true\)[\s\S]*?const container = \$\("#worshipSections"\);/] },
  { file: "assets/js/pages/times-interactions.js", mustInclude: TIMES_INTERACTION_ONLY_FNS, mustMatch: [/async function openStationModal[\s\S]*?ensureDeedSharedCss\(\)/, /scheduleWorshipToggleRender\(\{[\s\S]*?fullRender:\s*false/] },
  { file: "assets/js/alert-sync.js", mustInclude: ["alertStationsCache"], mustMatch: [/const alertStations = buildAlertStations\(now, coreStations\);\s*checkStationNotifications\(now, coreStations, alertStations\);\s*scheduleNextStationAlert\(now, coreStations, alertStations\);/, /function syncScheduleToServiceWorker[\s\S]*?if \(!force && preSig === lastSwScheduleSig/] },
  { file: "assets/js/provenance-popover.js", mustMatch: [/function toggleDlgSourcePopover\(\) \{[\s\S]*?ensureCitationsLoaded\(\)/, /function refreshActiveProvenanceSection\(\) \{[\s\S]*?state\.activeModal\.item \|\| state\.activeModal\.station/] },
  { file: "assets/js/core-app.js", mustInclude: ['import("./imsakiyah-modal.js")', 'import("./adhan-audio.js")', 'import("./catalog-sync.js")', 'import("./provenance-popover.js")', 'import("./catalog-store.js")', 'import("./worship-history.js")', "function prefetchCatalogJsons(", "function schedulePostPaintIdleTasks(", "scheduleCooperativeIdleTasks", "function ensureOverlaysCss()", "const ensureDeedSharedCss =", "shouldDeferWorshipReflow", "WARM_SECONDARY_ROUTES", ['addEventListener("pagehide"', "assets/js/core-app.js must flush pending Tasbih persistence on pagehide and visibilitychange"], ["flushPendingTasbihPersistence()", "assets/js/core-app.js must flush pending Tasbih persistence on pagehide and visibilitychange"], ['classList.remove("dlg-body--flush-bottom")', "core-app.js must clear dlg-body--flush-bottom in resetSharedModalState"], ['foot.innerHTML = ""; foot.hidden = true;', "core-app.js must clear and hide #dlgFoot in resetSharedModalState"], ["footerHtml", "core-app.js openSharedModal must accept optional footerHtml for #dlgFoot"]], mustExclude: ["ensureTasbihCss", "prewarmStylesheet"], mustNotMatch: [/window\.addEventListener\("load"[\s\S]{0,240}ensureOverlaysCss\(\)/, [/const runPostBootDeferred\s*=\s*\(\)\s*=>\s*\{[^}]*ensureOverlaysCss\(\)/, "core-app.js runPostBootDeferred() must not eagerly call ensureOverlaysCss()"], [/"adhan-audio":\s*\{[^}]*overlay:\s*1/, 'LAZY_REGISTRY["adhan-audio"] must not set overlay: 1 so /settings cold boot avoids overlays.min.css'], [/_bindLazy\("adhan-audio",\s*"[^"]*\bisAdhanClipCached\b/, "core-app.js must export isAdhanClipCached directly from state.js instead of _bindLazy"]], mustMatch: [[/window\.addEventListener\("load",\s*\(\)\s*=>\s*\{[\s\S]*?navigator\.serviceWorker\.register\("\.\/sw\.js",\s*\{\s*updateViaCache:\s*"none"\s*\}\)\.then\(scheduleSecondaryRouteWarmup\)[\s\S]*?schedulePostPaintIdleWork\(registerSw[\s\S]*?setTimeout\(registerSw,\s*SW_REGISTER_FALLBACK_MS\)/, "core-app.js must gate navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }) on window.load + schedulePostPaintIdleWork with a bounded fallback timeout and scheduleSecondaryRouteWarmup"], [/function reloadForSwVersion\([\s\S]*?amli_sw_rv[\s\S]*?window\.location\.reload\(\)/, "core-app.js must guard SW_ACTIVATED reload with version check and sessionStorage loop prevention"], [/function bindSwUpdateLifecycle\(reg\)[\s\S]*?SKIP_WAITING[\s\S]*?visibilitychange[\s\S]*?reg\.update\(\)/, "core-app.js must nudge waiting workers with SKIP_WAITING and trigger throttled reg.update() on visibilitychange"], /loadCatalogInBackground\(pageConfig\.catalogNeeds\)/, /function loadCatalogInBackground\(catalogNeeds\)[\s\S]*?prefetchCatalogJsons\(catalogNeeds\)[\s\S]*?_loadLazy\("catalog-store"\)/, /"location-ip":\s*\{\s*fns:\s*\[\(\)\s*=>\s*import\("\.\/location-ip\.js"\)\]\s*\}/, /function autoDetectLocationByIpIfUnset[\s\S]*?_loadLazy\("location-ip"\)\.then\(mod => mod\.autoDetectLocationByIpIfUnset\(options\)\)/, /\[MAFATIH_MANIFEST_HASHES_KEY\]:\s*"manifestHashes"/, /loadCatalogInBackground\(pageConfig\.catalogNeeds\);[\s\S]*?pageConfig\.onRender\(\)/, /const LAZY_REGISTRY\s*=\s*\{/, /"location-hub":\s*\{[\s\S]*?import\("\.\/location-hub\.js"\)[\s\S]*?overlay:\s*1/, /"backup":\s*\{[\s\S]*?import\("\.\/backup\.js"\)[\s\S]*?overlay:\s*1/, /"imsakiyah-modal":\s*\{[\s\S]*?import\("\.\/imsakiyah-modal\.js"\)[\s\S]*?overlay:\s*1/, /"qibla":\s*\{[\s\S]*?import\("\.\/qibla\.js"\)[\s\S]*?overlay:\s*1/, /"tasbih-modal":\s*\{[\s\S]*?import\("\.\/tasbih-modal\.js"\)[\s\S]*?overlay:\s*1/, /toggleDlgSourcePopover[\s\S]*?ensureDeedSharedCss\(\)/, /function toggleHeaderPopover[\s\S]*?runWithOverlaysCss/, /function prefetchCitiesJson\(\)[\s\S]*?isManifestFileStale\?\.\("cities\.json"\)[\s\S]*?\.\/data\/cities\.json/, /function openLocationModal\([\s\S]*?prefetchCitiesJson\(\)[\s\S]*?_loadLazy\("location-hub"\)/, /"notif-ui":\s*\{[\s\S]*?import\("\.\/notif-ui\.js"\)[\s\S]*?overlayIf:\s*canExpandNotifPopover/, /cfg\.overlayIf\(\)\s*\?\s*Promise\.all\(\[_lazyCache\[key\],\s*ensureOverlaysCss\(\)\]\)/, /const WARMUP_KEY_MAP\s*=\s*\{[\s\S]*?notif:\s*"notif-ui"/, /function bindModalWarmup\(el,\s*kind\)[\s\S]*?navigator\.connection\?\.saveData[\s\S]*?pointerdown[\s\S]*?focusin[\s\S]*?_loadLazy\(key\)\.catch/, /bindModalWarmup\(hijriOffsetBtnEl,\s*"hijri"\)/, /bindModalWarmup\(\$\("#notifBtn"\),\s*"notif"\)/, /function bindModalWarmup\(el,\s*kind\)[\s\S]*?pointerdown[\s\S]*?focusin[\s\S]*?passive:\s*true,\s*once:\s*true/, /isBrowserOrigin && allowIpGeo && isUnsetLoc\(\)/, /isBrowserOrigin && allowIpGeo && !isUnsetLoc\(\) && state\.location\?\.source === "ip"[\s\S]*?schedulePostPaintIdleWork\([\s\S]*?navigator\.permissions\?\.query[\s\S]*?perm\?\.state === "granted"/] },
  { file: "assets/js/cross-tab-sync.js", mustMatch: [/case "manifestHashes":/] },
  { file: "assets/js/catalog-store.js", mustInclude: ["manifestHashesHydratedFromStorage", "options.prefetchedResponsePromise"], mustExclude: ['import("./catalog-sync.js")', "yieldToIdleSlice", "function revalidateCachedBundle", "function writeCatalogToIdb", "function scheduleColdCatalogPersist", "function hydrateColdManifestHashesAsync", "forwardCatalogSync", "precomputeNormFields"], mustMatch: [/function isManifestFileStale[\s\S]*?state\.manifestHashes/, /function recordManifestFileHash[\s\S]*?if \(stored\[filename\] === remoteHash\)/, /function loadCatalogInBackground\(catalogNeeds,\s*prefetched = null\)/] },
  { file: "assets/js/catalog-sync.js", mustInclude: ["async function revalidateCachedDetails", "async function inspectCachedBuckets", "async function probeDetailCachePathnames"], mustExclude: ["yieldToIdleSlice", "async function writeCatalogToIdb", "async function readCatalogFromIdb", "async function revalidateCachedBundle"], mustMatch: [/async function fetchItemDetail[\s\S]*?if \(cached\) \{\s*if \(chunkStale\) \{\s*fetchItemDetailFromNetwork\(itemId, undefined, \{ forceRefresh: true \}\)/] },
  { file: "assets/js/worship-core.js", mustMatch: [/new WeakMap\(\)/, /function isTaqibatDeed/, /function buildCoreWorshipStations/] },
  { file: "assets/js/worship-engine.js", mustExclude: ["day-rule-matcher", "dayRuleMatcherLoader", "ensureDayRuleMatcherLoaded"], mustMatch: [/from\s*"\.\/worship-core\.js"/] },
  { file: "assets/js/state.js", mustInclude: ["function createLazyModuleLoader("], mustExclude: ["matchOccasionsForDate", "md-ink", "rp-host", "mafatih_catalog_idb_warm_v1"], mustMatch: [/function createLazyModuleLoader\([\s\S]*?\.catch\([\s\S]*?pendingPromise = null;/] },
  { file: "assets/js/shell-dom.js", mustInclude: ["function syncModalScrollLock(", 'document.documentElement.dataset.modalOpen = "true"'], mustExclude: ["prewarmStylesheet"] },
  { file: "assets/js/theme-boot.js", mustInclude: ["data/details/chunk_", "window.__amlChunkPrefetch", "window.__ipGeoPrefetch", "./assets/js/location-ip.min.js", "https://get.geojs.io/v1/ip/geo.json"] },
  { file: "assets/js/skeleton-boot.js", mustInclude: [['el.dataset.snapRestored === "1"', "skeleton-boot.js saveSnaps() must skip unhydrated restored snapshots"], "./data/mafatih_index.json", "pendingSkEls"], mustExclude: [['"trackerSummaryGrid"', "skeleton-boot.js must not include dead trackerSummaryGrid host entry"], "mafatih_catalog_idb_warm_full_v1", "./data/hijri_day_buckets.json", "./data/mafatih_home_index.json", "./data/calendar_schedule.json", "window.__amlChunkPrefetch", "window.__ipGeoPrefetch"], mustNotMatch: [[/for \(const el of els\)[\s\S]{0,220}new MutationObserver/, "skeleton-boot.js must not register per-element MutationObserver loops for [data-sk] nodes"]], mustMatch: [[/el\.removeAttribute\("data-boot-skeleton"\)|delete el\.dataset\.bootSkeleton/, "skeleton-boot.js must clear data-boot-skeleton on snapshot restore"]] },
  { file: "assets/js/qibla.js", mustInclude: [["footerHtml:", "qibla.js must mount #qiblaCtaBar into #dlgFoot via footerHtml"], ['$("#dlgFoot")', "qibla.js must toggle #dlgFoot hidden state alongside #qiblaCtaBar"]], mustExclude: [["dlg-body--flush-bottom", "qibla.js must not toggle dlg-body--flush-bottom now that #qiblaCtaBar lives in #dlgFoot"]] },
  { file: "assets/js/pages/calendar.js", mustMatch: [/catalogNeeds:\s*\{\s*index:\s*true,\s*schedule:\s*false,\s*buckets:\s*false\s*\}/], mustNotMatch: [/parallelIpGeo/] },
  { file: "assets/js/pages/tracker.js", mustMatch: [/catalogNeeds:\s*\{\s*index:\s*false,\s*schedule:\s*false,\s*buckets:\s*false\s*\}/, /bootPage\(\{[\s\S]*?parallelIpGeo:\s*true/] },
  { file: "assets/js/pages/library.js", mustMatch: [/function hasUncachedSavedLibraryItems\(\)/, /const needsCatalogIndex = hasUncachedSavedLibraryItems\(\);[\s\S]*?catalogNeeds:\s*\{\s*index:\s*needsCatalogIndex,\s*schedule:\s*false,\s*buckets:\s*false\s*\}/, /function openCollectionNameModal[\s\S]*?ensureDeedSharedCss\(\)/, /const hasMissingActiveMeta = !state\.dataLoaded && activeIds\.some\(id => !getCatalogItemById\(id\)\);[\s\S]*?if \(hasMissingActiveMeta\)[\s\S]*?loadCatalogInBackground\(\{\s*index:\s*true,\s*schedule:\s*false,\s*buckets:\s*false\s*\}\)/], mustNotMatch: [/parallelIpGeo/] },
  { file: "assets/js/pages/settings.js", mustInclude: ["getManifestDetailBuckets"], mustMatch: [/catalogNeeds:\s*\{\s*index:\s*false,\s*schedule:\s*false,\s*buckets:\s*false\s*\}/, /loadCatalogInBackground\(\{\s*index:\s*true,\s*schedule:\s*false,\s*buckets:\s*false\s*\}\)/, /bootPage\(\{[\s\S]*?parallelIpGeo:\s*true/] },
  { file: "assets/js/location-ip.js", mustInclude: ["loadCitiesCatalogData", "getLoadedCitiesCatalog", "findNearestCity", "formatCoordFallbackLabel", "isValidIanaTimeZone", "resolveTimezoneForCoords", "applyLocationUpdate", "ipGeoRuntime", "hasSavedLocationPreference", "parseIpGeolocationPayload", "resolveIpLocationToRecord", "detectLocationByIp", "autoDetectLocationByIpIfUnset"], mustExclude: ["const OFFLINE_FALLBACK_CITIES = ["], mustMatch: [/async function detectLocationByIp\(options = \{\}\)[\s\S]*?options\.prefetchedResponsePromise/] },
  { file: "assets/js/location-hub.js", mustInclude: ['from "./location-ip.js"'], mustExclude: [["المدن الشائعة", "location-hub.js must keep Popular Cities (المدن الشائعة) absent"]], mustMatch: [/export \{[\s\S]*?autoDetectLocationByIpIfUnset/, /async function loadCitiesCatalog\(options = \{\}\)[\s\S]*?options\.prefetchedCitiesPromise/, /function ensureCitiesLoaded\(options = \{\}\)[\s\S]*?prefetchedCitiesPromise/, [/function appendCatalogCityItems[\s\S]*?document\.createDocumentFragment\(\)[\s\S]*?listWrap\.appendChild\(frag\)/, "appendCatalogCityItems must batch items in a single DocumentFragment before appending to #locCityList"], [/function renderRemoteSearchResults[\s\S]*?document\.createDocumentFragment\(\)[\s\S]*?remoteList\.appendChild\(frag\)/, "renderRemoteSearchResults must batch items in a single DocumentFragment before appending to #locRemoteList"], [/const locationSearchController\s*=/, "location-hub.js must unify local and remote modal search under locationSearchController"], [/cityList\.addEventListener\("click"/, "location-hub.js must handle #locCityList row clicks via one delegated click listener instead of per-row btn.onclick"], [/typeof coreHooks\.isManifestFileStale === "function"/, "location-hub.js must guard coreHooks.isManifestFileStale with typeof function check"], [/typeof coreHooks\.recordManifestFileHash === "function"/, "location-hub.js must guard coreHooks.recordManifestFileHash with typeof function check"]], mustNotMatch: [[/btn\.innerHTML\s*=/, "assets/js/location-hub.js must build location list items with DOM nodes and textContent instead of btn.innerHTML"], [/function scheduleLocationSearchRender\b/, "location-hub.js must not keep separate scheduleLocationSearchRender entry point"], [/function triggerRemoteLocationSearch\b/, "location-hub.js must not keep separate triggerRemoteLocationSearch entry point"], [/previewGrid\.innerHTML\s*=/, "openCalcSettingsModal must reuse .calc-preview-item rows and update #calcPreview_<key> via textContent instead of previewGrid.innerHTML"]] },
  { file: "assets/js/pages/aml.js", mustInclude: ["data/details/chunk_"], mustMatch: [/function scrollReaderTo\(top,\s*behavior = "instant"\)/, /function restoreReaderScrollRatio[\s\S]*?scrollReaderTo\(savedRatio \* maxAfter,\s*"instant"\)/, /if \(hadScrollOffset\) scrollReaderTo\(0,\s*"instant"\);/, /scrollReaderTo\(saved\.ratio \* maxScroll,\s*prefersReducedMotion\(\)\s*\?\s*"(?:instant|auto)"\s*:\s*"smooth"\)/, /bindClick\("#readerScrollTopBtn"[\s\S]*?scrollReaderTo\(0,\s*prefersReducedMotion\(\)\s*\?\s*"(?:instant|auto)"\s*:\s*"smooth"\)/, /if \(refresh \|\| !readerUiEls\.readerView\) readerUiEls\.readerView = \$\("#readerView"\);/] },
  { file: "assets/css/times.css", mustInclude: ["#dailySummaryBar{min-width:"], mustExclude: [".imsakiyah-", "modal-root--timetable"], mustNotMatch: [[/\.two-col-grid:is\(\[data-section-mode="upcoming"\],\[data-section-mode="ended"\]\)\s+\.w-card-wrap\b/, "assets/css/times.css must not use descendant .w-card-wrap content-visibility selector"]], mustMatch: [[/\.w-drawer-group-title,\s*\.shelf-group-title\{[^}]*content-visibility:auto;contain-intrinsic-size:auto 30px/, "assets/css/times.css must declare content-visibility:auto on grouped .w-drawer-group-title,.shelf-group-title"], [/\.two-col-grid:is\(\[data-section-mode="upcoming"\],\[data-section-mode="ended"\]\)>\.w-card-wrap\{[^}]*content-visibility:auto;contain-intrinsic-size:auto 108px/, "assets/css/times.css must declare content-visibility:auto on direct-child secondary >.w-card-wrap"], [/\.two-col-grid:is\(\[data-section-mode="upcoming"\],\[data-section-mode="ended"\]\)>\.w-card-wrap:has\(>\.w-drawer-toggle\)\{[^}]*contain-intrinsic-size:auto 152px/, "assets/css/times.css must reserve 152px contain-intrinsic-size for direct-child drawer cards"], [/\.two-col-grid:is\(\[data-section-mode="upcoming"\],\[data-section-mode="ended"\]\)>\.prayer-group\{[^}]*content-visibility:auto;contain-intrinsic-size:auto 240px/, "assets/css/times.css must declare content-visibility:auto on direct-child secondary >.prayer-group"]] },
  { file: "assets/css/tracker.css", mustInclude: [".tracker-prayer-grid{", "--sk-h:76px", "--sk-h:72px", "--sk-h:145px", ".history-grid{", "--sk-h:74px", "--sk-h:68px", "--sk-h:137px"] },
  { file: "assets/css/base.css", mustInclude: [".tasbih-fab{", ['html[data-modal-open="true"]{overflow:hidden}', 'base.css must lock scroll via html[data-modal-open="true"]{overflow:hidden}']], mustExclude: [".tasbih-tap-btn{", ".modal-root{", ["#trackerSummaryGrid", "base.css must not contain dead #trackerSummaryGrid skeleton rule"]], mustNotMatch: [[/html:has\(/i, "base.css must contain zero html:has(...) selectors"]] },
  { file: "assets/css/overlays.css", mustInclude: [".tasbih-tap-btn{", ".modal-root{", ".dlg-foot{", ".notif-popover-body{", ".dlg-body.dlg-body--flush-bottom{padding-bottom:0}", ".imsakiyah-table{", "modal-root--timetable"], mustMatch: [[/\.tasbih-tap-btn\{[^}]*will-change:transform;transition:transform 80ms/, "assets/css/overlays.css must promote .tasbih-tap-btn with will-change:transform and 80ms transform transition"], [/\.imsakiyah-time-cell\{[^}]*contain:layout style/, "assets/css/overlays.css must declare contain:layout style on .imsakiyah-time-cell"], [/\.loc-search-results\{[^}]*contain:layout style/, "assets/css/overlays.css must declare contain:layout style on .loc-search-results"], [/\.loc-list\{[^}]*contain:layout style/, "assets/css/overlays.css must declare contain:layout style on .loc-list"], [/\.tasbih-dialog\s+\.tasbih-header-daily\{[^}]*contain:layout style/, "assets/css/overlays.css must declare contain:layout style on .tasbih-dialog .tasbih-header-daily"], [/\.tasbih-dialog\s+\.dlg-body\{[^}]*contain:layout style/, "assets/css/overlays.css must declare contain:layout style on .tasbih-dialog .dlg-body"], [/\.tasbih-count-main\{[^}]*contain:size layout style/, "assets/css/overlays.css must declare contain:size layout style on .tasbih-count-main"], [/\.tasbih-stage-num\{[^}]*contain:size layout style/, "assets/css/overlays.css must declare contain:size layout style on .tasbih-stage-num"], [/\.tasbih-total-line\s+bdi\{[^}]*contain:size layout style/, "assets/css/overlays.css must declare contain:size layout style on .tasbih-total-line bdi"], [/\.tasbih-header-daily\s+bdi\{[^}]*contain:size layout style/, "assets/css/overlays.css must declare contain:size layout style on .tasbih-header-daily bdi"]], mustNotMatch: [[/\.dlg-body:has\(/i, "overlays.css must contain zero .dlg-body:has(...) selectors"], [/\.notif-popover\s+\.pop-head\{[^}]*position\s*:\s*sticky/i, "overlays.css must not use position:sticky on .notif-popover .pop-head"], [/\.qibla-cta-bar\{[^}]*position\s*:\s*sticky/i, "overlays.css must not use position:sticky on .qibla-cta-bar"]] },
  { file: "assets/css/settings.css", mustInclude: [".typo-row{"] },
  { file: "_headers", mustInclude: ["Link: <https://get.geojs.io>; rel=preconnect; crossorigin", "Link: </data/mafatih_index.json>; rel=preload; as=fetch; crossorigin; fetchpriority=high"], mustExclude: ["Link: </data/mafatih_home_index.json>; rel=preload; as=fetch; crossorigin; fetchpriority=high", "Link: </data/calendar_schedule.json>; rel=preload; as=fetch; crossorigin; fetchpriority=high"], mustMatch: [[/^\/\n(?:  [^\n]+\n)*  Link: <https:\/\/get\.geojs\.io>; rel=preconnect; crossorigin/m, "_headers / route must emit geojs.io preconnect Link header"], [/^\/index\.html\n(?:  [^\n]+\n)*  Link: <https:\/\/get\.geojs\.io>; rel=preconnect; crossorigin/m, "_headers /index.html route must emit geojs.io preconnect Link header"]], mustNotMatch: [[/Link:\s*<[^>]*sprite\.svg[^>]*>;\s*rel=preload/i, "_headers must not emit sprite.svg preload Link headers"]] },
  { file: "index.html", mustInclude: ['<link rel="preconnect" href="https://get.geojs.io" crossorigin>', '<div id="dailyUntimedWrap" class="daily-untimed-wrap">', 'class="anytime-shelf daily-untimed-shelf is-loading" data-section-mode="anytime" data-static-shell="1"', '<h2 class="anytime-shelf-heading">', 'id="anytimeShelfToggle" aria-controls="anytimeShelfPanel" aria-expanded="false" disabled', '<span class="anytime-shelf-title">أعمال ومناسبات اليوم</span>', '<span class="anytime-shelf-sub">أعمال يومية ومناسبات بدون وقت محدد</span>', 'id="anytimeShelfCount">…</span>', '<div class="anytime-shelf-panel" id="anytimeShelfPanel" hidden>'], mustExclude: ['<link rel="preload" as="fetch" crossorigin="anonymous" fetchpriority="high" href="./data/mafatih_home_index.json">', '<link rel="preload" as="fetch" crossorigin="anonymous" fetchpriority="high" href="./data/calendar_schedule.json">', '<div id="dailyUntimedWrap" class="daily-untimed-wrap" hidden', "times-interactions.js"], mustMatch: [[/<link rel="preconnect" href="https:\/\/get\.geojs\.io" crossorigin>\s*<script>/, "index.html must place geojs.io preconnect link directly before the inline boot script"], /<script src="\.\/assets\/js\/skeleton-boot\.min\.js\?v=[0-9a-f]{8}" defer fetchpriority="high"><\/script>/] },
  { file: "aml.html", mustExclude: ['<link rel="preload" as="fetch" crossorigin="anonymous" href="./data/mafatih_index.json">', "skeleton-boot.min.js", "skeleton-boot.js"] },
  { file: "settings.html", mustInclude: ["assets/css/settings.min.css", '<link rel="preconnect" href="https://get.geojs.io" crossorigin>'] },
  { file: "tracker.html", mustInclude: ['<link rel="preconnect" href="https://get.geojs.io" crossorigin>'] },
  { file: "sw.js", mustInclude: ["'./data/cities.json'", ...HTML_PAGES.map(p => `'./${p}'`), "navigationPreload?.enable", "e.preloadResponse", "url.pathname.includes('/assets/js/')", "scheduleCachePut(cache, cacheKey, clean)", "k !== STATIC_IMMUTABLE_CACHE", "'./index.html': './'", "'./assets/fonts/noto-kufi-arabic-core.woff2'"], mustExclude: ["navigationPreload?.disable", "times-interactions.js", "theme-boot.js", "theme-boot.min.js", "noto-kufi-arabic-arabic.woff2", "noto-kufi-arabic-latin.woff2"], mustMatch: [/const PRECACHE_CONCURRENCY\s*=\s*[456];/] }
];

export async function validatePerf(datasets) {
  const { errors: srcErrors, assert: srcAssert } = createAssert();
  runSourceChecks(srcAssert, PERF_SOURCE_CHECKS);
  const runtimeRes = await validatePerfRuntime(datasets);
  const budgetsRes = await validatePerfBudgets();
  return validatorResult("perf", [...srcErrors, ...runtimeRes.errors, ...budgetsRes.errors], `${runtimeRes.summary} | ${budgetsRes.summary}`);
}

await runCli(import.meta.url, [validateEsmImports, validateStaticAssets, validateSwCacheSafety, validatePerf], { loadDatasets: true, exitOnPass: true });
