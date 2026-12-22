import { posix } from "node:path";
import { runCli, readText, walkFiles } from "./lib/load-data.mjs";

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
        j++;
      }
      if (t.value === "function" && tokens[j]?.type === "punct" && tokens[j].value === "(") {
        const closeP = findMatchingDelim(tokens, j, "(", ")");
        if (closeP !== -1) {
          let p = j + 1;
          while (p < closeP) {
            if (tokens[p].type === "punct" && tokens[p].value === "...") p++;
            p = collectPatternBindings(tokens, p, decls);
            let depth = 0;
            while (p < closeP) {
              const cur = tokens[p];
              if (cur.type === "punct") {
                if (cur.value === "(" || cur.value === "[" || cur.value === "{") depth++;
                else if (cur.value === ")" || cur.value === "]" || cur.value === "}") depth--;
                else if (cur.value === "," && depth === 0) { p++; break; }
              }
              p++;
            }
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
      if (tokens[i]?.type === "punct" && tokens[i].value === "=") {
        i++;
        let depth = 0;
        while (i < closeIdx) {
          const v = tokens[i].value;
          if (tokens[i].type === "punct") {
            if (v === "(" || v === "[" || v === "{") depth++;
            else if (v === ")" || v === "]" || v === "}") depth--;
            else if (v === "," && depth === 0) break;
          }
          i++;
        }
      }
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
    if (tokens[i]?.type === "punct" && tokens[i].value === "=") {
      i++;
      let depth = 0;
      while (i < closeIdx) {
        const v = tokens[i].value;
        if (tokens[i].type === "punct") {
          if (v === "(" || v === "[" || v === "{") depth++;
          else if (v === ")" || v === "]" || v === "}") depth--;
          else if (v === "," && depth === 0) break;
        }
        i++;
      }
    }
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
  const errors = [];
  const tokensByFile = new Map();
  const exportsByFile = new Map();
  const allExportedSymbols = new Map(); // symbol -> Set<relPath>
  const dynamicLoaders = new Map(); // loaderFnName -> targetRelPath
  const assignedCoreHooks = new Set();

  for (const relPath of jsFiles) {
    const tokens = tokenizeJs(readText(relPath));
    tokensByFile.set(relPath, tokens);
    const exp = extractExports(tokens);
    exportsByFile.set(relPath, exp);
    for (const name of exp.named) {
      if (!allExportedSymbols.has(name)) allExportedSymbols.set(name, new Set());
      allExportedSymbols.get(name).add(relPath);
    }

    const resolveRelativeTarget = (spec) => {
      const clean = spec.split(/[?#]/)[0];
      if (!clean.startsWith(".")) return null;
      return posix.normalize(posix.join(posix.dirname(relPath), clean));
    };
    for (const [loaderName, target] of extractDynamicLoaders(tokens, resolveRelativeTarget).entries()) {
      dynamicLoaders.set(loaderName, target);
    }
    for (const key of extractAssignedCoreHookKeys(tokens)) {
      assignedCoreHooks.add(key);
    }
  }

  const corePath = isMinified ? "assets/js/core-app.min.js" : "assets/js/core-app.js";
  const coreExports = exportsByFile.get(corePath);
  if (!coreExports || coreExports.named.size === 0) {
    errors.push(`${corePath} has 0 parsed exports`);
  }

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

    const resolveRelativeTarget = (spec) => {
      const clean = spec.split(/[?#]/)[0];
      if (!clean.startsWith(".")) return null;
      return posix.normalize(posix.join(posix.dirname(relPath), clean));
    };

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
            if (!assignedCoreHooks.has(k.name)) {
              errors.push(`${relPath}:${k.line} destructures unassigned key "${k.name}" from coreHooks`);
            }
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
        if (!assignedCoreHooks.has(propTok.value)) {
          errors.push(`${relPath}:${propTok.line} reads unassigned key "${propTok.value}" on coreHooks`);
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

await runCli(import.meta.url, validateEsmImports);
