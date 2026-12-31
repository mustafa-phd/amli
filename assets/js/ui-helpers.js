import { focusElementSafely, isNodeInsideContainer, isElementHiddenOrDisabled, BOTTOM_NAV_DOCK_MAX_WIDTH, getNowMs, getComputedStyleSafe, isElementRendered, isBottomNavDocked, escapeHtml } from "./shell-dom.js";
import { coreHooks, state, isExcusedPauseActiveCached, createDefaultTasbihState, DOW_NAMES, EXCUSED_PAUSE_ACTIVE_KEY, OBLIGATORY_PRAYER_IDS, ISO_DATE_KEY_RE, DEFAULT_COLLECTION_ID, FAVORITES_TAG, BOOKMARKS_KEY, COLLECTIONS_KEY, READING_PROGRESS_KEY, STATE_ARABIC_LETTER_RE, readLocalStorageJson, writeLocalStorageJson, isPlainRecord, $, el, ic, announceStatus, formatArCount, AR_DEED_FORMS, AR_REMAINING_FORMS, safeGetStorageItem, safeSetStorageItem, safeRemoveStorageItem, registerStorageCacheResetListener, notifyBackupDataChanged, isSafeObjectKey, createDebouncedStorageWriter } from "./state.js";

const GREGORIAN_MONTHS_AR = Object.freeze([
  "كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران",
  "تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول"
]);

function resolveGregorianParts(dateOrCivil, { utc = false } = {}) {
  if (!dateOrCivil) return null;
  if (dateOrCivil instanceof Date) {
    if (Number.isNaN(dateOrCivil.getTime())) return null;
    return utc
      ? {
          year: dateOrCivil.getUTCFullYear(),
          month: dateOrCivil.getUTCMonth() + 1,
          day: dateOrCivil.getUTCDate(),
          dow: dateOrCivil.getUTCDay()
        }
      : {
          year: dateOrCivil.getFullYear(),
          month: dateOrCivil.getMonth() + 1,
          day: dateOrCivil.getDate(),
          dow: dateOrCivil.getDay()
        };
  }
  if (typeof dateOrCivil === "object") {
    const year = Number(dateOrCivil.year);
    const month = Number(dateOrCivil.month);
    const day = Number(dateOrCivil.day);
    if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null;
    const dow = Number.isInteger(dateOrCivil.dow) ? dateOrCivil.dow : null;
    return { year, month, day, dow };
  }
  return null;
}

function resolveGregorianWithMonth(dateOrCivil, opts = {}) {
  const parts = resolveGregorianParts(dateOrCivil, opts);
  if (!parts) return null;
  return { ...parts, monthName: GREGORIAN_MONTHS_AR[parts.month - 1] || String(parts.month) };
}

function formatGregorianDateAr(dateOrCivil, opts = {}) {
  const parts = resolveGregorianWithMonth(dateOrCivil, opts);
  if (!parts) return "";
  const base = `${parts.day} ${parts.monthName} ${parts.year}`;
  if (opts?.weekday && Number.isInteger(parts.dow) && DOW_NAMES[parts.dow]) {
    return `${DOW_NAMES[parts.dow]}، ${base}`;
  }
  return base;
}

function formatGregorianTimestampAr(dateOrIso) {
  if (!dateOrIso) return "غير محدد";
  const d = dateOrIso instanceof Date ? dateOrIso : new Date(dateOrIso);
  if (Number.isNaN(d.getTime())) return "غير محدد";
  const datePart = formatGregorianDateAr(d);
  const hours24 = d.getHours();
  const period = hours24 >= 12 ? "م" : "ص";
  const hours12 = hours24 % 12 || 12;
  const mins = String(d.getMinutes()).padStart(2, "0");
  return `${datePart}، ${String(hours12).padStart(2, "0")}:${mins} ${period}`;
}

function bindHooks(required = [], optional = []) {
  const out = {};
  for (const k of required) out[k] = (...a) => coreHooks[k](...a);
  for (const k of optional) out[k] = (...a) => coreHooks[k]?.(...a);
  return out;
}

const $$ = (s, r = typeof document !== "undefined" ? document : null) => (r ? Array.from(r.querySelectorAll(s)) : []);

function setHiddenIfChanged(node, hidden) {
  if (!node) return;
  const next = Boolean(hidden);
  if (node.hidden !== next) node.hidden = next;
}

function toggleClassIfChanged(node, cls, force) {
  if (!node || !node.classList) return;
  const next = Boolean(force);
  if (node.classList.contains(cls) !== next) node.classList.toggle(cls, next);
}

function setAttrIfChanged(node, name, value) {
  if (!node) return;
  if (value === null || value === undefined) {
    if (node.getAttribute(name) !== null) node.removeAttribute(name);
    return;
  }
  const str = String(value);
  if (node.getAttribute(name) !== str) node.setAttribute(name, str);
}

function runSafe(fn) {
  try { fn(); } catch {}
}

function getDeedType(it, fallback = "") {
  const raw = it && typeof it.type === "string" ? it.type.trim() : "";
  return raw || fallback;
}

function getCollectionErrorMessage(reason) {
  return reason === "duplicate" ? "يوجد مجموعة بهذا الاسم بالفعل" : "أدخل اسماً للمجموعة";
}

function buildLocationEmptyCard({
  headingTag = "h2",
  title = "",
  desc = "",
  role = "",
  ariaLabel = "",
  actions = []
} = {}) {
  const attrs = { class: "worship-location-empty" };
  if (role) attrs.role = role;
  if (ariaLabel) attrs["aria-label"] = ariaLabel;
  const card = el("div", attrs);
  const actionsHtml = actions
    .map(a => `<button type="button" class="${a.cls || "btn tonal sl"}" id="${a.id}">${ic(a.icon || "location_on", "s18")}<span>${escapeHtml(a.label || "")}</span></button>`)
    .join("");
  card.innerHTML = `<div class="wle-icon" aria-hidden="true">${ic("location_on", "s24")}</div><${headingTag} class="wle-title">${escapeHtml(title)}</${headingTag}><p class="wle-desc">${escapeHtml(desc)}</p><div class="wle-actions">${actionsHtml}</div>`;
  return card;
}

function isOfflineNow() {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

function saveExcusedPauseActive(active) {
  const on = Boolean(active);
  if (on) {
    safeSetStorageItem(EXCUSED_PAUSE_ACTIVE_KEY, "1");
  } else {
    safeRemoveStorageItem(EXCUSED_PAUSE_ACTIVE_KEY);
  }
  notifyBackupDataChanged();
  return on;
}

const RECENT_SEARCHES_KEY = "mafatih_recent_searches_v1";
const RECENT_SEARCHES_MAX_ITEMS = 8;

function normalizeRecentSearchesList(rawArr, normFn = null) {
  if (!Array.isArray(rawArr)) return [];
  const normalize = typeof normFn === "function"
    ? normFn
    : (typeof coreHooks.normArSearch === "function"
        ? coreHooks.normArSearch
        : s => String(s || "").trim().toLowerCase());
  const seen = new Set();
  const out = [];
  for (let i = 0; i < rawArr.length; i++) {
    const q = typeof rawArr[i] === "string" ? rawArr[i].trim() : "";
    const norm = normalize(q);
    if (!q || !norm || seen.has(norm)) continue;
    seen.add(norm);
    out.push(q);
    if (out.length >= RECENT_SEARCHES_MAX_ITEMS) break;
  }
  return out;
}

const STATION_TASBIH_PRESETS = Object.freeze({
  subh: Object.freeze(["zahra"]),
  dhuhr: Object.freeze(["zahra"]),
  asr: Object.freeze(["zahra"]),
  maghrib: Object.freeze(["zahra"]),
  isha: Object.freeze(["zahra"]),
  nafila_asr: Object.freeze(["istighfar70"]),
  layl: Object.freeze(["istighfar70", "afw300", "zahra"])
});

const STATION_TASBIH_LAUNCH_LABELS = Object.freeze({
  zahra: "بدء تسبيح الزهراء",
  istighfar70: "بدء الاستغفار 70 مرة",
  afw300: "بدء «العفو» 300 مرة"
});

function defaultTasbihLaunchResolver(pid) {
  const label = typeof pid === "string" && Object.hasOwn(STATION_TASBIH_LAUNCH_LABELS, pid)
    ? STATION_TASBIH_LAUNCH_LABELS[pid]
    : "";
  return label ? { id: pid, label } : null;
}

function buildTasbihLaunchButtonsHtml(stationId, presetsMapOrResolver, resolveItem) {
  const isDefaultMap = typeof presetsMapOrResolver === "function" || presetsMapOrResolver == null;
  const presetsMap = isDefaultMap ? STATION_TASBIH_PRESETS : presetsMapOrResolver;
  const resolver = typeof presetsMapOrResolver === "function"
    ? presetsMapOrResolver
    : (typeof resolveItem === "function" ? resolveItem : defaultTasbihLaunchResolver);
  const presetIds = typeof stationId === "string" && presetsMap && Object.hasOwn(presetsMap, stationId)
    ? presetsMap[stationId]
    : null;
  if (!presetIds || !presetIds.length) return "";
  return `<div class="tasbih-launch-group">` + presetIds.map(pid => {
    const item = resolver(pid);
    if (!item || !item.label) return "";
    return `<button type="button" class="tasbih-launch-btn sl" data-tasbih-preset="${item.id}" aria-label="${item.label}">${ic("tasbih", "s16")}<span>${item.label}</span></button>`;
  }).join("") + `</div>`;
}

function toPlainObject(map) {
  const out = {};
  if (!map || typeof map !== "object") return out;
  for (const [k, v] of Object.entries(map)) {
    if (isSafeObjectKey(k)) out[k] = v;
  }
  return out;
}

function stripArabicTashkeel(text) {
  return String(text || "").replace(/[\u064B-\u065F\u0670]/g, "");
}

async function copyTextFallback(text) {
  if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    await navigator.clipboard.writeText(text);
    return true;
  }
  return false;
}

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
let cachedMatchMediaFn = null;
let cachedReducedMotionMql = null;
let cachedReducedMotion = false;
let cachedReducedMotionChangeHandler = null;

