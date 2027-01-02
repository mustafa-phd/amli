/**
 * Deterministic, zero-external-dependency JS & CSS minifier and sibling generator.
 *
 * Reads all readable source files in:
 *   - assets/js/**\/*.js  (excluding *.min.js) -> writes *.min.js sibling
 *   - assets/css/**\/*.css (excluding *.min.css) -> writes *.min.css sibling
 *
 * Inside generated *.min.js files, all relative static `import`, `export ... from`,
 * and dynamic `import(...)` specifiers ending in `.js` are rewritten to `.min.js`.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  AR_DEED_FORMS,
  AR_REMAINING_FORMS,
  formatArCount,
  normalizeUiDigits
} from "../../assets/js/state.js";
import {
  isDiscoverableEntry,
  getCanonicalShelf,
  formatDeedMetaSubtitle
} from "../../assets/js/search-helpers.js";
import {
  CONTROL_PAREN_KEYWORDS,
  HTML_PAGES,
  findMatchingDelim,
  isDirectExecution,
  isExprPrecedingToken,
  isNonPropertyIdent,
  isPunct,
  isSpreadPunct,
  normalizeAssetRelPath,
  parseJsBindingPattern,
  parseSwManifest,
  repoPath,
  sha256Hex,
  skipDeclaratorInit,
  skipDefaultInitializer,
  tokenizeJs,
  walkFiles
} from "./lib/harness.mjs";

const RESERVED_WORDS = new Set([
  "await", "break", "case", "catch", "class", "const", "continue", "debugger",
  "default", "delete", "do", "else", "enum", "export", "extends", "false",
  "finally", "for", "function", "if", "import", "in", "instanceof", "let",
  "new", "null", "return", "static", "super", "switch", "this", "throw",
  "true", "try", "typeof", "var", "void", "while", "with", "yield",
  "implements", "interface", "package", "private", "protected", "public",
  "arguments", "eval", "undefined", "NaN", "Infinity",
  "async", "of", "from", "as", "get", "set", "target", "meta"
]);

const RESTRICTED_NL_PREV = new Set(["return", "throw", "break", "continue", "yield"]);

const NO_NL_AFTER_PUNCT = new Set([
  ";", "{", ",", "(", "[", "?", ":", "=", "=>", "&&", "||", "??",
  "==", "!=", "===", "!==", "<", ">", "<=", ">=", "+=", "-=", "*=", "/=",
  "%=", "&&=", "||=", "??=", "**", "**=", "<<", ">>", ">>>", "&=", "|=",
  "^=", "&", "|", "^", "*", "/", "%", ".", "?.", "..."
]);

const NO_NL_BEFORE_PUNCT = new Set([
  "}", ")", "]", ";", ",", ".", "?.", ":", "?", "&&", "||", "??",
  "==", "!=", "===", "!==", "<", ">", "<=", ">=", "=", "+=", "-=", "*=",
  "/=", "%=", "&&=", "||=", "??=", "**", "**=", "<<", ">>", ">>>", "&=",
  "|=", "^=", "&", "|", "^", "*", "%"
]);

const MANGLE_FIRST = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_";
const MANGLE_NEXT = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_";

function indexToMangledName(idx) {
  const firstLen = MANGLE_FIRST.length;
  if (idx < firstLen) return MANGLE_FIRST[idx];
  let n = idx - firstLen;
  const nextLen = MANGLE_NEXT.length;
  let out = MANGLE_FIRST[n % firstLen];
  n = Math.floor(n / firstLen);
  while (true) {
    out += MANGLE_NEXT[n % nextLen];
    if (n < nextLen) break;
    n = Math.floor(n / nextLen) - 1;
  }
  return out;
}

function toMinJsSpecifierLiteral(literal) {
  const quote = literal[0];
  const inner = literal.slice(1, -1);
  const qIdx = inner.search(/[?#]/);
  const pathPart = qIdx === -1 ? inner : inner.slice(0, qIdx);
  const suffix = qIdx === -1 ? "" : inner.slice(qIdx);
  if (!pathPart.startsWith("./") && !pathPart.startsWith("../")) return literal;
  if (!pathPart.endsWith(".js") || pathPart.endsWith(".min.js")) return literal;
  return `${quote}${pathPart.slice(0, -3)}.min.js${suffix}${quote}`;
}

/**
 * Rewrites relative `.js` specifiers to `.min.js` in static `import`, `export ... from`,
 * and dynamic `import(...)` expressions.
 */
function rewriteModuleSpecifiers(tokens) {
  for (let i = 0; i < tokens.length; i++) {
    if (!isNonPropertyIdent(tokens, i)) continue;
    const t = tokens[i];

    // Dynamic import("./foo.js")
    if (t.value === "import" && isPunct(tokens[i + 1], "(")) {
      if (tokens[i + 2]?.type === "string" && isPunct(tokens[i + 3], [")", ","])) {
        tokens[i + 2].value = toMinJsSpecifierLiteral(tokens[i + 2].value);
      }
      continue;
    }

    // Static import
    if (t.value === "import" && tokens[i + 1]?.value !== ".") {
      if (tokens[i + 1]?.type === "string") {
        tokens[i + 1].value = toMinJsSpecifierLiteral(tokens[i + 1].value);
        continue;
      }
      let j = i + 1;
      while (j < tokens.length && !(tokens[j].type === "ident" && tokens[j].value === "from")) {
        if (isPunct(tokens[j], ";")) break;
        j++;
      }
      if (tokens[j]?.type === "ident" && tokens[j].value === "from" && tokens[j + 1]?.type === "string") {
        tokens[j + 1].value = toMinJsSpecifierLiteral(tokens[j + 1].value);
        i = j + 1;
      }
      continue;
    }

    // Static re-export: export ... from "./foo.js"
    if (t.value === "export") {
      const next = tokens[i + 1];
      if (!next) continue;
      if (isPunct(next, "*")) {
        let j = i + 2;
        if (tokens[j]?.type === "ident" && tokens[j].value === "as") j += 2;
        if (tokens[j]?.type === "ident" && tokens[j].value === "from" && tokens[j + 1]?.type === "string") {
          tokens[j + 1].value = toMinJsSpecifierLiteral(tokens[j + 1].value);
          i = j + 1;
        }
      } else if (isPunct(next, "{")) {
        const close = findMatchingDelim(tokens, i + 1, "{", "}");
        if (close !== -1 && tokens[close + 1]?.type === "ident" && tokens[close + 1].value === "from" && tokens[close + 2]?.type === "string") {
          tokens[close + 2].value = toMinJsSpecifierLiteral(tokens[close + 2].value);
          i = close + 2;
        }
      }
    }
  }
}

/**
 * Conservative, sound scope-aware local identifier mangler.
 *
 * Renames:
 *  - Non-exported module-level declarations (const/let/var/function/class)
 *  - Imported local bindings (adding `as <short>` when net bytes saved > 0)
 *  - Function parameters, arrow parameters, catch bindings, and block-scoped locals
 *
 * Preserves:
 *  - All exported names, global/free identifiers, property accesses, non-shorthand
 *    object keys, labels, and any file containing `eval` or `with`.
 */
