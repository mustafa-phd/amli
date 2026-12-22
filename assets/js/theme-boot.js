if (typeof Object.hasOwn !== "function") Object.hasOwn = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
(() => {
  const r = typeof document !== "undefined" && document.documentElement;
  if (!r) return;
  let ls = null, mode = "light", fs = 17, lh = 2.15, sepia = false, pathname = "";
  try {
    pathname = typeof location !== "undefined" && location.pathname ? location.pathname : "";
  } catch {}
  const isAmlRoute = pathname.endsWith("/aml") || pathname.endsWith("/aml.html") || pathname.endsWith("/aml/");
  let contrast = null;
  try {
    ls = localStorage;
    if (ls.getItem("mafatih_theme") === "dark") mode = "dark";
    contrast = ls.getItem("mafatih_contrast");
  } catch {}
  if (contrast === "high" || contrast === "normal") r.setAttribute("data-contrast", contrast);
  else if (typeof window !== "undefined" && window.matchMedia?.("(prefers-contrast: more)")?.matches) r.setAttribute("data-contrast", "high");
  else r.removeAttribute("data-contrast");
  r.setAttribute("data-theme", mode);
  const clamp = v => { const n = Number(v); return Number.isFinite(n) ? Math.max(14, Math.min(30, Math.round(n))) : 17; };
  try {
    const raw = ls && ls.getItem("mafatih_reader_prefs");
    if (raw) {
      const p = JSON.parse(raw);
      if (p && typeof p === "object") {
        if (p.fontSize != null) fs = clamp(p.fontSize);
        const n = Number(p.lineHeight);
        if (p.lineHeight != null && Number.isFinite(n)) lh = [1.8, 2.15, 2.5].reduce((a, b) => Math.abs(b - n) < Math.abs(a - n) ? b : a);
        if (p.sepia === true) sepia = true;
      }
    } else if (ls) {
      const lf = ls.getItem("mafatih_reader_font_size");
      if (lf !== null && lf !== "") fs = clamp(lf);
    }
  } catch {}
  const useSepiaSurface = isAmlRoute && sepia;
  if (useSepiaSurface) r.setAttribute("data-reader-surface", "sepia");
  else r.removeAttribute("data-reader-surface");
  const m = document.getElementById("themeMeta");
  if (m) m.content = mode === "dark" ? (useSepiaSurface ? "#211B14" : "#0F1512") : (useSepiaSurface ? "#F6EFE0" : "#F5FBF8");
  const s = r.style;
  const appPx = Math.max(12, Math.min(16, Math.round((13 + (fs - 17) * 0.25) * 10) / 10));
  const uiScale = Math.round((appPx / 13) * 10000) / 10000;
  s.setProperty("--reader-font-size", `${fs}px`);
  s.setProperty("--app-font-size", `${appPx}px`);
  s.setProperty("--ui-font-scale", String(uiScale));
  s.setProperty("--reader-line-height", String(lh));
  r.setAttribute("data-booting", "");
  if (typeof setTimeout === "function") {
    setTimeout(() => { r.removeAttribute("data-booting"); }, 400);
  }
  try {
    if (
      isAmlRoute &&
      typeof fetch === "function" &&
      typeof URLSearchParams === "function"
    ) {
      const sp = new URLSearchParams(location.search);
      const raw = sp.get("id") || sp.get("deed");
      const id = raw && /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : null;
      if (id && id > 0) {
        const bucket = Math.floor(id / 25);
        const ctrl = typeof AbortController === "function" ? new AbortController() : null;
        const promise = fetch(`./data/details/chunk_${bucket}.json`, ctrl ? { signal: ctrl.signal } : undefined)
          .then(res => (res && res.ok ? res.json() : null))
          .catch(() => null);
        window.__amlChunkPrefetch = { bucket, promise, controller: ctrl };
      }
    } else if (document.head) {
      const injectFetchPreload = href => {
        const lk = document.createElement("link");
        lk.rel = "preload";
        lk.as = "fetch";
        lk.crossOrigin = "anonymous";
        if (typeof lk.setAttribute === "function") lk.setAttribute("fetchpriority", "low");
        else lk.fetchPriority = "low";
        lk.href = href;
        document.head.appendChild(lk);
      };
      const isHomeRoute = pathname === "/" || pathname === "" || pathname.endsWith("/index.html") || pathname.endsWith("/index") || pathname.endsWith("/index/");
      const isCalendarRoute = pathname.endsWith("/calendar") || pathname.endsWith("/calendar.html") || pathname.endsWith("/calendar/");
      const isLibraryRoute = pathname.endsWith("/library") || pathname.endsWith("/library.html") || pathname.endsWith("/library/");
      if (isHomeRoute) {
        const isHomeWarm = Boolean(ls && ls.getItem("mafatih_catalog_idb_warm_home_v1") === "1");
        if (!isHomeWarm) {
          injectFetchPreload("./data/mafatih_home_index.json");
          injectFetchPreload("./data/calendar_schedule.json");
          injectFetchPreload("./data/hijri_day_buckets.json");
        }
      } else if (isCalendarRoute) {
        const isFullWarm = Boolean(ls && ls.getItem("mafatih_catalog_idb_warm_full_v1") === "1");
        if (!isFullWarm) {
          injectFetchPreload("./data/mafatih_index.json");
        }
      } else if (isLibraryRoute && ls) {
        const savedIds = new Set();
        const collectIds = arr => {
          if (!Array.isArray(arr)) return;
          for (let i = 0; i < arr.length; i++) {
            const n = Number(arr[i]);
            if (Number.isInteger(n) && n > 0) savedIds.add(n);
          }
        };
        try {
          const rawCols = ls.getItem("mafatih_collections");
          if (rawCols) {
            const cols = JSON.parse(rawCols);
            if (Array.isArray(cols)) {
              for (let i = 0; i < cols.length; i++) {
                const e = cols[i];
                if (!e || typeof e !== "object") continue;
                const isDef = e.id === "favorites" || Boolean(e.isDefault);
                if (!isDef && !(typeof e.name === "string" && e.name.trim())) continue;
                collectIds(e.items);
              }
            }
          }
        } catch {}
        try {
          const rawBm = ls.getItem("mafatih_bookmarks");
          if (rawBm) collectIds(JSON.parse(rawBm));
        } catch {}
        if (savedIds.size > 0) {
          let metaMap = null;
          try {
            const rawMeta = ls.getItem("mafatih_saved_deed_meta_v1");
            if (rawMeta) {
              const parsed = JSON.parse(rawMeta);
              if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) metaMap = parsed;
            }
          } catch {}
          let hasUncached = !metaMap;
          if (!hasUncached) {
            for (const id of savedIds) {
              const rec = metaMap[String(id)];
              if (!rec || typeof rec !== "object" || typeof rec.title !== "string" || !rec.title.trim()) {
                hasUncached = true;
                break;
              }
            }
          }
          if (hasUncached) {
            const modLk = document.createElement("link");
            modLk.rel = "modulepreload";
            if (typeof modLk.setAttribute === "function") modLk.setAttribute("fetchpriority", "low");
            else modLk.fetchPriority = "low";
            modLk.href = "./assets/js/catalog-store.min.js";
            document.head.appendChild(modLk);
            const isWarm = ls.getItem("mafatih_catalog_idb_warm_full_v1") === "1" || ls.getItem("mafatih_catalog_idb_warm_v1") === "1";
            if (!isWarm) {
              injectFetchPreload("./data/mafatih_index.json");
            }
          }
        }
      }
    }
  } catch {}
})();