function detachReducedMotionListener() {
  if (!cachedReducedMotionMql || !cachedReducedMotionChangeHandler) return;
  try {
    if (typeof cachedReducedMotionMql.removeEventListener === "function") {
      cachedReducedMotionMql.removeEventListener("change", cachedReducedMotionChangeHandler);
    }
  } catch {}
  cachedReducedMotionChangeHandler = null;
}

function prefersReducedMotion() {
  try {
    const hasWindowMatchMedia = typeof window !== "undefined" && typeof window.matchMedia === "function";
    const matchMediaFn = hasWindowMatchMedia
      ? window.matchMedia
      : (typeof matchMedia === "function" ? matchMedia : null);
    if (!matchMediaFn) {
      detachReducedMotionListener();
      cachedMatchMediaFn = null;
      cachedReducedMotionMql = null;
      cachedReducedMotion = false;
      return false;
    }
    if (matchMediaFn !== cachedMatchMediaFn || !cachedReducedMotionMql) {
      detachReducedMotionListener();
      cachedMatchMediaFn = matchMediaFn;
      const mql = hasWindowMatchMedia
        ? window.matchMedia(REDUCED_MOTION_QUERY)
        : matchMediaFn(REDUCED_MOTION_QUERY);
      cachedReducedMotionMql = mql || null;
      cachedReducedMotion = Boolean(mql && mql.matches);
      if (mql) {
        const onChange = e => {
          cachedReducedMotion = Boolean(e && typeof e.matches === "boolean" ? e.matches : mql.matches);
        };
        cachedReducedMotionChangeHandler = onChange;
        if (typeof mql.addEventListener === "function") {
          mql.addEventListener("change", onChange);
        }
      }
    }
    return cachedReducedMotion;
  } catch {
    return false;
  }
}

function getFreshCoreStations(now = new Date()) {
  const hasValidator = typeof coreHooks.isWorshipCacheValid === "function";
  let stations = hasValidator && coreHooks.isWorshipCacheValid(now) ? (state.stations || []) : [];
  if (!stations.length && typeof coreHooks.buildWorshipStations === "function") {
    stations = coreHooks.buildWorshipStations(now) || [];
  }
  if (!stations.length && !hasValidator) {
    stations = state.stations || [];
  }
  return stations.filter(s => s && s.isCore);
}

function resolveRelocationFocusTarget(target) {
  const isFocusable = node => Boolean(node && typeof node.focus === "function" && !isElementHiddenOrDisabled(node));
  const raw = typeof target === "function" ? target() : target;
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const candidate = typeof item === "function" ? item() : item;
      if (isFocusable(candidate)) return candidate;
    }
    return null;
  }
  return isFocusable(raw) ? raw : null;
}

function relocateFocusBeforeStateChange(control, target, options = {}) {
  if (!control) return false;
  const force = typeof options === "boolean" ? options : Boolean(options?.force);
  const preventScroll = typeof options === "object" && options !== null && "preventScroll" in options
    ? Boolean(options.preventScroll)
    : true;
  const active = typeof document !== "undefined" ? document.activeElement : null;
  const hasFocus = Boolean(active) && (active === control || (typeof control.contains === "function" && control.contains(active)));
  if (!hasFocus && !force) return false;
  const next = resolveRelocationFocusTarget(target);
  if (!next) return false;
  return focusElementSafely(next, { preventScroll });
}

function normalizeFieldInputs(inputs) {
  if (!inputs) return [];
  return (Array.isArray(inputs) ? inputs : [inputs]).filter(Boolean);
}

function updateDescribedByToken(el, token, add) {
  if (!el || !token || typeof el.getAttribute !== "function" || typeof el.setAttribute !== "function") return;
  const raw = el.getAttribute("aria-describedby");
  if (!add && !raw) return;
  const tokens = String(raw || "").split(/\s+/).filter(t => t && (add || t !== token));
  if (add && !tokens.includes(token)) tokens.push(token);
  if (tokens.length) {
    el.setAttribute("aria-describedby", tokens.join(" "));
  } else if (typeof el.removeAttribute === "function") {
    el.removeAttribute("aria-describedby");
  }
}

function setFieldError(inputs, errorEl, message, options = {}) {
  const msg = message == null ? "" : String(message);
  if (!msg) {
    clearFieldError(inputs, errorEl);
    return;
  }
  const list = normalizeFieldInputs(inputs);
  const errorId = errorEl?.id ? String(errorEl.id) : "";
  if (errorEl) {
    errorEl.textContent = msg;
    errorEl.hidden = false;
  }
  let firstFocusable = null;
  for (const input of list) {
    if (typeof input.setAttribute === "function") {
      input.setAttribute("aria-invalid", "true");
    }
    if (errorId) updateDescribedByToken(input, errorId, true);
    if (!firstFocusable && typeof input.focus === "function" && !isElementHiddenOrDisabled(input)) {
      firstFocusable = input;
    }
  }
  if (options?.focus && firstFocusable) {
    focusElementSafely(firstFocusable, { preventScroll: Boolean(options.preventScroll) });
  }
  if (options?.announce) {
    announceStatus(msg);
  }
}

function clearFieldError(inputs, errorEl) {
  const list = normalizeFieldInputs(inputs);
  const errorId = errorEl?.id ? String(errorEl.id) : "";
  if (errorEl) {
    errorEl.textContent = "";
    errorEl.hidden = true;
  }
  for (const input of list) {
    if (typeof input.removeAttribute === "function") {
      input.removeAttribute("aria-invalid");
    }
    if (errorId) updateDescribedByToken(input, errorId, false);
  }
}

function hideAndMoveFocus(control, target, forceOrOptions = false) {
  if (!control) return;
  const opts = typeof forceOrOptions === "boolean"
    ? { force: forceOrOptions, preventScroll: true }
    : (forceOrOptions || {});
  relocateFocusBeforeStateChange(control, target, opts);
  control.hidden = true;
}