function mangleJsTokens(tokens) {
  // Bail out if `eval` or `with` appears as an identifier (non-property)
  for (let i = 0; i < tokens.length; i++) {
    if (isNonPropertyIdent(tokens, i, ["eval", "with"])) return tokens;
  }

  // Detect whether this file is an ES module
  let isModule = false;
  for (let i = 0; i < tokens.length; i++) {
    if (!isNonPropertyIdent(tokens, i)) continue;
    const t = tokens[i];
    if (t.value === "export") {
      isModule = true;
      break;
    }
    if (t.value === "import" && tokens[i + 1]?.value !== "(" && tokens[i + 1]?.value !== ".") {
      isModule = true;
      break;
    }
  }

  // Classify every `{` as block, object, class, import/export, or destructuring
  // and build scope ranges.
  let nextScopeId = 0;
  const makeScope = (kind, start, end, parent) => ({
    id: nextScopeId++,
    kind, // 'module' | 'script' | 'function' | 'block'
    start,
    end,
    parent,
    children: [],
    bindings: new Map(), // name -> { name, kind, pinned, declIndices: [], refIndices: [], shorthandObjIndices: [], shorthandDestructIndices: [], importNamedIndices: [], mangled: null }
    freeNames: new Set(),
    usedMangled: new Set()
  });

  const rootScope = makeScope(isModule ? "module" : "script", 0, tokens.length - 1, null);
  const scopeByStart = new Map([[0, rootScope]]);
  const tokenMeta = new Array(tokens.length).fill(null); // { skip: true } or { kind, ... }

  const getFuncScope = (scope) => {
    let s = scope;
    while (s && s.kind === "block") s = s.parent;
    return s || rootScope;
  };

  const declareBinding = (scope, name, kind, tokIdx, { pinned = false, isShorthandDestruct = false, isImportNamed = false } = {}) => {
    if (!name || RESERVED_WORDS.has(name) || name.startsWith("#")) return null;
    const targetScope = kind === "var" ? getFuncScope(scope) : scope;
    let b = targetScope.bindings.get(name);
    if (!b) {
      b = {
        name,
        kind,
        pinned: pinned || targetScope.kind === "script",
        declIndices: [],
        refIndices: [],
        shorthandObjIndices: [],
        shorthandDestructIndices: [],
        importNamedIndices: [],
        mangled: null
      };
      targetScope.bindings.set(name, b);
    } else if (pinned) {
      b.pinned = true;
    }
    if (tokIdx >= 0) {
      if (isImportNamed) b.importNamedIndices.push(tokIdx);
      else if (isShorthandDestruct) b.shorthandDestructIndices.push(tokIdx);
      else b.declIndices.push(tokIdx);
      tokenMeta[tokIdx] = { kind: "decl", binding: b };
    }
    return b;
  };

  // Helper: find end of expression (for single-expression arrow functions)
  const findArrowExprEnd = (startIdx) => {
    let depth = 0;
    let ternaryDepth = 0;
    for (let i = startIdx; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.type === "punct") {
        if (t.value === "(" || t.value === "[" || t.value === "{") {
          depth++;
        } else if (t.value === ")" || t.value === "]" || t.value === "}") {
          if (depth === 0) return i - 1;
          depth--;
        } else if (depth === 0) {
          if (t.value === "?") ternaryDepth++;
          else if (t.value === ":") {
            if (ternaryDepth > 0) ternaryDepth--;
            else return i - 1;
          } else if (t.value === "," || t.value === ";") {
            return i - 1;
          }
        }
      } else if (depth === 0 && t.nlBefore && i > startIdx) {
        const prev = tokens[i - 1];
        if (
          prev &&
          !(prev.type === "punct" && NO_NL_AFTER_PUNCT.has(prev.value)) &&
          !(t.type === "punct" && NO_NL_BEFORE_PUNCT.has(t.value))
        ) {
          // Conservative: could be ASI statement boundary
          if (t.type === "ident" && (t.value === "const" || t.value === "let" || t.value === "var" || t.value === "function" || t.value === "class" || t.value === "return" || t.value === "if" || t.value === "for" || t.value === "while" || t.value === "export" || t.value === "import")) {
            return i - 1;
          }
        }
      }
    }
    return tokens.length - 1;
  };

  // Parse a destructuring / binding pattern starting at `idx`, declaring into `scope`.
  // Returns the token index immediately after the pattern.
  const parseBindingPattern = (idx, scope, kind, pinned) => parseJsBindingPattern(tokens, idx, {
    onObjectOpen: (open, close) => {
      tokenMeta[open] = { kind: "destruct_open" };
      tokenMeta[close] = { kind: "destruct_close" };
    },
    onObjectKey: (_tok, keyIdx, isAliased) => {
      if (isAliased) tokenMeta[keyIdx] = { kind: "skip" };
    },
    onBinding: (name, tokIdx, { isShorthandDestruct }) => {
      declareBinding(scope, name, kind, tokIdx, isShorthandDestruct ? { pinned, isShorthandDestruct: true } : { pinned });
    }
  });

  // Parse function parameter list `( ... )` into `fnScope`
  const parseParamList = (openParenIdx, closeParenIdx, fnScope) => {
    let j = openParenIdx + 1;
    while (j < closeParenIdx) {
      if (isSpreadPunct(tokens, j)) j++;
      if (tokens[j]?.type === "ident" || isPunct(tokens[j], ["{", "["])) {
        j = parseBindingPattern(j, fnScope, "param", false);
      }
      // Skip default value until `,` at depth 0
      j = skipDefaultInitializer(tokens, j, closeParenIdx);
      if (tokens[j]?.type === "punct" && tokens[j].value === ",") j++;
      else if (j < closeParenIdx) j++;
    }
  };

  // Collect all scopes and declarations in a recursive walk over `[start..end]`
  const exportedNames = new Set();
  const objectLiteralBraces = new Set();

  const walkRange = (start, end, scope) => {
    for (let i = start; i <= end; i++) {
      const t = tokens[i];
      if (!t) break;

      // Skip already-classified destructuring tokens
      if (tokenMeta[i]?.kind === "destruct_open") {
        // Still walk default expressions inside destructuring? We walk all tokens for nested functions anyway.
        continue;
      }

      const prev = tokens[i - 1];
      const isProp = isPunct(prev, [".", "?."]);

      // 1. Static import declarations
      if (!isProp && t.type === "ident" && t.value === "import" && tokens[i + 1]?.value !== "(" && tokens[i + 1]?.value !== ".") {
        tokenMeta[i] = { kind: "skip" };
        let j = i + 1;
        if (tokens[j]?.type === "string") {
          i = j;
          continue;
        }
        // Default import
        if (tokens[j]?.type === "ident") {
          declareBinding(scope, tokens[j].value, "import", j);
          j++;
          if (tokens[j]?.type === "punct" && tokens[j].value === ",") j++;
        }
        // Namespace import: * as Ns
        if (tokens[j]?.type === "punct" && tokens[j].value === "*") {
          if (tokens[j + 1]?.value === "as" && tokens[j + 2]?.type === "ident") {
            tokenMeta[j + 1] = { kind: "skip" };
            declareBinding(scope, tokens[j + 2].value, "import", j + 2);
            j += 3;
          }
        }
        // Named imports: { a, b as c }
        if (tokens[j]?.type === "punct" && tokens[j].value === "{") {
          const close = findMatchingDelim(tokens, j, "{", "}");
          if (close !== -1) {
            let k = j + 1;
            while (k < close) {
              if (tokens[k].type === "ident") {
                if (tokens[k + 1]?.type === "ident" && tokens[k + 1].value === "as" && tokens[k + 2]?.type === "ident") {
                  tokenMeta[k] = { kind: "skip" };
                  tokenMeta[k + 1] = { kind: "skip" };
                  declareBinding(scope, tokens[k + 2].value, "import", k + 2);
                  k += 3;
                  continue;
                }
                declareBinding(scope, tokens[k].value, "import", k, { isImportNamed: true });
              }
              k++;
            }
            j = close + 1;
          }
        }
        if (tokens[j]?.type === "ident" && tokens[j].value === "from") {
          tokenMeta[j] = { kind: "skip" };
          j += 2;
        }
        i = j - 1;
        continue;
      }

      // 2. Static export declarations
      if (!isProp && t.type === "ident" && t.value === "export") {
        tokenMeta[i] = { kind: "skip" };
        const next = tokens[i + 1];
        if (!next) continue;
        if (next.type === "punct" && next.value === "{") {
          const close = findMatchingDelim(tokens, i + 1, "{", "}");
          if (close !== -1) {
            const isReExport = tokens[close + 1]?.type === "ident" && tokens[close + 1].value === "from";
            let k = i + 2;
            while (k < close) {
              if (tokens[k].type === "ident") {
                if (!isReExport) exportedNames.add(tokens[k].value);
                tokenMeta[k] = { kind: "skip" };
                if (tokens[k + 1]?.type === "ident" && tokens[k + 1].value === "as" && tokens[k + 2]?.type === "ident") {
                  tokenMeta[k + 1] = { kind: "skip" };
                  tokenMeta[k + 2] = { kind: "skip" };
                  k += 3;
                  continue;
                }
              }
              k++;
            }
            i = isReExport ? close + 2 : close;
            continue;
          }
        } else if (next.type === "ident" && next.value === "default") {
          tokenMeta[i + 1] = { kind: "skip" };
          const after = tokens[i + 2];
          if (after?.type === "ident" && (after.value === "function" || after.value === "class")) {
            const nameTok = tokens[i + 3]?.value === "*" ? tokens[i + 4] : tokens[i + 3];
            if (nameTok?.type === "ident") exportedNames.add(nameTok.value);
          } else if (after?.type === "ident" && after.value === "async" && tokens[i + 3]?.value === "function" && tokens[i + 4]?.type === "ident") {
            exportedNames.add(tokens[i + 4].value);
          }
          continue;
        } else if (next.type === "ident" && next.value === "async" && tokens[i + 2]?.value === "function" && tokens[i + 3]?.type === "ident") {
          exportedNames.add(tokens[i + 3].value);
          continue;
        } else if (next.type === "ident" && (next.value === "function" || next.value === "class")) {
          const nameTok = tokens[i + 2]?.value === "*" ? tokens[i + 3] : tokens[i + 2];
          if (nameTok?.type === "ident") exportedNames.add(nameTok.value);
          continue;
        } else if (next.type === "ident" && (next.value === "const" || next.value === "let" || next.value === "var")) {
          // Mark all bindings in this exported declaration as pinned
          let j = i + 2;
          while (j <= end) {
            const tmp = new Set();
            const collectExportIds = (pIdx) => {
              const pt = tokens[pIdx];
              if (!pt) return pIdx;
              if (pt.type === "ident") { tmp.add(pt.value); return pIdx + 1; }
              if (pt.type === "punct" && (pt.value === "{" || pt.value === "[")) {
                const cl = findMatchingDelim(tokens, pIdx, pt.value, pt.value === "{" ? "}" : "]");
                if (cl === -1) return pIdx + 1;
                for (let x = pIdx + 1; x < cl; x++) {
                  if (tokens[x].type === "ident") tmp.add(tokens[x].value);
                }
                return cl + 1;
              }
              return pIdx + 1;
            };
            j = collectExportIds(j);
            for (const n of tmp) exportedNames.add(n);
            j = skipDeclaratorInit(tokens, j, end + 1);
            if (tokens[j]?.type === "punct" && tokens[j].value === ",") { j++; continue; }
            break;
          }
          continue;
        }
      }

      // 3. Function declarations / expressions
      if (!isProp && t.type === "ident" && t.value === "function") {
        let j = i + 1;
        if (tokens[j]?.type === "punct" && tokens[j].value === "*") j++;
        let fnNameIdx = -1;
        if (tokens[j]?.type === "ident") {
          fnNameIdx = j;
          j++;
        }
        if (tokens[j]?.type === "punct" && tokens[j].value === "(") {
          const parenClose = findMatchingDelim(tokens, j, "(", ")");
          if (parenClose !== -1 && tokens[parenClose + 1]?.type === "punct" && tokens[parenClose + 1].value === "{") {
            const bodyOpen = parenClose + 1;
            const bodyClose = findMatchingDelim(tokens, bodyOpen, "{", "}");
            if (bodyClose !== -1) {
              // Determine if function declaration (bound in outer scope) or expression
              const isFnExpr = isExprPrecedingToken(prev);
              const fnScope = makeScope("function", j, bodyClose, scope);
              scope.children.push(fnScope);
              scopeByStart.set(j, fnScope);
              if (fnNameIdx !== -1) {
                const fnName = tokens[fnNameIdx].value;
                const isPinned = scope === rootScope && exportedNames.has(fnName);
                declareBinding(isFnExpr ? fnScope : scope, fnName, "function", fnNameIdx, { pinned: isPinned });
              }
              parseParamList(j, parenClose, fnScope);
              // Walk parameter default expressions inside fnScope
              walkRange(j + 1, parenClose - 1, fnScope);
              walkRange(bodyOpen + 1, bodyClose - 1, fnScope);
              i = bodyClose;
              continue;
            }
          }
        }
      }

      // 4. Class declarations / expressions
      if (!isProp && t.type === "ident" && t.value === "class") {
        let j = i + 1;
        if (tokens[j]?.type === "ident" && tokens[j].value !== "extends") {
          const clsName = tokens[j].value;
          const isPinned = scope === rootScope && exportedNames.has(clsName);
          declareBinding(scope, clsName, "class", j, { pinned: isPinned });
        }
        continue;
      }

      // 5. Variable declarations: const / let / var
      if (!isProp && t.type === "ident" && (t.value === "const" || t.value === "let" || t.value === "var")) {
        const declKind = t.value;
        let j = i + 1;
        while (j <= end) {
          const isPinned = scope === rootScope && tokens[j]?.type === "ident" && exportedNames.has(tokens[j].value);
          j = parseBindingPattern(j, scope, declKind, isPinned);
          // Skip initializer expression (outer loop will still walk it? No, we advance i only past `const`, NOT past initializer!)
          // So we just scan to find additional `, declarator` in the same declaration!
          j = skipDeclaratorInit(tokens, j, end + 1, { stopOnInOf: true });
          if (tokens[j]?.type === "punct" && tokens[j].value === ",") {
            j++;
            continue;
          }
          break;
        }
        continue;
      }

      // 6. `for (let/const ...)` loop scope
      if (!isProp && t.type === "ident" && t.value === "for" && tokens[i + 1]?.type === "punct" && tokens[i + 1].value === "(") {
        const parenClose = findMatchingDelim(tokens, i + 1, "(", ")");
        if (parenClose !== -1) {
          let bodyEnd = parenClose;
          if (tokens[parenClose + 1]?.type === "punct" && tokens[parenClose + 1].value === "{") {
            const bc = findMatchingDelim(tokens, parenClose + 1, "{", "}");
            if (bc !== -1) bodyEnd = bc;
          } else {
            // Single-statement for body: find end of statement (conservative: don't create block scope if no `{`)
            continue;
          }
          const forScope = makeScope("block", i + 1, bodyEnd, scope);
          scope.children.push(forScope);
          scopeByStart.set(i + 1, forScope);
          walkRange(i + 2, parenClose - 1, forScope);
          walkRange(parenClose + 2, bodyEnd - 1, forScope);
          i = bodyEnd;
          continue;
        }
      }

      // 7. `catch (err) { ... }` scope
      if (!isProp && t.type === "ident" && t.value === "catch") {
        let j = i + 1;
        let catchParenOpen = -1;
        if (tokens[j]?.type === "punct" && tokens[j].value === "(") {
          catchParenOpen = j;
          const catchParenClose = findMatchingDelim(tokens, j, "(", ")");
          if (catchParenClose !== -1) j = catchParenClose + 1;
        }
        if (tokens[j]?.type === "punct" && tokens[j].value === "{") {
          const bodyClose = findMatchingDelim(tokens, j, "{", "}");
          if (bodyClose !== -1) {
            const catchScope = makeScope("block", catchParenOpen !== -1 ? catchParenOpen : j, bodyClose, scope);
            scope.children.push(catchScope);
            scopeByStart.set(catchScope.start, catchScope);
            if (catchParenOpen !== -1) {
              parseBindingPattern(catchParenOpen + 1, catchScope, "let", false);
            }
            walkRange(j + 1, bodyClose - 1, catchScope);
            i = bodyClose;
            continue;
          }
        }
      }

      // 8. Arrow functions: `x => ...` or `(a, b) => ...`
      const walkArrowFunction = (scopeStart, bodyStart, bindParams) => {
        const isBlock = tokens[bodyStart]?.type === "punct" && tokens[bodyStart].value === "{";
        const bodyEnd = isBlock
          ? findMatchingDelim(tokens, bodyStart, "{", "}")
          : Math.min(end, findArrowExprEnd(bodyStart));
        if (bodyEnd === -1) return -1;
        const fnScope = makeScope("function", scopeStart, bodyEnd, scope);
        scope.children.push(fnScope);
        scopeByStart.set(scopeStart, fnScope);
        bindParams(fnScope);
        walkRange(isBlock ? bodyStart + 1 : bodyStart, isBlock ? bodyEnd - 1 : bodyEnd, fnScope);
        return bodyEnd;
      };

      if (t.type === "ident" && !isProp && tokens[i + 1]?.type === "punct" && tokens[i + 1].value === "=>") {
        const nextI = walkArrowFunction(i, i + 2, fnScope => declareBinding(fnScope, t.value, "param", i));
        if (nextI !== -1) { i = nextI; continue; }
      }

      if (t.type === "punct" && t.value === "(") {
        const parenClose = findMatchingDelim(tokens, i, "(", ")");
        if (parenClose !== -1 && tokens[parenClose + 1]?.type === "punct" && tokens[parenClose + 1].value === "=>") {
          const nextI = walkArrowFunction(i, parenClose + 2, fnScope => {
            parseParamList(i, parenClose, fnScope);
            walkRange(i + 1, parenClose - 1, fnScope);
          });
          if (nextI !== -1) { i = nextI; continue; }
        }
      }

      // 9. Method definitions inside object literals or classes: `name(params) { ... }`
      if (
        (t.type === "ident" || t.type === "string" || t.type === "number") &&
        !isProp &&
        !(t.type === "ident" && (CONTROL_PAREN_KEYWORDS.has(t.value) || t.value === "switch" || t.value === "catch" || t.value === "function")) &&
        tokens[i + 1]?.type === "punct" && tokens[i + 1].value === "("
      ) {
        const parenClose = findMatchingDelim(tokens, i + 1, "(", ")");
        if (parenClose !== -1 && tokens[parenClose + 1]?.type === "punct" && tokens[parenClose + 1].value === "{") {
          const bodyOpen = parenClose + 1;
          const bodyClose = findMatchingDelim(tokens, bodyOpen, "{", "}");
          if (bodyClose !== -1) {
            // Confirm `prev` indicates a method position (inside object or class body: `{`, `,`, `;`, `}`, `async`, `get`, `set`, `static`, `*`)
            const isMethodPos = Boolean(
              prev && (
                (prev.type === "punct" && (prev.value === "{" || prev.value === "," || prev.value === ";" || prev.value === "}" || prev.value === "*")) ||
                (prev.type === "ident" && (prev.value === "async" || prev.value === "get" || prev.value === "set" || prev.value === "static"))
              )
            );
            if (isMethodPos) {
              tokenMeta[i] = { kind: "skip" }; // method name is a property key
              const fnScope = makeScope("function", i + 1, bodyClose, scope);
              scope.children.push(fnScope);
              scopeByStart.set(i + 1, fnScope);
              parseParamList(i + 1, parenClose, fnScope);
              walkRange(i + 2, parenClose - 1, fnScope);
              walkRange(bodyOpen + 1, bodyClose - 1, fnScope);
              i = bodyClose;
              continue;
            }
          }
        }
      }

      // 10. Block vs Object literal `{ ... }`
      if (t.type === "punct" && t.value === "{") {
        const close = findMatchingDelim(tokens, i, "{", "}");
        if (close !== -1) {
          const isObj = isExprPrecedingToken(prev);
          if (isObj) {
            objectLiteralBraces.add(i);
            // Mark non-shorthand keys and shorthand properties at depth 0 of this object literal
            let d = 0;
            let atPropStart = true;
            for (let k = i + 1; k < close; k++) {
              const kt = tokens[k];
              if (kt.type === "punct") {
                if (kt.value === "{" || kt.value === "[" || kt.value === "(") {
                  d++;
                  atPropStart = false;
                } else if (kt.value === "}" || kt.value === "]" || kt.value === ")") {
                  d--;
                } else if (d === 0 && kt.value === ",") {
                  atPropStart = true;
                } else if (d === 0 && (kt.value === ":" || kt.value === "...")) {
                  atPropStart = false;
                }
                continue;
              }
              if (d === 0 && atPropStart && kt.type === "ident") {
                const after = tokens[k + 1];
                if (after?.type === "punct" && after.value === ":") {
                  tokenMeta[k] = { kind: "skip" };
                  atPropStart = false;
                } else if (after?.type === "punct" && (after.value === "," || after.value === "}")) {
                  if (!tokenMeta[k]) tokenMeta[k] = { kind: "shorthand_obj" };
                  atPropStart = false;
                } else if (after?.type === "ident" && (kt.value === "get" || kt.value === "set" || kt.value === "async")) {
                  // getter/setter/async method modifier
                  tokenMeta[k] = { kind: "skip" };
                } else {
                  atPropStart = false;
                }
              }
            }
            // Walk inside object literal in the SAME scope
            walkRange(i + 1, close - 1, scope);
            i = close;
            continue;
          } else {
            // Block scope
            const blockScope = makeScope("block", i, close, scope);
            scope.children.push(blockScope);
            scopeByStart.set(i, blockScope);
            walkRange(i + 1, close - 1, blockScope);
            i = close;
            continue;
          }
        }
      }
    }
  };

  walkRange(0, tokens.length - 1, rootScope);

  // Pin any root-scope binding whose name is in exportedNames
  for (const name of exportedNames) {
    const b = rootScope.bindings.get(name);
    if (b) b.pinned = true;
  }

  // Helper: find deepest scope containing token index `idx`
  const findScopeForIndex = (idx, scope = rootScope) => {
    for (const child of scope.children) {
      if (idx >= child.start && idx <= child.end) {
        return findScopeForIndex(idx, child);
      }
    }
    return scope;
  };

  // Pass 2: Resolve all identifier references
  for (let i = 0; i < tokens.length; i++) {
    if (!isNonPropertyIdent(tokens, i)) continue;
    const t = tokens[i];
    const meta = tokenMeta[i];
    if (meta && (meta.kind === "decl" || meta.kind === "skip")) continue;
    if (RESERVED_WORDS.has(t.value) || t.value.startsWith("#")) continue;

    const prev = tokens[i - 1];
    // Label after break / continue
    if (prev?.type === "ident" && (prev.value === "break" || prev.value === "continue")) continue;
    // Label declaration `label:` at statement start
    if (
      isPunct(tokens[i + 1], ":") &&
      (!prev || isPunct(prev, [";", "{", "}"]))
    ) {
      continue;
    }

    const scope = findScopeForIndex(i);
    let cur = scope;
    let resolved = null;
    while (cur) {
      if (cur.bindings.has(t.value)) {
        resolved = cur.bindings.get(t.value);
        break;
      }
      cur = cur.parent;
    }

    if (resolved) {
      if (meta?.kind === "shorthand_obj") {
        resolved.shorthandObjIndices.push(i);
      } else {
        resolved.refIndices.push(i);
      }
      // Record that all intermediate scopes between `scope` and `cur` reference `resolved`
      let s = scope;
      while (s && s !== cur) {
        s.freeNames.add(t.value);
        if (!s.capturedBindings) s.capturedBindings = new Set();
        s.capturedBindings.add(resolved);
        s = s.parent;
      }
    } else {
      // Unresolved global/free identifier — mark as free in this scope and all ancestors
      let s = scope;
      while (s) {
        s.freeNames.add(t.value);
        s = s.parent;
      }
    }
  }

  // Pass 3: Assign mangled names top-down
  const collectDescendantBlockedNames = (scope, out) => {
    for (const n of scope.freeNames) out.add(n);
    for (const b of scope.bindings.values()) {
      out.add(b.name);
    }
    for (const child of scope.children) {
      collectDescendantBlockedNames(child, out);
    }
  };

  const assignScopeNames = (scope) => {
    const blocked = new Set(RESERVED_WORDS);
    collectDescendantBlockedNames(scope, blocked);
    // Also block any ancestor's assigned mangled name that is captured by this scope or its descendants
    const addCapturedFromAncestors = (s) => {
      if (s.capturedBindings) {
        for (const b of s.capturedBindings) {
          if (b.mangled) blocked.add(b.mangled);
          else blocked.add(b.name);
        }
      }
      for (const ch of s.children) addCapturedFromAncestors(ch);
    };
    addCapturedFromAncestors(scope);

    // Rank mangleable bindings by estimated savings
    const candidates = [];
    for (const b of scope.bindings.values()) {
      if (b.pinned) continue;
      const totalUses = b.declIndices.length + b.refIndices.length + b.shorthandObjIndices.length + b.shorthandDestructIndices.length + b.importNamedIndices.length;
      if (totalUses === 0) continue;
      candidates.push({ b, totalUses });
    }
    candidates.sort((x, y) => {
      const scoreX = (x.b.name.length - 1) * x.totalUses;
      const scoreY = (y.b.name.length - 1) * y.totalUses;
      if (scoreY !== scoreX) return scoreY - scoreX;
      return x.b.name < y.b.name ? -1 : 1;
    });

    let nameIdx = 0;
    for (const { b } of candidates) {
      let candidate;
      while (true) {
        candidate = indexToMangledName(nameIdx++);
        if (!blocked.has(candidate)) break;
      }
      // Compute exact byte savings:
      // - Normal decl + ref: saves (origLen - newLen) each
      // - Shorthand object `{ orig }` -> `{ orig:new }`: costs (1 + newLen) each
      // - Shorthand destruct `{ orig }` -> `{ orig:new }`: costs (1 + newLen) each
      // - Named import `import { orig }` -> `import { orig as new }`: costs (4 + newLen) each
      const origLen = b.name.length;
      const newLen = candidate.length;
      const saved =
        (origLen - newLen) * (b.declIndices.length + b.refIndices.length) -
        (1 + newLen) * (b.shorthandObjIndices.length + b.shorthandDestructIndices.length) -
        (4 + newLen) * b.importNamedIndices.length;

      if (saved > 0) {
        b.mangled = candidate;
        blocked.add(candidate);
        scope.usedMangled.add(candidate);
      } else {
        // Keep original name; block it so no inner binding collides if captured
        blocked.add(b.name);
      }
    }

    for (const child of scope.children) {
      assignScopeNames(child);
    }
  };

  assignScopeNames(rootScope);

  // Pass 4: Build rewritten token stream
  const rewrites = new Map(); // tokIdx -> replacement token(s)
  const collectRewrites = (scope) => {
    for (const b of scope.bindings.values()) {
      if (!b.mangled) continue;
      for (const list of [b.declIndices, b.refIndices]) {
        for (const idx of list) {
          rewrites.set(idx, [{ ...tokens[idx], value: b.mangled }]);
        }
      }
      for (const list of [b.shorthandObjIndices, b.shorthandDestructIndices]) {
        for (const idx of list) {
          rewrites.set(idx, [
            { ...tokens[idx], value: b.name },
            { type: "punct", value: ":", nlBefore: false },
            { type: "ident", value: b.mangled, nlBefore: false }
          ]);
        }
      }
      for (const idx of b.importNamedIndices) {
        rewrites.set(idx, [
          { ...tokens[idx], value: b.name },
          { type: "ident", value: "as", nlBefore: false },
          { type: "ident", value: b.mangled, nlBefore: false }
        ]);
      }
    }
    for (const child of scope.children) collectRewrites(child);
  };
  collectRewrites(rootScope);

  if (rewrites.size === 0) return tokens;
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    const rep = rewrites.get(i);
    if (rep) {
      for (const rt of rep) out.push(rt);
    } else {
      out.push(tokens[i]);
    }
  }
  return out;
}

