/**
 * Shared zero-dependency CSS comment stripper and rule extractor for static validators.
 */

export function stripCssComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

export function extractCssRules(css, { skipMedia } = {}) {
  const clean = stripCssComments(css);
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
      i++; // skip '{'
      let depth = 1;
      const bodyStart = i;
      while (i < endIdx && depth > 0) {
        if (clean[i] === "{") depth++;
        else if (clean[i] === "}") depth--;
        i++;
      }
      const bodyEnd = i - 1;
      if (/^@media\b/i.test(selector)) {
        if (typeof skipMedia === "function" && skipMedia(selector)) {
          continue;
        }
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