function bindTablistKeyboard(tablistEl, tabsOrGetter, onActivate) {
  if (!tablistEl || typeof onActivate !== "function") return;
  const handler = e => {
    const key = e?.key;
    if (key !== "ArrowLeft" && key !== "ArrowRight" && key !== "Home" && key !== "End") return;
    const rawTabs = typeof tabsOrGetter === "function" ? tabsOrGetter() : tabsOrGetter;
    const tabs = Array.isArray(rawTabs) ? rawTabs.filter(Boolean) : [];
    if (tabs.length < 2) return;
    const currentIdx = Math.max(
      0,
      tabs.findIndex(t => t === document.activeElement || t.getAttribute?.("aria-selected") === "true")
    );
    const isRtl =
      (typeof document !== "undefined" && document.documentElement?.dir === "rtl") ||
      tablistEl.dir === "rtl";
    let nextIdx;
    if (key === "Home") {
      nextIdx = 0;
    } else if (key === "End") {
      nextIdx = tabs.length - 1;
    } else {
      const step = key === "ArrowLeft" ? (isRtl ? 1 : -1) : (isRtl ? -1 : 1);
      nextIdx = (currentIdx + step + tabs.length) % tabs.length;
    }
    if (typeof e.preventDefault === "function") e.preventDefault();
    const nextTab = tabs[nextIdx];
    if (nextTab) onActivate(nextTab, nextIdx);
  };
  if (typeof tablistEl.addEventListener === "function") {
    tablistEl.addEventListener("keydown", handler);
  } else {
    tablistEl.onkeydown = handler;
  }
}

function bindSearchInputWithClear({
  input,
  clearBtn,
  getClearBtn = null,
  trimForClear = true,
  hideClearWithFocus = false,
  stopClearPropagation = false,
  onFocus = null,
  onInput = null,
  onClear = null
} = {}) {
  const resolveClearBtn = () => (typeof getClearBtn === "function" ? getClearBtn() : clearBtn);
  if (input) {
    if (typeof onFocus === "function") input.onfocus = onFocus;
    input.oninput = e => {
      const value = e && e.target ? String(e.target.value || "") : String(input.value || "");
      const hasQuery = Boolean(trimForClear ? value.trim() : value);
      const btn = resolveClearBtn();
      if (btn) {
        if (!hasQuery && hideClearWithFocus) hideAndMoveFocus(btn, input);
        else setHiddenIfChanged(btn, !hasQuery);
      }
      if (typeof onInput === "function") onInput(value, e);
    };
  }
  const btn = resolveClearBtn();
  if (btn) {
    btn.onclick = e => {
      if (stopClearPropagation && e) e.stopPropagation();
      if (input) input.value = "";
      if (hideClearWithFocus) hideAndMoveFocus(btn, input, true);
      else {
        setHiddenIfChanged(btn, true);
        if (input && typeof input.focus === "function") input.focus();
      }
      if (typeof onClear === "function") onClear(e);
    };
  }
}

function bindTwoTabController({
  tabsBar,
  tabs,
  panels,
  keys = ["first", "second"],
  onSwitch = null,
  bindClick = true,
  useAddEventListener = false
} = {}) {
  const resolveList = listOrGetter => (typeof listOrGetter === "function" ? listOrGetter() : listOrGetter) || [];
  const resolveKey = key => (key === keys[1] ? keys[1] : keys[0]);
  const sync = activeKey => {
    const k = resolveKey(activeKey);
    const isFirst = k === keys[0];
    const [tabA, tabB] = resolveList(tabs);
    const [panelA, panelB] = resolveList(panels);
    for (const [tab, active] of [[tabA, isFirst], [tabB, !isFirst]]) {
      if (!tab) continue;
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
    }
    if (panelA) panelA.hidden = !isFirst;
    if (panelB) panelB.hidden = isFirst;
    return k;
  };
  const activate = (nextKey, opts = {}) => {
    const k = sync(nextKey);
    if (typeof onSwitch === "function") onSwitch(k, opts);
    if (opts.focusTab) {
      const [tabA, tabB] = resolveList(tabs);
      const target = k === keys[0] ? tabA : tabB;
      if (target && typeof target.focus === "function") target.focus();
    }
    return k;
  };
  const bind = (bar = tabsBar) => {
    if (bindClick) {
      const [tabA, tabB] = resolveList(tabs);
      const attach = (el, key) => {
        if (!el) return;
        if (useAddEventListener && typeof el.addEventListener === "function") el.addEventListener("click", () => activate(key));
        else el.onclick = () => activate(key);
      };
      attach(tabA, keys[0]);
      attach(tabB, keys[1]);
    }
    if (bar) {
      bindTablistKeyboard(bar, () => resolveList(tabs), (_tab, idx) => {
        activate(idx === 1 ? keys[1] : keys[0], { focusTab: true });
      });
    }
  };
  if (tabsBar) bind(tabsBar);
  return { sync, activate, bind };
}

function bindBoundedTextFileInput(inputEl, {
  maxBytes,
  onOversize,
  onText,
  onError,
  onBeforeRead = null,
  resetValue = false,
  useAddEventListener = false
} = {}) {
  if (!inputEl) return;
  const handler = async e => {
    const file = e?.target?.files?.[0];
    if (!file) return;
    if (typeof onBeforeRead === "function") onBeforeRead(file);
    try {
      if (Number.isFinite(maxBytes) && typeof file.size === "number" && file.size > maxBytes) {
        if (typeof onOversize === "function") onOversize(file);
        return;
      }
      const text = await file.text();
      if (typeof onText === "function") await onText(text, file);
    } catch (err) {
      if (typeof onError === "function") onError(err, file);
    } finally {
      if (resetValue) inputEl.value = "";
    }
  };
  if (useAddEventListener && typeof inputEl.addEventListener === "function") {
    inputEl.addEventListener("change", handler);
  } else {
    inputEl.onchange = handler;
  }
}

export function renderDataPending(box) {
  if (!box) return;
  box.innerHTML = "";
  const wrap = document.createElement("div");
  wrap.className = "data-status-card" + (state.dataError ? " is-error" : "");
  wrap.setAttribute("role", state.dataError ? "alert" : "status");
  const p = document.createElement("p");
  p.className = "data-status-text";
  if (state.dataError) {
    p.innerHTML = `${ic("refresh", "s18")}<span>تعذر تحميل بيانات إعمالي. تحقق من الاتصال ثم أعد المحاولة.</span>`;
    wrap.appendChild(p);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn tonal sl";
    btn.textContent = "إعادة المحاولة";
    btn.onclick = () => coreHooks.retryLoadCatalog?.();
    wrap.appendChild(btn);
  } else {
    p.innerHTML = `${ic("schedule", "s18")}<span>جارٍ تحميل الأعمال والمناسبات...</span>`;
    wrap.appendChild(p);
  }
  box.appendChild(wrap);
}

const RAPID_KEYBOARD_NAV_MS = 250;
const POINTER_SUPPRESS_MS = 500;
const FLOATING_OBSTACLE_IDS = ["tasbihFab", "readerTasbihFab", "readerScrollTopBtn", "adhanBanner"];
const FOCUS_NAV_KEYS = new Set([
  "Tab",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown"
]);
const IGNORED_FOCUS_CONTAINERS = "#appBar, #bottomNav, #stickyClockBar, #modalRoot, #readerHeader, #readerGuideSheet, #readerCollectionSheet, #tasbihModalRoot, #tasbihResetModalRoot, #tasbihCustomModalRoot, #tasbihDeleteModalRoot, #adhanBanner";

const focusGuardState = {
  initialized: false,
  lastInputWasKeyboard: false,
  lastKeyboardEventAt: 0,
  lastPointerEventAt: 0,
  isRapidKeyboardNav: false
};

function matchesFocusVisible(el) {
  if (!el || typeof el.matches !== "function") return false;
  try {
    return el.matches(":focus-visible");
  } catch {
    return false;
  }
}

function readFocusSafeGap() {
  const style = typeof document !== "undefined" ? getComputedStyleSafe(document.documentElement) : null;
  if (!style) return 16;
  const parsed = Number.parseFloat(style.getPropertyValue("--focus-safe-gap"));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 16;
}

function getFocusedTargetBounds(target) {
  const rect = target.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return null;
  let top = rect.top;
  let bottom = rect.bottom;
  let left = rect.left;
  let right = rect.right;
  const swWrap = typeof target.closest === "function" ? target.closest(".sw") : null;
  if (swWrap) {
    const swRect = swWrap.getBoundingClientRect();
    if (swRect.width > 0 || swRect.height > 0) {
      top = Math.min(top, swRect.top);
      bottom = Math.max(bottom, swRect.bottom);
      left = Math.min(left, swRect.left);
      right = Math.max(right, swRect.right);
    }
  }
  return { top, bottom, left, right, height: bottom - top };
}

function isFloatingObstacleVisible(el) {
  if (!el || el.hidden) return false;
  const style = getComputedStyleSafe(el);
  if (!style || style.display === "none" || style.visibility === "hidden" || style.pointerEvents === "none") return false;
  const opacity = Number.parseFloat(style.opacity);
  return !(Number.isFinite(opacity) && opacity <= 0.01);
}