function isWordLike(tok) {
  return tok.type === "ident" || tok.type === "number";
}

function needsSpaceBetween(prev, cur) {
  if (!prev) return false;
  if (isWordLike(prev) && isWordLike(cur)) return true;
  // `1 .toString()` vs `1.toString()`
  if (prev.type === "number" && cur.type === "punct" && cur.value === "." && !prev.value.includes(".") && !/[eExXbBoOn]/.test(prev.value)) {
    return true;
  }
  // `+ +`, `+ ++`, `- -`, `- --`
  if (prev.type === "punct" && cur.type === "punct") {
    if ((prev.value === "+" || prev.value === "++") && (cur.value === "+" || cur.value === "++")) return true;
    if ((prev.value === "-" || prev.value === "--") && (cur.value === "-" || cur.value === "--")) return true;
    if (prev.value === "/" && (cur.value === "/" || cur.value === "*")) return true;
  }
  // `return /re/` needs no space, but `/re/ in x` needs space between regex and ident
  if (prev.type === "regex" && isWordLike(cur)) return true;
  return false;
}

function needsNewlineBetween(prev, cur) {
  if (!prev || !cur.nlBefore) return false;
  // Restricted productions where newline changes semantics
  if (prev.type === "ident" && RESTRICTED_NL_PREV.has(prev.value)) {
    if (!(cur.type === "punct" && (cur.value === ";" || cur.value === "}" || cur.value === ")"))) {
      return true;
    }
  }
  if (cur.type === "punct" && (cur.value === "++" || cur.value === "--")) return true;
  if (prev.type === "punct" && NO_NL_AFTER_PUNCT.has(prev.value)) return false;
  if (prev.type === "punct" && prev.value === "}" && prev.closesBlock) return false;
  if (cur.type === "punct" && NO_NL_BEFORE_PUNCT.has(cur.value)) return false;
  if (prev.type === "template_head" || prev.type === "template_middle") return false;
  if (cur.type === "template_middle" || cur.type === "template_tail") return false;
  return true;
}

