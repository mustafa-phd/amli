/* skeleton-boot.js v2.1 — instant paint
 * 1) [data-sk]           shimmer placeholder for text the page script writes later (zero layout shift).
 *      data-sk-cache     restore the last value saved in localStorage before first paint
 *      data-sk-cache="N" ...only if it is younger than N minutes
 *      data-sk-cd        countdown "HH:MM:SS" / "MM:SS": restored minus the time elapsed since it was saved
 *      data-sk-group="g" members of a group are restored together, and only while the group's countdown is still running
 * 2) [data-snap="name"]  container snapshot: saved on pagehide, restored before first paint when the signature of the
 *                        localStorage keys in data-snap-keys (+ today's date + asset version) is unchanged and the snapshot
 *                        is younger than data-snap-ttl minutes. Page scripts replace the restored markup on their first render.
 * 3) list hosts          shimmer block until their first child exists.
 * Every skeleton is released after 4 s at most, so nothing can shimmer forever. */
(() => {
  const TIMEOUT = 4000, TEXT_KEY = "amli_sk_v2", SNAP_KEY = "amli_snap_v2:";
  let ver = "0";
  try { ver = new URL(document.currentScript.src).searchParams.get("v") || "0"; } catch {}
  const now = Date.now();
  const store = {
    get: k => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch {} }
  };
  let cache = {};
  const rawTextCache = store.get(TEXT_KEY);
  if (rawTextCache) {
    try { cache = JSON.parse(rawTextCache) || {}; } catch {}
  }

  const hasText = el => /[^\s\u00a0\u200b]/.test(el.textContent || "");
  const release = el => {
    el.removeAttribute("data-sk");
    el.removeAttribute("aria-hidden");
    const btn = el.closest?.("button[data-sk-label]");
    if (btn && !btn.querySelector("[data-sk]")) {
      btn.removeAttribute("aria-label");
      btn.removeAttribute("data-sk-label");
    }
  };
  const pad = n => String(n).padStart(2, "0");
  const entry = id => { const e = cache[id]; return e && typeof e === "object" ? e : typeof e === "string" ? { v: e, t: 0 } : null; };
  const secondsOf = v => { const p = String(v || "").split(":"); if (p.length < 2 || p.length > 3 || p.some(x => !/^\d{1,3}$/.test(x))) return null; return p.length === 3 ? +p[0] * 3600 + +p[1] * 60 + +p[2] : +p[0] * 60 + +p[1]; };
  const clockOf = (sec, parts) => parts === 3 ? `${pad(Math.floor(sec / 3600))}:${pad(Math.floor(sec % 3600 / 60))}:${pad(sec % 60)}` : `${pad(Math.floor(sec / 60))}:${pad(sec % 60)}`;

  const hasSavedLoc = (() => {
    for (const k of ["mafatih_location_settings", "mafatih_location", "mafatih_coords"]) {
      const raw = store.get(k);
      if (!raw) continue;
      try {
        const p = JSON.parse(raw);
        if (!p || typeof p !== "object" || p.source === "default" || p.source === "unset") continue;
        const rla = p.lat ?? p.latitude, rln = p.lng ?? p.longitude;
        if (rla === null || rla === undefined || rla === "" || rln === null || rln === undefined || rln === "") continue;
        const la = Number(rla), ln = Number(rln);
        if (Number.isFinite(la) && Number.isFinite(ln) && la >= -90 && la <= 90 && ln >= -180 && ln <= 180) return true;
      } catch {}
    }
    return false;
  })();
  const LOC_DEP_IDS = new Set(["locationPillText", "bigClockName", "bigClockCd", "miniClockText", "miniClockCd", "dailyProgressCount", "settingsLocationSummary"]);
  if (!hasSavedLoc) {
    if (document.documentElement?.dataset) document.documentElement.dataset.locResolving = "1";
    if (rawTextCache) for (const id of LOC_DEP_IDS) delete cache[id];
  }

  /* ---- 0) route-specific data preloads & prefetches ---- */
  try {
    let pathname = "";
    try { pathname = typeof location !== "undefined" && location.pathname || ""; } catch {}
    const route = (pathname.match(/\/(aml|index|calendar|library|tracker|settings)(?:\.html|\/)?$/) || [])[1] || (!pathname || pathname === "/" ? "index" : "");
    const parseJson = k => { try { const v = store.get(k); return v ? JSON.parse(v) : null; } catch { return null; } };
    if (route === "aml" && typeof fetch === "function" && typeof URLSearchParams === "function") {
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
        if (store.get("mafatih_catalog_idb_warm_home_v1") !== "1") {
          addLink("preload", "./data/mafatih_home_index.json", 1, "high");
          addLink("preload", "./data/calendar_schedule.json", 1, "high");
        }
      } else if (route === "calendar") {
        if (store.get("mafatih_catalog_idb_warm_full_v1") !== "1") addLink("preload", "./data/mafatih_index.json", 1);
      } else if (route === "library") {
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
            if (store.get("mafatih_catalog_idb_warm_full_v1") !== "1" && store.get("mafatih_catalog_idb_warm_v1") !== "1") {
              addLink("preload", "./data/mafatih_index.json", 1);
            }
          }
        }
      }
    }
    if (!hasSavedLoc
      && (route === "index" || route === "tracker" || route === "settings")
      && typeof fetch === "function"
      && (typeof navigator === "undefined" || navigator.onLine !== false)
      && typeof location !== "undefined" && /^https?:$/.test(location.protocol || "")) {
      const locSettings = parseJson("mafatih_location_settings");
      if (locSettings?.onlineGeocodingEnabled !== false) {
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
  } catch {}
  if (typeof document.querySelectorAll !== "function") return;

  /* ---- 1) text placeholders ---- */
  const els = [...document.querySelectorAll("[data-sk]")];
  const keepEls = [];
  if (els.length) {
    if (rawTextCache) {
      const candidate = el => {
        if (!hasSavedLoc && LOC_DEP_IDS.has(el.id)) return null;
        const e = entry(el.id);
        if (!e || !e.v) return null;
        if (el.hasAttribute("data-sk-cd")) {
          const left = secondsOf(e.v);
          if (left === null || !e.t) return null;
          const rem = left - Math.round((now - e.t) / 1000);
          return rem >= 0 ? clockOf(rem, e.v.split(":").length) : null;
        }
        const ttl = parseFloat(el.getAttribute("data-sk-cache"));
        return Number.isFinite(ttl) && ttl > 0 && now - e.t > ttl * 60000 ? null : e.v;
      };
      const wanted = new Map(els.map(el => [el, el.hasAttribute("data-sk-cache") || el.hasAttribute("data-sk-cd") ? candidate(el) : null]));
      const groups = {};
      for (const el of els) { const g = el.getAttribute("data-sk-group"); if (g) (groups[g] ||= []).push(el); }
      for (const members of Object.values(groups)) if (members.some(el => wanted.get(el) === null)) members.forEach(el => wanted.set(el, null));
      for (const el of els) { const v = wanted.get(el); if (v) { el.textContent = v; release(el); } }
    }

    for (const el of els) {
      const id = el.id;
      if (id && (el.hasAttribute("data-sk-cache") || el.hasAttribute("data-sk-cd"))) keepEls.push(el);
      if (!el.hasAttribute("data-sk")) continue;
      let tid = 0;
      const mo = new MutationObserver(() => {
        if (!hasText(el)) return;
        release(el);
        mo.disconnect();
        clearTimeout(tid);
      });
      mo.observe(el, { childList: true });
      tid = setTimeout(() => {
        mo.disconnect();
        if (LOC_DEP_IDS.has(id) && document.documentElement.dataset.locResolving === "1") return;
        release(el);
      }, TIMEOUT);
    }
  }

  const flushText = () => {
    if (!keepEls.length) return;
    let changed = false;
    const resolving = document.documentElement.dataset.locResolving === "1";
    const t = Date.now();
    for (const el of keepEls) {
      const id = el.id;
      if (!id || el.hasAttribute("data-sk") || (LOC_DEP_IDS.has(id) && resolving) || !hasText(el)) continue;
      const v = el.textContent.trim(), e = entry(id);
      if (!e || e.v !== v || el.hasAttribute("data-sk-cd")) { cache[id] = { v, t }; changed = true; }
    }
    if (changed) store.set(TEXT_KEY, JSON.stringify(cache));
  };

  /* ---- 2) container snapshots ---- */
  const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
  const signature = el => { let s = `${ver}|${today()}`; for (const k of (el.getAttribute("data-snap-keys") || "").split(",")) if (k) s += "|" + (store.get(k) || ""); return hash(s); };
  const snaps = [...document.querySelectorAll("[data-snap]")];
  const isPlaceholder = el => el.childElementCount === 0 || el.dataset.bootSkeleton === "1" || el.dataset.locEmpty === "1";
  for (const el of snaps) {
    if (!hasSavedLoc && el.getAttribute("data-snap") === "worship") continue;
    const rawSnap = store.get(SNAP_KEY + el.getAttribute("data-snap"));
    if (!rawSnap) continue;
    let rec = null;
    try { rec = JSON.parse(rawSnap); } catch {}
    const ttl = (parseFloat(el.getAttribute("data-snap-ttl")) || 15) * 60000;
    if (rec && typeof rec.h === "string" && now - rec.t < ttl && isPlaceholder(el) && rec.s === signature(el)) {
      el.innerHTML = rec.h;
      el.removeAttribute("data-boot-skeleton");
      el.setAttribute("data-snap-restored", "1");
      el.removeAttribute("aria-busy");
    }
  }
  const saveSnaps = () => {
    for (const el of snaps) {
      if (el.dataset.snapRestored === "1" || isPlaceholder(el) || el.hasAttribute("aria-busy") || el.querySelector(".worship-boot-skeleton, .worship-location-empty, .sk-host")) continue;
      let h;
      if (el.querySelector(".md-ink,[style]")) {
        const tmp = el.cloneNode(true);
        tmp.querySelectorAll(".md-ink").forEach(n => n.remove());
        tmp.querySelectorAll("[style]").forEach(n => n.removeAttribute("style"));
        h = tmp.innerHTML;
      } else {
        h = el.innerHTML;
      }
      if (h.length > 400000) continue;
      store.set(SNAP_KEY + el.getAttribute("data-snap"), JSON.stringify({ h, t: Date.now(), s: signature(el) }));
    }
  };
  addEventListener("pagehide", () => { saveSnaps(); flushText(); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") { saveSnaps(); flushText(); } });

  /* ---- 2b) filter count badge shimmer only when stored count !== 4 ---- */
  const worshipHost = document.getElementById("worshipSections");
  const filterBadge = worshipHost?.dataset?.bootSkeleton === "1" ? document.getElementById("worshipFilterBtnBadge") : null;
  if (filterBadge) {
    let f = {};
    try {
      const raw = store.get("mafatih_timer_filters_v1");
      if (raw) { const p = JSON.parse(raw); if (p && typeof p === "object" && !Array.isArray(p)) f = p; }
    } catch {}
    const nawafil = typeof f.nawafil === "boolean" ? f.nawafil : false;
    const nightPrayer = nawafil ? true : (typeof f.nightPrayer === "boolean" ? f.nightPrayer : false);
    const taqibat = typeof f.taqibat === "boolean" ? f.taqibat : true;
    const adhkar = typeof f.adhkar === "boolean" ? f.adhkar : true;
    const fastRecommended = typeof f.fastRecommended === "boolean" ? f.fastRecommended : false;
    const toggles = (store.get("mafatih_shuruq") === "1" ? 1 : 0)
      + (store.get("mafatih_asr_fadila") === "1" ? 1 : 0)
      + (store.get("mafatih_isha_opt") === "1" ? 1 : 0);
    const storedCount = 2 + (nightPrayer ? 1 : 0) + (nawafil ? 1 : 0) + (taqibat ? 1 : 0) + (adhkar ? 1 : 0) + (fastRecommended ? 1 : 0) + toggles;
    if (storedCount !== 4) {
      filterBadge.setAttribute("data-sk", "");
      let tid = 0;
      const done = () => { filterBadge.removeAttribute("data-sk"); mo.disconnect(); clearTimeout(tid); };
      const mo = new MutationObserver(() => {
        if (filterBadge.textContent.trim() !== "4" || !filterBadge.hasAttribute("data-sk")) done();
      });
      mo.observe(filterBadge, { childList: true, characterData: true, attributes: true, attributeFilter: ["data-sk"] });
      tid = setTimeout(done, TIMEOUT);
    }
  }

  /* ---- 3) list hosts ---- */
  for (const id of ["globalSearchGrid", "libraryCollectionGrid", "trackerHistoryGrid", "trackerObligatoryGrid", "readerCollectionList"]) {
    const el = document.getElementById(id);
    if (!el || el.childElementCount) continue;
    el.classList.add("sk-host"); el.setAttribute("aria-busy", "true");
    let t = 0;
    const mo = new MutationObserver(() => { if (el.childElementCount) done(); });
    const done = () => { el.classList.remove("sk-host"); el.removeAttribute("aria-busy"); mo.disconnect(); clearTimeout(t); };
    mo.observe(el, { childList: true });
    t = setTimeout(done, TIMEOUT);
  }
})();