function getObstacleBounds(targetBounds = null, targetEl = null) {
  const viewportHeight = (window.visualViewport && window.visualViewport.height) || window.innerHeight || 0;
  let topBound = 0;

  const appBar = document.getElementById("appBar") || document.getElementById("readerHeader");
  let appBarBottom = 0;
  if (appBar && isElementRendered(appBar)) {
    const r = appBar.getBoundingClientRect();
    if (r.height > 0) {
      appBarBottom = Math.max(0, r.bottom);
      topBound = Math.max(topBound, appBarBottom);
    }
  }

  const stickyClockBar = document.getElementById("stickyClockBar");
  if (stickyClockBar && stickyClockBar.classList.contains("is-visible") && isElementRendered(stickyClockBar)) {
    const r = stickyClockBar.getBoundingClientRect();
    const h = stickyClockBar.offsetHeight || r.height || 0;
    if (h > 0) {
      topBound = Math.max(topBound, r.bottom, appBarBottom + h);
    }
  }

  let bottomBound = viewportHeight;
  const bottomNav = document.getElementById("bottomNav");
  if (isBottomNavDocked(bottomNav)) {
    const r = bottomNav.getBoundingClientRect();
    if (r.height > 0 && r.top > 0 && r.top < viewportHeight) {
      bottomBound = Math.min(bottomBound, r.top);
    }
  }

  const isNarrowViewport = typeof window !== "undefined" && window.innerWidth <= BOTTOM_NAV_DOCK_MAX_WIDTH;
  for (const id of FLOATING_OBSTACLE_IDS) {
    const fab = document.getElementById(id);
    if (!fab || fab === targetEl || (targetEl && isNodeInsideContainer(fab, targetEl))) continue;
    if (!isFloatingObstacleVisible(fab)) continue;
    const r = fab.getBoundingClientRect();
    if (r.height <= 0 || r.width <= 0 || r.top <= 0 || r.top >= viewportHeight) continue;
    const overlapsHorizontally = !targetBounds || (targetBounds.left < r.right + 8 && targetBounds.right > r.left - 8);
    if (isNarrowViewport || overlapsHorizontally) {
      bottomBound = Math.min(bottomBound, r.top);
    }
  }

  return { topBound, bottomBound };
}

function scrollWindowVertical(deltaY, useInstant) {
  if (typeof window === "undefined" || typeof window.scrollBy !== "function") return;
  if (useInstant) {
    const root = document.documentElement;
    const prevScrollBehavior = root ? root.style.scrollBehavior : "";
    if (root) root.style.scrollBehavior = "auto";
    try {
      window.scrollBy({ top: deltaY, behavior: "auto" });
    } finally {
      if (root) root.style.scrollBehavior = prevScrollBehavior;
    }
    return;
  }
  window.scrollBy({ top: deltaY, behavior: "smooth" });
}

function ensureFocusedElementClear(target) {
  if (!target || typeof Element === "undefined" || !(target instanceof Element)) return;
  if (target.closest(IGNORED_FOCUS_CONTAINERS)) return;
  if (!target.closest("main.wrap, main.reader-scroll")) return;

  const bounds = getFocusedTargetBounds(target);
  if (!bounds) return;

  const { topBound, bottomBound } = getObstacleBounds(bounds, target);
  const safeGap = readFocusSafeGap();
  const safeTop = topBound + safeGap;
  const safeBottom = bottomBound - safeGap;
  if (safeBottom <= safeTop) return;

  let deltaY = 0;
  if (bounds.top < safeTop) {
    deltaY = bounds.top - safeTop;
  } else if (bounds.bottom > safeBottom) {
    deltaY = bounds.bottom - safeBottom;
  }

  if (Math.abs(deltaY) <= 1) return;

  const useInstant = prefersReducedMotion() || focusGuardState.isRapidKeyboardNav;
  scrollWindowVertical(deltaY, useInstant);
}