function serializeJsTokens(tokens) {
  let out = "";
  let prev = null;
  for (let i = 0; i < tokens.length; i++) {
    const cur = tokens[i];
    // Drop redundant `;` immediately before `}` when safe (not empty body of control stmt)
    if (
      cur.type === "punct" &&
      cur.value === ";" &&
      tokens[i + 1]?.type === "punct" &&
      tokens[i + 1].value === "}" &&
      prev &&
      !(prev.type === "punct" && prev.closesControlParen) &&
      !(prev.type === "ident" && (prev.value === "else" || prev.value === "do"))
    ) {
      continue;
    }

    if (prev) {
      if (needsNewlineBetween(prev, cur)) {
        out += "\n";
      } else if (needsSpaceBetween(prev, cur)) {
        out += " ";
      }
    }
    out += cur.value;
    prev = cur;
  }
  return out;
}

function minifyJs(src) {
  const tokens = tokenizeJs(src);
  rewriteModuleSpecifiers(tokens);
  const mangled = mangleJsTokens(tokens);
  return serializeJsTokens(mangled);
}

/**
 * Zero-dependency lexer-based CSS minifier.
 * Strips comments and redundant whitespace while preserving strings, url(...),
 * math expressions inside calc()/min()/max()/clamp(), media/supports logical
 * operators (`and (`, `not (`, `or (`), and descendant combinators.
 */
