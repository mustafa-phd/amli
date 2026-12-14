import { readdirSync } from "node:fs";
import { isDirectExecution, readText, repoPath } from "./lib/load-data.mjs";

const REGEX_PRECEDING_KEYWORDS = new Set([
  "return",
  "case",
  "throw",
  "delete",
  "void",
  "typeof",
  "in",
  "instanceof",
  "of",
  "new",
  "yield",
  "await",
  "else",
  "do"
]);

const REGEX_PRECEDING_PUNCTS = new Set([
  "(",
  "[",
  "{",
  ",",
  ";",
  ":",
  "?",
  "=",
  "=>",
  "!",
  "~",
  "+",
  "-",
  "*",
  "/",
  "%",
  "&",
  "|",
  "^",
  "<",
  ">",
  "&&",
  "||",
  "??",
  "==",
  "!=",
  "===",
  "!==",
  "<=",
  ">=",
  "+=",
  "-=",
  "*=",
  "/=",
  "%=",
  "&&=",
  "||=",
  "??="
]);

function isIdentStart(ch) {
  return (
    (ch >= "a" && ch <= "z") ||
    (ch >= "A" && ch <= "Z") ||
    ch === "_" ||
    ch === "$"
  );
}

function isIdentPart(ch) {
  return isIdentStart(ch) || (ch >= "0" && ch <= "9");
}

function canStartRegex(prevTok) {
  if (!prevTok) return true;
  if (prevTok.type === "punct") return REGEX_PRECEDING_PUNCTS.has(prevTok.value);
  if (prevTok.type === "ident") return REGEX_PRECEDING_KEYWORDS.has(prevTok.value);
  return false;
}

/**
 * Lightweight zero-dependency JavaScript tokenizer that strips comments,
 * strings, regex literals, and static template literal chunks while preserving
 * template `${...}` expressions and 1-based line numbers.
 */
function tokenizeJs(src) {
  const tokens = [];
  const len = src.length;
  let i = 0;
  let line = 1;
  // Stack tracking active template literal expression brace depths
  const templateBraceDepths = [];

  const scanTemplateChunk = () => {
    while (i < len) {
      const ch = src[i];
      if (ch === "\\") {
        if (src[i + 1] === "\n") line++;
        i += 2;
        continue;
      }
      if (ch === "`") {
        i++;
        return;
      }
      if (ch === "$" && src[i + 1] === "{") {
        i += 2;
        templateBraceDepths.push(0);
        return;
      }
      if (ch === "\n") line++;
      i++;
    }
  };

  while (i < len) {
    const ch = src[i];

    // Whitespace
    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\f" || ch === "\v") {
      i++;
      continue;
    }
    if (ch === "\n") {
      line++;
      i++;
      continue;
    }

    // Single-line comment
    if (ch === "/" && src[i + 1] === "/") {
      i += 2;
      while (i < len && src[i] !== "\n") i++;
      continue;
    }

    // Multi-line comment
    if (ch === "/" && src[i + 1] === "*") {
      i += 2;
      while (i < len && !(src[i] === "*" && src[i + 1] === "/")) {
        if (src[i] === "\n") line++;
        i++;
      }
      i += 2;
      continue;
    }

    // Strings
    if (ch === "'" || ch === '"') {
      const quote = ch;
      const startLine = line;
      let val = "";
      i++;
      while (i < len && src[i] !== quote) {
        if (src[i] === "\\") {
          if (src[i + 1] === "\n") line++;
          val += src[i + 1] ?? "";
          i += 2;
          continue;
        }
        if (src[i] === "\n") line++;
        val += src[i];
        i++;
      }
      i++; // closing quote
      tokens.push({ type: "string", value: val, line: startLine });
      continue;
    }

    // Template literal start
    if (ch === "`") {
      const startLine = line;
      i++;
      tokens.push({ type: "template", value: "", line: startLine });
      scanTemplateChunk();
      continue;
    }

    // Regex literal vs division operator
    if (ch === "/" && canStartRegex(tokens[tokens.length - 1])) {
      const startLine = line;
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
        } else if (rc === "\n") {
          // Malformed / not a regex; bail out safely
          line++;
          i++;
          break;
        }
        i++;
      }
      tokens.push({ type: "regex", value: "//", line: startLine });
      continue;
    }

    // Identifiers
    if (isIdentStart(ch)) {
      const start = i;
      const startLine = line;
      i++;
      while (i < len && isIdentPart(src[i])) i++;
      tokens.push({ type: "ident", value: src.slice(start, i), line: startLine });
      continue;
    }

    // Numbers
    if (ch >= "0" && ch <= "9") {
      const start = i;
      const startLine = line;
      i++;
      while (i < len && (isIdentPart(src[i]) || src[i] === ".")) i++;
      tokens.push({ type: "number", value: src.slice(start, i), line: startLine });
      continue;
    }

    // Track braces for template literal `${...}` expressions
    if (ch === "{") {
      if (templateBraceDepths.length > 0) {
        templateBraceDepths[templateBraceDepths.length - 1]++;
      }
      tokens.push({ type: "punct", value: "{", line });
      i++;
      continue;
    }
    if (ch === "}") {
      if (templateBraceDepths.length > 0) {
        const depth = templateBraceDepths[templateBraceDepths.length - 1];
        if (depth === 0) {
          templateBraceDepths.pop();
          i++;
          scanTemplateChunk();
          continue;
        }
        templateBraceDepths[templateBraceDepths.length - 1] = depth - 1;
      }
      tokens.push({ type: "punct", value: "}", line });
      i++;
      continue;
    }

    // Multi-char punctuation
    const three = src.slice(i, i + 3);
    if (
      three === "===" ||
      three === "!==" ||
      three === "..." ||
      three === "&&=" ||
      three === "||=" ||
      three === "??="
    ) {
      tokens.push({ type: "punct", value: three, line });
      i += 3;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (
      two === "?." ||
      two === "=>" ||
      two === "==" ||
      two === "!=" ||
      two === "<=" ||
      two === ">=" ||
      two === "&&" ||
      two === "||" ||
      two === "??" ||
      two === "++" ||
      two === "--" ||
      two === "+=" ||
      two === "-=" ||
      two === "*=" ||
      two === "/=" ||
      two === "%="
    ) {
      tokens.push({ type: "punct", value: two, line });
      i += 2;
      continue;
    }

    tokens.push({ type: "punct", value: ch, line });
    i++;
  }

  return tokens;
}