export function initFocusScrollGuard(initialKeyEvent = null) {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  if (focusGuardState.initialized) return;
  focusGuardState.initialized = true;

  const markPointerInput = () => {
    focusGuardState.lastInputWasKeyboard = false;
    focusGuardState.isRapidKeyboardNav = false;
    focusGuardState.lastPointerEventAt = getNowMs();
  };

  for (const evt of ["pointerdown", "mousedown", "touchstart"]) {
    document.addEventListener(evt, markPointerInput, { capture: true, passive: true });
  }

  const handleNavKey = e => {
    if (!e || !FOCUS_NAV_KEYS.has(e.key)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const now = getNowMs();
    focusGuardState.isRapidKeyboardNav =
      focusGuardState.lastKeyboardEventAt > 0 && now - focusGuardState.lastKeyboardEventAt < RAPID_KEYBOARD_NAV_MS;
    focusGuardState.lastKeyboardEventAt = now;
    focusGuardState.lastInputWasKeyboard = true;
  };

  document.addEventListener("keydown", handleNavKey, true);
  if (initialKeyEvent) handleNavKey(initialKeyEvent);

  document.addEventListener("focusin", e => {
    const target = e && e.target;
    if (!target || typeof Element === "undefined" || !(target instanceof Element)) return;
    const now = getNowMs();
    const isRecentPointer =
      !focusGuardState.lastInputWasKeyboard &&
      focusGuardState.lastPointerEventAt > 0 &&
      now - focusGuardState.lastPointerEventAt < POINTER_SUPPRESS_MS;
    if (isRecentPointer) return;
    if (!focusGuardState.lastInputWasKeyboard && !matchesFocusVisible(target)) return;
    ensureFocusedElementClear(target);
  }, true);
}

export function escapeAttrVal(val) {
  const s = String(val);
  return typeof CSS !== "undefined" && typeof CSS.escape === "function"
    ? CSS.escape(s)
    : s.replace(/["\\]/g, "\\$&");
}

export function escapeIdSelector(val) {
  const s = String(val);
  return typeof CSS !== "undefined" && typeof CSS.escape === "function"
    ? CSS.escape(s)
    : s.replace(/[^a-zA-Z0-9_-]/g, "\\$&");
}

export function preserveFocusAcrossRender(container, renderFn, options = {}) {
  if (typeof renderFn !== "function") return;
  if (!container || typeof document === "undefined") {
    renderFn();
    return;
  }

  const prevActive = document.activeElement;
  const wasInside =
    Boolean(prevActive) &&
    prevActive !== document.body &&
    prevActive !== document.documentElement &&
    isNodeInsideContainer(container, prevActive);

  if (!wasInside) {
    renderFn();
    return;
  }

  const { getFocusKey, resolveTarget, getFallbackTarget } = options || {};
  const focusKey = typeof getFocusKey === "function"
    ? getFocusKey(prevActive)
    : (prevActive.id || null);

  renderFn();

  const curActive = document.activeElement;
  const isDisconnected = prevActive.isConnected === false;
  const prevUnusable = isElementHiddenOrDisabled(prevActive);
  const focusDropped =
    !curActive ||
    curActive === document.body ||
    curActive === document.documentElement ||
    !isNodeInsideContainer(container, curActive) ||
    isElementHiddenOrDisabled(curActive);

  if (!isDisconnected && !prevUnusable && !focusDropped) return;

  let nextTarget = null;
  if (focusKey != null && focusKey !== "") {
    if (typeof resolveTarget === "function") {
      nextTarget = resolveTarget(focusKey, container);
    } else if (typeof document.getElementById === "function") {
      const byId = document.getElementById(focusKey);
      if (byId && isNodeInsideContainer(container, byId)) {
        nextTarget = byId;
      }
    }
    if (!nextTarget && typeof container.querySelector === "function") {
      try {
        nextTarget = container.querySelector(`#${escapeIdSelector(focusKey)}`);
      } catch {}
    }
  }

  if (nextTarget && isElementHiddenOrDisabled(nextTarget)) {
    nextTarget = null;
  }

  if (!nextTarget && typeof getFallbackTarget === "function") {
    const fallback = getFallbackTarget(container, { focusKey, prevActive });
    if (fallback && !isElementHiddenOrDisabled(fallback)) {
      nextTarget = fallback;
    }
  }

  focusElementSafely(nextTarget);
}

export function buildEmptyStateNode(options = {}) {
  const {
    tag = "div",
    className = "",
    message = "",
    messageTag = "span",
    messageClassName = "",
    actionLabel = "",
    actionClassName = "btn tonal sl btn-sm w-drawer-reset-btn",
    actionId = "",
    onAction = null
  } = options || {};

  const wrap = document.createElement(tag);
  if (className) wrap.className = className;

  const msgEl = document.createElement(messageTag);
  if (messageClassName) msgEl.className = messageClassName;
  msgEl.textContent = message;
  wrap.appendChild(msgEl);

  if (actionLabel && typeof onAction === "function") {
    const actionBtn = document.createElement("button");
    actionBtn.type = "button";
    if (actionClassName) actionBtn.className = actionClassName;
    if (actionId) actionBtn.id = actionId;
    actionBtn.textContent = actionLabel;
    actionBtn.onclick = onAction;
    wrap.appendChild(actionBtn);
  }

  return wrap;
}

export function markElementBound(el, key = "bound") {
  if (!el || el.dataset?.[key] === "1") return false;
  if (el.dataset) el.dataset[key] = "1";
  return true;
}

export function bindEl(selector, prop, handler, { onceKey = "" } = {}) {
  const target = typeof selector === "string" ? $(selector) : selector;
  if (!target) return null;
  if (onceKey && !markElementBound(target, onceKey)) return target;
  target[prop] = handler;
  return target;
}

export function bindClick(selector, handler, options) {
  return bindEl(selector, "onclick", handler, options);
}

export function syncBoundStepperFocus(container, options = {}) {
  const { decBtn = null, incBtn = null, decDisabled = false, incDisabled = false, fallbackEl = null, onUpdate = null } = options || {};
  const apply = () => {
    if (decBtn) decBtn.disabled = Boolean(decDisabled);
    if (incBtn) incBtn.disabled = Boolean(incDisabled);
    if (typeof onUpdate === "function") onUpdate();
  };
  const pickFallback = () => {
    if (decBtn && !isElementHiddenOrDisabled(decBtn)) return decBtn;
    if (incBtn && !isElementHiddenOrDisabled(incBtn)) return incBtn;
    if (fallbackEl && !isElementHiddenOrDisabled(fallbackEl)) return fallbackEl;
    return null;
  };
  if (container && typeof document !== "undefined") {
    preserveFocusAcrossRender(container, apply, { getFallbackTarget: pickFallback });
    return;
  }
  const prevActive = typeof document !== "undefined" ? document.activeElement : null;
  const wasOnStepper = Boolean(prevActive && (prevActive === decBtn || prevActive === incBtn));
  apply();
  if (wasOnStepper && isElementHiddenOrDisabled(prevActive)) {
    focusElementSafely(pickFallback());
  }
}

function syncChecklistAccordionSteps(container, isStepChecked) {
  if (!container || typeof isStepChecked !== "function") return;
  $$(".acc-item[data-step-index]", container).forEach(item => {
    const idx = parseInt(item.dataset.stepIndex, 10);
    const checked = Boolean(isStepChecked(idx));
    item.classList.toggle("step-done", checked);
    const chk = $(".acc-check", item);
    if (chk) {
      chk.setAttribute("aria-checked", String(checked));
      const box = $(".step-box", chk);
      if (box) box.innerHTML = checked ? ic("check", "s16") : "";
    }
  });
}

export function syncPaginatedDeedFooter({
  footerEl = null,
  countEl = null,
  moreBtn = null,
  shownCount = 0,
  totalCount = 0,
  alwaysShowOf = false,
  focusTargetOnHide = null,
  useHideAndMoveFocus = false
} = {}) {
  if (footerEl) {
    footerEl.hidden = false;
  }
  if (countEl) {
    countEl.textContent = (alwaysShowOf || shownCount < totalCount)
      ? `عرض ${shownCount} من ${formatArCount(totalCount, AR_DEED_FORMS.oblique)}`
      : formatArCount(totalCount, AR_DEED_FORMS.nominative);
  }
  if (moreBtn) {
    const remaining = totalCount - shownCount;
    if (remaining > 0) {
      moreBtn.textContent = `عرض المزيد (${formatArCount(remaining, AR_REMAINING_FORMS)})`;
      moreBtn.hidden = false;
    } else if (useHideAndMoveFocus) {
      hideAndMoveFocus(moreBtn, focusTargetOnHide);
    } else {
      moreBtn.hidden = true;
      focusElementSafely(focusTargetOnHide);
    }
  }
}

const AR_EXTRA_DEED_FORMS = Object.freeze({
  one: "عمل إضافي واحد",
  two: "عملين إضافيين",
  few: "أعمال إضافية",
  many: "عملاً إضافياً",
  other: "عمل إضافي"
});

export function syncPaginatedLoadMore({
  footerEl = null,
  countEl = null,
  moreBtn = null,
  shownCount = 0,
  totalCount = 0,
  addedCount = 0,
  alwaysShowOf = false,
  focusTarget = null,
  focusTargetOnHide = focusTarget,
  useHideAndMoveFocus = false,
  removeFooterWhenDone = false,
  itemForms = AR_EXTRA_DEED_FORMS
} = {}) {
  syncPaginatedDeedFooter({
    footerEl,
    countEl,
    moreBtn,
    shownCount,
    totalCount,
    alwaysShowOf,
    focusTargetOnHide,
    useHideAndMoveFocus
  });
  if (removeFooterWhenDone && footerEl && shownCount >= totalCount) {
    footerEl.remove();
  } else if (focusTarget) {
    focusElementSafely(focusTarget);
  }
  if (addedCount > 0) {
    announceStatus(`تم تحميل ${formatArCount(addedCount, itemForms)}، يُعرض الآن ${shownCount} من ${totalCount}`);
  }
}

function bindChecklistAccordionToggles(container) {
  if (!container) return;
  $$(".acc-toggle", container).forEach(btn => {
    btn.onclick = () => {
      const item = btn.closest(".acc-item");
      if (!item) return;
      const isOpen = item.classList.toggle("open");
      btn.setAttribute("aria-expanded", String(isOpen));
    };
  });
}

export function syncChecklistProgressUI(container, { checkedCount, totalSteps, isStepChecked, progTextFallback = null } = {}) {
  if (!container) return;
  const progText = $(".dlg-prog-text", container) || progTextFallback;
  if (progText) progText.textContent = `${checkedCount}/${totalSteps}`;
  syncChecklistAccordionSteps(container, isStepChecked);
}

export function bindChecklistStepHandlers(container, { isPreview = false, onToggleStep } = {}) {
  if (!container) return;
  bindChecklistAccordionToggles(container);
  $$(".acc-check", container).forEach(btn => {
    if (isPreview) {
      btn.disabled = true;
      btn.setAttribute("aria-disabled", "true");
      btn.onclick = null;
    } else {
      btn.disabled = false;
      btn.removeAttribute("aria-disabled");
      btn.onclick = () => {
        const stepIndex = parseInt(btn.dataset.stepIndex, 10);
        if (Number.isNaN(stepIndex)) return;
        onToggleStep?.(stepIndex, btn);
      };
    }
  });
}

export function createDismissibleDropdown({
  getTrigger,
  getPanel,
  getContainer = null,
  onBeforeOpen = null,
  onAfterOpen = null,
  onAfterClose = null,
  focusTrigger = null,
  handleDocumentEscape = false
} = {}) {
  let globalBound = false;
  const isOpen = () => {
    const panel = getPanel?.();
    return Boolean(panel && !panel.hidden);
  };
  const close = ({ restoreFocus = false } = {}) => {
    const panel = getPanel?.();
    const trigger = getTrigger?.();
    const wasOpen = Boolean(panel && !panel.hidden);
    if (panel) panel.hidden = true;
    if (trigger) trigger.setAttribute("aria-expanded", "false");
    onAfterClose?.(wasOpen);
    if (wasOpen && restoreFocus && trigger && !trigger.hidden) {
      if (typeof focusTrigger === "function") focusTrigger(trigger);
      else trigger.focus?.();
    }
    return wasOpen;
  };
  const open = () => {
    const panel = getPanel?.();
    const trigger = getTrigger?.();
    if (!panel || !trigger || trigger.hidden) return false;
    onBeforeOpen?.(panel, trigger);
    panel.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    onAfterOpen?.(panel, trigger);
    return true;
  };
  const toggle = ({ restoreFocusOnClose = false } = {}) => {
    if (isOpen()) {
      close({ restoreFocus: restoreFocusOnClose });
      return false;
    }
    return open();
  };
  const bindEscapeOn = (node, { onlyWhenOpen = false } = {}) => {
    if (!node || typeof node.addEventListener !== "function" || node.dataset?.dismissEscBound === "1") return;
    if (node.dataset) node.dataset.dismissEscBound = "1";
    node.addEventListener("keydown", e => {
      if (e.key !== "Escape") return;
      if (onlyWhenOpen && !isOpen()) return;
      e.preventDefault();
      e.stopPropagation();
      close({ restoreFocus: true });
    });
  };
  const bindGlobalDismiss = () => {
    if (globalBound || typeof document === "undefined" || typeof document.addEventListener !== "function") return;
    globalBound = true;
    const onOutside = e => {
      if (!isOpen()) return;
      const container = getContainer?.();
      if (container && e?.target && typeof container.contains === "function" && container.contains(e.target)) return;
      close({ restoreFocus: false });
    };
    document.addEventListener("click", onOutside);
    document.addEventListener("focusin", onOutside);
    if (handleDocumentEscape) {
      document.addEventListener("keydown", e => {
        if (e.key !== "Escape" || !isOpen()) return;
        close({ restoreFocus: true });
      });
    }
  };
  return { isOpen, open, close, toggle, bindEscapeOn, bindGlobalDismiss };
}

// Qada ledger schema, normalization, and totals helpers (merged from qada-schema.js).
const QADA_CATEGORY_IDS = ["subh", "dhuhr", "asr", "maghrib", "isha", "ayat", "fasting"];
const QADA_CATEGORY_SET = new Set(QADA_CATEGORY_IDS);
const QADA_RECENT_LOG_MAX = 20;
const QADA_MAX_RECONCILED_DATES = 120;
const QADA_DAILY_PACE_MIN = 1;
const QADA_DAILY_PACE_MAX = 5;
const QADA_MAX_COUNT = 1000000;
const QADA_AUTO_ACCRUAL_MAX_DAYS = 7;

function isSafeQadaInt(val) {
  return Number.isInteger(val) && val >= 0 && val <= QADA_MAX_COUNT;
}

function isValidQadaPace(val) {
  return Number.isInteger(val) && val >= QADA_DAILY_PACE_MIN && val <= QADA_DAILY_PACE_MAX;
}

function clampQadaInt(val, max = QADA_MAX_COUNT) {
  if (val === "" || val === null || val === undefined || typeof val === "boolean") return 0;
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.min(max, Math.floor(num));
}

function cloneQadaMap(src) {
  const out = {};
  for (const cat of QADA_CATEGORY_IDS) {
    const v = src?.[cat];
    out[cat] = Number.isInteger(v) && v >= 0 ? Math.min(QADA_MAX_COUNT, v) : 0;
  }
  return out;
}

function createDefaultQadaLedger() {
  const counts = {};
  const baselines = {};
  for (const id of QADA_CATEGORY_IDS) {
    counts[id] = 0;
    baselines[id] = 0;
  }
  return {
    counts,
    baselines,
    dailyPace: 1,
    recentLog: [],
    autoAccrualEnabled: false,
    lastReconciledDate: "",
    reconciledDates: []
  };
}

function isQadaValidHijriKey(key) {
  if (typeof coreHooks.isValidHijriDateKey === "function") return coreHooks.isValidHijriDateKey(key);
  const str = String(key || "");
  return ISO_DATE_KEY_RE.test(str) && Number(str.slice(0, 4)) < 1900;
}

function sanitizeQadaLogEntry(entry) {
  if (!isPlainRecord(entry)) return null;
  const out = {
    type: typeof entry.type === "string" ? entry.type : "step",
    at: typeof entry.at === "string" ? entry.at : new Date().toISOString(),
    prevCounts: cloneQadaMap(entry.prevCounts),
    prevBaselines: cloneQadaMap(entry.prevBaselines),
    prevDailyPace: isValidQadaPace(entry.prevDailyPace) ? entry.prevDailyPace : 1
  };
  if (typeof entry.category === "string" && QADA_CATEGORY_SET.has(entry.category)) {
    out.category = entry.category;
  }
  if (Number.isInteger(entry.delta)) {
    out.delta = entry.delta;
  }
  if (Number.isInteger(entry.prayerDays) && entry.prayerDays >= 0) {
    out.prayerDays = entry.prayerDays;
  }
  if (Number.isInteger(entry.fastingDays) && entry.fastingDays >= 0) {
    out.fastingDays = entry.fastingDays;
  }
  return out;
}

function normalizeQadaLedger(raw) {
  const base = createDefaultQadaLedger();
  if (!isPlainRecord(raw)) return base;
  const srcCounts = isPlainRecord(raw.counts) ? raw.counts : raw;
  const srcBaselines = isPlainRecord(raw.baselines) ? raw.baselines : null;
  for (const id of QADA_CATEGORY_IDS) {
    base.counts[id] = clampQadaInt(srcCounts[id]);
    base.baselines[id] = srcBaselines ? clampQadaInt(srcBaselines[id]) : 0;
  }
  if (isValidQadaPace(raw.dailyPace)) {
    base.dailyPace = raw.dailyPace;
  }
  if (Array.isArray(raw.recentLog)) {
    base.recentLog = raw.recentLog.map(sanitizeQadaLogEntry).filter(Boolean).slice(-QADA_RECENT_LOG_MAX);
  }
  base.autoAccrualEnabled = raw.autoAccrualEnabled === true;
  base.lastReconciledDate = isQadaValidHijriKey(raw.lastReconciledDate) ? String(raw.lastReconciledDate) : "";
  const recSet = new Set();
  if (Array.isArray(raw.reconciledDates)) {
    for (const k of raw.reconciledDates) {
      if (isQadaValidHijriKey(k)) recSet.add(String(k));
    }
  }
  if (base.lastReconciledDate) recSet.add(base.lastReconciledDate);
  base.reconciledDates = Array.from(recSet).sort().slice(-QADA_MAX_RECONCILED_DATES);
  if (base.reconciledDates.length) {
    const latestRec = base.reconciledDates[base.reconciledDates.length - 1];
    if (!base.lastReconciledDate || latestRec > base.lastReconciledDate) {
      base.lastReconciledDate = latestRec;
    }
  }
  return base;
}

function getQadaTotals(ledger = state.qadaLedger) {
  const norm = normalizeQadaLedger(ledger);
  const dailyPrayersTotal = OBLIGATORY_PRAYER_IDS.reduce((sum, id) => sum + (norm.counts[id] || 0), 0);
  const ayatTotal = norm.counts.ayat || 0;
  const prayersTotal = dailyPrayersTotal + ayatTotal;
  const fastingTotal = norm.counts.fasting || 0;
  return {
    dailyPrayersTotal,
    ayatTotal,
    prayersTotal,
    fastingTotal,
    grandTotal: prayersTotal + fastingTotal
  };
}

function getQadaTotalCount(ledger = state.qadaLedger) {
  return getQadaTotals(ledger).grandTotal;
}

coreHooks.normalizeQadaLedger = normalizeQadaLedger;

// Saved deed metadata cache for bookmarks & collections (merged from saved-deed-meta.js).
const SAVED_DEED_META_KEY = "mafatih_saved_deed_meta_v1";

let _savedDeedMetaRaw = null;
let _savedDeedMetaParsed = null;

const _savedDeedMetaWriter = createDebouncedStorageWriter({
  key: SAVED_DEED_META_KEY,
  delayMs: 250,
  flushOnPageHide: true,
  onFlush: () => {
    if (_savedDeedMetaParsed) {
      writeSavedDeedMetaCache(_savedDeedMetaParsed, { alreadyNormalized: true });
    }
  }
});

function resetSavedDeedMetaCache() {
  _savedDeedMetaWriter.clear();
  _savedDeedMetaWriter.setDirty(false);
  _savedDeedMetaRaw = null;
  _savedDeedMetaParsed = null;
}

registerStorageCacheResetListener(key => {
  if (key === null || key === SAVED_DEED_META_KEY) {
    resetSavedDeedMetaCache();
  }
});

function commitSavedDeedMetaCache(raw, clean) {
  _savedDeedMetaRaw = raw;
  const nextCache = Object.create(null);
  if (clean) Object.assign(nextCache, clean);
  _savedDeedMetaParsed = nextCache;
}

const SAVED_DEED_META_FIELDS = Object.freeze([
  { key: "id", kind: "positiveInt", required: true },
  { key: "title", kind: "trimString", required: true },
  { key: "type", kind: "rawString" },
  { key: "book", kind: "rawString" },
  { key: "main", kind: "rawString" },
  { key: "category", kind: "trimString" },
  { key: "about", kind: "trimString" },
  { key: "recurrence", kind: "trimString" },
  { key: "temporal", kind: "trimString" },
  { key: "tags", kind: "stringArray" },
  { key: "entry_kind", kind: "rawString" },
  { key: "requires_wudu", kind: "boolean" },
  { key: "canonical_id", kind: "positiveInt" }
]);

function normalizeSavedDeedMetaField(kind, raw) {
  switch (kind) {
    case "positiveInt": {
      const n = Number(raw);
      return Number.isInteger(n) && n > 0 ? n : undefined;
    }
    case "rawString":
      return typeof raw === "string" && raw ? raw : undefined;
    case "trimString": {
      if (typeof raw !== "string") return undefined;
      const trimmed = raw.trim();
      return trimmed || undefined;
    }
    case "stringArray": {
      if (!Array.isArray(raw)) return undefined;
      const out = [];
      for (let i = 0; i < raw.length; i++) {
        const val = typeof raw[i] === "string" ? raw[i].trim() : "";
        if (val) out.push(val);
      }
      return out.length ? out : undefined;
    }
    case "boolean":
      return typeof raw === "boolean" ? raw : undefined;
    default:
      return undefined;
  }
}

function pickSavedDeedMeta(item) {
  if (!item || typeof item !== "object") return null;
  const out = {};
  for (let i = 0; i < SAVED_DEED_META_FIELDS.length; i++) {
    const { key, kind, required } = SAVED_DEED_META_FIELDS[i];
    const val = normalizeSavedDeedMetaField(kind, item[key]);
    if (val === undefined) {
      if (required) return null;
      continue;
    }
    out[key] = val;
  }
  return out;
}

function readSavedDeedMetaCache() {
  const raw = safeGetStorageItem(SAVED_DEED_META_KEY);
  if (_savedDeedMetaWriter.isDirty() && _savedDeedMetaParsed) return _savedDeedMetaParsed;
  if (raw === _savedDeedMetaRaw && _savedDeedMetaParsed) return _savedDeedMetaParsed;
  _savedDeedMetaRaw = raw;
  const out = Object.create(null);
  if (!raw) {
    _savedDeedMetaParsed = out;
    return out;
  }
  try {
    const parsed = JSON.parse(raw);
    if (isPlainRecord(parsed)) {
      for (const [key, val] of Object.entries(parsed)) {
        if (!isSafeObjectKey(key)) continue;
        const picked = pickSavedDeedMeta(val);
        if (picked && String(picked.id) === String(key)) {
          out[String(picked.id)] = picked;
        }
      }
    }
  } catch {}
  _savedDeedMetaParsed = out;
  return out;
}

function writeSavedDeedMetaCache(mapObj, { alreadyNormalized = false } = {}) {
  _savedDeedMetaWriter.clear();
  _savedDeedMetaWriter.setDirty(false);
  const clean = {};
  if (mapObj && typeof mapObj === "object") {
    const keys = Object.keys(mapObj).sort((a, b) => Number(a) - Number(b));
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (!isSafeObjectKey(k)) continue;
      const picked = alreadyNormalized ? mapObj[k] : pickSavedDeedMeta(mapObj[k]);
      if (picked && picked.id) clean[String(picked.id)] = picked;
    }
  }
  const serialized = Object.keys(clean).length ? JSON.stringify(clean) : "";
  if (!serialized) {
    if (safeGetStorageItem(SAVED_DEED_META_KEY) !== null) {
      safeRemoveStorageItem(SAVED_DEED_META_KEY);
    }
    commitSavedDeedMetaCache(null, null);
    return true;
  }
  if (safeGetStorageItem(SAVED_DEED_META_KEY) === serialized) {
    commitSavedDeedMetaCache(serialized, clean);
    return false;
  }
  const ok = safeSetStorageItem(SAVED_DEED_META_KEY, serialized);
  if (ok) {
    commitSavedDeedMetaCache(serialized, clean);
  }
  return ok;
}

function mergeSavedDeedMeta(picked, prev) {
  if (!picked || !prev || picked === prev) return picked;
  const merged = { ...picked };
  for (let i = 0; i < SAVED_DEED_META_FIELDS.length; i++) {
    const { key, kind, required } = SAVED_DEED_META_FIELDS[i];
    if (required) continue;
    if (kind === "stringArray") {
      if ((!Array.isArray(merged[key]) || !merged[key].length) && Array.isArray(prev[key]) && prev[key].length) {
        merged[key] = prev[key].slice();
      }
    } else if (kind === "boolean") {
      if (typeof merged[key] !== "boolean" && typeof prev[key] === "boolean") {
        merged[key] = prev[key];
      }
    } else if (!merged[key] && prev[key]) {
      merged[key] = prev[key];
    }
  }
  return merged;
}

function isSavedDeedMetaEqual(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  for (let i = 0; i < SAVED_DEED_META_FIELDS.length; i++) {
    const { key, kind } = SAVED_DEED_META_FIELDS[i];
    if (kind === "stringArray") {
      const arrA = Array.isArray(a[key]) ? a[key] : null;
      const arrB = Array.isArray(b[key]) ? b[key] : null;
      if (Boolean(arrA) !== Boolean(arrB)) return false;
      if (arrA && arrB) {
        if (arrA.length !== arrB.length) return false;
        for (let j = 0; j < arrA.length; j++) {
          if (arrA[j] !== arrB[j]) return false;
        }
      }
    } else if (a[key] !== b[key]) {
      return false;
    }
  }
  return true;
}

function syncSavedDeedMetaCache({ savedIds = null, items = null, changedIds = null, removedIds = null, defer = false } = {}) {
  const extraById = new Map();
  if (Array.isArray(items)) {
    for (let i = 0; i < items.length; i++) {
      const picked = pickSavedDeedMeta(items[i]);
      if (picked) extraById.set(picked.id, picked);
    }
  }

  if (savedIds === null && (changedIds || removedIds)) {
    const existing = readSavedDeedMetaCache();
    let mutated = false;
    if (removedIds) {
      for (const rawVal of removedIds) {
        const n = Number(rawVal);
        if (!Number.isInteger(n) || n <= 0) continue;
        const key = String(n);
        if (Object.hasOwn(existing, key)) {
          delete existing[key];
          mutated = true;
        }
      }
    }
    if (changedIds) {
      for (const rawVal of changedIds) {
        const n = Number(rawVal);
        if (!Number.isInteger(n) || n <= 0) continue;
        const key = String(n);
        const prev = existing[key] || null;
        const source = extraById.get(n)
          || (state.dataById instanceof Map ? state.dataById.get(n) : null)
          || prev
          || null;
        if (!source) continue;
        const rawPicked = source === prev ? prev : pickSavedDeedMeta(source);
        if (rawPicked) {
          const picked = prev && source !== prev ? mergeSavedDeedMeta(rawPicked, prev) : rawPicked;
          if (!isSavedDeedMetaEqual(prev, picked)) {
            existing[key] = picked;
            mutated = true;
          }
        }
      }
    }
    if (!mutated) return false;
    if (defer) {
      _savedDeedMetaWriter.schedule();
      return true;
    }
    return writeSavedDeedMetaCache(existing, { alreadyNormalized: true });
  }

  const idSet = new Set();
  const addId = val => {
    const n = Number(val);
    if (Number.isInteger(n) && n > 0) idSet.add(n);
  };
  const collectIds = (bookmarks, collections) => {
    if (Array.isArray(bookmarks)) {
      for (let i = 0; i < bookmarks.length; i++) addId(bookmarks[i]);
    }
    if (Array.isArray(collections)) {
      for (let i = 0; i < collections.length; i++) {
        const col = collections[i];
        if (col && Array.isArray(col.items)) {
          for (let j = 0; j < col.items.length; j++) addId(col.items[j]);
        }
      }
    }
  };
  if (savedIds) {
    for (const id of savedIds) addId(id);
  } else {
    collectIds(state.bookmarks, state.collections);
    if (!idSet.size) {
      collectIds(readLocalStorageJson(BOOKMARKS_KEY, null), readLocalStorageJson(COLLECTIONS_KEY, null));
    }
  }
  if (!idSet.size) {
    if (defer) {
      const existing = readSavedDeedMetaCache();
      if (!Object.keys(existing).length) return false;
      _savedDeedMetaParsed = Object.create(null);
      _savedDeedMetaWriter.schedule();
      return true;
    }
    return writeSavedDeedMetaCache(null);
  }
  const existing = readSavedDeedMetaCache();
  const next = Object.create(null);
  let nextCount = 0;
  let allUnchanged = true;
  for (const id of idSet) {
    const key = String(id);
    const prev = existing[key] || null;
    const source = extraById.get(id)
      || (state.dataById instanceof Map ? state.dataById.get(id) : null)
      || prev
      || null;
    if (!source) continue;
    const rawPicked = source === prev ? prev : pickSavedDeedMeta(source);
    if (rawPicked) {
      const picked = prev && source !== prev ? mergeSavedDeedMeta(rawPicked, prev) : rawPicked;
      next[key] = picked;
      nextCount++;
      if (allUnchanged && !isSavedDeedMetaEqual(prev, picked)) {
        allUnchanged = false;
      }
    }
  }
  if (allUnchanged && Object.keys(existing).length === nextCount) {
    return false;
  }
  if (defer) {
    _savedDeedMetaParsed = next;
    _savedDeedMetaWriter.schedule();
    return true;
  }
  return writeSavedDeedMetaCache(next, { alreadyNormalized: true });
}

coreHooks.syncSavedDeedMetaCache = syncSavedDeedMetaCache;

// --- Lightweight Collection & Reading-Progress Primitives (keeps collections-prefs.js lazy on aml.html) ---
function normalizePositiveIntIds(raw, resolveId = null) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const v of raw) {
    const num = typeof resolveId === "function" ? resolveId(v) : Number(v);
    if (Number.isInteger(num) && num > 0 && !seen.has(num)) {
      seen.add(num);
      out.push(num);
    }
  }
  return out;
}