function minifyCss(src) {
  const len = src.length;
  let i = 0;
  let out = "";
  let pendingSpace = false;
  let mathParenDepth = 0;
  const parenStack = []; // true if math function paren

  const MATH_FN_RE = /(?:calc|min|max|clamp)$/i;
  const MEDIA_LOGIC_RE = /(?:^|[\s,(])(?:and|not|or)$/i;

  const lastChar = () => (out.length > 0 ? out[out.length - 1] : "");

  while (i < len) {
    const ch = src[i];

    // Comments
    if (ch === "/" && src[i + 1] === "*") {
      i += 2;
      while (i < len && !(src[i] === "*" && src[i + 1] === "/")) i++;
      i += 2;
      pendingSpace = true;
      continue;
    }

    // Whitespace
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === "\f") {
      pendingSpace = true;
      i++;
      continue;
    }

    // Strings
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const start = i;
      i++;
      while (i < len && src[i] !== quote) {
        if (src[i] === "\\") i += 2;
        else i++;
      }
      if (i < len) i++;
      if (pendingSpace && out.length > 0 && !"{};:,>~(!+".includes(lastChar())) {
        out += " ";
      }
      out += src.slice(start, i);
      pendingSpace = false;
      continue;
    }

    // url(...)
    if (
      (ch === "u" || ch === "U") &&
      src.slice(i, i + 4).toLowerCase() === "url("
    ) {
      if (pendingSpace && out.length > 0 && !"{};:,>~(!".includes(lastChar())) {
        out += " ";
      }
      i += 4;
      while (i < len && (src[i] === " " || src[i] === "\t" || src[i] === "\n" || src[i] === "\r")) i++;
      let inner;
      if (src[i] === '"' || src[i] === "'") {
        const q = src[i];
        const qs = i;
        i++;
        while (i < len && src[i] !== q) {
          if (src[i] === "\\") i += 2;
          else i++;
        }
        if (i < len) i++;
        inner = src.slice(qs, i);
        while (i < len && src[i] !== ")") i++;
        if (i < len) i++;
      } else {
        const us = i;
        while (i < len && src[i] !== ")") i++;
        inner = src.slice(us, i).trim();
        if (i < len) i++;
      }
      out += `url(${inner})`;
      pendingSpace = false;
      continue;
    }

    // Punctuators where surrounding spaces can be trimmed
    if (ch === "{" || ch === "}" || ch === ";" || ch === ":" || ch === "," || ch === ">" || ch === "~" || ch === "!") {
      // Remove trailing `;` immediately before `}`
      if (ch === "}" && lastChar() === ";") {
        out = out.slice(0, -1);
      }
      // Preserve space before `:` in selectors if it's a descendant pseudo-class like `.a :hover`
      if (ch === ":" && pendingSpace && out.length > 0 && !"{};:,>~(!".includes(lastChar())) {
        // Only keep space before `:` if we are in a selector (not after a property name inside `{...}`)
        // Heuristic: inside a declaration block, property names only contain [a-zA-Z0-9_-] preceded by `{` or `;`
        const lastBrace = Math.max(out.lastIndexOf("{"), out.lastIndexOf("}"), out.lastIndexOf(";"));
        const segment = out.slice(lastBrace + 1);
        const isPropName = lastBrace !== -1 && (out[lastBrace] === "{" || out[lastBrace] === ";") && /^[a-zA-Z0-9_-]+$/.test(segment);
        if (!isPropName) {
          out += " ";
        }
      }
      out += ch;
      pendingSpace = false;
      i++;
      continue;
    }

    if (ch === "(") {
      const isMath = MATH_FN_RE.test(out);
      if (isMath) mathParenDepth++;
      parenStack.push(isMath);
      if (pendingSpace && MEDIA_LOGIC_RE.test(out)) {
        out += " ";
      }
      out += "(";
      pendingSpace = false;
      i++;
      continue;
    }

    if (ch === ")") {
      const wasMath = parenStack.pop();
      if (wasMath && mathParenDepth > 0) mathParenDepth--;
      out += ")";
      pendingSpace = false;
      i++;
      continue;
    }

    if (ch === "+" && mathParenDepth === 0) {
      out += "+";
      pendingSpace = false;
      i++;
      continue;
    }

    // Normal character
    if (pendingSpace && out.length > 0) {
      const prev = lastChar();
      if (mathParenDepth > 0 && (ch === "+" || ch === "-" || prev === "+" || prev === "-")) {
        out += " ";
      } else if (!"{};:,>~(!".includes(prev)) {
        out += " ";
      }
    }
    out += ch;
    pendingSpace = false;
    i++;
  }

  return out.trim();
}

const INLINE_BOOT_SOURCE = "assets/js/theme-boot.js";
const INLINE_ONLY_JS = new Set([INLINE_BOOT_SOURCE]);
export const INLINE_BOOT_HTML_PAGES = Object.freeze([...HTML_PAGES, "404.html"]);

const HTML_CHROME_MANIFEST = Object.freeze([
  { file: "index.html", hasAppBar: true, srH1: "إعمالي", hijriCache: true, hasDailySummary: true, hasTimetableBtn: true, settingsHref: "/settings?from=times", settingsActive: false, hasFab: true, navActive: "times", hasTail: true },
  { file: "calendar.html", hasAppBar: true, srH1: "إعمالي", hijriCache: false, hasDailySummary: false, hasTimetableBtn: false, settingsHref: "/settings?from=calendar", settingsActive: false, hasFab: true, navActive: "calendar", hasTail: true },
  { file: "library.html", hasAppBar: true, srH1: "إعمالي", hijriCache: false, hasDailySummary: false, hasTimetableBtn: false, settingsHref: "/settings?from=library", settingsActive: false, hasFab: true, navActive: "library", hasTail: true },
  { file: "tracker.html", hasAppBar: true, srH1: "عملي — إعمالي", hijriCache: false, hasDailySummary: false, hasTimetableBtn: false, settingsHref: "/settings?from=tracker", settingsActive: false, hasFab: true, navActive: "tracker", hasTail: true },
  { file: "settings.html", hasAppBar: true, srH1: "إعمالي", hijriCache: false, hasDailySummary: false, hasTimetableBtn: false, settingsHref: "/", settingsActive: true, hasFab: true, navActive: null, hasTail: true },
  { file: "aml.html", hasAppBar: false, hasFab: false, navActive: null, hasTail: true }
]);

const VERSIONED_JS_SOURCES = Object.freeze([
  "assets/js/core-app.js",
  "assets/js/state.js"
]);

