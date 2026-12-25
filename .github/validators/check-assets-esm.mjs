/**
 * Consolidated ESM Imports, Static Assets & SW Cache Safety Validator.
 */
import { existsSync } from "node:fs";
import { execFile } from "node:child_process";
import { availableParallelism } from "node:os";
import { dirname, posix, resolve } from "node:path";
import { promisify } from "node:util";
import {
  INLINE_BOOT_HTML_PAGES, buildInlineBoot, buildMinAssets, extractInlineScripts
} from "./build-min-assets.mjs";
import {
  HTML_PAGES, REPO_ROOT, createAssert, findMatchingDelim, parseSwCacheInfo, readJson, readText, repoPath, runCli, runSourceChecks, skipDeclaratorInit, skipDefaultInitializer, tokenizeJs, walkFiles
} from "./lib/load-data.mjs";
import { withMockEnv, loadSwSandbox, createMockCaches, createMockServiceWorker, NOOP_IDB_DETAIL_HOOKS } from "./lib/mocks.mjs";
import { state } from "../../assets/js/state.js";
import { DETAIL_CACHE_NAME, resetDetailCacheHandle } from "../../assets/js/detail-cache.js";
import { inspectCachedBuckets, downloadOfflineLibraryPack, clearOfflineLibraryPack } from "../../assets/js/catalog-sync.js";
import { ensureCitationsLoaded } from "../../assets/js/provenance-popover.js";

// --- ESM Import & Export Graph Validator ---

function createRelativeResolver(relPath) {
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
  for (const { specifier } of extractImports(tokens).importedSpecs) {
    const target = resolveTarget(specifier);
    if (target && target.endsWith(".js")) deps.add(target);
  }
  return Array.from(deps);
}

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

function collectPatternBindings(tokens, idx, out) {
  const t = tokens[idx];
  if (!t) return idx;

  if (t.type === "ident") {
    out.add(t.value);
    return idx + 1;
  }

  if (t.type === "punct" && t.value === "{") {
    let j = idx + 1;
    while (j < tokens.length && !(tokens[j].type === "punct" && tokens[j].value === "}")) {
      if (tokens[j].type === "punct" && tokens[j].value === "...") {
        j++;
        if (tokens[j]?.type === "ident") {
          out.add(tokens[j].value);
          j++;
        }
        continue;
      }
      if (tokens[j].type === "ident") {
        if (tokens[j + 1]?.type === "punct" && tokens[j + 1].value === ":") {
          j = collectPatternBindings(tokens, j + 2, out);
        } else {
          out.add(tokens[j].value);
          j++;
        }
        // Skip default initializer `= expr` until `,` or `}` at depth 0
        j = skipDefaultInitializer(tokens, j);
        continue;
      }
      j++;
    }
    return j + 1;
  }

  if (t.type === "punct" && t.value === "[") {
    let j = idx + 1;
    while (j < tokens.length && !(tokens[j].type === "punct" && tokens[j].value === "]")) {
      if (tokens[j].type === "punct" && tokens[j].value === "...") {
        j++;
      }
      if (tokens[j]?.type === "ident" || (tokens[j]?.type === "punct" && (tokens[j].value === "{" || tokens[j].value === "["))) {
        j = collectPatternBindings(tokens, j, out);
        j = skipDefaultInitializer(tokens, j);
        continue;
      }
      j++;
    }
    return j + 1;
  }

  return idx + 1;
}

function extractLocalDeclarations(tokens) {
  const decls = new Set();

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type !== "ident") continue;
    const prev = tokens[i - 1];
    if (prev?.type === "punct" && (prev.value === "." || prev.value === "?.")) continue;

    if (t.value === "function" || t.value === "class") {
      let j = i + 1;
      if (tokens[j]?.type === "punct" && tokens[j].value === "*") j++;
      if (tokens[j]?.type === "ident") {
        decls.add(tokens[j].value);
        j++;
      }
      if (t.value === "function" && tokens[j]?.type === "punct" && tokens[j].value === "(") {
        const closeP = findMatchingDelim(tokens, j, "(", ")");
        if (closeP !== -1) {
          let p = j + 1;
          while (p < closeP) {
            if (tokens[p].type === "punct" && tokens[p].value === "...") p++;
            p = collectPatternBindings(tokens, p, decls);
            p = skipDeclaratorInit(tokens, p, closeP, { stopOnSemi: false });
            if (p < closeP && tokens[p]?.type === "punct" && tokens[p].value === ",") p++;
          }
        }
      }
      continue;
    }

    if (tokens[i + 1]?.type === "punct" && tokens[i + 1].value === "=>") {
      decls.add(t.value);
      continue;
    }

    if (t.value === "const" || t.value === "let" || t.value === "var") {
      let j = i + 1;
      while (j < tokens.length) {
        j = collectPatternBindings(tokens, j, decls);
        // Skip initializer up to `,` or `;` at depth 0
        j = skipDeclaratorInit(tokens, j, tokens.length, { stopOnInOf: true });
        if (tokens[j]?.type === "punct" && tokens[j].value === ",") {
          j++;
          continue;
        }
        break;
      }
      continue;
    }

    if (t.value === "catch" && tokens[i + 1]?.type === "punct" && tokens[i + 1].value === "(") {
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
  let i = openBraceIdx + 1;
  while (i < closeIdx) {
    if (tokens[i].type === "punct" && tokens[i].value === "...") {
      i += 2;
      continue;
    }
    if (tokens[i].type === "ident") {
      keys.push({ name: tokens[i].value, line: tokens[i].line });
      i++;
      if (tokens[i]?.type === "punct" && tokens[i].value === ":") {
        i++;
        // Skip alias or nested pattern
        if (tokens[i]?.type === "punct" && (tokens[i].value === "{" || tokens[i].value === "[")) {
          const end = findMatchingDelim(tokens, i, tokens[i].value, tokens[i].value === "{" ? "}" : "]");
          i = end !== -1 ? end + 1 : i + 1;
        } else {
          i++;
        }
      }
      // Skip default initializer `= expr` until `,` at depth 0
      i = skipDefaultInitializer(tokens, i, closeIdx);
      continue;
    }
    i++;
  }
  return { keys, closeIdx };
}

