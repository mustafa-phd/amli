import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const INDEX_HTML = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const SW_JS = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));

function readPngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  assert.equal(buf.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", `Invalid PNG signature: ${filePath}`);
  assert.equal(buf.subarray(12, 16).toString("ascii"), "IHDR", `Missing IHDR chunk: ${filePath}`);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20)
  };
}

function extractFunctionSource(source, name) {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start !== -1, `Could not find function ${name}`);
  let idx = source.indexOf("{", start);
  let depth = 0;
  for (; idx < source.length; idx++) {
    if (source[idx] === "{") depth++;
    else if (source[idx] === "}") {
      depth--;
      if (depth === 0) return source.slice(start, idx + 1);
    }
  }
  throw new Error(`Unbalanced braces for function ${name}`);
}

test("manifest.json declares valid 192x192, 512x512, and maskable PNG icons that exist on disk", () => {
  assert.ok(Array.isArray(MANIFEST.icons), "manifest.json must declare an icons array");
  assert.ok(MANIFEST.icons.length >= 3, "manifest.json must declare at least 3 icon entries");

  const has192 = MANIFEST.icons.some(ic => ic.sizes === "192x192" && ic.type === "image/png");
  const has512 = MANIFEST.icons.some(ic => ic.sizes === "512x512" && ic.type === "image/png");
  const hasMaskable = MANIFEST.icons.some(ic => ic.sizes === "512x512" && String(ic.purpose || "").includes("maskable"));
  assert.ok(has192, "manifest.json must include a 192x192 PNG icon");
  assert.ok(has512, "manifest.json must include a 512x512 PNG icon");
  assert.ok(hasMaskable, "manifest.json must include a maskable 512x512 PNG icon");

  for (const ic of MANIFEST.icons) {
    const rel = ic.src.replace(/^\.\//, "");
    const abs = path.join(ROOT, rel);
    assert.ok(fs.existsSync(abs), `Manifest icon missing on disk: ${ic.src}`);
    const [w, h] = ic.sizes.split("x").map(Number);
    const dims = readPngDimensions(abs);
    assert.equal(dims.width, w, `Expected ${ic.src} width ${w}, got ${dims.width}`);
    assert.equal(dims.height, h, `Expected ${ic.src} height ${h}, got ${dims.height}`);
  }
});

test("sw.js bumps CACHE_NAME to v24+, precaches icons and mafatih_index.json, caches Google Fonts, and has offline fallbacks", () => {
  const m = SW_JS.match(/const\s+CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(m, "Could not parse CACHE_NAME in sw.js");
  assert.ok(Number(m[1]) >= 24, `Expected CACHE_NAME >= v24, got v${m[1]}`);

  assert.match(SW_JS, /['"]\.\/icons\/icon-192\.png['"]/);
  assert.match(SW_JS, /['"]\.\/icons\/icon-512\.png['"]/);
  assert.match(SW_JS, /['"]\.\/icons\/icon-512-maskable\.png['"]/);
  assert.match(SW_JS, /['"]\.\/data\/mafatih_index\.json['"]/);
  assert.match(SW_JS, /https:\/\/fonts\.googleapis\.com/);
  assert.match(SW_JS, /https:\/\/fonts\.gstatic\.com/);
  assert.match(SW_JS, /url\.origin !== self\.location\.origin/);
  assert.match(SW_JS, /e\.request\.mode === ['"]navigate['"]/);
  assert.match(SW_JS, /status:\s*503/);
});

test("index.html renders worship times and calendar immediately in init(), registers sw.js unconditionally, and provides Arabic notification feedback", () => {
  assert.match(INDEX_HTML, /<link rel="icon" type="image\/png" sizes="192x192" href="icons\/icon-192\.png">/);
  assert.match(INDEX_HTML, /fonts\.googleapis\.com\/css2\?family=Noto\+Kufi\+Arabic[^"]*display=swap/);
  assert.match(INDEX_HTML, /navigator\.serviceWorker\.register\("sw\.js"\)/);

  const initSrc = extractFunctionSource(INDEX_HTML, "init");
  const idxWorship = initSrc.indexOf("renderWorshipTimes()");
  const idxCal = initSrc.indexOf("renderCalendar()");
  const idxBg = initSrc.indexOf("loadCatalogInBackground()");
  assert.ok(idxWorship !== -1 && idxCal !== -1 && idxBg !== -1, "init() must call renderWorshipTimes, renderCalendar, and loadCatalogInBackground");
  assert.ok(idxWorship < idxBg, "renderWorshipTimes() must run before loadCatalogInBackground()");
  assert.ok(idxCal < idxBg, "renderCalendar() must run before loadCatalogInBackground()");
  assert.match(initSrc, /visibilitychange/);

  assert.match(INDEX_HTML, /أثناء بقاء التطبيق مفتوحاً/);
  assert.match(INDEX_HTML, /Notification\.permission === "denied"/);
});

test("checkStationNotifications persists fired alerts in localStorage, triggers within 5-minute catch-up window, and prefers SW showNotification()", async () => {
  const helpersSrc = [
    'const FIRED_ALERTS_KEY = "mafatih_fired_alerts_v1";',
    'const ALERT_CATCHUP_MS = 5 * 60 * 1000;',
    extractFunctionSource(INDEX_HTML, "loadFiredAlerts"),
    extractFunctionSource(INDEX_HTML, "saveFiredAlerts"),
    extractFunctionSource(INDEX_HTML, "showPrayerNotification"),
    extractFunctionSource(INDEX_HTML, "checkStationNotifications")
  ].join("\n\n");

  const store = new Map();
  const swNotifs = [];
  const fallbackNotifs = [];

  class FakeNotification {
    static permission = "granted";
    constructor(title, opts) {
      fallbackNotifs.push({ title, opts });
    }
  }

  const state = { firedToday: {} };
  const ctx = {
    state,
    fmtTime: d => `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`,
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v))
    },
    Notification: FakeNotification,
    navigator: {
      serviceWorker: {
        getRegistration: async () => ({
          active: {},
          showNotification: async (title, opts) => { swNotifs.push({ title, opts }); }
        })
      }
    }
  };
  ctx.window = ctx;

  vm.runInNewContext(helpersSrc, ctx);

  // Seed a stale yesterday entry and verify loadFiredAlerts prunes it
  const now = new Date(2026, 5, 15, 12, 3, 0); // 12:03:00
  const todayKey = now.toDateString();
  store.set("mafatih_fired_alerts_v1", JSON.stringify({
    "Sun Jun 14 2026-fajr": true,
    [`${todayKey}-fajr`]: true
  }));

  state.firedToday = ctx.loadFiredAlerts(todayKey);
  assert.equal(state.firedToday["Sun Jun 14 2026-fajr"], undefined, "Stale day key should be pruned");
  assert.equal(state.firedToday[`${todayKey}-fajr`], true, "Today key should be restored");

  const stations = [
    { id: "fajr", name: "الفجر", time: new Date(2026, 5, 15, 12, 2, 0) },    // already fired
    { id: "dhuhr", name: "الظهر", time: new Date(2026, 5, 15, 12, 0, 0) },   // 3 min ago (within 5m catch-up)
    { id: "old", name: "قديم", time: new Date(2026, 5, 15, 11, 55, 0) },     // 8 min ago (outside 5m window)
    { id: "asr", name: "العصر", time: new Date(2026, 5, 15, 12, 5, 0) }      // 2 min in future
  ];

  ctx.checkStationNotifications(now, stations);
  await new Promise(r => setTimeout(r, 10));

  assert.equal(swNotifs.length, 1, "Only dhuhr (3 min ago) should fire via SW showNotification");
  assert.equal(fallbackNotifs.length, 0, "Fallback Notification constructor should not be used when SW is active");
  assert.match(swNotifs[0].title, /الظهر/);
  assert.equal(swNotifs[0].opts.tag, `${todayKey}-dhuhr`);

  const persisted = JSON.parse(store.get("mafatih_fired_alerts_v1"));
  assert.equal(persisted[`${todayKey}-dhuhr`], true, "Fired key must be persisted in localStorage");

  // Simulate reload: restore from localStorage and run checkStationNotifications again
  state.firedToday = ctx.loadFiredAlerts(todayKey);
  ctx.checkStationNotifications(now, stations);
  await new Promise(r => setTimeout(r, 10));
  assert.equal(swNotifs.length, 1, "Reloading within the 5-minute window must not fire a duplicate notification");

  // Verify fallback to new Notification() when SW registration is unavailable
  ctx.navigator.serviceWorker.getRegistration = async () => undefined;
  const later = new Date(2026, 5, 15, 12, 6, 0); // 1 min after asr
  ctx.checkStationNotifications(later, stations);
  await new Promise(r => setTimeout(r, 10));
  assert.equal(fallbackNotifs.length, 1, "Should fall back to new Notification() when SW registration is absent");
  assert.match(fallbackNotifs[0].title, /العصر/);
});