const JS_VERSIONED_REF_RE = /(["'])(\.\/assets\/[^"'?#]+)\?v=[0-9A-Za-z._-]+((?:#[^"']*)?)\1/g;
const HTML_VERSIONED_REF_RE = /((?:href|src)\s*=\s*["'])((?:\.\/|\/)assets\/[^"'?#]+)\?v=[0-9A-Za-z._-]+((?:#[^"']*)?["'])/g;
const HEADERS_VERSIONED_REF_RE = /(<)(\/assets\/[^>?\s]+)\?v=[0-9A-Za-z._-]+((?:#[^>]*)?>)/g;
const SW_MANIFEST_BLOCK_RES = Object.freeze([
  /(const\s+SHARED_SHELL_ASSETS_LIST\s*=\s*\[)([\s\S]*?)(\];)/,
  /(const\s+ROUTE_ASSETS\s*=\s*\{)([\s\S]*?)(\};)/,
  /(const\s+OVERLAY_WARMUP_ASSETS\s*=\s*\[)([\s\S]*?)(\];)/
]);

function rewriteVersionedAssetRefs(text, pattern, getHash8, { closeQuote = false } = {}) {
  return text.replace(pattern, (full, prefix, assetPath, suffix) => {
    const h = getHash8(assetPath);
    return h ? `${prefix}${assetPath}?v=${h}${suffix}${closeQuote ? prefix : ""}` : full;
  });
}

function syncSwManifestAssetHashes(swText, getHash8) {
  return SW_MANIFEST_BLOCK_RES.reduce(
    (out, re) => out.replace(re, (_, head, body, tail) => `${head}${rewriteVersionedAssetRefs(body, JS_VERSIONED_REF_RE, getHash8, { closeQuote: true })}${tail}`),
    swText
  );
}

function renderChromeAppBar(cfg, v) {
  const hijriCacheAttr = cfg.hijriCache ? ' data-sk-cache="30"' : "";
  const dailySummaryBlock = cfg.hasDailySummary
    ? `\n    <div class="header-progress-pill" id="dailySummaryBar" role="group" aria-label="إنجاز أعمال اليوم">\n      <svg class="ms s16" aria-hidden="true"><use href="./assets/icons/sprite.svg?v=${v}#ic-task_alt"/></svg>\n      <span class="hp-label">إنجاز</span>\n      <span class="hp-count sk-w1" id="dailyProgressCount" data-sk aria-hidden="true">&nbsp;</span>\n    </div>`
    : "";
  const timetableBlock = cfg.hasTimetableBtn
    ? `    <button type="button" class="header-timetable-btn sl" id="monthlyTimetableBtn" aria-label="إمساكية" aria-haspopup="dialog" title="إمساكية">\n      <svg class="ms s20" aria-hidden="true"><use href="./assets/icons/sprite.svg?v=${v}#ic-calendar_month"/></svg>\n      <span class="icon-btn-label">إمساكية</span>\n    </button>\n`
    : "";
  const settingsLink = cfg.settingsActive
    ? `<a class="icon-btn sl focus-inset active" id="settingsBtn" href="/" aria-current="page" aria-label="الإعدادات، العودة إلى أوقات" title="العودة إلى أوقات"><svg class="ms s20" aria-hidden="true"><use href="./assets/icons/sprite.svg?v=${v}#ic-settings"/></svg><span class="icon-btn-label">الإعدادات</span></a>`
    : `<a class="icon-btn sl focus-inset" id="settingsBtn" href="${cfg.settingsHref}" aria-label="الإعدادات" title="الإعدادات"><svg class="ms s20" aria-hidden="true"><use href="./assets/icons/sprite.svg?v=${v}#ic-settings"/></svg><span class="icon-btn-label">الإعدادات</span></a>`;
  return `<header class="app-bar" id="appBar">
  <h1 class="sr-only">${cfg.srH1}</h1>
  <div class="bar-start">
    <div class="hijri-bar" title="التاريخ الهجري">
      <button type="button" class="hijri-trigger sl" id="hijriOffsetBtn" aria-haspopup="dialog">
        <svg class="ms s16" aria-hidden="true"><use href="./assets/icons/sprite.svg?v=${v}#ic-calendar_month"/></svg>
        <span id="hijriDateLabel" class="sk-w3" data-sk${hijriCacheAttr} aria-hidden="true">&nbsp;</span>
      </button>
    </div>${dailySummaryBlock}
  </div>

  <div class="bar-actions">
${timetableBlock}    <div class="menu-wrap" id="notifMenuWrap" hidden>
      <button type="button" class="icon-btn sl focus-inset" id="notifBtn" aria-label="تفعيل الإشعارات" title="تفعيل الإشعارات" hidden><svg class="ms s20" id="notifIcon" aria-hidden="true"><use href="./assets/icons/sprite.svg?v=${v}#ic-notifications"/></svg><span class="icon-btn-label">الإشعارات</span></button>
    </div>
    ${settingsLink}
  </div>
</header>`;
}

function renderChromeTasbihFab(v) {
  return `<button type="button" class="tasbih-fab sl" id="tasbihFab" aria-label="فتح مسبحة الذكر والتسبيح" title="مسبحة الذكر" aria-haspopup="dialog">
  <svg class="ms s20" aria-hidden="true"><use href="./assets/icons/sprite.svg?v=${v}#ic-tasbih"/></svg>
  <span class="tasbih-fab-label">مسبحة</span>
</button>`;
}

function renderChromeBottomNav(cfg, v) {
  const items = [
    {
      key: "times",
      idAttr: "",
      href: "/",
      label: "أوقات",
      icon: `<use class="ic-out" href="./assets/icons/sprite.svg?v=${v}#ic-schedule"/><use class="ic-fill" href="./assets/icons/sprite.svg?v=${v}#ic-schedule-fill"/>`
    },
    {
      key: "calendar",
      idAttr: ' id="nav-calendar"',
      href: "/calendar",
      label: "بحث",
      icon: `<use href="./assets/icons/sprite.svg?v=${v}#ic-search"/>`
    },
    {
      key: "library",
      idAttr: "",
      href: "/library",
      label: "محفوظاتي",
      icon: `<use class="ic-out" href="./assets/icons/sprite.svg?v=${v}#ic-collections_bookmark"/><use class="ic-fill" href="./assets/icons/sprite.svg?v=${v}#ic-collections_bookmark-fill"/>`
    },
    {
      key: "tracker",
      idAttr: "",
      href: "/tracker",
      label: "عملي",
      icon: `<use href="./assets/icons/sprite.svg?v=${v}#ic-task_alt"/>`
    }
  ];
  const linksHtml = items.map(it => {
    const isActive = cfg.navActive === it.key;
    const activeCls = isActive ? " active" : "";
    const ariaCurr = isActive ? ' aria-current="page"' : "";
    return `    <a class="bottom-nav-link sl focus-inset${activeCls}"${it.idAttr} href="${it.href}"${ariaCurr}>
      <span class="nav-indicator" aria-hidden="true"><svg class="ms s20" aria-hidden="true">${it.icon}</svg></span>
      <span class="bottom-nav-label">${it.label}</span>
    </a>`;
  }).join("\n");
  return `<nav class="bottom-nav" id="bottomNav" aria-label="أقسام التطبيق">
  <div class="bottom-nav-inner">
${linksHtml}
  </div>
</nav>`;
}

function renderChromeTail(v) {
  return `<div class="snack" id="snack" popover="manual" hidden>
  <svg class="ms s18" id="snackIcon" aria-hidden="true"><use href="./assets/icons/sprite.svg?v=${v}#ic-check_circle"/></svg>
  <span id="snackMsg"></span>
  <button type="button" class="snack-action sl" id="snackActionBtn" hidden></button>
  <button type="button" class="snack-close sl" id="snackCloseBtn" aria-label="إغلاق الإشعار" hidden><svg class="ms s18" aria-hidden="true"><use href="./assets/icons/sprite.svg?v=${v}#ic-close"/></svg></button>
</div>
<div id="a11yStatus" class="sr-only" role="status" aria-live="polite" aria-atomic="true"></div>
<div id="a11yAlert" class="sr-only" role="alert" aria-live="assertive" aria-atomic="true"></div>`;
}

const CHROME_SLOT_SPECS = [
  { flag: "hasAppBar", re: /<header class="app-bar" id="appBar">[\s\S]*?<\/header>/, missing: "#appBar", render: (cfg, v) => renderChromeAppBar(cfg, v) },
  { flag: "hasFab", re: /<button type="button" class="tasbih-fab sl" id="tasbihFab"[^>]*>[\s\S]*?<\/button>/, missing: "#tasbihFab", render: (_cfg, v) => renderChromeTasbihFab(v) },
  { flag: "hasAppBar", re: /<nav class="bottom-nav" id="bottomNav"[^>]*>[\s\S]*?<\/nav>/, missing: "#bottomNav", render: (cfg, v) => renderChromeBottomNav(cfg, v) },
  { flag: "hasTail", re: /<div class="snack" id="snack"[^>]*>[\s\S]*?<div id="a11yAlert"[^>]*><\/div>/, missing: "#snack/#a11yAlert", render: (_cfg, v) => renderChromeTail(v) }
];

function syncHtmlChrome(html, cfg, spriteVer) {
  let out = html;
  const missingSlots = [];
  for (const slot of CHROME_SLOT_SPECS) {
    if (!cfg[slot.flag]) continue;
    if (!slot.re.test(out)) missingSlots.push(slot.missing);
    else out = out.replace(slot.re, () => slot.render(cfg, spriteVer));
  }
  return { html: out, missingSlots };
}

const CALENDAR_PRERENDER_CARD_COUNT = 16;

function escapeHtmlText(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildCalendarPrerenderData() {
  const indexAbs = repoPath("data/mafatih_index.json");
  const raw = JSON.parse(readFileSync(indexAbs, "utf8"));
  const items = Array.isArray(raw) ? raw : [];
  const discoverable = items.filter(isDiscoverableEntry);
  const totalCount = discoverable.length;
  const initialItems = discoverable.slice(0, CALENDAR_PRERENDER_CARD_COUNT);
  const shownCount = initialItems.length;
  const remaining = Math.max(0, totalCount - shownCount);
  const cardsHtml = initialItems.map(it => {
    const idAttr = escapeHtmlText(String(it.id));
    const shelf = getCanonicalShelf(it);
    const itemType = typeof it.type === "string" ? it.type.trim() : "";
    const title = escapeHtmlText(normalizeUiDigits(it.title || ""));
    const meta = escapeHtmlText(normalizeUiDigits(formatDeedMetaSubtitle(shelf, itemType)));
    return `<div class="lib-card-wrap gs-card-wrap"><button type="button" class="lib-card gs-card sl focus-inset" data-item-id="${idAttr}" data-deed-id="${idAttr}"><div class="gs-card-head"><div class="lib-title">${title}</div></div><div class="lib-card-foot"><div class="lib-meta">${meta}</div></div></button></div>`;
  }).join("");
  const countText = shownCount < totalCount
    ? `عرض ${shownCount} من ${formatArCount(totalCount, AR_DEED_FORMS.oblique)}`
    : formatArCount(totalCount, AR_DEED_FORMS.nominative);
  const loadMoreHtml = remaining > 0
    ? `<button type="button" class="btn outlined sl" id="globalSearchLoadMoreBtn">عرض المزيد (${escapeHtmlText(formatArCount(remaining, AR_REMAINING_FORMS))})</button>`
    : `<button type="button" class="btn outlined sl" id="globalSearchLoadMoreBtn" hidden>عرض المزيد</button>`;
  return {
    totalCount,
    shownCount,
    initialIds: initialItems.map(it => String(it.id)),
    cardsHtml,
    countHtml: `<span class="mfb-count" id="globalSearchCount">${escapeHtmlText(countText)}</span>`,
    gridHtml: `<div class="two-col-grid gs-grid" id="globalSearchGrid">${cardsHtml}</div>`,
    loadMoreHtml
  };
}

function syncCalendarSearchGrid(html) {
  const data = buildCalendarPrerenderData();
  const countRe = /<span class="mfb-count" id="globalSearchCount">[\s\S]*?<\/span>/;
  const gridRe = /<div class="two-col-grid gs-grid" id="globalSearchGrid">[\s\S]*?<\/div>(?=\s*<div class="gs-more-wrap">)/;
  const loadMoreRe = /<button type="button" class="btn outlined sl" id="globalSearchLoadMoreBtn"[^>]*>[\s\S]*?<\/button>/;
  const missingSlots = [];
  let out = html;
  if (!countRe.test(out)) missingSlots.push("#globalSearchCount");
  else out = out.replace(countRe, () => data.countHtml);
  if (!gridRe.test(out)) missingSlots.push("#globalSearchGrid");
  else out = out.replace(gridRe, () => data.gridHtml);
  if (!loadMoreRe.test(out)) missingSlots.push("#globalSearchLoadMoreBtn");
  else out = out.replace(loadMoreRe, () => data.loadMoreHtml);
  return { html: out, missingSlots };
}

export function buildInlineBoot() {
  const src = readFileSync(repoPath(INLINE_BOOT_SOURCE), "utf8");
  const code = minifyJs(src);
  if (/<\/script/i.test(code)) {
    throw new Error(`${INLINE_BOOT_SOURCE} minified output must not contain </script>`);
  }
  const digest = createHash("sha256").update(code, "utf8").digest("base64");
  return {
    code,
    hash: `'sha256-${digest}'`,
    rawBytes: Buffer.byteLength(src, "utf8"),
    minBytes: Buffer.byteLength(code, "utf8")
  };
}

export function extractInlineScripts(html) {
  const scripts = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    if (!/\bsrc\s*=/i.test(m[1])) {
      scripts.push({ attrs: m[1], code: m[2], index: m.index, full: m[0] });
    }
  }
  return scripts;
}

function syncInlineBootInHtml(html, expectedCode) {
  const headMatch = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i);
  if (!headMatch) return null;
  const headFull = headMatch[0];
  const headInner = headMatch[1];
  const inlineTag = `<script>${expectedCode}</script>`;
  const extBootRe = /<script\s+src="(?:\.\/|\/)assets\/js\/theme-boot\.min\.js(?:\?[^"]*)?"\s*><\/script>/i;
  let nextHeadInner = null;
  if (extBootRe.test(headInner)) {
    nextHeadInner = headInner.replace(extBootRe, () => inlineTag);
  } else {
    const inlineHeadScripts = extractInlineScripts(headInner);
    if (inlineHeadScripts.length === 1) {
      const target = inlineHeadScripts[0];
      nextHeadInner = headInner.slice(0, target.index) + inlineTag + headInner.slice(target.index + target.full.length);
    }
  }
  if (nextHeadInner === null) return null;
  const nextHeadFull = headFull.replace(headInner, () => nextHeadInner);
  return html.replace(headFull, () => nextHeadFull);
}