function parseArrayDestructureBindings(tokens, openBracketIdx) {
  const bindings = new Map();
  const closeIdx = findMatchingDelim(tokens, openBracketIdx, "[", "]");
  if (closeIdx === -1) return { bindings, closeIdx: openBracketIdx };
  let elemIdx = 0;
  let i = openBracketIdx + 1;
  while (i < closeIdx) {
    const t = tokens[i];
    if (t.type === "punct" && t.value === ",") {
      elemIdx++;
      i++;
      continue;
    }
    if (t.type === "punct" && t.value === "...") {
      i += 2;
      continue;
    }
    if (t.type === "ident") {
      bindings.set(elemIdx, { kind: "ident", name: t.value, line: t.line });
      i++;
    } else if (t.type === "punct" && t.value === "{") {
      const { keys, closeIdx: objClose } = parseObjectDestructureKeys(tokens, i);
      bindings.set(elemIdx, { kind: "object", keys, line: t.line });
      i = objClose + 1;
    } else if (t.type === "punct" && t.value === "[") {
      const end = findMatchingDelim(tokens, i, "[", "]");
      i = end !== -1 ? end + 1 : i + 1;
    } else {
      i++;
      continue;
    }
    // Skip default initializer until `,` at depth 0
    i = skipDefaultInitializer(tokens, i, closeIdx);
  }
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
  const { errors, assert } = createAssert();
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
      if (isMinified && target.endsWith(".js") && !target.endsWith(".min.js")) {
        errors.push(`${relPath}:${line} imports unminified module "${specifier}" inside minified graph`);
        continue;
      }
      if (!isMinified && target.endsWith(".min.js")) {
        errors.push(`${relPath}:${line} imports minified module "${specifier}" inside readable source graph`);
        continue;
      }
      if (!exportsByFile.has(target) && !missingSpecReported.has(specifier)) {
        missingSpecReported.add(specifier);
        errors.push(`${relPath}:${line} imports "${specifier}", which does not resolve to a module under assets/js/`);
      }
    }

    // 2. Verify every named import resolves to an export of the target module
    for (const [spec, list] of namedImportsBySpec.entries()) {
      const target = resolveRelativeTarget(spec);
      if (!target) continue;
      const targetExports = exportsByFile.get(target);
      if (!targetExports) continue;
      for (const item of list) {
        totalCheckedImports++;
        assert(targetExports.named.has(item.imported), `${relPath}:${item.line} imports "${item.imported}" from ${spec} (${target}), which is not exported`);
      }
    }

    // 3. Verify every default import targets a module with a default export
    for (const [spec, list] of defaultImportsBySpec.entries()) {
      const target = resolveRelativeTarget(spec);
      if (!target) continue;
      const targetExports = exportsByFile.get(target);
      if (!targetExports) continue;
      for (const item of list) {
        totalCheckedImports++;
        assert(targetExports.hasDefault, `${relPath}:${item.line} default-imports "${item.local}" from ${spec} (${target}), which has no default export`);
      }
    }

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

      const prev = tokens[i - 1];
      const next = tokens[i + 1];

      // Ignore property accesses: obj.foo or obj?.foo
      if (prev?.type === "punct" && (prev.value === "." || prev.value === "?.")) continue;

      // Ignore object literal property keys: { foo: ... } or { ..., foo: ... }
      if (
        next?.type === "punct" &&
        next.value === ":" &&
        prev?.type === "punct" &&
        (prev.value === "{" || prev.value === ",")
      ) {
        continue;
      }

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
        if (tok.type !== "ident") continue;
        const prev = tokens[i - 1];
        const next = tokens[i + 1];
        if (prev?.type === "punct" && (prev.value === "." || prev.value === "?.")) continue;
        if (
          next?.type === "punct" &&
          next.value === ":" &&
          prev?.type === "punct" &&
          (prev.value === "{" || prev.value === ",")
        ) {
          continue;
        }
        referencedIdents.add(tok.value);
      }
      for (const binding of importedBindings) {
        if (!referencedIdents.has(binding.local)) {
          errors.push(
            `${relPath}:${binding.line} has unused static import "${binding.local}" from "${binding.specifier}"`
          );
        }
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
      if (!ok) {
        errors.push(
          `${relPath}:${line} accesses "${propName}" on dynamic module ${target} (${contextDesc}), which is not exported`
        );
      }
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

  return {
    name: "esm-imports",
    ok: errors.length === 0,
    errors,
    summary: `${srcRes.fileCount} source + ${minRes.fileCount} minified JS modules verified (${srcRes.totalCheckedImports}+${minRes.totalCheckedImports} static imports, ${srcRes.totalCheckedDynamicAccesses} dynamic accesses, ${srcRes.totalCheckedCoreHookReads} coreHooks reads checked)`
  };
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
const VERSIONED_HTML_PAGES = [
  { file: "index.html", pageCss: "./assets/css/times.min.css", pageJs: "./assets/js/pages/times.min.js", extraCss: [] },
  { file: "calendar.html", pageCss: "./assets/css/calendar.min.css", pageJs: "./assets/js/pages/calendar.min.js", extraCss: [] },
  { file: "library.html", pageCss: "./assets/css/library.min.css", pageJs: "./assets/js/pages/library.min.js", extraCss: [] },
  { file: "tracker.html", pageCss: "./assets/css/tracker.min.css", pageJs: "./assets/js/pages/tracker.min.js", extraCss: [] },
  { file: "settings.html", pageCss: "./assets/css/settings.min.css", pageJs: "./assets/js/pages/settings.min.js", extraCss: [] },
  { file: "aml.html", pageCss: "./assets/css/aml.min.css", pageJs: "./assets/js/pages/aml.min.js", extraCss: [] }
];
const NO_CACHE = "public, max-age=0, must-revalidate";
const REQUIRED_CACHE_CONTROL_RULES = [
  ...["/", "/index.html", "/calendar.html", "/library.html", "/tracker.html", "/settings.html", "/aml.html", "/calendar", "/library", "/tracker", "/settings", "/aml", "/sw.js", "/manifest.json", "/assets/css/*", "/assets/js/*", "/data/*"].map(p => [p, NO_CACHE]),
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
  assert(Number.isInteger(detailCacheVer) && detailCacheVer > 0, `sw.js missing valid DETAIL_CACHE_NAME declaration matching amli-details-v<N> (got ${detailCacheVer ?? "none"})`);
  const catalogSyncDetailVer = parseDetailCacheVersion(readText("assets/js/catalog-sync.js"));
  assert(catalogSyncDetailVer !== null && catalogSyncDetailVer === detailCacheVer, `assets/js/catalog-sync.js DETAIL_CACHE_NAME (amli-details-v${catalogSyncDetailVer ?? "none"}) must match sw.js (amli-details-v${detailCacheVer ?? 0})`);
  const stateJs = readText("assets/js/state.js");
  const detailCacheJs = readText("assets/js/detail-cache.js");
  const detailCacheModVer = parseDetailCacheVersion(detailCacheJs);
  assert(detailCacheModVer !== null && detailCacheModVer === detailCacheVer, `assets/js/detail-cache.js DETAIL_CACHE_NAME (amli-details-v${detailCacheModVer ?? "none"}) must match sw.js (amli-details-v${detailCacheVer ?? 0})`);
  assert(swSrc.includes("const STATIC_IMMUTABLE_CACHE = 'amli-static-v2'"), "sw.js must preserve STATIC_IMMUTABLE_CACHE = 'amli-static-v2'");

  const sharedShellMatch = swSrc.match(/const\s+SHARED_SHELL_ASSETS_LIST\s*=\s*\[([\s\S]*?)\];/);
  const routeAssetsMatch = swSrc.match(/const\s+ROUTE_ASSETS\s*=\s*\{([\s\S]*?)\n\};/);
  assert(Boolean(sharedShellMatch), "sw.js missing SHARED_SHELL_ASSETS_LIST array");
  assert(Boolean(routeAssetsMatch), "sw.js missing ROUTE_ASSETS manifest");
  assert(!swSrc.includes("CORE_ASSETS.slice("), "sw.js must not use fragile CORE_ASSETS.slice(...) indexing");
  const swManifestBody = `${sharedShellMatch ? sharedShellMatch[1] : ""}\n${routeAssetsMatch ? routeAssetsMatch[1] : ""}`;
  let swVersionedCount = 0;
  if (sharedShellMatch && routeAssetsMatch) {
    swVersionedCount = scanVersionedQueryTags(swManifestBody, cacheVer, (assetPath, ver) => {
      errors.push(`sw.js manifest entry "${assetPath}" has ?v=${ver}, expected ${expectedQuery}`);
    });
    for (const baseAsset of EXPECTED_SW_VERSIONED_ASSETS) {
      const expectedEntry = `${baseAsset}${expectedQuery}`;
      assert(swManifestBody.includes(`'${expectedEntry}'`) || swManifestBody.includes(`"${expectedEntry}"`), `sw.js manifest missing expected versioned entry ${expectedEntry}`);
    }
  }
  const sharedShellSet = new Set(
    sharedShellMatch ? Array.from(sharedShellMatch[1].matchAll(/'([^']+)'/g), m => m[1]) : []
  );
  const routeAssetsMap = new Map();
  if (routeAssetsMatch) {
    for (const rm of routeAssetsMatch[1].matchAll(/'(\.\/[^']+\.html)':\s*\[([\s\S]*?)\]/g)) {
      routeAssetsMap.set(rm[1], new Set(Array.from(rm[2].matchAll(/'([^']+)'/g), m => m[1])));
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
    const routeKey = `./${file}`;
    const routeSet = routeAssetsMap.get(routeKey);
    assert(Boolean(routeSet), `sw.js ROUTE_ASSETS missing route key ${routeKey}`);
    if (routeSet) {
      for (const m of htmlSrc.matchAll(/<(?:link|script)\b[^>]*(?:href|src)="(\.\/assets\/(?:css|js)\/[^"]+)"/g)) {
        const assetRef = m[1];
        assert(sharedShellSet.has(assetRef) || routeSet.has(assetRef), `${file} asset "${assetRef}" must be covered by sw.js SHARED_SHELL_ASSETS_LIST or ROUTE_ASSETS['${routeKey}']`);
      }
    }
    assert(!/<link\b[^>]*\brel=["']preload["'][^>]*sprite\.svg/i.test(htmlSrc) && !/<link\b[^>]*sprite\.svg[^>]*\brel=["']preload["']/i.test(htmlSrc), `${file} must not declare a rel="preload" link for sprite.svg (SVG <use> fetches as initiatorType "other", causing duplicate fetches)`);
  }
  htmlTagCount += scanVersionedQueryTags(readText("404.html"), cacheVer, (refPath, ver) => {
    errors.push(`404.html references "${refPath}" (?v=${ver}), expected ${expectedQuery}`);
  });
  const headersSrc = existsSync(repoPath("_headers")) ? readText("_headers") : "";
  let headersTagCount = 0;
  for (const m of headersSrc.matchAll(/<([^>]+\?v=(\d+)(?:#[^>]*)?)>/g)) {
    headersTagCount++;
    const ver = Number(m[2]);
    assert(ver === cacheVer, `_headers Link header "${m[1]}" has ?v=${ver}, expected ${expectedQuery}`);
  }

  const expectedCoreCssConstants = [
    ["OVERLAYS_CSS_HREF", `./assets/css/overlays.min.css${expectedQuery}`],
    ["DEED_SHARED_CSS_HREF", `./assets/css/deed-shared.min.css${expectedQuery}`]
  ];
  for (const [constName, expectedHref] of expectedCoreCssConstants) {
    assert(coreJs.includes(`const ${constName} = "${expectedHref}"`) || coreJs.includes(`const ${constName} = '${expectedHref}'`), `assets/js/core-app.js ${constName} must equal "${expectedHref}"`);
  }
  const coreTagCount = scanVersionedQueryTags(coreJs, cacheVer, (refPath, ver) => {
    errors.push(`assets/js/core-app.js references "${refPath}" (?v=${ver}), expected ${expectedQuery}`);
  });

  const expectedSpriteHref = `./assets/icons/sprite.svg${expectedQuery}`;
  assert(stateJs.includes(`const SVG_SPRITE_HREF = "${expectedSpriteHref}"`) || stateJs.includes(`const SVG_SPRITE_HREF = '${expectedSpriteHref}'`), `assets/js/state.js SVG_SPRITE_HREF must equal "${expectedSpriteHref}"`);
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
  const assert = (cond, msg) => { if (!cond) errors.push(msg); };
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
            assert(!(!srcs.includes(expectedBootHash) || srcs.length !== 2), `Content-Security-Policy directive "script-src" must be exactly "'self' ${expectedBootHash}" (got "${srcs.join(" ")}")`);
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
      assert(!(!objectSrc || objectSrc.length !== 1 || objectSrc[0] !== "'none'"), `Content-Security-Policy directive "object-src" must be "'none'"`);
      const frameAncestors = directives.get("frame-ancestors");
      assert(!(!frameAncestors || frameAncestors.length !== 1 || frameAncestors[0] !== "'none'"), `Content-Security-Policy directive "frame-ancestors" must be "'none'"`);
    }

    const hsts = globalHeaders.get("strict-transport-security");
    if (!hsts || hsts.length === 0) {
      errors.push('_headers "/*" rule is missing Strict-Transport-Security');
    } else {
      const hstsParts = hsts[0].split(";").map(s => s.trim()).filter(Boolean);
      const maxAgePart = hstsParts.find(p => /^max-age=\d+$/i.test(p));
      const maxAge = maxAgePart ? Number(maxAgePart.split("=")[1]) : 0;
      const hasIncludeSubDomains = hstsParts.some(p => p.toLowerCase() === "includesubdomains");
      assert(!(!maxAgePart || maxAge < 31536000), '_headers "/*" Strict-Transport-Security must include "max-age=31536000" (or higher)');
      assert(hasIncludeSubDomains, '_headers "/*" Strict-Transport-Security must include "includeSubDomains"');
    }

    const xfo = globalHeaders.get("x-frame-options");
    if (!xfo || !xfo.includes("DENY")) errors.push('_headers "/*" rule must set "X-Frame-Options: DENY"');
    const xcto = globalHeaders.get("x-content-type-options");
    if (!xcto || !xcto.includes("nosniff")) errors.push('_headers "/*" rule must set "X-Content-Type-Options: nosniff"');
    const rp = globalHeaders.get("referrer-policy");
    assert(!(!rp || !rp.includes("strict-origin-when-cross-origin")), '_headers "/*" rule must set "Referrer-Policy: strict-origin-when-cross-origin"');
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
  const { errors, assert } = createAssert();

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
    assert(
      Array.isArray(rwf) && rwf.length === 1 && rwf[0] === "/api/push/*",
      'wrangler.jsonc assets.run_worker_first must be ["/api/push/*"] to preserve zero-Worker-invocation static asset serving'
    );
    assert(
      Array.isArray(wrangler.triggers?.crons) && wrangler.triggers.crons.includes("* * * * *"),
      'wrangler.jsonc triggers.crons must include "* * * * *" for per-minute Adhan dispatch'
    );
    if (wrangler.d1_databases !== undefined) {
      assert(
        Array.isArray(wrangler.d1_databases) && wrangler.d1_databases.some(db => db?.binding === "DB"),
        'wrangler.jsonc d1_databases, when defined, must bind "DB"'
      );
      assert(
        !wrangler.d1_databases.some(db => typeof db?.database_id === "string" && /REPLACE_WITH/i.test(db.database_id)),
        "wrangler.jsonc d1_databases must not contain a placeholder database_id"
      );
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

  const ignoreLines = new Set(readText(".assetsignore").split(/\r?\n/).map(l => l.trim()));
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
  const sharedShellMatch = sw.match(/const\s+SHARED_SHELL_ASSETS_LIST\s*=\s*\[([\s\S]*?)\];/);
  const routeAssetsMatch = sw.match(/const\s+ROUTE_ASSETS\s*=\s*\{([\s\S]*?)\n\};/);
  if (!sharedShellMatch || !routeAssetsMatch) {
    errors.push("sw.js missing SHARED_SHELL_ASSETS_LIST or ROUTE_ASSETS");
  } else {
    for (const s of `${sharedShellMatch[1]}\n${routeAssetsMatch[1]}`.matchAll(/'(\.\/[^']+)'/g)) {
      checkPath("sw.js:ROUTE_ASSETS", s[1]);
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


// === Service Worker Cache Safety & Offline Pack Resilience (merged from check-sw-cache-safety.mjs) ===

const ORIGIN = "https://amli.mustafa-phd.workers.dev";
const jsonRes = (body, status = 200) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8" } });
const htmlRes = (body, status = 200) => new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8" } });
const mp3Res = (body, status = 200, extra = {}) => new Response(body, { status, headers: { "content-type": "audio/mpeg", ...extra } });
const bumpSwCacheName = (src, fromName, toName) => src.replace(`const CACHE_NAME = '${fromName}';`, `const CACHE_NAME = '${toName}';`);

async function withOfflinePackEnv({ caches, navigator = {}, fetch, location, coreHooks: hookOverrides = {}, data, sourcesById = new Map() }, fn) {
  const globals = { caches, navigator };
  if (fetch) globals.fetch = fetch;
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
      await fn();
    }
  );
}

async function dispatchLifecycle(sandbox, eventName) {
  const handlers = sandbox.listeners.get(eventName) || [];
  if (handlers.length > 0) {
    let waitPromise = Promise.resolve();
    handlers[0]({
      waitUntil(p) {
        waitPromise = Promise.resolve(p);
      }
    });
    await waitPromise;
  }
}

function createRecordingInstallSandbox(swSrc, clients = []) {
  const fetchCalls = [];
  const sandbox = loadSwSandbox(swSrc, {
    origin: ORIGIN,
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

function dispatchFetchEvent(sandbox, url, { mode = "cors", cache = "default", headers, preloadResponse } = {}) {
  const fetchListener = (sandbox.listeners.get("fetch") || [])[0];
  let respondWithCalled = false;
  let waitUntilCalled = false;
  let responsePromise = null;
  const waitPromises = [];
  const event = {
    request: {
      url,
      method: "GET",
      mode,
      cache,
      headers: new Headers(headers)
    },
    respondWith(p) {
      respondWithCalled = true;
      responsePromise = Promise.resolve(p);
    },
    waitUntil(p) {
      waitUntilCalled = true;
      waitPromises.push(Promise.resolve(p));
    }
  };
  if (preloadResponse !== undefined) {
    event.preloadResponse = preloadResponse;
  }
  fetchListener(event);
  return {
    responsePromise,
    waitUntilPromise: Promise.all(waitPromises),
    respondWithCalled,
    waitUntilCalled
  };
}

async function dispatchFetchAndWait(sandbox, url, options = {}) {
  const { responsePromise, waitUntilPromise } = dispatchFetchEvent(sandbox, url, options);
  const res = responsePromise ? await responsePromise : null;
  await waitUntilPromise;
  return res;
}

export async function validateSwCacheSafety() {
  const { errors, assert } = createAssert();
  const swSrc = readText("sw.js");
  const mkRes = (body, contentType = "text/plain; charset=utf-8", status = 200, extra = {}) =>
    new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { ...(contentType ? { "content-type": contentType } : {}), ...extra } });
  const fetchText = async (sandbox, url, options = {}) => {
    const res = await dispatchFetchAndWait(sandbox, url, options);
    return { res, body: await res.clone().text() };
  };
  const dispatchSwMessage = async (sandbox, data, ports = []) => {
    const handlers = sandbox.listeners.get("message") || [];
    let waitP = Promise.resolve();
    handlers[0]({ data, ports, waitUntil(p) { waitP = Promise.resolve(p); } });
    await waitP;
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
      mustInclude: ["inspectCachedBuckets(buckets)", "preInspected", "if (!res.aborted && !controller.signal.aborted)"],
      mustMatch: [[/Promise\.all\(\[\s*loadCatalogInBackground\(\{\s*index:\s*true,\s*schedule:\s*false,\s*buckets:\s*false\s*\}\),\s*downloadOfflineLibraryPack\(\{/, "settings.js must run loadCatalogInBackground and downloadOfflineLibraryPack concurrently via Promise.all"]]
    }
  ]);
  const swSharedMatch = swSrc.match(/const\s+SHARED_SHELL_ASSETS_LIST\s*=\s*\[([\s\S]*?)\];/);
  const swRouteMatch = swSrc.match(/const\s+ROUTE_ASSETS\s*=\s*\{([\s\S]*?)\n\};/);
  assert(Boolean(swSharedMatch && swRouteMatch), "sw.js must declare SHARED_SHELL_ASSETS_LIST and ROUTE_ASSETS");
  if (swSharedMatch && swRouteMatch) {
    assert(!swSharedMatch[1].includes("mafatih_index.json") && !swRouteMatch[1].includes("mafatih_index.json"), "sw.js precache manifest must keep data/mafatih_index.json out of cold-boot precache");
  }
  const assetsIgnoreRules = readText(".assetsignore")
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l && !l.startsWith("#"))
    .map(line => {
      const negated = line.startsWith("!");
      const raw = negated ? line.slice(1) : line;
      const reStr = raw
        .replace(/[.+^${}()|[\]\\]/g, "\\$&")
        .replace(/\*\*\//g, "(?:.+/)?")
        .replace(/\*/g, "[^/]*");
      return { negated, raw, re: new RegExp(`^${reStr}$`) };
    });
  const isExcludedByAssetsIgnore = relPath => {
    let excluded = false;
    for (const rule of assetsIgnoreRules) {
      if (rule.re.test(relPath)) excluded = !rule.negated;
    }
    return excluded;
  };
  const swRuntimeRefRe = /['"`](?:\.?\/)?((?:data|assets)\/[A-Za-z0-9_./-]+\.[a-z0-9]+)(?:\?[^'"`]*)?['"`]/g;
  const swRuntimePaths = new Set();
  for (const m of swSrc.matchAll(swRuntimeRefRe)) {
    const p = m[1];
    if (!p.includes("${")) swRuntimePaths.add(p);
  }
  for (const relPath of swRuntimePaths) {
    assert(!isExcludedByAssetsIgnore(relPath), `sw.js runtime URL '${relPath}' is excluded by .assetsignore and will 404 in production`);
  }

  const cacheInfo = parseSwCacheInfo(swSrc);
  assert(Boolean(cacheInfo), "sw.js must declare CACHE_NAME = 'amli-v<N>'");
  const cacheName = cacheInfo ? cacheInfo.name : "";
  const cacheVer = cacheInfo ? cacheInfo.version : 0;
  const prevVer = Math.max(1, cacheVer - 1);

  // 1a. Behavioral test: UPGRADE install uses route-scoped precaching + content-hash delta carry-over (0 fetches for unchanged assets, safe fallback when prior hash metadata is missing)
  const secondaryVersionedAssets = [
    `./assets/css/calendar.min.css?v=${cacheVer}`,
    `./assets/js/pages/calendar.min.js?v=${cacheVer}`,
    `./assets/css/library.min.css?v=${cacheVer}`,
    `./assets/js/pages/library.min.js?v=${cacheVer}`,
    `./assets/css/tracker.min.css?v=${cacheVer}`,
    `./assets/js/pages/tracker.min.js?v=${cacheVer}`,
    `./assets/css/settings.min.css?v=${cacheVer}`,
    `./assets/js/pages/settings.min.js?v=${cacheVer}`,
    `./assets/css/deed-shared.min.css?v=${cacheVer}`,
    `./assets/css/aml.min.css?v=${cacheVer}`,
    `./assets/js/pages/aml.min.js?v=${cacheVer}`
  ];
  const secondaryUnversionedJs = [
    "./assets/js/collections-prefs.min.js",
    "./assets/js/search-helpers.min.js",
    "./assets/js/worship-history.min.js",
    "./assets/js/tasbih-state.min.js",
    "./assets/js/notif-ui.min.js"
  ];
  const overlayWarmupVersioned = [`./assets/css/overlays.min.css?v=${cacheVer}`];
  const overlayWarmupUnversionedJs = [
    "./assets/js/tasbih-modal.min.js",
    "./assets/js/location-hub.min.js",
    "./assets/js/location-ip.min.js",
    "./assets/js/imsakiyah-modal.min.js",
    "./assets/js/qibla.min.js",
    "./assets/js/backup.min.js",
    "./assets/js/provenance-popover.min.js",
    "./assets/js/adhan-audio.min.js",
    "./assets/js/catalog-sync.min.js",
    "./assets/js/pages/times-interactions.min.js"
  ];
  const overlayWarmupAll = [...overlayWarmupVersioned, ...overlayWarmupUnversionedJs];
  const allCleanHtmlRoutes = ["./", "./calendar", "./library", "./tracker", "./settings", "./aml"];

  // 1a-i. Upgrade with populated prior cache & matching/changed PRECACHE_HASHES on active '/' client
  {
    const { sandbox: deltaSandbox, fetchCalls: deltaFetchCalls } = createRecordingInstallSandbox(swSrc, [{ url: `${ORIGIN}/` }]);
    const hashMatch = swSrc.match(/const\s+PRECACHE_HASHES\s*=\s*Object\.freeze\((\{[\s\S]*?\})\);/);
    assert(Boolean(hashMatch), "sw.js must embed build-generated PRECACHE_HASHES = Object.freeze({...})");
    const parsedHashes = Function(`"use strict"; return (${hashMatch[1]});`)();
    const prevHashes = { ...parsedHashes };
    // Simulate changed active-route files: core-app.min.js, index.html, times.min.js
    prevHashes["./assets/js/core-app.min.js"] = "0000000000000000";
    prevHashes["./index.html"] = "0000000000000000";
    prevHashes["./assets/js/pages/times.min.js"] = "0000000000000000";
    // Simulate changed secondary-route file (must NOT be fetched during upgrade install)
    prevHashes["./calendar.html"] = "0000000000000000";

    const prevCache = await deltaSandbox.store.caches.open(`amli-v${prevVer}`);
    await prevCache.put("./__precache_hashes__.json", mkRes(JSON.stringify(prevHashes), "application/json"));
    // Populate prior cache with unchanged active-route & secondary/data assets (using prevVer ?v= for versioned assets)
    await prevCache.put(`./assets/css/base.min.css?v=${prevVer}`, mkRes("carried-base-css", "text/css"));
    await prevCache.put("./assets/js/state.min.js", mkRes("carried-state-js", "text/javascript"));
    await prevCache.put("./data/mafatih_home_index.json", mkRes("carried-home-index", "application/json"));
    await prevCache.put("./data/cities.json", mkRes("carried-cities", "application/json"));
    await prevCache.put("./library.html", mkRes("carried-library-html", "text/html"));
    await prevCache.put(`./assets/css/library.min.css?v=${prevVer}`, mkRes("carried-library-css", "text/css"));
    await prevCache.put("./assets/js/qibla.min.js", mkRes("carried-qibla-js", "text/javascript"));

    const installHandlers = deltaSandbox.listeners.get("install") || [];
    assert(installHandlers.length === 1, "sw.js must register an install listener");
    await dispatchLifecycle(deltaSandbox, "install");

    const deltaByUrl = new Map(deltaFetchCalls.map(c => [c.url, c.cache]));
    // Unchanged active-route assets (including ?v= version bump!) must have 0 network fetches and be carried over
    assert(!deltaByUrl.has(`./assets/css/base.min.css?v=${cacheVer}`), "Upgrade install must carry over unchanged versioned base.min.css with 0 network fetches");
    assert(!deltaByUrl.has("./assets/js/state.min.js"), "Upgrade install must carry over unchanged state.min.js with 0 network fetches");
    assert(!deltaByUrl.has("./data/mafatih_home_index.json"), "Upgrade install must carry over unchanged mafatih_home_index.json with 0 network fetches");
    // Changed active-route assets must be fetched with no-cache (unversioned/HTML) or default (?v=)
    assert(deltaByUrl.get("./") === "no-cache", `Changed active HTML route ./ must be fetched with no-cache (got ${deltaByUrl.get("./")})`);
    assert(deltaByUrl.get("./assets/js/core-app.min.js") === "no-cache", `Changed unversioned core-app.min.js must be fetched with no-cache (got ${deltaByUrl.get("./assets/js/core-app.min.js")})`);
    assert(deltaByUrl.get(`./assets/js/pages/times.min.js?v=${cacheVer}`) === "default", `Changed versioned times.min.js must be fetched with default (got ${deltaByUrl.get(`./assets/js/pages/times.min.js?v=${cacheVer}`)})`);
    // Secondary routes & deferred data must NEVER be fetched over the network during route-scoped upgrade install
    for (const secRoute of ["./calendar", "./library", "./tracker", "./settings", "./aml"]) {
      assert(!deltaByUrl.has(secRoute), `Route-scoped upgrade install on / must not network-fetch secondary route ${secRoute}`);
    }
    assert(!deltaByUrl.has("./data/cities.json") && !deltaByUrl.has("./data/sources_catalog.json"), "Route-scoped upgrade install on / must not network-fetch deferred data/cities.json or sources_catalog.json");

    // Carried-over assets (both active-route ?v= bumped and unchanged secondary/data/overlay) must exist in the new cache
    const newCache = await deltaSandbox.store.caches.open(cacheName);
    assert((await (await newCache.match(`./assets/css/base.min.css?v=${cacheVer}`))?.text()) === "carried-base-css", "Carried-over base.min.css must be stored under new ?v= URL");
    assert((await (await newCache.match("./assets/js/state.min.js"))?.text()) === "carried-state-js", "Carried-over state.min.js must exist in new cache");
    assert((await (await newCache.match("./data/mafatih_home_index.json"))?.text()) === "carried-home-index", "Carried-over mafatih_home_index.json must exist in new cache");
    assert((await (await newCache.match("./data/cities.json"))?.text()) === "carried-cities", "Unchanged deferred data/cities.json must be carried over locally");
    assert((await (await newCache.match("./library.html"))?.text()) === "carried-library-html", "Unchanged secondary route library.html must be carried over locally");
    assert((await (await newCache.match(`./assets/css/library.min.css?v=${cacheVer}`))?.text()) === "carried-library-css", "Unchanged secondary versioned library.min.css must be carried over under new ?v= URL");
    assert((await (await newCache.match("./assets/js/qibla.min.js"))?.text()) === "carried-qibla-js", "Unchanged overlay qibla.min.js must be carried over locally");
    assert(!(await newCache.match("./calendar.html")), "Changed secondary route calendar.html must NOT be carried over from stale prior cache");
    const persistedHashesRes = await newCache.match("./__precache_hashes__.json");
    assert(Boolean(persistedHashesRes && persistedHashesRes.ok), "Install must persist ./__precache_hashes__.json in CACHE_NAME");
  }

  // 1a-ii. Legacy upgrade fallback (prior cache lacks ./__precache_hashes__.json) -> safely fetches active route with no-cache/default
  {
    const { sandbox: legacySandbox, fetchCalls: legacyFetchCalls } = createRecordingInstallSandbox(swSrc, [{ url: `${ORIGIN}/` }]);
    const legacyPrev = await legacySandbox.store.caches.open(`amli-v${prevVer}`);
    await legacyPrev.put("./assets/js/core-app.min.js", mkRes("legacy-stale", "text/javascript"));
    await dispatchLifecycle(legacySandbox, "install");
    const legacyByUrl = new Map(legacyFetchCalls.map(c => [c.url, c.cache]));
    assert(legacyByUrl.get("./") === "no-cache", `Legacy upgrade without hash metadata must fetch ./ with no-cache (got ${legacyByUrl.get("./")})`);
    assert(legacyByUrl.get("./assets/js/core-app.min.js") === "no-cache", `Legacy upgrade without hash metadata must fetch unversioned core-app.min.js with no-cache (got ${legacyByUrl.get("./assets/js/core-app.min.js")})`);
    assert(legacyByUrl.get(`./assets/css/base.min.css?v=${cacheVer}`) === "default", `Legacy upgrade without hash metadata must fetch versioned base.min.css with default (got ${legacyByUrl.get(`./assets/css/base.min.css?v=${cacheVer}`)})`);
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
      defaultCache: [`./assets/css/base.min.css?v=${cacheVer}`, `./assets/css/settings.min.css?v=${cacheVer}`, `./assets/js/pages/settings.min.js?v=${cacheVer}`, "./assets/fonts/noto-kufi-arabic-core.woff2", "./assets/icons/icon-192.png", "./assets/icons/favicon.svg"],
      excluded: [`./assets/js/pages/times.min.js?v=${cacheVer}`, `./assets/css/calendar.min.css?v=${cacheVer}`, "./assets/js/worship-engine.min.js", "./data/mafatih_home_index.json", "./data/sources_catalog.json", "./data/cities.json", ...overlayWarmupAll]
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
      defaultCache: [`./assets/css/deed-shared.min.css?v=${cacheVer}`, `./assets/css/aml.min.css?v=${cacheVer}`, `./assets/js/pages/aml.min.js?v=${cacheVer}`],
      excluded: [`./assets/js/pages/times.min.js?v=${cacheVer}`, `./assets/css/settings.min.css?v=${cacheVer}`, "./assets/js/worship-engine.min.js", "./data/mafatih_home_index.json", "./data/cities.json", ...overlayWarmupAll]
    },
    {
      label: "on /",
      clients: [{ url: `${ORIGIN}/` }],
      expectedHtmlRoutes: ["./"],
      excludedHtmlRoutes: ["./calendar", "./library", "./tracker", "./settings", "./aml"],
      forceCache: ["./data/mafatih_home_index.json"],
      defaultCache: [`./assets/css/times.min.css?v=${cacheVer}`, `./assets/js/pages/times.min.js?v=${cacheVer}`],
      excluded: ["./data/cities.json", "./data/sources_catalog.json", ...secondaryVersionedAssets, ...secondaryUnversionedJs, ...overlayWarmupAll]
    }
  ];
  for (const fc of freshInstallCases) {
    const { sandbox, fetchCalls } = createRecordingInstallSandbox(swSrc, fc.clients);
    await dispatchLifecycle(sandbox, "install");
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
    await dispatchLifecycle(warmSandbox, "install");
    assert((warmSandbox.listeners.get("message") || []).length === 1, "sw.js must register a message listener");
    const beforeWarmCount = warmFetchCalls.length;
    const keysBefore = warmSandbox.store.stats.keys;
    const matchBefore = warmSandbox.store.stats.match;
    const replies = [];
    await dispatchSwMessage(warmSandbox, { type: "WARM_SECONDARY_ROUTES" }, [{ postMessage(m) { replies.push(m); } }]);
    assert(warmSandbox.store.stats.keys - keysBefore === 1, `WARM_SECONDARY_ROUTES must perform exactly 1 cache.keys() call (got ${warmSandbox.store.stats.keys - keysBefore})`);
    assert(warmSandbox.store.stats.match - matchBefore === 0, `WARM_SECONDARY_ROUTES must perform 0 cache.match() calls (got ${warmSandbox.store.stats.match - matchBefore})`);
    assert(replies.length === 1 && replies[0]?.ok === true, `WARM_SECONDARY_ROUTES must reply { ok: true } on completion (got ${JSON.stringify(replies)})`);
    const warmedByUrl = new Map(warmFetchCalls.slice(beforeWarmCount).map(c => [c.url, c.cache]));
    assert(!warmedByUrl.has("./"), "WARM_SECONDARY_ROUTES must skip already-cached active route ./");
    for (const route of ["./calendar", "./library", "./tracker", "./settings", "./aml"]) {
      assert(warmedByUrl.get(route) === "default", `WARM_SECONDARY_ROUTES must fetch missing route ${route} with { cache: 'default' } (got ${warmedByUrl.get(route)})`);
    }
    for (const asset of [...secondaryVersionedAssets, ...overlayWarmupVersioned]) {
      assert(warmedByUrl.get(asset) === "default", `WARM_SECONDARY_ROUTES must fetch versioned secondary/overlay asset ${asset} with { cache: 'default' } (got ${warmedByUrl.get(asset)})`);
    }
    for (const asset of [...secondaryUnversionedJs, ...overlayWarmupUnversionedJs]) {
      assert(warmedByUrl.get(asset) === "default", `WARM_SECONDARY_ROUTES must fetch unversioned secondary/overlay JS ${asset} with { cache: 'default' } (got ${warmedByUrl.get(asset)})`);
    }
    const warmCache = await warmSandbox.store.caches.open(cacheName);
    for (const key of ["./index.html", "./calendar.html", "./library.html", "./tracker.html", "./settings.html", "./aml.html", ...secondaryVersionedAssets, ...secondaryUnversionedJs, ...overlayWarmupAll]) {
      const hit = await warmCache.match(key);
      assert(Boolean(hit && hit.ok), `WARM_SECONDARY_ROUTES must populate ${key} in ${cacheName}`);
    }
    const afterFirstWarmCount = warmFetchCalls.length;
    const keysBeforeRepeat = warmSandbox.store.stats.keys;
    const matchBeforeRepeat = warmSandbox.store.stats.match;
    const repeatReplies = [];
    await dispatchSwMessage(warmSandbox, { type: "WARM_SECONDARY_ROUTES" }, [{ postMessage(m) { repeatReplies.push(m); } }]);
    assert(warmFetchCalls.length === afterFirstWarmCount, `Second WARM_SECONDARY_ROUTES must issue 0 fetches when completed (got ${warmFetchCalls.length - afterFirstWarmCount})`);
    assert(warmSandbox.store.stats.keys === keysBeforeRepeat && warmSandbox.store.stats.match === matchBeforeRepeat, `Second WARM_SECONDARY_ROUTES must perform 0 cache.keys()/match() calls after completion`);
    assert(repeatReplies.length === 1 && repeatReplies[0]?.ok === true, "Repeat WARM_SECONDARY_ROUTES must still reply { ok: true }");

    // Concurrent WARM_SECONDARY_ROUTES deduplication (2 messages in flight -> 1 scan, 0 duplicate fetches)
    const concFetches = [];
    const concSandbox = loadSwSandbox(swSrc, {
      origin: ORIGIN,
      fetchImpl: async (input, init = {}) => {
        const urlStr = typeof input === "string" ? input : input.url;
        concFetches.push(urlStr);
        await new Promise(r => setTimeout(r, 2));
        return mkRes(`ok:${urlStr}`, "text/plain; charset=utf-8");
      }
    });
    const concReplies = [];
    await Promise.all([
      dispatchSwMessage(concSandbox, { type: "WARM_SECONDARY_ROUTES" }, [{ postMessage(m) { concReplies.push(m); } }]),
      dispatchSwMessage(concSandbox, { type: "WARM_SECONDARY_ROUTES" }, [{ postMessage(m) { concReplies.push(m); } }])
    ]);
    assert(concSandbox.store.stats.keys === 1, `Concurrent WARM_SECONDARY_ROUTES must perform exactly 1 cache.keys() scan (got ${concSandbox.store.stats.keys})`);
    assert(new Set(concFetches).size === concFetches.length, `Concurrent WARM_SECONDARY_ROUTES must issue 0 duplicate fetches (total=${concFetches.length}, unique=${new Set(concFetches).size})`);
    assert(concReplies.length === 2 && concReplies.every(r => r?.ok === true), "Both concurrent WARM_SECONDARY_ROUTES callers must receive { ok: true }");

    // Partial failure tolerance & retry: failing 1 asset keeps secondaryWarmCompleted=false and retries only missing asset
    let failOnceDone = false;
    const retryFetches = [];
    const retrySandbox = loadSwSandbox(swSrc, {
      origin: ORIGIN,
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
    const partialReplies = [];
    await dispatchSwMessage(retrySandbox, { type: "WARM_SECONDARY_ROUTES" }, [{ postMessage(m) { partialReplies.push(m); } }]);
    assert(partialReplies.length === 1 && partialReplies[0]?.ok === false, "Partial WARM_SECONDARY_ROUTES failure must reply { ok: false }");
    const retryBefore = retryFetches.length;
    const retryReplies = [];
    await dispatchSwMessage(retrySandbox, { type: "WARM_SECONDARY_ROUTES" }, [{ postMessage(m) { retryReplies.push(m); } }]);
    const retried = retryFetches.slice(retryBefore);
    assert(retried.length === 1 && retried[0] === "./assets/js/qibla.min.js" && retryReplies[0]?.ok === true, `Retry after partial failure must fetch only missing ./assets/js/qibla.min.js and reply { ok: true } (got ${JSON.stringify(retried)})`);
  }

  // 2. Behavioral test: static asset fetch handler must NOT serve stale ?v= via ignoreSearch when online
  const oldAssetUrl = `${ORIGIN}/assets/js/pages/times.js?v=${prevVer}`;
  const newAssetUrl = `${ORIGIN}/assets/js/pages/times.js?v=${cacheVer}`;
  const JS_CT = "text/javascript; charset=utf-8";

  let onlineNetworkHits = 0;
  let forceOffline = false;
  const fetchInitLog = [];
  const fetchSandbox = loadSwSandbox(swSrc, {
    origin: ORIGIN,
    fetchImpl: async (input, init = {}) => {
      if (forceOffline) throw new Error("Network offline");
      onlineNetworkHits++;
      const urlStr = typeof input === "string" ? input : input.url;
      fetchInitLog.push({ url: urlStr, cache: init.cache || (typeof input === "object" && input && input.cache) || "default" });
      return mkRes(`fresh:${urlStr}`, JS_CT);
    }
  });

  const activeCache = await fetchSandbox.store.caches.open(cacheName);
  await activeCache.put(oldAssetUrl, mkRes(`stale:v${prevVer}`, JS_CT));

  const fetchHandlers = fetchSandbox.listeners.get("fetch") || [];
  assert(fetchHandlers.length === 1, "sw.js must register a fetch listener");

  if (fetchHandlers.length > 0) {
    // 2a. Online: requesting ?v=N when only ?v=N-1 is cached MUST fetch ?v=N from network
    forceOffline = false;
    const { body: onlineBody } = await fetchText(fetchSandbox, newAssetUrl);
    assert(onlineNetworkHits === 1 && onlineBody === `fresh:${newAssetUrl}`, `sw.js fetch handler must fetch new ?v=${cacheVer} from network instead of serving stale ?v=${prevVer} via ignoreSearch (hits=${onlineNetworkHits}, body=${onlineBody})`);

    // 2b. Offline: requesting an uncached ?v=N+1 when ?v=N is cached MUST fall back via ignoreSearch
    const futureAssetUrl = `${ORIGIN}/assets/js/pages/times.js?v=${cacheVer + 1}`;
    forceOffline = true;
    const { res: offlineRes, body: offlineBody } = await fetchText(fetchSandbox, futureAssetUrl);
    assert(offlineRes.status === 200 && (offlineBody === `fresh:${newAssetUrl}` || offlineBody === `stale:v${prevVer}`), `sw.js fetch handler must fall back to cached version via ignoreSearch when offline (status=${offlineRes.status}, body=${offlineBody})`);

    // 2c. Unversioned JS: cache-miss fetches with { cache: 'no-cache' }, warm hit serves cache-first from release-scoped CACHE_NAME, forceRefresh revalidates, offline serves cached copy
    const unversionedJsUrl = `${ORIGIN}/assets/js/tasbih-modal.js`;
    forceOffline = false;
    const hitsBeforeMiss = onlineNetworkHits;
    const { body: missJsBody } = await fetchText(fetchSandbox, unversionedJsUrl);
    const missInit = fetchInitLog[fetchInitLog.length - 1];
    assert(onlineNetworkHits === hitsBeforeMiss + 1 && missInit?.url === unversionedJsUrl && missInit.cache === "no-cache" && missJsBody === `fresh:${unversionedJsUrl}`, `sw.js must fetch uncached unversioned JS from network with { cache: 'no-cache' } (hits=${onlineNetworkHits - hitsBeforeMiss}, cache=${missInit?.cache}, body=${missJsBody})`);
    // Warm hit: must serve cache-first from active release CACHE_NAME with 0 network hits
    const hitsBeforeWarm = onlineNetworkHits;
    const { body: warmJsBody } = await fetchText(fetchSandbox, unversionedJsUrl);
    assert(onlineNetworkHits === hitsBeforeWarm && warmJsBody === `fresh:${unversionedJsUrl}`, `sw.js must serve cached unversioned JS cache-first from ${cacheName} with 0 network fetches (hits=${onlineNetworkHits - hitsBeforeWarm}, body=${warmJsBody})`);
    // forceRefresh (reload): must revalidate from network
    const hitsBeforeReload = onlineNetworkHits;
    const { body: reloadJsBody } = await fetchText(fetchSandbox, unversionedJsUrl, { cache: "reload" });
    assert(onlineNetworkHits === hitsBeforeReload + 1 && reloadJsBody === `fresh:${unversionedJsUrl}`, `sw.js must revalidate unversioned JS on forceRefresh reload (hits=${onlineNetworkHits - hitsBeforeReload}, body=${reloadJsBody})`);
    // Offline: unversioned JS MUST fall back to cached copy
    forceOffline = true;
    const { res: offlineJsRes, body: offlineJsBody } = await fetchText(fetchSandbox, unversionedJsUrl);
    assert(offlineJsRes.status === 200 && offlineJsBody === `fresh:${unversionedJsUrl}`, `sw.js must fall back to cached unversioned JS when offline (status=${offlineJsRes.status}, body=${offlineJsBody})`);

    // 2d. Online: HTML navigation (tracker.html) is cache-first: the cached copy is served instantly with 0 network fetches and 0 cache rewrites
    const navHtmlUrl = `${ORIGIN}/tracker.html`;
    await activeCache.put("./tracker.html", htmlRes("<html>cached-tracker</html>"));
    forceOffline = false;
    const hitsBeforeNav = onlineNetworkHits;
    const { body: freshNavBody } = await fetchText(fetchSandbox, navHtmlUrl);
    assert(freshNavBody === "<html>cached-tracker</html>" && onlineNetworkHits === hitsBeforeNav, `sw.js must serve cached HTML cache-first without network refetch (got ${freshNavBody}, netHits=${onlineNetworkHits - hitsBeforeNav})`);
    const stillCachedNav = await activeCache.match("./tracker.html");
    const stillCachedNavBody = stillCachedNav ? await stillCachedNav.clone().text() : "";
    assert(stillCachedNavBody === "<html>cached-tracker</html>", `sw.js must keep cached HTML intact without background overwrite (cache has ${stillCachedNavBody})`);
    forceOffline = true;
    const { res: offlineNavRes, body: offlineNavBody } = await fetchText(fetchSandbox, navHtmlUrl);
    assert(offlineNavRes.status === 200 && offlineNavBody === "<html>cached-tracker</html>", `sw.js must serve cached HTML on navigation when offline (status=${offlineNavRes.status}, body=${offlineNavBody})`);

    // 2e. Mid-upgrade mismatch guard: once a newer ?v=N+1 asset is fetched online, unversioned JS switches to network-first (bypassing stale vN cache) while still falling back offline
    const staleStateUrl = `${ORIGIN}/assets/js/state.js`;
    await activeCache.put(staleStateUrl, mkRes(`stale:state:v${cacheVer}`, JS_CT));
    forceOffline = false;
    const nextVerAssetUrl = `${ORIGIN}/assets/js/pages/times.js?v=${cacheVer + 1}`;
    const { res: nextVerRes, body: nextVerBody } = await fetchText(fetchSandbox, nextVerAssetUrl);
    assert(nextVerRes.status === 200 && nextVerBody === `fresh:${nextVerAssetUrl}`, `sw.js must fetch newer ?v=${cacheVer + 1} asset online`);
    const { body: upgradedStateBody } = await fetchText(fetchSandbox, staleStateUrl);
    assert(upgradedStateBody === `fresh:${staleStateUrl}`, `sw.js must serve fresh network state.js after observing newer ?v=${cacheVer + 1} asset online (got ${upgradedStateBody})`);
    forceOffline = true;
    const { res: offlineUpgradedStateRes, body: offlineUpgradedStateBody } = await fetchText(fetchSandbox, staleStateUrl);
    assert(offlineUpgradedStateRes.status === 200 && offlineUpgradedStateBody === `stale:state:v${cacheVer}`, `sw.js must still fall back to cached state.js when offline during upgrade (status=${offlineUpgradedStateRes.status}, body=${offlineUpgradedStateBody})`);

    // 2f. Streaming navigation HTML on cache misses: e.respondWith() must resolve before res.clone().text() and self.registration.update() finish,
    // while e.waitUntil() still caches same-version HTML and skips caching while calling self.registration.update() on version mismatch.
    const encoder = new TextEncoder();
    const createDeferred = () => {
      let resolve;
      const promise = new Promise(r => { resolve = r; });
      return { promise, resolve };
    };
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
    const navStreamSandbox = loadSwSandbox(swSrc, {
      origin: ORIGIN,
      fetchImpl: async () => nextNavResponse
    });
    navStreamSandbox.context.self.registration.update = () => {
      updateCalls++;
      return updateDeferred ? updateDeferred.promise : Promise.resolve();
    };
    const navStreamCache = await navStreamSandbox.store.caches.open(cacheName);
    const navStreamFetch = (navStreamSandbox.listeners.get("fetch") || [])[0];
    assert(typeof navStreamFetch === "function", "sw.js must register a fetch listener for navigation streaming test");

    if (typeof navStreamFetch === "function") {
      // Same-version cache miss (/calendar): respondWith resolves before HTML body finishes streaming; waitUntil caches it afterward
      const sameVerStream = createStreamingHtmlResponse();
      const sameVerHtml = `<!doctype html><link rel="stylesheet" href="./assets/css/base.css?v=${cacheVer}"><title>Calendar</title>`;
      nextNavResponse = sameVerStream.res;
      let sameVerWaitDone = false;
      const sameVerEvent = dispatchFetchEvent(navStreamSandbox, `${ORIGIN}/calendar`, {
        mode: "navigate",
        preloadResponse: Promise.resolve(undefined)
      });
      sameVerEvent.waitUntilPromise.then(() => { sameVerWaitDone = true; });

      const sameVerRes = await sameVerEvent.responsePromise;
      await new Promise(resolve => setTimeout(resolve, 10));
      assert(sameVerRes.status === 200 && sameVerRes.bodyUsed === false && !sameVerWaitDone, `sw.js must resolve e.respondWith() before streaming HTML body finishes decoding on same-version cache miss (status=${sameVerRes.status}, bodyUsed=${sameVerRes.bodyUsed}, waitDone=${sameVerWaitDone})`);
      const cachedBeforeFinish = await navStreamCache.match("./calendar.html");
      assert(!cachedBeforeFinish, "sw.js must not cache navigation HTML before body version inspection finishes");

      sameVerStream.finish(sameVerHtml);
      const sameVerBody = await sameVerRes.text();
      await sameVerEvent.waitUntilPromise;
      const cachedSameVer = await navStreamCache.match("./calendar.html");
      const cachedSameVerBody = cachedSameVer ? await cachedSameVer.clone().text() : "";
      assert(sameVerBody === sameVerHtml && cachedSameVerBody === sameVerHtml && updateCalls === 0, `sw.js must deliver streamed same-version HTML and cache it in e.waitUntil() without calling registration.update() (bodyMatch=${sameVerBody === sameVerHtml}, cacheMatch=${cachedSameVerBody === sameVerHtml}, updateCalls=${updateCalls})`);

      // Version-mismatch cache miss (/library): respondWith resolves before body decode and registration.update(); waitUntil triggers update() and skips caching
      const mismatchStream = createStreamingHtmlResponse();
      const mismatchHtml = `<!doctype html><link rel="stylesheet" href="./assets/css/base.css?v=${cacheVer + 1}"><title>Library</title>`;
      nextNavResponse = mismatchStream.res;
      updateDeferred = createDeferred();
      let mismatchWaitDone = false;
      const mismatchEvent = dispatchFetchEvent(navStreamSandbox, `${ORIGIN}/library`, {
        mode: "navigate",
        preloadResponse: Promise.resolve(undefined)
      });
      mismatchEvent.waitUntilPromise.then(() => { mismatchWaitDone = true; });

      const mismatchRes = await mismatchEvent.responsePromise;
      await new Promise(resolve => setTimeout(resolve, 10));
      assert(mismatchRes.status === 200 && mismatchRes.bodyUsed === false && updateCalls === 0 && !mismatchWaitDone, `sw.js must resolve e.respondWith() before res.clone().text() and self.registration.update() on version-mismatch cache miss (status=${mismatchRes.status}, bodyUsed=${mismatchRes.bodyUsed}, updateCalls=${updateCalls}, waitDone=${mismatchWaitDone})`);

      mismatchStream.finish(mismatchHtml);
      const mismatchBody = await mismatchRes.text();
      await new Promise(resolve => setTimeout(resolve, 20));
      assert(updateCalls === 1 && !mismatchWaitDone, `sw.js e.waitUntil() must invoke and await self.registration.update() on version mismatch (updateCalls=${updateCalls}, waitDone=${mismatchWaitDone})`);

      updateDeferred.resolve();
      await mismatchEvent.waitUntilPromise;
      const cachedMismatch = await navStreamCache.match("./library.html");
      assert(mismatchBody === mismatchHtml && !cachedMismatch && mismatchWaitDone, `sw.js must skip caching version-mismatched HTML while still delivering the response (bodyMatch=${mismatchBody === mismatchHtml}, cached=${Boolean(cachedMismatch)}, waitDone=${mismatchWaitDone})`);

      // Redirected 200 navigation response (/settings): sanitized before returning and still cached on same-version
      const redirectedRes = new Response(
        `<!doctype html><link rel="stylesheet" href="./assets/css/base.css?v=${cacheVer}"><title>Settings</title>`,
        { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }
      );
      Object.defineProperty(redirectedRes, "redirected", { value: true, configurable: true });
      nextNavResponse = redirectedRes;
      const redirectedEvent = dispatchFetchEvent(navStreamSandbox, `${ORIGIN}/settings`, {
        mode: "navigate",
        preloadResponse: Promise.resolve(undefined)
      });
      const sanitizedNavRes = await redirectedEvent.responsePromise;
      await redirectedEvent.waitUntilPromise;
      const cachedRedirected = await navStreamCache.match("./settings.html");
      assert(sanitizedNavRes.status === 200 && !sanitizedNavRes.redirected && Boolean(cachedRedirected), `sw.js must sanitize redirected navigation responses before returning and still cache same-version HTML (redirected=${sanitizedNavRes.redirected}, cached=${Boolean(cachedRedirected)})`);

      // Non-200 navigation response (/aml): returned without caching
      nextNavResponse = new Response("Server Error", {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" }
      });
      const errorNavEvent = dispatchFetchEvent(navStreamSandbox, `${ORIGIN}/aml`, {
        mode: "navigate",
        preloadResponse: Promise.resolve(undefined)
      });
      const errorNavRes = await errorNavEvent.responsePromise;
      await errorNavEvent.waitUntilPromise;
      const cachedErrorNav = await navStreamCache.match("./aml.html");
      assert(errorNavRes.status === 500 && !cachedErrorNav, `sw.js must return non-200 navigation responses without caching (status=${errorNavRes.status}, cached=${Boolean(cachedErrorNav)})`);
    }

    // 2g. /assets/audio/ cache-on-miss (200 OK), non-caching for 206 Partial Content / non-200, concurrent request coalescing, and quota-error resilience
    {
      let audioFetchCalls = 0;
      const audioFetchUrls = [];
      let audioFetchHandler = async () => mp3Res("mp3-default");
      const audioSandbox = loadSwSandbox(swSrc, {
        origin: ORIGIN,
        fetchImpl: async (input, init) => {
          audioFetchCalls++;
          const urlStr = typeof input === "string" ? input : input.url;
          audioFetchUrls.push(urlStr);
          return audioFetchHandler(urlStr, input, init);
        }
      });
      const audioCache = await audioSandbox.store.caches.open("amli-audio-v2");
      const audioFetchListener = (audioSandbox.listeners.get("fetch") || [])[0];
      assert(typeof audioFetchListener === "function", "sw.js must register a fetch listener for /assets/audio/ test");

      if (typeof audioFetchListener === "function") {
        // 2g-i. 200 OK audio miss is cached in amli-audio-v2 and warm hit skips network
        const najafUrl = `${ORIGIN}/assets/audio/adhan-najaf.mp3`;
        audioFetchHandler = async () => mp3Res("mp3-najaf");
        const { res: missAudioRes, body: missAudioBody } = await fetchText(audioSandbox, najafUrl, { mode: "no-cors" });
        const cachedAudioHit = await audioCache.match(najafUrl);
        const cachedAudioBody = cachedAudioHit ? await cachedAudioHit.clone().text() : "";
        assert(missAudioRes.status === 200 && missAudioBody === "mp3-najaf" && audioFetchCalls === 1 && cachedAudioBody === "mp3-najaf", `sw.js must cache 200 OK /assets/audio/ miss into amli-audio-v2 (status=${missAudioRes.status}, fetchCalls=${audioFetchCalls}, cachedBody=${cachedAudioBody})`);

        const { res: warmAudioRes, body: warmAudioBody } = await fetchText(audioSandbox, najafUrl, { mode: "no-cors" });
        assert(warmAudioRes.status === 200 && warmAudioBody === "mp3-najaf" && audioFetchCalls === 1, `sw.js must serve cached /assets/audio/ warm hit with 0 network fetches (fetchCalls=${audioFetchCalls})`);

        // 2g-ii. Redirected 200 OK audio response is sanitized before caching
        const hijazUrl = `${ORIGIN}/assets/audio/adhan-hijaz.mp3`;
        audioFetchHandler = async () => {
          const r = mp3Res("mp3-hijaz");
          Object.defineProperty(r, "redirected", { value: true, configurable: true });
          return r;
        };
        const redirAudioRes = await dispatchFetchAndWait(audioSandbox, hijazUrl, { mode: "no-cors" });
        const cachedHijaz = await audioCache.match(hijazUrl);
        assert(redirAudioRes.status === 200 && !redirAudioRes.redirected && Boolean(cachedHijaz) && !cachedHijaz.redirected, `sw.js must sanitize redirected 200 OK audio responses before caching (resRedirected=${redirAudioRes.redirected}, cached=${Boolean(cachedHijaz)})`);

        // 2g-iii. 206 Partial Content and non-200 audio responses must NOT be cached
        for (const [label, url, handler, opts, expectedStatus, expectedBody] of [
          ["206 Partial Content", `${ORIGIN}/assets/audio/adhan-mashhad.mp3`, async () => mp3Res("partial-bytes", 206, { "content-range": "bytes 0-12/87684" }), { mode: "no-cors", headers: { range: "bytes=0-12" } }, 206, "partial-bytes"],
          ["non-200", `${ORIGIN}/assets/audio/adhan-missing.mp3`, async () => mkRes("Server Error", "", 500), { mode: "no-cors" }, 500, null]
        ]) {
          audioFetchHandler = handler;
          const res = await dispatchFetchAndWait(audioSandbox, url, opts);
          const cached = await audioCache.match(url);
          assert(res.status === expectedStatus && (expectedBody === null || (await res.text()) === expectedBody) && !cached, `sw.js must not cache ${label} audio responses (status=${res.status}, cached=${Boolean(cached)})`);
        }

        // 2g-iv. Concurrent uncached requests for the same /assets/audio/ URL coalesce into 1 network fetch
        const coalesceUrl = `${ORIGIN}/assets/audio/adhan-coalesce.mp3`;
        const coalesceDeferred = createDeferred();
        const fetchesBeforeCoalesce = audioFetchCalls;
        audioFetchHandler = async () => { await coalesceDeferred.promise; return mp3Res("mp3-coalesced"); };
        const [concurrentEv1, concurrentEv2] = [dispatchFetchEvent(audioSandbox, coalesceUrl, { mode: "no-cors" }), dispatchFetchEvent(audioSandbox, coalesceUrl, { mode: "no-cors" })];
        await new Promise(resolve => setTimeout(resolve, 10));
        coalesceDeferred.resolve();
        const [concurrentRes1, concurrentRes2] = await Promise.all([concurrentEv1.responsePromise, concurrentEv2.responsePromise]);
        await Promise.all([concurrentEv1.waitUntilPromise, concurrentEv2.waitUntilPromise]);
        const [concurrentBody1, concurrentBody2] = await Promise.all([concurrentRes1.text(), concurrentRes2.clone().text()]);
        const cachedCoalesced = await audioCache.match(coalesceUrl);
        assert(audioFetchCalls === fetchesBeforeCoalesce + 1 && concurrentRes1.status === 200 && concurrentRes2.status === 200 && concurrentBody1 === "mp3-coalesced" && concurrentBody2 === "mp3-coalesced" && Boolean(cachedCoalesced), `sw.js must coalesce concurrent uncached /assets/audio/ fetches into 1 network fetch (deltaFetches=${audioFetchCalls - fetchesBeforeCoalesce}, cached=${Boolean(cachedCoalesced)})`);

        // 2g-v. Cache Storage quota error inside e.waitUntil must not interrupt 200 OK playback
        let quotaPutAttempts = 0;
        const quotaSandbox = loadSwSandbox(swSrc, {
          origin: ORIGIN,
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
    const controlled = createMockCaches({ stateful: true });
    let swPutCount = 0;
    let bodyCancelCount = 0;
    const recordedHashes = new Set();
    await withOfflinePackEnv(
      {
        data: sampleData,
        sourcesById: sampleSources,
        caches: controlled.cacheApi,
        navigator: { serviceWorker: createMockServiceWorker() },
        fetch: async url => {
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
      async () => {
        const packRes = await downloadOfflineLibraryPack();
        assert(packRes.complete === true, `Controlled downloadOfflineLibraryPack failed: ${JSON.stringify(packRes)}`);
        assert(swPutCount === 4 && controlled.stats.put === 0 && controlled.stats.match === 0 && controlled.stats.open <= 1, `Controlled page cache stats mismatch (swPut=${swPutCount}, put=${controlled.stats.put}, match=${controlled.stats.match}, open=${controlled.stats.open})`);
        assert(bodyCancelCount === 4 && recordedHashes.size === 4 && recordedHashes.has("mafatih_index.json"), `Controlled cacheOnly loads expected 4 body cancels & 4 manifest hashes (cancels=${bodyCancelCount}, hashes=${recordedHashes.size})`);
      }
    );

    // 4b. Uncontrolled page: 1 memoized caches.open, 0 pre-fetch cache.match, 4 page cache.put (incl. mafatih_index.json), and clear resets handle
    const uncontrolled = createMockCaches({ stateful: true });
    await withOfflinePackEnv(
      {
        data: sampleData,
        sourcesById: sampleSources,
        caches: uncontrolled.cacheApi,
        fetch: async url => jsonRes(samplePayloadFor(url))
      },
      async () => {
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
    const pipelined = createMockCaches({ stateful: true });
    let idbKeyReads = 0;
    const staleBucketSet = new Set();
    const fetchedUrls = [];
    const fetchedOpts = [];
    await withOfflinePackEnv(
      {
        data: sampleData,
        sourcesById: sampleSources,
        caches: pipelined.cacheApi,
        fetch: async (url, opts = {}) => {
          const s = String(url);
          fetchedUrls.push(s);
          fetchedOpts.push({ url: s, cache: opts?.cache || "default" });
          return jsonRes(samplePayloadFor(s));
        },
        coreHooks: {
          isManifestFileStale: key => staleBucketSet.has(key),
          recordManifestFileHash: key => staleBucketSet.delete(key),
          readCachedDetailKeysFromIdb: async () => { idbKeyReads += 1; return []; }
        }
      },
      async () => {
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
  }

  // 5. Behavioral tests: favicon.svg immutable caching, /data/details/ combined chunk routing to DETAIL_CACHE_NAME,
  //    release-upgrade persistence, and end-to-end Offline Library Pack durability.
  {
    let deedOffline = false;
    const deedSandbox = loadSwSandbox(swSrc, {
      origin: ORIGIN,
      fetchImpl: async input => {
        const urlStr = typeof input === "string" ? input : input.url;
        if (deedOffline) throw new Error("Network offline");
        if (urlStr.endsWith("/assets/icons/favicon.svg")) return mkRes('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"></svg>', "image/svg+xml");
        if (urlStr.endsWith("/data/details/chunk_2.json")) {
          return jsonRes({
            "58": { id: 58, title: "دعاء كميل", arabic_text: "اللهم إني أسألك", verification_status: "verified", citations: [{ source_id: "misbah_al_mutahajjid" }] }
          });
        }
        return mkRes("not found", "", 404);
      }
    });

    // 5a. favicon.svg routes to STATIC_IMMUTABLE_CACHE (amli-static-v2), not release cache
    const faviconUrl = `${ORIGIN}/assets/icons/favicon.svg`;
    const favRes = await dispatchFetchAndWait(deedSandbox, faviconUrl);
    assert(favRes.status === 200, `favicon.svg fetch must return 200 (got ${favRes.status})`);
    const immutableCache = await deedSandbox.store.caches.open("amli-static-v2");
    const releaseCache = await deedSandbox.store.caches.open(cacheName);
    assert(Boolean(await immutableCache.match(faviconUrl)) && !(await releaseCache.match(faviconUrl)), "favicon.svg must be cached in amli-static-v2 (STATIC_IMMUTABLE_CACHE) and not in release CACHE_NAME");
    deedOffline = true;
    const favOfflineRes = await dispatchFetchAndWait(deedSandbox, faviconUrl);
    assert(favOfflineRes.status === 200, `favicon.svg must be served from amli-static-v2 offline (got ${favOfflineRes.status})`);

    // 5b. /data/details/chunk_2.json routes to DETAIL_CACHE_NAME and survives CACHE_NAME release upgrade,
    //     while legacy /data/deeds/ and /data/citations/ entries are evicted on activate
    deedOffline = false;
    const chunk2Url = `${ORIGIN}/data/details/chunk_2.json`;
    const chunk2Res = await dispatchFetchAndWait(deedSandbox, chunk2Url);
    assert(chunk2Res.status === 200, `/data/details/chunk_2.json fetch must return 200 (got ${chunk2Res.status})`);
    const detailCache = await deedSandbox.store.caches.open(DETAIL_CACHE_NAME);
    assert(Boolean(await detailCache.match(chunk2Url)) && !(await releaseCache.match(chunk2Url)), `/data/details/chunk_2.json must be stored in ${DETAIL_CACHE_NAME} and not in ${cacheName}`);

    const legacyDeedUrl = `${ORIGIN}/data/deeds/10.json`;
    const legacyCitUrl = `${ORIGIN}/data/citations/chunk_0.json`;
    await detailCache.put(legacyDeedUrl, jsonRes({ id: 10 }));
    await detailCache.put(legacyCitUrl, jsonRes({ "10": { citations: [] } }));

    const upgradedSwSrc = swSrc.replace(`const CACHE_NAME = '${cacheName}';`, `const CACHE_NAME = 'amli-v${cacheVer + 1}';`);
    const upgradedSandbox = loadSwSandbox(upgradedSwSrc, {
      origin: ORIGIN,
      store: deedSandbox.store
    });
    await dispatchLifecycle(upgradedSandbox, "activate");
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
      if (urlStr.endsWith("mafatih_index.json")) return jsonRes(fullIndexRows);
      if (urlStr.endsWith("sources_catalog.json")) return jsonRes(sourcesRows);
      if (urlStr.endsWith("details/chunk_3.json")) return jsonRes(combinedChunk7);
      return mkRes("ok");
    };

    const e2eSandbox = loadSwSandbox(swSrc, { origin: ORIGIN, fetchImpl: e2eOriginFetch });
    await dispatchLifecycle(e2eSandbox, "install");
    await dispatchLifecycle(e2eSandbox, "activate");

    await withOfflinePackEnv(
      {
        data: [{ id: 190 }, { id: 191 }],
        caches: e2eSandbox.store.caches,
        location: { href: `${ORIGIN}/settings` },
        navigator: { serviceWorker: createMockServiceWorker() },
        fetch: async (input, opts = {}) => {
          const absUrl = new URL(String(input), `${ORIGIN}/`).href;
          const swRes = await dispatchFetchAndWait(e2eSandbox, absUrl, { cache: opts?.cache || "default" });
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
    const e2eUpgradedSandbox = loadSwSandbox(bumpSwCacheName(swSrc, cacheName, nextCacheName), { origin: ORIGIN, store: e2eSandbox.store, fetchImpl: e2eOriginFetch });
    await dispatchLifecycle(e2eUpgradedSandbox, "install");
    await dispatchLifecycle(e2eUpgradedSandbox, "activate");
    const postUpgradeKeys = await e2eSandbox.store.caches.keys();
    assert(!postUpgradeKeys.includes(cacheName) && postUpgradeKeys.includes(nextCacheName) && postUpgradeKeys.includes(DETAIL_CACHE_NAME), `Upgraded SW must delete ${cacheName} and preserve ${nextCacheName} + ${DETAIL_CACHE_NAME} (got ${postUpgradeKeys.join(", ")})`);

    e2eOffline = true;
    const offlineChunk3Res = await dispatchFetchAndWait(e2eUpgradedSandbox, `${ORIGIN}/data/details/chunk_3.json`);
    assert(offlineChunk3Res.status === 200, `Post-upgrade offline /data/details/chunk_3.json must return 200 (got ${offlineChunk3Res.status})`);
    const offlineChunk3 = await offlineChunk3Res.json();
    assert(offlineChunk3["191"]?.title === "دعاء غير موجود في الرئيسية" && offlineChunk3["191"]?.citations?.[0]?.source_id === "iqbal_al_amal", `Post-upgrade offline combined chunk_3.json missing expected deed 191 payload`);
  }

  // 6. Behavioral test: Unrecognized nested navigations pass through to 404 without calling respondWith,
  //    while known routes serve cached HTML cache-first with zero network refetches/rewrites and preserve offline fallback.
  {
    let nav404Offline = false;
    let nav404NetworkCalls = 0;
    const nav404Sandbox = loadSwSandbox(swSrc, {
      origin: ORIGIN,
      fetchImpl: async input => {
        nav404NetworkCalls++;
        if (nav404Offline) throw new Error("Network offline");
        return htmlRes(`<html>net:${typeof input === "string" ? input : input.url}</html>`);
      }
    });
    const nav404Cache = await nav404Sandbox.store.caches.open(cacheName);
    for (const [k, body] of [["./index.html", "<html>cached-index</html>"], ["./calendar.html", "<html>cached-calendar</html>"], ["./aml.html", "<html>cached-aml</html>"]]) {
      await nav404Cache.put(k, htmlRes(body));
    }
    let nav404CachePutCalls = 0;
    const origNav404Put = nav404Cache.put.bind(nav404Cache);
    nav404Cache.put = async (...args) => { nav404CachePutCalls++; return origNav404Put(...args); };
    const dispatchNavigate = async url => {
      const { responsePromise, waitUntilPromise, respondWithCalled, waitUntilCalled } = dispatchFetchEvent(nav404Sandbox, url, { mode: "navigate", preloadResponse: Promise.resolve(undefined) });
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

    for (const [knownPath, expectedCached] of [["/", "<html>cached-index</html>"], ["/calendar", "<html>cached-calendar</html>"], ["/aml?id=10", "<html>cached-aml</html>"]]) {
      nav404Offline = false; nav404NetworkCalls = 0; nav404CachePutCalls = 0;
      const onlineKnown = await dispatchNavigate(`${ORIGIN}${knownPath}`);
      const onlineBody = onlineKnown.res ? await onlineKnown.res.clone().text() : "";
      assert(onlineKnown.respondWithCalled && onlineKnown.res?.status === 200 && onlineBody === expectedCached && nav404NetworkCalls === 0 && nav404CachePutCalls === 0, `Known cached navigation ${knownPath} must serve cache-first with 0 network fetches and 0 cache.put rewrites`);
      nav404Offline = true;
      const offlineKnown = await dispatchNavigate(`${ORIGIN}${knownPath}`);
      const offlineBody = offlineKnown.res ? await offlineKnown.res.clone().text() : "";
      assert(offlineKnown.respondWithCalled && offlineKnown.res?.status === 200 && offlineBody === expectedCached, `Known cached navigation ${knownPath} must serve cached page offline`);
    }

    nav404Offline = true;
    const offlineMiss = await dispatchNavigate(`${ORIGIN}/tracker`);
    const offlineMissBody = offlineMiss.res ? await offlineMiss.res.clone().text() : "";
    assert(offlineMiss.respondWithCalled && offlineMiss.res?.status === 200 && offlineMissBody === "<html>cached-index</html>", "Offline cache miss on known route /tracker must fall back to ./index.html");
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

    const cleanupSandbox = loadSwSandbox(swSrc, { origin: ORIGIN });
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
    for (let i = 1; i <= 8; i++) await seedDetailCache.put(`${ORIGIN}/data/deeds/${i}.json`, jsonRes({ id: i }));
    for (let i = 0; i <= 1; i++) await seedDetailCache.put(`${ORIGIN}/data/citations/chunk_${i}.json`, jsonRes("{}"));
    await seedDetailCache.put(`${ORIGIN}/__deed_source_migration_v1__.json`, jsonRes('{"ok":true}'));
    await seedDetailCache.put(`${ORIGIN}/data/details/chunk_0.json`, jsonRes("{}"));

    // 8a. First upgrade: claim before cleanup, concurrency <= 4, all legacy deeds/citations/v1 marker evicted, chunk preserved, v2 marker written
    await dispatchLifecycle(cleanupSandbox, "activate");
    const claimIdx = orderEvents.indexOf("clients.claim");
    const preloadDisableIdx = orderEvents.indexOf("navigationPreload.disable");
    const preloadEnableIdx = orderEvents.indexOf("navigationPreload.enable");
    const keysIdx = orderEvents.indexOf("detailCache.keys");
    assert(preloadEnableIdx === -1 && preloadDisableIdx !== -1 && claimIdx !== -1 && keysIdx !== -1 && preloadDisableIdx < keysIdx && claimIdx < keysIdx, `navigationPreload.disable and clients.claim must run before detailCache.keys without enabling navigationPreload (order: ${orderEvents.slice(0, 6).join(" -> ")})`);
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
    const secondUpgradeSwSrc = swSrc.replace(`const CACHE_NAME = '${cacheName}';`, `const CACHE_NAME = 'amli-v${cacheVer + 1}';`);
    const secondUpgradeSandbox = loadSwSandbox(secondUpgradeSwSrc, {
      origin: ORIGIN,
      store: cleanupSandbox.store
    });
    await dispatchLifecycle(secondUpgradeSandbox, "activate");
    assert(keysCallCount === 0, `Second SW upgrade must skip detailCache.keys() when v2 cleanup marker exists (got keysCallCount=${keysCallCount})`);

    // 8c. Mid-scan delete error skips writing v2 marker so next activate retries cleanup
    await seedDetailCache.delete(`${ORIGIN}/__legacy_deed_citation_cleanup_v2__.json`);
    await seedDetailCache.put(`${ORIGIN}/data/deeds/99.json`, jsonRes({ id: 99 }));
    failOnDeleteUrl = "/data/deeds/99.json";
    const retrySandbox1 = loadSwSandbox(secondUpgradeSwSrc, { origin: ORIGIN, store: cleanupSandbox.store });
    await dispatchLifecycle(retrySandbox1, "activate");
    assert(!(await seedDetailCache.match(`${ORIGIN}/__legacy_deed_citation_cleanup_v2__.json`)), "Cleanup marker must NOT be written when mid-scan error occurs");
    assert(Boolean(await seedDetailCache.match(`${ORIGIN}/data/deeds/99.json`)), "Legacy deed 99 remains pending retry after mid-scan error");

    failOnDeleteUrl = null;
    const retrySandbox2 = loadSwSandbox(secondUpgradeSwSrc, { origin: ORIGIN, store: cleanupSandbox.store });
    await dispatchLifecycle(retrySandbox2, "activate");
    assert(!(await seedDetailCache.match(`${ORIGIN}/data/deeds/99.json`)) && Boolean(await seedDetailCache.match(`${ORIGIN}/__legacy_deed_citation_cleanup_v2__.json`)), "Subsequent activate after mid-scan error must retry cleanup, evict legacy deed 99, and write v2 cleanup marker");
  }

  return {
    name: "sw-cache-safety",
    ok: errors.length === 0,
    errors,
    summary: "SW route-scoped upgrade precaching, content-hash delta carry-over, legacy fallback, WARM_SECONDARY_ROUTES, online/offline ignoreSearch isolation, and resilient times.js state.js import verified"
  };
}

await runCli(import.meta.url, [validateEsmImports, validateStaticAssets, validateSwCacheSafety]);
