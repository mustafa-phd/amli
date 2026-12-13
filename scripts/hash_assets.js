#!/usr/bin/env node
/**
 * Zero-dependency content-hash asset pipeline for native ES modules & CSS.
 *
 * Emits content-hashed copies into ./assets/, writes ./assets/manifest.json,
 * and updates references in ./index.html and ./sw.js.
 *
 * Usage:
 *   node scripts/hash_assets.js          # build/update hashed assets
 *   node scripts/hash_assets.js --check  # verify hashed assets are up to date
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ASSETS_DIR = path.join(ROOT, "assets");
const CHECK_MODE = process.argv.includes("--check");

function shortHash(content) {
  return crypto.createHash("sha256").update(content).digest("hex").slice(0, 8);
}

function buildHashedOutputs() {
  const outputs = new Map(); // filename inside assets/ -> string content
  const manifest = {};

  // 1. Stylesheet (rewrite ./fonts/ -> ../fonts/ since stylesheet lives in ./assets/)
  const cssRaw = fs.readFileSync(path.join(ROOT, "styles.css"), "utf8");
  const cssOut = cssRaw.replace(/url\((["']?)\.\/fonts\//g, "url($1../fonts/");
  const cssFile = `styles.${shortHash(cssOut)}.css`;
  outputs.set(cssFile, cssOut);
  manifest["styles.css"] = `./assets/${cssFile}`;

  // 2. Shared state module (leaf)
  const stateRaw = fs.readFileSync(path.join(ROOT, "js/state.js"), "utf8");
  const stateFile = `state.${shortHash(stateRaw)}.js`;
  outputs.set(stateFile, stateRaw);
  manifest["js/state.js"] = `./assets/${stateFile}`;

  // 3. Lazy ES modules (each imports only ./state.js and optional ../src/*.js)
  const lazyModules = [
    "location-hub",
    "reader",
    "qibla",
    "tracker-tasbih",
    "other-deeds",
    "backup"
  ];
  const lazyFileMap = new Map();
  for (const name of lazyModules) {
    const raw = fs.readFileSync(path.join(ROOT, `js/${name}.js`), "utf8");
    const rewritten = raw.replace(/(from\s+["'])\.\/state\.js(["'])/g, `$1./${stateFile}$2`);
    const hashedFile = `${name}.${shortHash(rewritten)}.js`;
    outputs.set(hashedFile, rewritten);
    lazyFileMap.set(name, hashedFile);
    manifest[`js/${name}.js`] = `./assets/${hashedFile}`;
  }

  // 4. Core startup module (imports ./state.js statically and lazy modules dynamically)
  let mainOut = fs.readFileSync(path.join(ROOT, "js/main.js"), "utf8");
  mainOut = mainOut.replace(/(from\s+["'])\.\/state\.js(["'])/g, `$1./${stateFile}$2`);
  for (const [name, hashedFile] of lazyFileMap.entries()) {
    const re = new RegExp(`(import\\(\\s*["'])\\.\\/${name}\\.js(["']\\s*\\))`, "g");
    mainOut = mainOut.replace(re, `$1./${hashedFile}$2`);
  }
  const mainFile = `main.${shortHash(mainOut)}.js`;
  outputs.set(mainFile, mainOut);
  manifest["js/main.js"] = `./assets/${mainFile}`;

  const manifestJson = JSON.stringify(manifest, null, 2) + "\n";
  outputs.set("manifest.json", manifestJson);

  return { outputs, manifest };
}

const HTML_PAGES = [
  "index.html",
  "calendar.html",
  "other.html",
  "library.html",
  "tracker.html",
  "settings.html"
];

function updateHtmlPage(html, manifest) {
  let out = html;
  out = out.replace(
    /<link\s+rel="stylesheet"\s+href="\.\/(?:styles\.css(?:\?v=\d+)?|assets\/styles\.[0-9a-f]+\.css)">/,
    `<link rel="stylesheet" href="${manifest["styles.css"]}">`
  );
  out = out.replace(
    /<script\s+(?:defer\s+src="\.\/app\.js(?:\?v=\d+)?"|type="module"\s+src="\.\/(?:js\/main\.js|assets\/main\.[0-9a-f]+\.js)")><\/script>/,
    `<script type="module" src="${manifest["js/main.js"]}"></script>`
  );
  return out;
}

function updateSwJs(sw, manifest) {
  const orderedKeys = [
    "styles.css",
    "js/state.js",
    "js/main.js",
    "js/location-hub.js",
    "js/reader.js",
    "js/qibla.js",
    "js/tracker-tasbih.js",
    "js/other-deeds.js",
    "js/backup.js"
  ];
  const block = [
    "  // BEGIN_HASHED_ASSETS",
    ...orderedKeys.map(k => `  '${manifest[k]}',`),
    "  // END_HASHED_ASSETS"
  ].join("\n");

  const re = /[ \t]*\/\/ BEGIN_HASHED_ASSETS[\s\S]*?\/\/ END_HASHED_ASSETS/;
  if (!re.test(sw)) {
    throw new Error("Could not find // BEGIN_HASHED_ASSETS ... // END_HASHED_ASSETS markers in sw.js");
  }
  return sw.replace(re, block);
}

const { outputs, manifest } = buildHashedOutputs();
const swPath = path.join(ROOT, "sw.js");
const curSw = fs.readFileSync(swPath, "utf8");
const nextSw = updateSwJs(curSw, manifest);

const htmlUpdates = HTML_PAGES.map(file => {
  const filePath = path.join(ROOT, file);
  const cur = fs.readFileSync(filePath, "utf8");
  const next = updateHtmlPage(cur, manifest);
  return { file, filePath, cur, next };
});

if (CHECK_MODE) {
  const errors = [];
  if (!fs.existsSync(ASSETS_DIR)) {
    errors.push("assets/ directory is missing");
  } else {
    const existing = new Set(fs.readdirSync(ASSETS_DIR));
    for (const [file, content] of outputs.entries()) {
      const abs = path.join(ASSETS_DIR, file);
      if (!existing.has(file)) {
        errors.push(`Missing hashed asset: assets/${file}`);
      } else if (fs.readFileSync(abs, "utf8") !== content) {
        errors.push(`Stale hashed asset content: assets/${file}`);
      }
    }
    for (const file of existing) {
      if (!outputs.has(file)) {
        errors.push(`Unexpected stale file in assets/: ${file}`);
      }
    }
  }
  for (const { file, cur, next } of htmlUpdates) {
    if (cur !== next) errors.push(`${file} hashed asset references are out of date`);
  }
  if (curSw !== nextSw) errors.push("sw.js hashed asset precache list is out of date");

  if (errors.length) {
    console.error("Asset hash check failed:\n - " + errors.join("\n - "));
    process.exit(1);
  }
  console.log("All hashed assets, HTML pages, and sw.js are up to date.");
  process.exit(0);
}

fs.mkdirSync(ASSETS_DIR, { recursive: true });
for (const existingFile of fs.readdirSync(ASSETS_DIR)) {
  if (!outputs.has(existingFile)) {
    fs.unlinkSync(path.join(ASSETS_DIR, existingFile));
  }
}
for (const [file, content] of outputs.entries()) {
  fs.writeFileSync(path.join(ASSETS_DIR, file), content, "utf8");
}
for (const { filePath, next } of htmlUpdates) {
  fs.writeFileSync(filePath, next, "utf8");
}
fs.writeFileSync(swPath, nextSw, "utf8");

console.log("Built hashed assets:");
for (const [logical, hashed] of Object.entries(manifest)) {
  const bytes = Buffer.byteLength(outputs.get(path.basename(hashed)));
  console.log(`  ${logical.padEnd(22)} -> ${hashed} (${bytes} B)`);
}
