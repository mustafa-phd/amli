/**
 * Freshness & graph-hygiene validator for pre-minified `.min.js` and `.min.css` siblings.
 *
 * Verifies:
 *  1. Every readable source file in assets/js/**\/*.js (excluding *.min.js) and
 *     assets/css/**\/*.css (excluding *.min.css) has a `.min.*` sibling on disk.
 *  2. Every `.min.js` and `.min.css` sibling is byte-identical to the deterministic
 *     output of `.github/validators/build-min-assets.mjs`.
 *  3. Zero orphan `.min.js` / `.min.css` files exist without a readable source file.
 *  4. Zero relative static or dynamic imports inside generated `.min.js` files point
 *     to unminified `.js` siblings.
 */
import { buildMinAssets } from "./build-min-assets.mjs";
import { createAssert, readText, runCli, walkFiles } from "./lib/load-data.mjs";

export function validateMinAssets() {
  const { errors, assert } = createAssert();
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

  // Confirm every relative import inside generated .min.js files resolves to a .min.js sibling
  const minJsFiles = walkFiles("assets/js").filter(p => p.endsWith(".min.js"));
  const relImportRe = /(?:(?:from|import)\s+|import\(\s*)["'](\.\.?\/[^"']+)["']/g;
  let checkedImports = 0;
  for (const rel of minJsFiles) {
    const txt = readText(rel);
    for (const m of txt.matchAll(relImportRe)) {
      const spec = m[1].split(/[?#]/)[0];
      if (!spec.endsWith(".js")) continue;
      checkedImports++;
      assert(
        spec.endsWith(".min.js"),
        `${rel} imports unminified module "${m[1]}" instead of .min.js sibling`
      );
    }
  }

  const savedKb = ((res.totalRawBytes - res.totalMinBytes) / 1024).toFixed(1);
  const pct = res.totalRawBytes > 0
    ? (((res.totalRawBytes - res.totalMinBytes) / res.totalRawBytes) * 100).toFixed(1)
    : "0.0";

  return {
    name: "min-assets",
    ok: errors.length === 0,
    errors,
    summary: `${res.jsCount} JS + ${res.cssCount} CSS minified siblings byte-identical to build-min-assets.mjs (${savedKb}KB raw saved, -${pct}%, ${checkedImports} minified relative imports verified, 0 orphans)`
  };
}

await runCli(import.meta.url, validateMinAssets);
