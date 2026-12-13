import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { readAppSources } from "./helpers/test_env.js";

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
    "!src/worship-schedule.js",
    "tests",
    "wrangler.jsonc",
    "data/mafatih_full.json",
  ]) {
    assert.ok(lines.includes(required), `.assetsignore must include '${required}'`);
  }
  assert.equal(fs.existsSync(path.join(ROOT, "src/worship-schedule.js")), true, "src/worship-schedule.js must exist as a static asset");
});

test("index.html, ES modules, and sw.js make zero /api/ requests and load static data assets directly", () => {
  const { indexHtml, swJs, allJs, stateJs, mainJs } = readAppSources();

  assert.doesNotMatch(indexHtml, /\/api\//, "index.html must not contain any /api/ references");
  assert.doesNotMatch(allJs, /\/api\//, "JS modules must not contain any /api/ references");
  assert.doesNotMatch(swJs, /\/api\//, "sw.js must not contain any /api/ references");

  assert.match(mainJs, /fetch\(["']\.\/data\/mafatih_index\.json["']/, "js/main.js must fetch ./data/mafatih_index.json directly");
  assert.match(mainJs, /fetch\(`\.\/data\/details\/chunk_\$\{bucket\}\.json`\)/, "js/main.js must fetch detail chunks directly");
  assert.match(stateJs, /dataMode:\s*"static"/, "state.dataMode must default to 'static'");

  const cacheMatch = swJs.match(/const\s+CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(cacheMatch && Number(cacheMatch[1]) >= 46, "sw.js must bump CACHE_NAME to v46+");
});

test("index.html is a slim shell (<65 KB) referencing hashed assets, _headers configures immutable caching, and sw.js deduplicates index.html", () => {
  const { indexHtml, swJs } = readAppSources();
  const indexBytes = Buffer.byteLength(indexHtml, "utf8");
  assert.ok(indexBytes < 65000, `Expected index.html < 65000 bytes raw, got ${indexBytes}`);
  assert.doesNotMatch(indexHtml, /<style>/, "index.html must not inline <style>");
  assert.match(indexHtml, /<link\s+rel="stylesheet"\s+href="\.\/assets\/styles\.[0-9a-f]{8}\.css">/, "index.html must link hashed stylesheet");
  assert.match(indexHtml, /<script\s+type="module"\s+src="\.\/assets\/main\.[0-9a-f]{8}\.js"><\/script>/, "index.html must load hashed main ES module");

  const headersPath = path.join(ROOT, "_headers");
  assert.ok(fs.existsSync(headersPath), "_headers must exist for Cloudflare Assets");
  const headersRaw = fs.readFileSync(headersPath, "utf8");
  assert.match(headersRaw, /^\/\r?\n\s+Cache-Control:\s*public,\s*max-age=0,\s*must-revalidate/m);
  assert.match(headersRaw, /^\/index\.html\r?\n\s+Cache-Control:\s*public,\s*max-age=0,\s*must-revalidate/m);
  assert.match(headersRaw, /^\/sw\.js\r?\n\s+Cache-Control:\s*public,\s*max-age=0,\s*must-revalidate/m);
  assert.match(headersRaw, /^\/adhan\.umd\.min\.js\r?\n\s+Cache-Control:\s*public,\s*max-age=31536000,\s*immutable/m);
  assert.match(headersRaw, /\/assets\/\*\s*\n\s*Cache-Control:\s*public,\s*max-age=31536000,\s*immutable/);

  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "assets", "manifest.json"), "utf8"));
  for (const hashedPath of Object.values(manifest)) {
    assert.ok(fs.existsSync(path.join(ROOT, hashedPath.replace(/^\.\//, ""))), `Missing hashed asset on disk: ${hashedPath}`);
    assert.ok(swJs.includes(`'${hashedPath}'`), `sw.js CORE_ASSETS must precache ${hashedPath}`);
  }
  const coreBlock = swJs.slice(swJs.indexOf("const CORE_ASSETS"), swJs.indexOf("];") + 2);
  assert.doesNotMatch(coreBlock, /['"]\.\/['"]\s*,/, "sw.js CORE_ASSETS must not duplicate './' alongside './index.html'");
  assert.match(swJs, /isRootDoc\s*\?\s*['"]\.\/index\.html['"]\s*:\s*e\.request/, "sw.js must canonicalize root/navigation requests to ./index.html");

  const checkRes = spawnSync("node", ["scripts/hash_assets.js", "--check"], { cwd: ROOT, encoding: "utf8" });
  assert.equal(checkRes.status, 0, `hash_assets.js --check failed: ${checkRes.stdout}\n${checkRes.stderr}`);
});
