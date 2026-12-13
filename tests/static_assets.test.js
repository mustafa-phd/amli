import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");

function parseJsonc(raw) {
  const withoutLineComments = raw.replace(/^\s*\/\/.*$/gm, "");
  const withoutBlockComments = withoutLineComments.replace(/\/\*[\s\S]*?\*\//g, "");
  return JSON.parse(withoutBlockComments);
}

test("wrangler.jsonc is configured strictly for Cloudflare Workers Static Assets with zero Worker script or bindings", () => {
  const wranglerPath = path.join(ROOT, "wrangler.jsonc");
  assert.ok(fs.existsSync(wranglerPath), "wrangler.jsonc must exist");
  const config = parseJsonc(fs.readFileSync(wranglerPath, "utf8"));

  assert.equal(config.name, "amli");
  assert.ok(config.assets && typeof config.assets === "object", "wrangler.jsonc must define assets");
  assert.equal(config.assets.directory, ".", "assets.directory must point to static root '.'");

  assert.equal(config.main, undefined, "wrangler.jsonc must NOT define a 'main' Worker entrypoint");
  assert.equal(config.triggers, undefined, "wrangler.jsonc must NOT define cron triggers");
  assert.equal(config.kv_namespaces, undefined, "wrangler.jsonc must NOT define KV namespaces");
  assert.equal(config.durable_objects, undefined, "wrangler.jsonc must NOT define Durable Objects");
  assert.equal(config.routes, undefined, "wrangler.jsonc must NOT define Worker routes");
  assert.equal(config.assets.binding, undefined, "wrangler.jsonc must NOT define assets.binding");
  assert.equal(config.assets.run_worker_first, undefined, "wrangler.jsonc must NOT define assets.run_worker_first");
});

test("Worker script and server-side API modules are removed", () => {
  for (const rel of [
    "src/worker.js",
    "src/push-backend.js",
    "src/prayer-schedule.js",
    "src/webpush.js",
  ]) {
    assert.equal(fs.existsSync(path.join(ROOT, rel)), false, `${rel} must not exist in pure static mode`);
  }
});

test(".assetsignore excludes dev, test, source, and repository metadata files", () => {
  const ignorePath = path.join(ROOT, ".assetsignore");
  assert.ok(fs.existsSync(ignorePath), ".assetsignore must exist");
  const lines = fs
    .readFileSync(ignorePath, "utf8")
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);

  for (const required of [
    ".git",
    ".github",
    ".assetsignore",
    "README.md",
    "node_modules",
    "package.json",
    "scripts",
    "src/*",
    "!src/astro-engine.js",
    "!src/worship-schedule.js",
    "!src/prayer-timing.js",
    "tests",
    "wrangler.jsonc",
    "data/mafatih_full.json",
  ]) {
    assert.ok(lines.includes(required), `.assetsignore must include '${required}'`);
  }
  assert.equal(fs.existsSync(path.join(ROOT, "src/worship-schedule.js")), true, "src/worship-schedule.js must exist as a static asset");
  assert.equal(fs.existsSync(path.join(ROOT, "src/prayer-timing.js")), true, "src/prayer-timing.js must exist as a static asset");
});

test("index.html, app.js, and sw.js make zero /api/ requests and load static data assets directly", () => {
  const indexHtml = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const appJs = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
  const swJs = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");

  assert.doesNotMatch(indexHtml, /\/api\//, "index.html must not contain any /api/ references");
  assert.doesNotMatch(appJs, /\/api\//, "app.js must not contain any /api/ references");
  assert.doesNotMatch(swJs, /\/api\//, "sw.js must not contain any /api/ references");

  assert.match(appJs, /fetch\(["']\.\/data\/mafatih_index\.json["']/, "app.js must fetch ./data/mafatih_index.json directly");
  assert.match(appJs, /fetch\(`\.\/data\/details\/chunk_\$\{bucket\}\.json`\)/, "app.js must fetch detail chunks directly");
  assert.match(appJs, /dataMode:\s*"static"/, "state.dataMode must default to 'static'");

  const cacheMatch = swJs.match(/const\s+CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(cacheMatch && Number(cacheMatch[1]) >= 45, "sw.js must bump CACHE_NAME to v45+");
});

test("_headers configures Cloudflare Static Assets caching for HTML revalidation and long-lived CSS/JS caching", () => {
  const headersPath = path.join(ROOT, "_headers");
  assert.ok(fs.existsSync(headersPath), "_headers must exist at static root");
  const headers = fs.readFileSync(headersPath, "utf8");

  assert.match(headers, /^\/\r?\n\s+Cache-Control:\s*public,\s*max-age=0,\s*must-revalidate/m);
  assert.match(headers, /^\/index\.html\r?\n\s+Cache-Control:\s*public,\s*max-age=0,\s*must-revalidate/m);
  assert.match(headers, /^\/sw\.js\r?\n\s+Cache-Control:\s*public,\s*max-age=0,\s*must-revalidate/m);
  assert.match(headers, /^\/styles\.css\r?\n\s+Cache-Control:\s*public,\s*max-age=31536000,\s*immutable/m);
  assert.match(headers, /^\/app\.js\r?\n\s+Cache-Control:\s*public,\s*max-age=31536000,\s*immutable/m);
  assert.match(headers, /^\/src\/astro-engine\.js\r?\n\s+Cache-Control:\s*public,\s*max-age=31536000,\s*immutable/m);

  const ignoreLines = fs.readFileSync(path.join(ROOT, ".assetsignore"), "utf8").split(/\r?\n/).map(l => l.trim());
  for (const deployed of ["_headers", "styles.css", "app.js"]) {
    assert.ok(!ignoreLines.includes(deployed), `.assetsignore must NOT exclude '${deployed}'`);
  }
  assert.equal(fs.existsSync(path.join(ROOT, "src/astro-engine.js")), true, "src/astro-engine.js must exist as a static asset");
});
