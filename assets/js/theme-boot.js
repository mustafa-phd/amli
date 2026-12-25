(() => {
  const r = typeof document !== "undefined" && document.documentElement;
  if (!r) return;
  let ls = null, mode = "light", fs = 17, lh = 2.15, sepia = false, pathname = "", contrast = null;
  try { pathname = typeof location !== "undefined" && location.pathname || ""; } catch {}
  const route = (pathname.match(/\/(aml|index|calendar|library|tracker|settings)(?:\.html|\/)?$/) || [])[1] || (!pathname || pathname === "/" ? "index" : "");
  const isAml = route === "aml";
  const get = k => ls?.getItem(k);
  const parseJson = k => { try { const v = get(k); return v ? JSON.parse(v) : null; } catch { return null; } };
  try {
    ls = localStorage;
    if (get("mafatih_theme") === "dark") mode = "dark";
    contrast = get("mafatih_contrast");
  } catch {}
  if (contrast === "high" || contrast === "normal") r.setAttribute("data-contrast", contrast);
  else if (typeof window !== "undefined" && window.matchMedia?.("(prefers-contrast: more)")?.matches) r.setAttribute("data-contrast", "high");
  else r.removeAttribute("data-contrast");
  r.setAttribute("data-theme", mode);
  const clamp = v => { const n = Number(v); return Number.isFinite(n) ? Math.max(14, Math.min(30, Math.round(n))) : 17; };
  try {
    const p = parseJson("mafatih_reader_prefs");
    if (p && typeof p === "object") {
      if (p.fontSize != null) fs = clamp(p.fontSize);
      const n = Number(p.lineHeight);
      if (p.lineHeight != null && Number.isFinite(n)) lh = [1.8, 2.15, 2.5].reduce((a, b) => Math.abs(b - n) < Math.abs(a - n) ? b : a);
      if (p.sepia === true) sepia = true;
    } else if (ls) {
      const lf = get("mafatih_reader_font_size");
      if (lf !== null && lf !== "") fs = clamp(lf);
    }
  } catch {}
  const useSepia = isAml && sepia;
  if (useSepia) r.setAttribute("data-reader-surface", "sepia");
  else r.removeAttribute("data-reader-surface");
  const m = document.getElementById("themeMeta");
  if (m) m.content = mode === "dark" ? (useSepia ? "#211B14" : "#0F1512") : (useSepia ? "#F6EFE0" : "#F5FBF8");
  const s = r.style;
  const appPx = Math.max(12, Math.min(16, Math.round((13 + (fs - 17) * 0.25) * 10) / 10));
  s.setProperty("--reader-font-size", `${fs}px`);
  s.setProperty("--ui-font-scale", String(Math.round((appPx / 13) * 10000) / 10000));
  s.setProperty("--reader-line-height", String(lh));
  r.setAttribute("data-booting", "");
  if (typeof setTimeout === "function") setTimeout(() => r.removeAttribute("data-booting"), 400);
  try {
    if (isAml && typeof fetch === "function" && typeof URLSearchParams === "function") {
      const sp = new URLSearchParams(location.search);
      const raw = (sp.get("id") || sp.get("deed") || "").trim();
      const id = /^\d+$/.test(raw) ? Number(raw) : 0;
      if (id > 0) {
        const bucket = Math.floor(id / 50);
        const ctrl = typeof AbortController === "function" ? new AbortController() : null;
        const promise = fetch(`./data/details/chunk_${bucket}.json`, ctrl ? { signal: ctrl.signal } : undefined)
          .then(res => (res?.ok ? res.json() : null))
          .catch(() => null);
        window.__amlChunkPrefetch = { bucket, promise, controller: ctrl };
      }
    } else if (document.head) {
      const addLink = (rel, href, asFetch, priority = "low") => {
        const lk = document.createElement("link");
        lk.rel = rel;
        if (asFetch) { lk.as = "fetch"; lk.crossOrigin = "anonymous"; }
        if (priority) {
          if (typeof lk.setAttribute === "function") lk.setAttribute("fetchpriority", priority);
          else lk.fetchPriority = priority;
        }
        lk.href = href;
        document.head.appendChild(lk);
      };
      if (route === "index") {
        if (get("mafatih_catalog_idb_warm_home_v1") !== "1") {
          addLink("preload", "./data/mafatih_home_index.json", 1, "high");
          addLink("preload", "./data/calendar_schedule.json", 1, "high");
        }
      } else if (route === "calendar") {
        if (get("mafatih_catalog_idb_warm_full_v1") !== "1") addLink("preload", "./data/mafatih_index.json", 1);
      } else if (route === "library" && ls) {
        const savedIds = new Set();
        const collect = arr => {
          if (Array.isArray(arr)) for (const v of arr) { const n = Number(v); if (Number.isInteger(n) && n > 0) savedIds.add(n); }
        };
        const cols = parseJson("mafatih_collections");
        if (Array.isArray(cols)) {
          for (const e of cols) {
            if (e && typeof e === "object" && (e.id === "favorites" || e.isDefault || (typeof e.name === "string" && e.name.trim()))) collect(e.items);
          }
        }
        collect(parseJson("mafatih_bookmarks"));
        if (savedIds.size > 0) {
          const rawMeta = parseJson("mafatih_saved_deed_meta_v1");
          const meta = rawMeta && typeof rawMeta === "object" && !Array.isArray(rawMeta) ? rawMeta : null;
          if (!meta || [...savedIds].some(id => !(typeof meta[id]?.title === "string" && meta[id].title.trim()))) {
            addLink("modulepreload", "./assets/js/catalog-store.min.js");
            if (get("mafatih_catalog_idb_warm_full_v1") !== "1" && get("mafatih_catalog_idb_warm_v1") !== "1") {
              addLink("preload", "./data/mafatih_index.json", 1);
            }
          }
        }
      }
    }
    if ((route === "index" || route === "tracker" || route === "settings")
      && typeof fetch === "function"
      && (typeof navigator === "undefined" || navigator.onLine !== false)
      && typeof location !== "undefined" && /^https?:$/.test(location.protocol || "")) {
      const locSettings = parseJson("mafatih_location_settings");
      if (locSettings?.onlineGeocodingEnabled !== false) {
        const hasSavedLoc = obj => Boolean(
          obj && typeof obj === "object"
          && obj.source !== "default" && obj.source !== "unset"
          && Number.isFinite(Number(obj.lat)) && Number.isFinite(Number(obj.lng))
        );
        if (!hasSavedLoc(locSettings) && !hasSavedLoc(parseJson("mafatih_location")) && !hasSavedLoc(parseJson("mafatih_coords"))) {
          if (document.head) {
            const lk = document.createElement("link");
            lk.rel = "modulepreload";
            lk.href = "./assets/js/location-ip.min.js";
            document.head.appendChild(lk);
          }
          const ctrl = typeof AbortController === "function" ? new AbortController() : null;
          const tid = ctrl && typeof setTimeout === "function" ? setTimeout(() => ctrl.abort(), 6000) : null;
          const promise = fetch("https://get.geojs.io/v1/ip/geo.json", {
            mode: "cors",
            credentials: "omit",
            headers: { Accept: "application/json" },
            ...(ctrl ? { signal: ctrl.signal } : {})
          }).finally(() => {
            if (tid != null && typeof clearTimeout === "function") clearTimeout(tid);
          });
          promise.catch(() => {});
          if (typeof window !== "undefined") window.__ipGeoPrefetch = { promise, controller: ctrl };
        }
      }
    }
  } catch {}
})();
