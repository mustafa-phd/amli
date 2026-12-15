import { posix } from "node:path";
import { isDirectExecution, readText, walkFiles } from "./lib/load-data.mjs";

const OPTIONAL_HOOK_ALLOWLIST = new Map();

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

  const jsFiles = walkFiles("assets/js").filter(f => f.endsWith(".js"));
  const tokensByFile = new Map();
  const exportsByFile = new Map();
  const allExportedSymbols = new Map(); // symbol -> Set<relPath>

  for (const relPath of jsFiles) {
    const tokens = tokenizeJs(readText(relPath));
    tokensByFile.set(relPath, tokens);
    const exp = extractExports(tokens);
    exportsByFile.set(relPath, exp);
    for (const name of exp.named) {
      if (!allExportedSymbols.has(name)) allExportedSymbols.set(name, new Set());
      allExportedSymbols.get(name).add(relPath);
    }
  }

  const coreExports = exportsByFile.get("assets/js/core-app.js");
  if (!coreExports || coreExports.named.size === 0) {
    errors.push("assets/js/core-app.js has 0 parsed exports");
  }

  let totalCheckedImports = 0;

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
    const allowlistedHooks = OPTIONAL_HOOK_ALLOWLIST.get(relPath);

    const resolveRelativeTarget = (spec) => {
      const clean = spec.split(/[?#]/)[0];
      if (!clean.startsWith(".")) return null;
      return posix.normalize(posix.join(posix.dirname(relPath), clean));
    };

    // 1. Verify every relative static import resolves to an existing module
    const missingSpecReported = new Set();
    for (const { specifier, line } of importedSpecs) {
      const target = resolveRelativeTarget(specifier);
      if (!target) continue;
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
        if (!targetExports.named.has(item.imported)) {
          errors.push(`${relPath}:${item.line} imports "${item.imported}" from ${spec} (${target}), which is not exported`);
        }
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
        if (!targetExports.hasDefault) {
          errors.push(`${relPath}:${item.line} default-imports "${item.local}" from ${spec} (${target}), which has no default export`);
        }
      }
    }

    // 4. Verify every referenced exported symbol from another module is imported, locally declared, or allowlisted
    const reported = new Set();
    for (let i = 0; i < tokens.length; i++) {
      if (isInRanges(i, importTokenRanges)) continue;
      const tok = tokens[i];
      if (tok.type !== "ident") continue;
      const name = tok.value;
      const exporters = allExportedSymbols.get(name);
      if (!exporters) continue;
      if (exporters.has(relPath)) continue;
      if (importedLocals.has(name) || localDecls.has(name)) continue;
      if (allowlistedHooks?.has(name)) continue;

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
          `${relPath}:${tok.line} references "${name}" (exported by ${Array.from(exporters).join(", ")}) without importing or declaring it`
        );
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
  }

  return {
    name: "esm-imports",
    ok: errors.length === 0,
    errors,
    summary: `${jsFiles.length} JS modules verified against ${allExportedSymbols.size} exported symbols (${totalCheckedImports} static imports checked)`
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