function normalizeCollectionsList(raw, legacyBookmarks = [], resolveId = null) {
  const fallbackFav = {
    id: DEFAULT_COLLECTION_ID,
    name: FAVORITES_TAG,
    isDefault: true,
    items: normalizePositiveIntIds(legacyBookmarks, resolveId)
  };
  if (!Array.isArray(raw) || !raw.length) return [fallbackFav];
  const seenIds = new Set();
  const out = [];
  let favCol = null;
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const isDef = entry.id === DEFAULT_COLLECTION_ID || Boolean(entry.isDefault);
    const id = isDef ? DEFAULT_COLLECTION_ID : (typeof entry.id === "string" && entry.id.trim() ? entry.id.trim() : `col-${out.length + 1}`);
    if (seenIds.has(id)) continue;
    const name = isDef ? FAVORITES_TAG : (typeof entry.name === "string" ? entry.name.trim().slice(0, 40) : "");
    if (!name) continue;
    seenIds.add(id);
    const col = { id, name, isDefault: isDef, items: normalizePositiveIntIds(entry.items, resolveId) };
    if (isDef) favCol = col;
    else out.push(col);
  }
  if (!favCol) {
    favCol = fallbackFav;
  } else if (Array.isArray(legacyBookmarks) && legacyBookmarks.length) {
    favCol.items = normalizePositiveIntIds([...favCol.items, ...legacyBookmarks], resolveId);
  }
  return [favCol, ...out];
}

