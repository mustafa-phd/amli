import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { isDirectExecution, readText, repoPath } from "./lib/load-data.mjs";

const HTML_PAGES = [
  "index.html",
  "calendar.html",
  "library.html",
  "tracker.html",
  "settings.html"
];

function collectJsFiles(dirRel) {
  const results = [];
  const absDir = repoPath(dirRel);
  if (!existsSync(absDir)) return results;
  for (const entry of readdirSync(absDir, { withFileTypes: true })) {
    const rel = `${dirRel}/${entry.name}`;
    if (entry.isDirectory()) {
      results.push(...collectJsFiles(rel));
    } else if (entry.isFile() && entry.name.endsWith(".js")) {
      results.push(rel);
    }
  }
  return results;
}

function scanForInlineStyles(errors) {
  const inlineStyleAttrRe = /\bstyle\s*=\s*["']/i;
  const cssTextRe = /\.style\.cssText\b/;
  const setAttrStyleRe = /\bsetAttribute\s*\(\s*["']style["']/i;

  const targets = [...HTML_PAGES, ...collectJsFiles("assets/js")];
  for (const relPath of targets) {
    const abs = repoPath(relPath);
    if (!existsSync(abs)) continue;
    const lines = readFileSync(abs, "utf8").split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (inlineStyleAttrRe.test(line)) {
        errors.push(`${relPath}:${i + 1} contains forbidden inline style="..." attribute (blocked by style-src 'self')`);
      }
      if (cssTextRe.test(line)) {
        errors.push(`${relPath}:${i + 1} contains forbidden .style.cssText assignment (use individual CSSOM properties)`);
      }
      if (setAttrStyleRe.test(line)) {
        errors.push(`${relPath}:${i + 1} contains forbidden setAttribute("style", ...) call (blocked by style-src 'self')`);
      }
    }
  }
}

const REQUIRED_CACHE_CONTROL_RULES = [
  ["/", "public, max-age=0, must-revalidate"],
  ["/index.html", "public, max-age=0, must-revalidate"],
  ["/calendar.html", "public, max-age=0, must-revalidate"],
  ["/library.html", "public, max-age=0, must-revalidate"],
  ["/tracker.html", "public, max-age=0, must-revalidate"],
  ["/settings.html", "public, max-age=0, must-revalidate"],
  ["/calendar", "public, max-age=0, must-revalidate"],
  ["/library", "public, max-age=0, must-revalidate"],
  ["/tracker", "public, max-age=0, must-revalidate"],
  ["/settings", "public, max-age=0, must-revalidate"],
  ["/sw.js", "public, max-age=0, must-revalidate"],
  ["/manifest.json", "public, max-age=0, must-revalidate"],
  ["/assets/css/*", "public, max-age=31536000, immutable"],
  ["/assets/js/*", "public, max-age=86400, stale-while-revalidate=604800"],
  ["/assets/fonts/*", "public, max-age=31536000, immutable"],
  ["/assets/audio/*", "public, max-age=31536000, immutable"],
  ["/assets/icons/*", "public, max-age=31536000, immutable"],
  ["/data/catalog_manifest.json", "public, max-age=0, must-revalidate"],
  ["/data/*", "public, max-age=0, must-revalidate"]
];

const REQUIRED_PERMISSIONS_TOKENS = [
  "geolocation=(self)",
  "camera=()",
  "microphone=()",
  "payment=()",
  "usb=()"
];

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
      if (!routes.has(currentRoute)) {
        routes.set(currentRoute, new Map());
      }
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
    if (!directives.has(directive)) {
      directives.set(directive, sources);
    }
  }
  return directives;
}

