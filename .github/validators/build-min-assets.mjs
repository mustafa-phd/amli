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
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { isDirectExecution, repoPath, walkFiles } from "./lib/load-data.mjs";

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

const CONTROL_PAREN_KEYWORDS = new Set(["if", "while", "for", "with"]);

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

function canStartRegex(tokens, parenKinds) {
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
 * regex literals vs division, and newline presence between tokens.
 */
function tokenizeJs(src) {
  const tokens = [];
  const len = src.length;
  let i = 0;
  let nlBefore = false;

  // Stack of `{ kind: 'paren', isControl } | { kind: 'brace', isBlock, isTemplate }`
  const delimStack = [];
  const templateBraceDepths = [];

  const scanTemplatePart = (isHead) => {
    const start = i;
    i++; // skip opening ` or closing }
    while (i < len) {
      const ch = src[i];
      if (ch === "\\") {
        i += 2;
        continue;
      }
      if (ch === "`") {
        i++;
        tokens.push({
          type: isHead ? "template" : "template_tail",
          value: src.slice(start, i),
          nlBefore: isHead ? nlBefore : false
        });
        if (isHead) nlBefore = false;
        return;
      }
      if (ch === "$" && src[i + 1] === "{") {
        i += 2;
        tokens.push({
          type: isHead ? "template_head" : "template_middle",
          value: src.slice(start, i),
          nlBefore: isHead ? nlBefore : false
        });
        if (isHead) nlBefore = false;
        templateBraceDepths.push(0);
        return;
      }
      i++;
    }
    tokens.push({
      type: isHead ? "template" : "template_tail",
      value: src.slice(start, i),
      nlBefore: isHead ? nlBefore : false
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
    if (ch === "\n" || ch === "\r") {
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
        if (src[i] === "\n" || src[i] === "\r") nlBefore = true;
        i++;
      }
      i += 2;
      continue;
    }

    // String literals
    if (ch === "'" || ch === '"') {
      const quote = ch;
      const start = i;
      i++;
      while (i < len && src[i] !== quote) {
        if (src[i] === "\\") {
          i += 2;
          continue;
        }
        i++;
      }
      if (i < len) i++;
      tokens.push({ type: "string", value: src.slice(start, i), nlBefore });
      nlBefore = false;
      continue;
    }

    // Template literal start
    if (ch === "`") {
      scanTemplatePart(true);
      continue;
    }

    // Regex literal vs division
    if (ch === "/" && canStartRegex(tokens, delimStack)) {
      const start = i;
      i++;
      let inClass = false;
      while (i < len) {
        const rc = src[i];
        if (rc === "\\") {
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
      tokens.push({ type: "regex", value: src.slice(start, i), nlBefore });
      nlBefore = false;
      continue;
    }

    // Numbers (decimal, .5, 0x, 0b, 0o, bigint, scientific notation)
    if (isDigit(ch) || (ch === "." && isDigit(src[i + 1]))) {
      const start = i;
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
      tokens.push({ type: "number", value: src.slice(start, i), nlBefore });
      nlBefore = false;
      continue;
    }

    // Identifiers (including private #ident)
    if (isIdentStart(ch) || (ch === "#" && isIdentStart(src[i + 1]))) {
      const start = i;
      i++;
      while (i < len && isIdentPart(src[i])) i++;
      tokens.push({ type: "ident", value: src.slice(start, i), nlBefore });
      nlBefore = false;
      continue;
    }

    // Track template literal `${...}` closing brace
    if (ch === "{") {
      const prev = tokens[tokens.length - 1];
      const isBlock = !(
        prev && (
          prev.type === "template_head" ||
          prev.type === "template_middle" ||
          (prev.type === "punct" && EXPR_PRECEDING_PUNCTS.has(prev.value)) ||
          (prev.type === "ident" && EXPR_PRECEDING_KEYWORDS.has(prev.value))
        )
      );
      if (templateBraceDepths.length > 0) {
        templateBraceDepths[templateBraceDepths.length - 1]++;
      }
      delimStack.push({ kind: "brace", isBlock });
      tokens.push({ type: "punct", value: "{", nlBefore });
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
      tokens.push({ type: "punct", value: "(", nlBefore });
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
        closesControlParen: top ? top.isControl : false
      });
      nlBefore = false;
      i++;
      continue;
    }

    // Multi-char punctuators (4, 3, 2 chars)
    const four = src.slice(i, i + 4);
    if (four === ">>>=") {
      tokens.push({ type: "punct", value: four, nlBefore });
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
      tokens.push({ type: "punct", value: three, nlBefore });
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
        tokens.push({ type: "punct", value: "?", nlBefore });
        nlBefore = false;
        i++;
        continue;
      }
      tokens.push({ type: "punct", value: two, nlBefore });
      nlBefore = false;
      i += 2;
      continue;
    }

    tokens.push({ type: "punct", value: ch, nlBefore });
    nlBefore = false;
    i++;
  }

  return tokens;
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

function findMatchingDelim(tokens, openIdx, openVal, closeVal) {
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

/**
 * Rewrites relative `.js` specifiers to `.min.js` in static `import`, `export ... from`,
 * and dynamic `import(...)` expressions.
 */
function rewriteModuleSpecifiers(tokens) {
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type !== "ident") continue;
    const prev = tokens[i - 1];
    if (prev?.type === "punct" && (prev.value === "." || prev.value === "?.")) continue;

    // Dynamic import("./foo.js")
    if (t.value === "import" && tokens[i + 1]?.type === "punct" && tokens[i + 1].value === "(") {
      if (tokens[i + 2]?.type === "string" && tokens[i + 3]?.type === "punct" && (tokens[i + 3].value === ")" || tokens[i + 3].value === ",")) {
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
        if (tokens[j].type === "punct" && tokens[j].value === ";") break;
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
      if (next.type === "punct" && next.value === "*") {
        let j = i + 2;
        if (tokens[j]?.type === "ident" && tokens[j].value === "as") j += 2;
        if (tokens[j]?.type === "ident" && tokens[j].value === "from" && tokens[j + 1]?.type === "string") {
          tokens[j + 1].value = toMinJsSpecifierLiteral(tokens[j + 1].value);
          i = j + 1;
        }
      } else if (next.type === "punct" && next.value === "{") {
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
    const t = tokens[i];
    if (t.type !== "ident") continue;
    const prev = tokens[i - 1];
    if (prev?.type === "punct" && (prev.value === "." || prev.value === "?.")) continue;
    if (t.value === "eval" || t.value === "with") return tokens;
  }

  // Detect whether this file is an ES module
  let isModule = false;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type !== "ident") continue;
    const prev = tokens[i - 1];
    if (prev?.type === "punct" && (prev.value === "." || prev.value === "?.")) continue;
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
  const parseBindingPattern = (idx, scope, kind, pinned) => {
    const t = tokens[idx];
    if (!t) return idx;
    if (t.type === "ident") {
      declareBinding(scope, t.value, kind, idx, { pinned });
      return idx + 1;
    }
    if (t.type === "punct" && t.value === "{") {
      const close = findMatchingDelim(tokens, idx, "{", "}");
      if (close === -1) return idx + 1;
      tokenMeta[idx] = { kind: "destruct_open" };
      tokenMeta[close] = { kind: "destruct_close" };
      let j = idx + 1;
      while (j < close) {
        if (tokens[j].type === "punct" && tokens[j].value === "...") {
          j++;
          if (tokens[j]?.type === "ident") {
            declareBinding(scope, tokens[j].value, kind, j, { pinned });
            j++;
          }
          continue;
        }
        // Computed key: { [expr]: binding }
        if (tokens[j].type === "punct" && tokens[j].value === "[") {
          const brClose = findMatchingDelim(tokens, j, "[", "]");
          if (brClose !== -1) {
            j = brClose + 1;
            if (tokens[j]?.type === "punct" && tokens[j].value === ":") {
              j = parseBindingPattern(j + 1, scope, kind, pinned);
            }
          } else {
            j++;
          }
        } else if (tokens[j].type === "ident" || tokens[j].type === "string" || tokens[j].type === "number") {
          if (tokens[j + 1]?.type === "punct" && tokens[j + 1].value === ":") {
            tokenMeta[j] = { kind: "skip" }; // property key
            j = parseBindingPattern(j + 2, scope, kind, pinned);
          } else if (tokens[j].type === "ident") {
            declareBinding(scope, tokens[j].value, kind, j, { pinned, isShorthandDestruct: true });
            j++;
          } else {
            j++;
          }
        } else {
          j++;
          continue;
        }
        // Skip default initializer `= expr` until `,` at depth 0
        if (tokens[j]?.type === "punct" && tokens[j].value === "=") {
          j++;
          let d = 0;
          while (j < close) {
            const v = tokens[j].value;
            if (tokens[j].type === "punct") {
              if (v === "(" || v === "[" || v === "{") d++;
              else if (v === ")" || v === "]" || v === "}") d--;
              else if (v === "," && d === 0) break;
            }
            j++;
          }
        }
        if (tokens[j]?.type === "punct" && tokens[j].value === ",") j++;
      }
      return close + 1;
    }
    if (t.type === "punct" && t.value === "[") {
      const close = findMatchingDelim(tokens, idx, "[", "]");
      if (close === -1) return idx + 1;
      let j = idx + 1;
      while (j < close) {
        if (tokens[j].type === "punct" && tokens[j].value === ",") {
          j++;
          continue;
        }
        if (tokens[j].type === "punct" && tokens[j].value === "...") j++;
        if (tokens[j]?.type === "ident" || (tokens[j]?.type === "punct" && (tokens[j].value === "{" || tokens[j].value === "["))) {
          j = parseBindingPattern(j, scope, kind, pinned);
          if (tokens[j]?.type === "punct" && tokens[j].value === "=") {
            j++;
            let d = 0;
            while (j < close) {
              const v = tokens[j].value;
              if (tokens[j].type === "punct") {
                if (v === "(" || v === "[" || v === "{") d++;
                else if (v === ")" || v === "]" || v === "}") d--;
                else if (v === "," && d === 0) break;
              }
              j++;
            }
          }
          continue;
        }
        j++;
      }
      return close + 1;
    }
    return idx + 1;
  };

  // Parse function parameter list `( ... )` into `fnScope`
  const parseParamList = (openParenIdx, closeParenIdx, fnScope) => {
    let j = openParenIdx + 1;
    while (j < closeParenIdx) {
      if (tokens[j].type === "punct" && tokens[j].value === "...") j++;
      if (tokens[j]?.type === "ident" || (tokens[j]?.type === "punct" && (tokens[j].value === "{" || tokens[j].value === "["))) {
        j = parseBindingPattern(j, fnScope, "param", false);
      }
      // Skip default value until `,` at depth 0
      if (tokens[j]?.type === "punct" && tokens[j].value === "=") {
        j++;
        let d = 0;
        while (j < closeParenIdx) {
          const v = tokens[j].value;
          if (tokens[j].type === "punct") {
            if (v === "(" || v === "[" || v === "{") d++;
            else if (v === ")" || v === "]" || v === "}") d--;
            else if (v === "," && d === 0) break;
          }
          j++;
        }
      }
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
      const isProp = prev?.type === "punct" && (prev.value === "." || prev.value === "?.");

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
            let d = 0;
            while (j <= end) {
              const v = tokens[j].value;
              if (tokens[j].type === "punct") {
                if (v === "(" || v === "[" || v === "{") d++;
                else if (v === ")" || v === "]" || v === "}") {
                  if (d === 0) break;
                  d--;
                } else if ((v === ";" || v === ",") && d === 0) break;
              }
              j++;
            }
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
              const isFnExpr = Boolean(
                prev && (
                  prev.type === "template_head" || prev.type === "template_middle" ||
                  (prev.type === "punct" && EXPR_PRECEDING_PUNCTS.has(prev.value)) ||
                  (prev.type === "ident" && EXPR_PRECEDING_KEYWORDS.has(prev.value))
                )
              );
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
          j++;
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
          let d = 0;
          while (j <= end) {
            const v = tokens[j].value;
            if (tokens[j].type === "punct") {
              if (v === "(" || v === "[" || v === "{") d++;
              else if (v === ")" || v === "]" || v === "}") {
                if (d === 0) break;
                d--;
              } else if ((v === ";" || v === ",") && d === 0) break;
            } else if (d === 0 && tokens[j].type === "ident" && (v === "in" || v === "of")) {
              break;
            }
            j++;
          }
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
        let catchParenClose = -1;
        if (tokens[j]?.type === "punct" && tokens[j].value === "(") {
          catchParenOpen = j;
          catchParenClose = findMatchingDelim(tokens, j, "(", ")");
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
      if (t.type === "ident" && !isProp && tokens[i + 1]?.type === "punct" && tokens[i + 1].value === "=>") {
        const bodyStart = i + 2;
        if (tokens[bodyStart]?.type === "punct" && tokens[bodyStart].value === "{") {
          const bodyClose = findMatchingDelim(tokens, bodyStart, "{", "}");
          if (bodyClose !== -1) {
            const fnScope = makeScope("function", i, bodyClose, scope);
            scope.children.push(fnScope);
            scopeByStart.set(i, fnScope);
            declareBinding(fnScope, t.value, "param", i);
            walkRange(bodyStart + 1, bodyClose - 1, fnScope);
            i = bodyClose;
            continue;
          }
        } else {
          const exprEnd = Math.min(end, findArrowExprEnd(bodyStart));
          const fnScope = makeScope("function", i, exprEnd, scope);
          scope.children.push(fnScope);
          scopeByStart.set(i, fnScope);
          declareBinding(fnScope, t.value, "param", i);
          walkRange(bodyStart, exprEnd, fnScope);
          i = exprEnd;
          continue;
        }
      }

      if (t.type === "punct" && t.value === "(") {
        const parenClose = findMatchingDelim(tokens, i, "(", ")");
        if (parenClose !== -1 && tokens[parenClose + 1]?.type === "punct" && tokens[parenClose + 1].value === "=>") {
          const bodyStart = parenClose + 2;
          if (tokens[bodyStart]?.type === "punct" && tokens[bodyStart].value === "{") {
            const bodyClose = findMatchingDelim(tokens, bodyStart, "{", "}");
            if (bodyClose !== -1) {
              const fnScope = makeScope("function", i, bodyClose, scope);
              scope.children.push(fnScope);
              scopeByStart.set(i, fnScope);
              parseParamList(i, parenClose, fnScope);
              walkRange(i + 1, parenClose - 1, fnScope);
              walkRange(bodyStart + 1, bodyClose - 1, fnScope);
              i = bodyClose;
              continue;
            }
          } else {
            const exprEnd = Math.min(end, findArrowExprEnd(bodyStart));
            const fnScope = makeScope("function", i, exprEnd, scope);
            scope.children.push(fnScope);
            scopeByStart.set(i, fnScope);
            parseParamList(i, parenClose, fnScope);
            walkRange(i + 1, parenClose - 1, fnScope);
            walkRange(bodyStart, exprEnd, fnScope);
            i = exprEnd;
            continue;
          }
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
          const isObj = Boolean(
            prev && (
              prev.type === "template_head" || prev.type === "template_middle" ||
              (prev.type === "punct" && EXPR_PRECEDING_PUNCTS.has(prev.value)) ||
              (prev.type === "ident" && EXPR_PRECEDING_KEYWORDS.has(prev.value))
            )
          );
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
    const t = tokens[i];
    if (t.type !== "ident") continue;
    const meta = tokenMeta[i];
    if (meta && (meta.kind === "decl" || meta.kind === "skip")) continue;
    if (RESERVED_WORDS.has(t.value) || t.value.startsWith("#")) continue;

    const prev = tokens[i - 1];
    // Property access
    if (prev?.type === "punct" && (prev.value === "." || prev.value === "?.")) continue;
    // Label after break / continue
    if (prev?.type === "ident" && (prev.value === "break" || prev.value === "continue")) continue;
    // Label declaration `label:` at statement start
    if (
      tokens[i + 1]?.type === "punct" &&
      tokens[i + 1].value === ":" &&
      (!prev || (prev.type === "punct" && (prev.value === ";" || prev.value === "{" || prev.value === "}")))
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
      for (const idx of b.declIndices) {
        rewrites.set(idx, [{ ...tokens[idx], value: b.mangled }]);
      }
      for (const idx of b.refIndices) {
        rewrites.set(idx, [{ ...tokens[idx], value: b.mangled }]);
      }
      for (const idx of b.shorthandObjIndices) {
        rewrites.set(idx, [
          { ...tokens[idx], value: b.name },
          { type: "punct", value: ":", nlBefore: false },
          { type: "ident", value: b.mangled, nlBefore: false }
        ]);
      }
      for (const idx of b.shorthandDestructIndices) {
        rewrites.set(idx, [
          { ...tokens[idx], value: b.name },
          { type: "punct", value: ":", nlBefore: false },
          { type: "ident", value: b.mangled, nlBefore: false }
        ]);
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

export function minifyJs(src) {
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
export function minifyCss(src) {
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
      const start = i;
      i += 4;
      while (i < len && (src[i] === " " || src[i] === "\t" || src[i] === "\n" || src[i] === "\r")) i++;
      let inner = "";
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

export function listSourceAssets() {
  const js = walkFiles("assets/js").filter(p => p.endsWith(".js") && !p.endsWith(".min.js"));
  const css = walkFiles("assets/css").filter(p => p.endsWith(".css") && !p.endsWith(".min.css"));
  return { js, css };
}

export function toMinSiblingPath(relPath) {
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
  let written = 0;
  let totalRawBytes = 0;
  let totalMinBytes = 0;

  const processFile = (relPath, minifier) => {
    const src = readFileSync(repoPath(relPath), "utf8");
    const minOut = minifier(src);
    const minRel = toMinSiblingPath(relPath);
    const minAbs = repoPath(minRel);
    totalRawBytes += Buffer.byteLength(src, "utf8");
    totalMinBytes += Buffer.byteLength(minOut, "utf8");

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

  for (const rel of js) processFile(rel, minifyJs);
  for (const rel of css) processFile(rel, minifyCss);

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
    written,
    missing,
    stale,
    orphans,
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
    if (res.missing.length || res.stale.length || res.orphans.length) {
      if (res.missing.length) console.error("Missing minified siblings:", res.missing.join(", "));
      if (res.stale.length) console.error("Stale minified siblings:", res.stale.join(", "));
      if (res.orphans.length) console.error("Orphan minified siblings:", res.orphans.join(", "));
      process.exit(1);
    }
    console.log(`[OK] ${res.jsCount} JS + ${res.cssCount} CSS minified siblings up to date (${(res.totalRawBytes / 1024).toFixed(1)}KB -> ${(res.totalMinBytes / 1024).toFixed(1)}KB, -${pct}%)`);
  } else {
    console.log(`[OK] Generated ${res.jsCount} JS + ${res.cssCount} CSS minified siblings (${res.written} written, ${(res.totalRawBytes / 1024).toFixed(1)}KB -> ${(res.totalMinBytes / 1024).toFixed(1)}KB, -${pct}%)`);
  }
}