function syncBootHashInHeaders(headersText, expectedHash) {
  const re = /(Content-Security-Policy:[^\r\n]*?\bscript-src\s+)([^;\r\n]+)/;
  if (!re.test(headersText)) return null;
  return headersText.replace(re, `$1'self' ${expectedHash}`);
}

function isSwImmutableAsset(urlOrPath) {
  return (
    (urlOrPath.includes("/assets/fonts/") && urlOrPath.endsWith(".woff2")) ||
    (urlOrPath.includes("/assets/icons/") && !urlOrPath.includes("/sprite.svg") && (urlOrPath.endsWith(".png") || urlOrPath.endsWith(".svg")))
  );
}

function extractSwTrackedAssetKeys(swText) {
  const manifest = parseSwManifest(swText);
  const keys = new Set();
  const addTrackedUrl = rawUrl => {
    if (!rawUrl || !rawUrl.startsWith("./") || isSwImmutableAsset(rawUrl)) return;
    const q = rawUrl.indexOf("?");
    keys.add(q >= 0 ? rawUrl.slice(0, q) : rawUrl);
  };
  if (manifest.htmlCleanRoutes) {
    for (const rawUrl of manifest.htmlCleanRoutes.keys()) {
      if (rawUrl.endsWith(".html")) addTrackedUrl(rawUrl);
    }
  }
  for (const list of [manifest.sharedShell, manifest.overlayWarmup, manifest.deferredFresh]) {
    if (!list) continue;
    for (const rawUrl of list) addTrackedUrl(rawUrl);
  }
  if (manifest.routeAssets) {
    for (const [routeKey, assets] of manifest.routeAssets.entries()) {
      addTrackedUrl(routeKey);
      for (const rawUrl of assets) addTrackedUrl(rawUrl);
    }
  }
  return Array.from(keys).sort();
}