function ensureLightCollectionsLoaded() {
  if (Array.isArray(state.collections) && state.collections.length > 0) return state.collections;
  const cols = normalizeCollectionsList(
    readLocalStorageJson(COLLECTIONS_KEY, null),
    readLocalStorageJson(BOOKMARKS_KEY, [])
  );
  state.collections = cols;
  state.bookmarks = [...(cols[0]?.items || [])];
  return state.collections;
}

function isItemInCollectionsLight(itemId) {
  if (typeof coreHooks.isItemInAnyCollection === "function") return coreHooks.isItemInAnyCollection(itemId);
  const num = Number(itemId);
  if (!Number.isInteger(num) || num <= 0) return false;
  return ensureLightCollectionsLoaded().some(c => Array.isArray(c.items) && c.items.includes(num));
}

function hasCustomCollectionsLight() {
  if (typeof coreHooks.hasCustomCollections === "function") return coreHooks.hasCustomCollections();
  return ensureLightCollectionsLoaded().some(c => c && !c.isDefault && c.id !== DEFAULT_COLLECTION_ID);
}

function toggleFavoriteCollectionItem(itemId) {
  const cols = ensureLightCollectionsLoaded();
  const fav = cols.find(c => c.id === DEFAULT_COLLECTION_ID) || cols[0];
  const num = Number(itemId);
  if (!fav || !Number.isInteger(num) || num <= 0) return { ok: false, saved: false };
  const idx = fav.items.indexOf(num);
  let saved = false;
  if (idx >= 0) {
    fav.items.splice(idx, 1);
  } else {
    fav.items.push(num);
    saved = true;
  }
  state.bookmarks = [...fav.items];
  writeLocalStorageJson(COLLECTIONS_KEY, cols);
  writeLocalStorageJson(BOOKMARKS_KEY, state.bookmarks);
  notifyBackupDataChanged();
  return { ok: true, saved, collection: fav };
}