function extractExports(tokens) {
  const exports = new Set();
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
            exports.add(tokens[j + 2].value);
            j += 3;
            continue;
          }
          exports.add(first);
        }
        j++;
      }
      i = j;
      continue;
    }

    if (next.type === "ident") {
      if (next.value === "async" && tokens[i + 2]?.value === "function" && tokens[i + 3]?.type === "ident") {
        exports.add(tokens[i + 3].value);
      } else if (
        (next.value === "function" || next.value === "class" || next.value === "const" || next.value === "let" || next.value === "var") &&
        tokens[i + 2]?.type === "ident"
      ) {
        exports.add(tokens[i + 2].value);
      }
    }
  }
  return exports;
}

function extractImports(tokens) {
  const importedLocals = new Set();
  const namedImportsBySpec = new Map();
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
    let j = i + 1;

    // Side-effect import: import "./foo.js";
    if (tokens[j]?.type === "string") {
      importTokenRanges.push([startIdx, j]);
      i = j;
      continue;
    }

    // Default import: import Foo ...
    if (tokens[j]?.type === "ident") {
      locals.push(tokens[j].value);
      j++;
      if (tokens[j]?.type === "punct" && tokens[j].value === ",") j++;
    }

    // Namespace import: * as Foo
    if (tokens[j]?.type === "punct" && tokens[j].value === "*") {
      if (tokens[j + 1]?.value === "as" && tokens[j + 2]?.type === "ident") {
        locals.push(tokens[j + 2].value);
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
            j += 3;
            continue;
          }
          named.push({ imported, local: imported, line });
          locals.push(imported);
        }
        j++;
      }
      if (tokens[j]?.value === "}") j++;
    }

    // Expect: from "<specifier>"
    if (tokens[j]?.type === "ident" && tokens[j].value === "from" && tokens[j + 1]?.type === "string") {
      const specifier = tokens[j + 1].value;
      for (const local of locals) importedLocals.add(local);
      if (named.length > 0) {
        if (!namedImportsBySpec.has(specifier)) namedImportsBySpec.set(specifier, []);
        namedImportsBySpec.get(specifier).push(...named);
      }
      importTokenRanges.push([startIdx, j + 1]);
      i = j + 1;
    }
  }

  return { importedLocals, namedImportsBySpec, importTokenRanges };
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
        if (tokens[j]?.type === "punct" && tokens[j].value === "=") {
          j++;
          let depth = 0;
          while (j < tokens.length) {
            const v = tokens[j].value;
            if (tokens[j].type === "punct") {
              if (v === "(" || v === "[" || v === "{") depth++;
              else if (v === ")" || v === "]" || v === "}") {
                if (depth === 0) break;
                depth--;
              } else if (v === "," && depth === 0) break;
            }
            j++;
          }
        }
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
        if (tokens[j]?.type === "punct" && tokens[j].value === "=") {
          j++;
          let depth = 0;
          while (j < tokens.length) {
            const v = tokens[j].value;
            if (tokens[j].type === "punct") {
              if (v === "(" || v === "[" || v === "{") depth++;
              else if (v === ")" || v === "]" || v === "]") {
                if (depth === 0) break;
                depth--;
              } else if (v === "," && depth === 0) break;
            }
            j++;
          }
        }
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
      }
      continue;
    }

    if (t.value === "const" || t.value === "let" || t.value === "var") {
      let j = i + 1;
      while (j < tokens.length) {
        j = collectPatternBindings(tokens, j, decls);
        // Skip initializer up to `,` or `;` at depth 0
        let depth = 0;
        while (j < tokens.length) {
          const cur = tokens[j];
          if (cur.type === "punct") {
            if (cur.value === "(" || cur.value === "[" || cur.value === "{") depth++;
            else if (cur.value === ")" || cur.value === "]" || cur.value === "}") {
              if (depth === 0) break;
              depth--;
            } else if ((cur.value === ";" || cur.value === ",") && depth === 0) {
              break;
            }
          } else if (
            depth === 0 &&
            cur.type === "ident" &&
            (cur.value === "in" || cur.value === "of")
          ) {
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

export function validateEsmImports() {
  const errors = [];

  const coreSource = readText("assets/js/core-app.js");
  const coreTokens = tokenizeJs(coreSource);
  const coreExports = extractExports(coreTokens);

  if (coreExports.size === 0) {
    errors.push("assets/js/core-app.js has 0 parsed exports");
  }

  const pageFiles = readdirSync(repoPath("assets/js/pages"))
    .filter(f => f.endsWith(".js"))
    .sort()
    .map(f => `assets/js/pages/${f}`);

  let totalCheckedImports = 0;

  for (const relPath of pageFiles) {
    const src = readText(relPath);
    const tokens = tokenizeJs(src);
    const { importedLocals, namedImportsBySpec, importTokenRanges } = extractImports(tokens);
    const localDecls = extractLocalDeclarations(tokens);

    // 1. Verify every named import from ../core-app.js is actually exported
    for (const [spec, list] of namedImportsBySpec.entries()) {
      if (spec.split(/[?#]/)[0] === "../core-app.js") {
        for (const item of list) {
          totalCheckedImports++;
          if (!coreExports.has(item.imported)) {
            errors.push(`${relPath}:${item.line} imports "${item.imported}" from ../core-app.js, which is not exported`);
          }
        }
      }
    }

    // 2. Verify every referenced core-app.js export is explicitly imported or locally declared
    const reported = new Set();
    for (let i = 0; i < tokens.length; i++) {
      if (isInRanges(i, importTokenRanges)) continue;
      const tok = tokens[i];
      if (tok.type !== "ident") continue;
      const name = tok.value;
      if (!coreExports.has(name)) continue;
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
        errors.push(
          `${relPath}:${tok.line} references core-app.js export "${name}" without importing or declaring it`
        );
      }
    }
  }

  return {
    name: "esm-imports",
    ok: errors.length === 0,
    errors,
    summary: `${pageFiles.length} page modules verified against ${coreExports.size} core-app.js exports (${totalCheckedImports} named imports checked)`
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = validateEsmImports();
  if (!res.ok) {
    console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
    process.exit(1);
  }
  console.log(`[PASS] ${res.name}: ${res.summary}`);
}