function computeSwPrecacheHashes(swText, finalBytesByRel = null) {
  const keys = extractSwTrackedAssetKeys(swText);
  const hashes = {};
  for (const key of keys) {
    const relPath = key.replace(/^\.\//, "");
    let buf = finalBytesByRel?.get(relPath);
    if (!buf) {
      const absPath = repoPath(relPath);
      if (!existsSync(absPath)) continue;
      buf = readFileSync(absPath);
    }
    hashes[key] = sha256Hex(buf, 16);
  }
  return hashes;
}

function syncSwPrecacheHashes(swText, finalBytesByRel = null) {
  const manifest = parseSwManifest(swText);
  if (!manifest.precacheHashesRange) return null;
  const hashes = computeSwPrecacheHashes(swText, finalBytesByRel);
  const lines = Object.entries(hashes).map(([k, v]) => `  '${k}': '${v}'`);
  const block = `const PRECACHE_HASHES = Object.freeze({\n${lines.join(",\n")}\n});`;
  const { start, end } = manifest.precacheHashesRange;
  return `${swText.slice(0, start)}${block}${swText.slice(end)}`;
}

function listSourceAssets() {
  const js = walkFiles("assets/js").filter(p => p.endsWith(".js") && !p.endsWith(".min.js") && !INLINE_ONLY_JS.has(p));
  const css = walkFiles("assets/css").filter(p => p.endsWith(".css") && !p.endsWith(".min.css"));
  return { js, css };
}

function toMinSiblingPath(relPath) {
  if (relPath.endsWith(".js") && !relPath.endsWith(".min.js")) {
    return `${relPath.slice(0, -3)}.min.js`;
  }
  if (relPath.endsWith(".css") && !relPath.endsWith(".min.css")) {
    return `${relPath.slice(0, -4)}.min.css`;
  }
  throw new Error(`Unexpected source asset path: ${relPath}`);
}

export function buildMinAssets({ checkOnly = false } = {}) {
  const { js, css } = listSourceAssets();
  const stale = [];
  const missing = [];
  const inlineBootMissing = [];
  const inlineBootStale = [];
  const htmlChromeMissing = [];
  const htmlChromeStale = [];
  const calendarSearchGridMissing = [];
  const calendarSearchGridStale = [];
  const assetHashStale = [];
  let headersHashStale = false;
  let swPrecacheHashesStale = false;
  let written = 0;
  let totalRawBytes = 0;
  let totalMinBytes = 0;

  const finalBytesByRel = new Map();
  const assetHash8ByRel = new Map();
  const recordAssetBytes = (relPath, bufOrStr) => {
    const buf = Buffer.isBuffer(bufOrStr) ? bufOrStr : Buffer.from(bufOrStr, "utf8");
    finalBytesByRel.set(relPath, buf);
    assetHash8ByRel.set(relPath, sha256Hex(buf, 8));
  };
  const getHash8 = rawPath => {
    const rel = normalizeAssetRelPath(rawPath);
    if (assetHash8ByRel.has(rel)) return assetHash8ByRel.get(rel);
    const abs = repoPath(rel);
    if (!existsSync(abs)) return "";
    const buf = readFileSync(abs);
    recordAssetBytes(rel, buf);
    return assetHash8ByRel.get(rel);
  };

  const processFile = (relPath, minifier, srcOverride = null) => {
    const src = srcOverride !== null ? srcOverride : readFileSync(repoPath(relPath), "utf8");
    const minOut = minifier(src);
    const minRel = toMinSiblingPath(relPath);
    const minAbs = repoPath(minRel);
    totalRawBytes += Buffer.byteLength(src, "utf8");
    totalMinBytes += Buffer.byteLength(minOut, "utf8");
    recordAssetBytes(minRel, minOut);

    if (!existsSync(minAbs)) {
      missing.push(minRel);
      if (!checkOnly) {
        writeFileSync(minAbs, minOut, "utf8");
        written++;
      }
      return;
    }
    const existing = readFileSync(minAbs, "utf8");
    if (existing !== minOut) {
      stale.push(minRel);
      if (!checkOnly) {
        writeFileSync(minAbs, minOut, "utf8");
        written++;
      }
    }
  };

  // Phase 1: Minify CSS & hash static sprite.svg so CSS/sprite hashes are finalized before JS syncing
  for (const rel of css) processFile(rel, minifyCss);
  const spriteHash8 = getHash8("assets/icons/sprite.svg");
  if (!spriteHash8) throw new Error("Unable to hash assets/icons/sprite.svg");

  // Phase 2: Sync per-asset ?v=<8-hex> constants in JS sources BEFORE JS minification
  const syncedJsSources = new Map();
  for (const rel of VERSIONED_JS_SOURCES) {
    const abs = repoPath(rel);
    const existingSrc = readFileSync(abs, "utf8");
    const syncedSrc = rewriteVersionedAssetRefs(existingSrc, JS_VERSIONED_REF_RE, getHash8, { closeQuote: true });
    syncedJsSources.set(rel, syncedSrc);
    if (syncedSrc !== existingSrc) {
      assetHashStale.push(rel);
      if (!checkOnly) {
        writeFileSync(abs, syncedSrc, "utf8");
        written++;
      }
    }
  }

  // Phase 3: Minify all JS (using synced core-app.js & state.js) so entry JS hashes are finalized
  for (const rel of js) processFile(rel, minifyJs, syncedJsSources.has(rel) ? syncedJsSources.get(rel) : null);

  // Phase 4: Sync HTML shells (inline boot + shared HTML chrome + per-asset ?v=<8-hex> refs)
  const inlineBoot = buildInlineBoot();
  totalRawBytes += inlineBoot.rawBytes;
  totalMinBytes += inlineBoot.minBytes;
  const chromeByFile = new Map(HTML_CHROME_MANIFEST.map(cfg => [cfg.file, cfg]));

  for (const htmlRel of INLINE_BOOT_HTML_PAGES) {
    const htmlAbs = repoPath(htmlRel);
    const existingHtml = readFileSync(htmlAbs, "utf8");
    let workingHtml = existingHtml;

    const afterBoot = syncInlineBootInHtml(workingHtml, inlineBoot.code);
    if (afterBoot === null) {
      inlineBootMissing.push(htmlRel);
    } else {
      if (afterBoot !== workingHtml) inlineBootStale.push(htmlRel);
      workingHtml = afterBoot;
    }

    const chromeCfg = chromeByFile.get(htmlRel);
    if (chromeCfg) {
      const { html: afterChrome, missingSlots } = syncHtmlChrome(workingHtml, chromeCfg, spriteHash8);
      if (missingSlots.length) {
        htmlChromeMissing.push(`${htmlRel} (${missingSlots.join(", ")})`);
      } else {
        if (afterChrome !== workingHtml) htmlChromeStale.push(htmlRel);
        workingHtml = afterChrome;
      }
    }

    if (htmlRel === "calendar.html") {
      const { html: afterSearchGrid, missingSlots } = syncCalendarSearchGrid(workingHtml);
      if (missingSlots.length) {
        calendarSearchGridMissing.push(`${htmlRel} (${missingSlots.join(", ")})`);
      } else {
        if (afterSearchGrid !== workingHtml) calendarSearchGridStale.push(htmlRel);
        workingHtml = afterSearchGrid;
      }
    }

    const afterHashes = rewriteVersionedAssetRefs(workingHtml, HTML_VERSIONED_REF_RE, getHash8);
    if (afterHashes !== workingHtml) {
      assetHashStale.push(htmlRel);
      workingHtml = afterHashes;
    }

    recordAssetBytes(htmlRel, workingHtml);
    if (workingHtml !== existingHtml && !checkOnly) {
      writeFileSync(htmlAbs, workingHtml, "utf8");
      written++;
    }
  }

  // Phase 5: Sync _headers (CSP script-src hash + per-asset Link preload ?v=<8-hex> refs)
  const headersAbs = repoPath("_headers");
  if (existsSync(headersAbs)) {
    const existingHeaders = readFileSync(headersAbs, "utf8");
    const afterBootHash = syncBootHashInHeaders(existingHeaders, inlineBoot.hash);
    let workingHeaders = existingHeaders;
    if (afterBootHash === null || afterBootHash !== existingHeaders) {
      headersHashStale = true;
      if (afterBootHash !== null) workingHeaders = afterBootHash;
    }
    const afterAssetHashes = rewriteVersionedAssetRefs(workingHeaders, HEADERS_VERSIONED_REF_RE, getHash8);
    if (afterAssetHashes !== workingHeaders) {
      assetHashStale.push("_headers");
      workingHeaders = afterAssetHashes;
    }
    if (workingHeaders !== existingHeaders && !checkOnly && afterBootHash !== null) {
      writeFileSync(headersAbs, workingHeaders, "utf8");
      written++;
    }
  } else {
    headersHashStale = true;
  }

  // Phase 6: Sync sw.js (per-asset ?v=<8-hex> manifest URLs + PRECACHE_HASHES)
  const swAbs = repoPath("sw.js");
  if (existsSync(swAbs)) {
    const existingSw = readFileSync(swAbs, "utf8");
    let workingSw = syncSwManifestAssetHashes(existingSw, getHash8);
    if (workingSw !== existingSw) {
      assetHashStale.push("sw.js");
    }
    const afterPrecache = syncSwPrecacheHashes(workingSw, finalBytesByRel);
    if (afterPrecache === null || afterPrecache !== workingSw) {
      swPrecacheHashesStale = true;
      if (afterPrecache !== null) workingSw = afterPrecache;
    }
    if (workingSw !== existingSw && !checkOnly && afterPrecache !== null) {
      writeFileSync(swAbs, workingSw, "utf8");
      written++;
    }
  } else {
    swPrecacheHashesStale = true;
  }

  // Check for orphan .min.js / .min.css without readable source
  const expectedMinSet = new Set([...js.map(toMinSiblingPath), ...css.map(toMinSiblingPath)]);
  const actualMinFiles = [
    ...walkFiles("assets/js").filter(p => p.endsWith(".min.js")),
    ...walkFiles("assets/css").filter(p => p.endsWith(".min.css"))
  ];
  const orphans = actualMinFiles.filter(p => !expectedMinSet.has(p));

  return {
    jsCount: js.length,
    cssCount: css.length,
    inlineBootPages: INLINE_BOOT_HTML_PAGES.length,
    htmlChromePages: HTML_CHROME_MANIFEST.length,
    inlineBootHash: inlineBoot.hash,
    inlineBootBytes: inlineBoot.minBytes,
    written,
    missing,
    stale,
    orphans,
    inlineBootMissing,
    inlineBootStale,
    htmlChromeMissing,
    htmlChromeStale,
    calendarSearchGridMissing,
    calendarSearchGridStale,
    assetHashStale,
    headersHashStale,
    swPrecacheHashesStale,
    totalRawBytes,
    totalMinBytes
  };
}

if (isDirectExecution(import.meta.url)) {
  const checkOnly = process.argv.includes("--check");
  const res = buildMinAssets({ checkOnly });
  const saved = res.totalRawBytes - res.totalMinBytes;
  const pct = res.totalRawBytes > 0 ? ((saved / res.totalRawBytes) * 100).toFixed(1) : "0.0";
  if (checkOnly) {
    const checkFailures = [
      [res.missing, "Missing minified siblings:"],
      [res.stale, "Stale minified siblings:"],
      [res.orphans, "Orphan minified siblings:"],
      [res.inlineBootMissing, "Missing inline boot script slot in:"],
      [res.inlineBootStale, "Stale inline boot script in:"],
      [res.htmlChromeMissing, "Missing shared HTML chrome slot in:"],
      [res.htmlChromeStale, "Stale shared HTML chrome in:"],
      [res.calendarSearchGridMissing, "Missing calendar search grid slot in:"],
      [res.calendarSearchGridStale, "Stale pre-rendered calendar search grid in:"],
      [res.assetHashStale, "Stale per-asset ?v=<8-hex> hashes in:"],
      [res.headersHashStale, `Stale CSP script-src hash in _headers (expected ${res.inlineBootHash})`],
      [res.swPrecacheHashesStale, "Stale PRECACHE_HASHES manifest in sw.js (run: node .github/validators/build-min-assets.mjs)"]
    ].filter(([val]) => (Array.isArray(val) ? val.length > 0 : Boolean(val)));
    if (checkFailures.length) {
      for (const [val, label] of checkFailures) {
        if (Array.isArray(val)) console.error(label, val.join(", "));
        else console.error(label);
      }
      process.exit(1);
    }
    console.log(`[OK] ${res.jsCount} JS + ${res.cssCount} CSS minified siblings + ${res.inlineBootPages} HTML inline boot + ${res.htmlChromePages} HTML chrome (${res.inlineBootHash}) up to date (${(res.totalRawBytes / 1024).toFixed(1)}KB -> ${(res.totalMinBytes / 1024).toFixed(1)}KB, -${pct}%)`);
  } else {
    console.log(`[OK] Generated ${res.jsCount} JS + ${res.cssCount} CSS minified siblings + ${res.inlineBootPages} HTML inline boot + ${res.htmlChromePages} HTML chrome (${res.inlineBootHash}) (${res.written} written, ${(res.totalRawBytes / 1024).toFixed(1)}KB -> ${(res.totalMinBytes / 1024).toFixed(1)}KB, -${pct}%)`);
  }
}