export function validateSecurityHeadersContent(raw) {
  const { routes, parseErrors } = parseHeadersFile(raw);
  const errors = [...parseErrors];

  const globalHeaders = routes.get("/*");
  if (!globalHeaders) {
    errors.push('_headers must define a global "/*" rule with HTTP security headers');
  } else {
    // 1. Content-Security-Policy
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
          if (!sources.includes(src)) {
            errors.push(`Content-Security-Policy directive "${name}" must include "${src}"`);
          }
        }
        return sources;
      };

      requireDirectiveSources("default-src", ["'self'"]);

      const scriptSrc = requireDirectiveSources("script-src", ["'self'"]);
      if (scriptSrc) {
        for (const forbidden of ["'unsafe-inline'", "'unsafe-eval'", "*"]) {
          if (scriptSrc.includes(forbidden)) {
            errors.push(`Content-Security-Policy directive "script-src" must not allow ${forbidden}`);
          }
        }
      }

      const styleSrc = requireDirectiveSources("style-src", ["'self'"]);
      if (styleSrc) {
        for (const forbidden of ["'unsafe-inline'", "'unsafe-eval'", "*"]) {
          if (styleSrc.includes(forbidden)) {
            errors.push(`Content-Security-Policy directive "style-src" must not allow ${forbidden}`);
          }
        }
      }
      requireDirectiveSources("img-src", ["'self'", "data:"]);
      requireDirectiveSources("font-src", ["'self'"]);
      requireDirectiveSources("connect-src", [
        "'self'",
        "https://nominatim.openstreetmap.org",
        "https://get.geojs.io"
      ]);
      requireDirectiveSources("media-src", ["'self'", "blob:"]);
      requireDirectiveSources("worker-src", ["'self'"]);
      requireDirectiveSources("manifest-src", ["'self'"]);
      requireDirectiveSources("base-uri", ["'self'"]);
      requireDirectiveSources("form-action", ["'self'"]);

      const objectSrc = directives.get("object-src");
      if (!objectSrc || objectSrc.length !== 1 || objectSrc[0] !== "'none'") {
        errors.push(`Content-Security-Policy directive "object-src" must be "'none'"`);
      }

      const frameAncestors = directives.get("frame-ancestors");
      if (!frameAncestors || frameAncestors.length !== 1 || frameAncestors[0] !== "'none'") {
        errors.push(`Content-Security-Policy directive "frame-ancestors" must be "'none'"`);
      }
    }

    // 2. Strict-Transport-Security
    const hsts = globalHeaders.get("strict-transport-security");
    if (!hsts || hsts.length === 0) {
      errors.push('_headers "/*" rule is missing Strict-Transport-Security');
    } else {
      const hstsParts = hsts[0].split(";").map(s => s.trim()).filter(Boolean);
      const maxAgePart = hstsParts.find(p => /^max-age=\d+$/i.test(p));
      const maxAge = maxAgePart ? Number(maxAgePart.split("=")[1]) : 0;
      const hasIncludeSubDomains = hstsParts.some(p => p.toLowerCase() === "includesubdomains");
      if (!maxAgePart || maxAge < 31536000) {
        errors.push('_headers "/*" Strict-Transport-Security must include "max-age=31536000" (or higher)');
      }
      if (!hasIncludeSubDomains) {
        errors.push('_headers "/*" Strict-Transport-Security must include "includeSubDomains"');
      }
    }

    // 3. X-Frame-Options
    const xfo = globalHeaders.get("x-frame-options");
    if (!xfo || !xfo.includes("DENY")) {
      errors.push('_headers "/*" rule must set "X-Frame-Options: DENY"');
    }

    // 3. X-Content-Type-Options
    const xcto = globalHeaders.get("x-content-type-options");
    if (!xcto || !xcto.includes("nosniff")) {
      errors.push('_headers "/*" rule must set "X-Content-Type-Options: nosniff"');
    }

    // 4. Referrer-Policy
    const rp = globalHeaders.get("referrer-policy");
    if (!rp || !rp.includes("strict-origin-when-cross-origin")) {
      errors.push('_headers "/*" rule must set "Referrer-Policy: strict-origin-when-cross-origin"');
    }

    // 5. Permissions-Policy
    const pp = globalHeaders.get("permissions-policy");
    if (!pp || pp.length === 0) {
      errors.push('_headers "/*" rule is missing Permissions-Policy');
    } else {
      const tokens = new Set(pp[0].split(",").map(s => s.trim()).filter(Boolean));
      for (const requiredToken of REQUIRED_PERMISSIONS_TOKENS) {
        if (!tokens.has(requiredToken)) {
          errors.push(`Permissions-Policy must include "${requiredToken}"`);
        }
      }
    }
  }

  // 6. Verify existing route-specific Cache-Control rules are preserved
  for (const [route, expectedCacheControl] of REQUIRED_CACHE_CONTROL_RULES) {
    const routeHeaders = routes.get(route);
    if (!routeHeaders) {
      errors.push(`_headers is missing route rule "${route}"`);
      continue;
    }
    const cacheValues = routeHeaders.get("cache-control") || [];
    if (!cacheValues.includes(expectedCacheControl)) {
      errors.push(
        `_headers route "${route}" must set "Cache-Control: ${expectedCacheControl}"`
      );
    }
  }

  return {
    name: "security-headers",
    ok: errors.length === 0,
    errors,
    summary: `6 global security headers on /*, strict style-src 'self', HSTS, 0 inline styles, and ${REQUIRED_CACHE_CONTROL_RULES.length} Cache-Control route rules verified`
  };
}

export function validateSecurityHeaders() {
  if (!existsSync(repoPath("_headers"))) {
    return {
      name: "security-headers",
      ok: false,
      errors: ["Missing required _headers file at repository root"],
      summary: "Missing _headers file"
    };
  }
  const result = validateSecurityHeadersContent(readText("_headers"));
  scanForInlineStyles(result.errors);
  result.ok = result.errors.length === 0;
  return result;
}

if (isDirectExecution(import.meta.url)) {
  const res = validateSecurityHeaders();
  if (!res.ok) {
    console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
    process.exit(1);
  }
  console.log(`[PASS] ${res.name}: ${res.summary}`);
}