function getItemReadingTextLengthLight(item) {
  if (!item || typeof item !== "object") return 0;
  const arabic = typeof item.arabic_text === "string" && STATE_ARABIC_LETTER_RE.test(item.arabic_text.trim()) ? item.arabic_text.trim().length : 0;
  const after = typeof item.after_ziyarah === "string" ? item.after_ziyarah.trim().length : 0;
  return arabic + after;
}

function getSavedReadingProgressLight(itemId) {
  if (typeof coreHooks.getSavedReadingProgress === "function") return coreHooks.getSavedReadingProgress(itemId);
  const idStr = String(Number(itemId));
  if (!idStr || idStr === "NaN") return null;
  const raw = readLocalStorageJson(READING_PROGRESS_KEY, null, { plainObject: true });
  const entry = raw && raw[idStr];
  if (!entry || typeof entry !== "object") return null;
  const ratio = Number(entry.ratio);
  if (!Number.isFinite(ratio) || ratio < 0.03 || ratio > 0.97) return null;
  return { ratio, updatedAt: Number(entry.updatedAt) || 0 };
}

export {
  GREGORIAN_MONTHS_AR,
  formatGregorianDateAr,
  formatGregorianTimestampAr,
  bindHooks,
  $$,
  setHiddenIfChanged,
  toggleClassIfChanged,
  setAttrIfChanged,
  runSafe,
  getDeedType,
  getCollectionErrorMessage,
  buildLocationEmptyCard,
  isOfflineNow,
  isExcusedPauseActiveCached,
  saveExcusedPauseActive,
  RECENT_SEARCHES_KEY,
  RECENT_SEARCHES_MAX_ITEMS,
  normalizeRecentSearchesList,
  buildTasbihLaunchButtonsHtml,
  createDefaultTasbihState,
  isSafeObjectKey,
  toPlainObject,
  stripArabicTashkeel,
  copyTextFallback,
  prefersReducedMotion,
  getFreshCoreStations,
  setFieldError,
  clearFieldError,
  relocateFocusBeforeStateChange,
  hideAndMoveFocus,
  bindTablistKeyboard,
  bindSearchInputWithClear,
  bindTwoTabController,
  bindBoundedTextFileInput,
  QADA_CATEGORY_IDS,
  QADA_CATEGORY_SET,
  QADA_RECENT_LOG_MAX,
  QADA_MAX_RECONCILED_DATES,
  QADA_MAX_COUNT,
  QADA_AUTO_ACCRUAL_MAX_DAYS,
  isSafeQadaInt,
  isValidQadaPace,
  clampQadaInt,
  cloneQadaMap,
  isQadaValidHijriKey,
  sanitizeQadaLogEntry,
  normalizeQadaLedger,
  getQadaTotals,
  getQadaTotalCount,
  readSavedDeedMetaCache,
  syncSavedDeedMetaCache,
  normalizePositiveIntIds,
  normalizeCollectionsList,
  isItemInCollectionsLight,
  hasCustomCollectionsLight,
  toggleFavoriteCollectionItem,
  getItemReadingTextLengthLight,
  getSavedReadingProgressLight
};
