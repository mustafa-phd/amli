/**
 * Shared zero-dependency ES2024 JavaScript lexer and delimiter matcher
 * used by `.github/validators/build-min-assets.mjs` and `.github/validators/check-esm-imports.mjs`.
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

export const EXPR_PRECEDING_PUNCTS = new Set([
  "(", "[", ",", "=", ":", "?", "&&", "||", "??", "+", "-", "*", "/", "%",
  "!", "~", "==", "!=", "===", "!==", "<", ">", "<=", ">=", "+=", "-=", "*=",
  "/=", "%=", "&&=", "||=", "??=", "**", "**=", "<<", ">>", ">>>", "<<=",
  ">>=", ">>>=", "&=", "|=", "^=", "..."
]);

export const EXPR_PRECEDING_KEYWORDS = new Set([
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
