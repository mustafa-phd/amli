// Page entry module: Global Search & Hijri Calendar (calendar.html).
import TzDate from "../tz-date.js";
import { preserveFocusAcrossRender } from "../shared-shell.js";
import {
  $,
  coreHooks,
  HIJRI_MONTHS,
  DOW_NAMES,
  RECENT_SEARCHES_KEY,
  RECENT_SEARCHES_MAX_ITEMS,
  normalizeRecentSearchesList,
  formatGregorianDateAr,
  formatGregorianMonthAr,
  formatGregorianMonthYearAr,
  state,
  ic,
  announceStatus,
  hideAndMoveFocus,
  formatArCount,
  isArabicDiacriticCode,
  foldArabicCharCode,
  normalizeUiDigits,
  prefersReducedMotion,
  notifyBackupDataChanged
} from "../state.js";
import {
  bootPage,
  toast,
  loadTimetableExportModule,
  dayMatchCache,
  itemDetailCache,
  bodySearchIndexCache,
  closeHeaderPopovers,
  dismissToast,
  monthLen,
  hijriToGregorian,
  gregorianKeyToHijriKey,
  diffHijriDays,
  getHijriDateKey,
  getActiveTimeZone,
  syncHijriRollover,
  getDateCompletedCount,
  buildAccessibleButtonLabel,
  normArSearch,
  getItemTemporalCategory,
  getItemTemporalLabel,
  getItemSearchFields,
  computeItemSearchFields,
  scheduleIdleWork,
  precomputeSearchFields,
  matchesAllTokens,
  titleMatchRank,
  debounce,
  escapeHtml,
  isPublishablePractice,
  isDiscoverableEntry,
  resolveCanonicalItem,
  comparePendingOrder,
  hasValidArabicString,
  hasArabicText,
  CANONICAL_SHELF_ORDER,
  getCanonicalShelf,
  setBackgroundInert,
  isAnyOverlayOpen,
  openItemReader,
  readCachedDetailKeysFromIdb,
  readDetailsBatchFromIdb,
  ensureOverlaysCss
} from "../core-app.js";
import { createLibCard, renderDataPending } from "../deed-modal.js";
import { isItemInAnyCollection } from "../collections-prefs.js";
import {
  lookupDayBucketIds,
  hasDateSpecificOccasionFromBuckets,
  matchOccasionsForDate,
  hasDateSpecificOccasion
} from "../day-buckets.js";
import {
  HIJRI_PICKER_MIN_YEAR,
  HIJRI_PICKER_MAX_YEAR,
  clampHijriYear,
  clampHijriMonth,
  clampHijriDay,
  convertHijriToGregorianDate,
  convertGregorianIsoToHijri,
  getUpcomingAnnualOccasions
} from "../hijri-tools.js";

let catModalTriggerEl = null;

function runWithFocusPreserved(container, renderFn, options = {}) {
  preserveFocusAcrossRender(container, renderFn, options);
}

const calGregMonthYearCache = new Map();
const calGregMonthCache = new Map();
function getCachedGregMonthYear(gDate) {
  const key = gDate.getFullYear() * 12 + gDate.getMonth();
  let label = calGregMonthYearCache.get(key);
  if (label === undefined) {
    label = formatGregorianMonthYearAr(gDate);
    calGregMonthYearCache.set(key, label);
  }
  return label;
}
function getCachedGregMonth(gDate) {
  const key = gDate.getMonth();
  let label = calGregMonthCache.get(key);
  if (label === undefined) {
    label = formatGregorianMonthAr(gDate);
    calGregMonthCache.set(key, label);
  }
  return label;
}
const calGridPool = new WeakMap();
const calGridListeners = new WeakSet();

const GLOBAL_SEARCH_PAGE_SIZE = 25;

function getGlobalSearchMatches(
  query = state.globalSearch,
  temporalFilter = state.globalSearchTemporal,
  typeFilter = state.globalSearchType,
  categoryFilter = state.globalSearchCategory
) {
  const q = normArSearch(query);
  const tokens = q ? q.split(" ") : [];
  const tf = temporalFilter || "all";
  const typeF = typeFilter || "all";
  const catF = categoryFilter || "all";
  const matches = [];
  for (let i = 0; i < state.data.length; i++) {
    const it = state.data[i];
    if (!isDiscoverableEntry(it)) continue;
    if (tf === "saved") {
      if (!isItemInAnyCollection(it.id)) continue;
    } else if (tf !== "all" && getItemTemporalCategory(it) !== tf) {
      continue;
    }
    if (typeF !== "all") {
      const itemType = typeof it.type === "string" ? it.type.trim() : "";
      if (itemType !== typeF) continue;
    }
    if (catF !== "all" && catF !== "الكل") {
      if (getCanonicalShelf(it) !== catF) continue;
    }
    if (tokens.length) {
      const sf = computeItemSearchFields(it);
      const hay = sf ? sf._sGlobal : normArSearch(`${it.title || ""} ${it.about || ""} ${it.main || ""} ${getCanonicalShelf(it)} ${getItemTemporalLabel(it)} ${it.temporal || ""}`);
      if (!matchesAllTokens(hay, tokens)) continue;
    }
    matches.push(it);
  }
  if (tokens.length) {
    matches.sort((a, b) => {
      const aSf = getItemSearchFields(a) || computeItemSearchFields(a);
      const bSf = getItemSearchFields(b) || computeItemSearchFields(b);
      const aTitle = aSf ? aSf._sTitle : normArSearch(a.title);
      const bTitle = bSf ? bSf._sTitle : normArSearch(b.title);
      return titleMatchRank(bTitle, tokens) - titleMatchRank(aTitle, tokens);
    });
  }
  return matches;
}

function getDayMatches(y, m, d) {
  const targetGreg = hijriToGregorian(y, m, d);
  const dow = targetGreg.getDay();
  const gMonth = targetGreg.getMonth() + 1;
  const gDay = targetGreg.getDate();
  const mLen = monthLen(y, m);
  const hijriOffsetKey = Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0;

  const cacheKey = `${y}-${m}-${d}-${mLen}-${dow}-${gMonth}-${gDay}|${hijriOffsetKey}|${state.hijriDayBuckets ? 1 : 0}`;
  const cached = dayMatchCache.get(cacheKey);
  if (cached) return cached;

  let eveItems = [];
  let dayItems = [];
  let items = [];

  if (state.hijriDayBuckets) {
    const byId = (state.dataById instanceof Map && state.dataById.size === state.data.length)
      ? state.dataById
      : new Map(state.data.map(item => [item.id, item]));
    const { eveIds, dayIds } = lookupDayBucketIds(
      state.hijriDayBuckets, m, d, mLen, dow, gMonth, gDay, { mode: "calendar" }
    );
    const resolveIds = ids => {
      const out = [];
      const seenLocal = new Set();
      for (let i = 0; i < ids.length; i++) {
        const raw = byId.get(ids[i]);
        const it = resolveCanonicalItem(raw) || raw;
        if (isPublishablePractice(it) && !seenLocal.has(it.id)) {
          seenLocal.add(it.id);
          out.push(it);
        }
      }
      return out.sort(comparePendingOrder);
    };
    eveItems = resolveIds(eveIds);
    dayItems = resolveIds(dayIds);
    const seen = new Set();
    for (const it of eveItems) {
      seen.add(it.id);
      items.push(it);
    }
    for (const it of dayItems) {
      if (!seen.has(it.id)) {
        seen.add(it.id);
        items.push(it);
      }
    }
    items.sort(comparePendingOrder);
  } else {
    const publishable = state.data.filter(isPublishablePractice);
    const matched = matchOccasionsForDate(publishable, y, m, d, mLen, dow, gMonth, gDay, state.calendarSchedule, { mode: "calendar" });
    eveItems = matched.nightItems.slice().sort(comparePendingOrder);
    dayItems = matched.dayItems.slice().sort(comparePendingOrder);
    items = matched.items.slice().sort(comparePendingOrder);
  }

  const entry = { items, eveItems, nightItems: eveItems, dayItems, occIds: new Set(items.map(x => x.id)) };
  dayMatchCache.set(cacheKey, entry);
  return entry;
}

function renderCalendar() {
  const grid = $("#calGrid");
  if (!grid) return;
  const { year, month } = state.viewHijri;
  const monthTitle = $("#calMonthTitle");
  if (monthTitle) monthTitle.textContent = `${HIJRI_MONTHS[month - 1]} ${year}`;
  syncCalendarPickerControls(year, month);

  let pool = calGridPool.get(grid);
  if (!pool || pool.headers[0]?.parentNode !== grid) {
    grid.textContent = "";
    const frag = document.createDocumentFragment();
    const headers = [];
    for (let i = 0; i < DOW_NAMES.length; i++) {
      const el = document.createElement("div");
      el.className = "cal-dow";
      el.textContent = DOW_NAMES[i];
      headers.push(el);
      frag.appendChild(el);
    }
    const spacers = [];
    for (let i = 0; i < 6; i++) {
      const empty = document.createElement("div");
      empty.className = "cal-cell empty";
      empty.setAttribute("aria-hidden", "true");
      empty.hidden = true;
      spacers.push(empty);
      frag.appendChild(empty);
    }
    const cells = [];
    for (let d = 1; d <= 30; d++) {
      const cell = document.createElement("button");
      cell.type = "button";
      cell.className = "cal-cell sl";
      cell.setAttribute("aria-pressed", "false");
      cell.dataset.day = String(d);

      const occDot = document.createElement("span");
      occDot.className = "occ-dot";
      occDot.setAttribute("aria-hidden", "true");
      occDot.hidden = true;

      const hNum = document.createElement("span");
      hNum.className = "h-num";
      hNum.textContent = String(d);

      const gNum = document.createElement("span");
      gNum.className = "g-num";

      const prog = document.createElement("span");
      prog.className = "cal-prog";
      prog.hidden = true;
      const progDot = document.createElement("span");
      progDot.className = "cal-dot";
      progDot.setAttribute("aria-hidden", "true");
      const progCnt = document.createElement("span");
      progCnt.className = "cal-cnt";
      prog.append(progDot, progCnt);

      cell.append(occDot, hNum, document.createTextNode(" "), gNum, document.createTextNode(" "), prog);
      cells.push({ cell, occDot, hNum, gNum, prog, progCnt });
      frag.appendChild(cell);
    }
    grid.appendChild(frag);
    pool = { headers, spacers, cells };
    calGridPool.set(grid, pool);

    if (!calGridListeners.has(grid)) {
      calGridListeners.add(grid);
      grid.addEventListener("click", event => {
        const target = event.target instanceof Element ? event.target.closest("button.cal-cell.sl") : null;
        if (!target || !grid.contains(target) || target.hidden) return;
        const day = Number(target.dataset.day);
        if (!Number.isInteger(day) || day < 1 || day > 30) return;
        const { year: viewYear, month: viewMonth } = state.viewHijri;
        state.selectedDay = { year: viewYear, month: viewMonth, day };
        const prev = grid.querySelector(".cal-cell.selected");
        if (prev && prev !== target) {
          prev.classList.remove("selected");
          prev.setAttribute("aria-pressed", "false");
        }
        target.classList.add("selected");
        target.setAttribute("aria-pressed", "true");
        renderDayOccasions();
      });
    }
  }

  const firstGreg = hijriToGregorian(year, month, 1);
  const startDow = firstGreg.getDay();

  for (let i = 0; i < 6; i++) {
    pool.spacers[i].hidden = i >= startDow;
  }

  const len = monthLen(year, month);
  const gregSpanEl = $("#calGregSpan");
  if (gregSpanEl) {
    const lastGreg = new Date(firstGreg.getFullYear(), firstGreg.getMonth(), firstGreg.getDate() + (len - 1));
    const sameYear = firstGreg.getFullYear() === lastGreg.getFullYear();
    const sameMonth = sameYear && firstGreg.getMonth() === lastGreg.getMonth();
    gregSpanEl.textContent = sameMonth
      ? getCachedGregMonthYear(firstGreg)
      : (sameYear
        ? `${getCachedGregMonth(firstGreg)} / ${getCachedGregMonthYear(lastGreg)}`
        : `${getCachedGregMonthYear(firstGreg)} / ${getCachedGregMonthYear(lastGreg)}`);
  }
  const useBucketsForDots = Boolean(state.hijriDayBuckets);
  const publishable = (state.dataLoaded && !useBucketsForDots) ? state.data.filter(isPublishablePractice) : [];
  for (let d = 1; d <= len; d++) {
    const gDate = new Date(firstGreg.getFullYear(), firstGreg.getMonth(), firstGreg.getDate() + (d - 1));
    const gNumText = `${gDate.getDate()}/${gDate.getMonth() + 1}`;
    const gLabel = formatGregorianDateAr(gDate);
    const isToday = year === state.hijri.year && month === state.hijri.month && d === state.hijri.day;
    const isSel = Boolean(state.selectedDay && year === state.selectedDay.year && month === state.selectedDay.month && d === state.selectedDay.day);
    const dateKey = getHijriDateKey({ year, month, day: d });
    const completedCount = getDateCompletedCount(dateKey, true);
    const hasOccasion = state.dataLoaded && (useBucketsForDots
      ? hasDateSpecificOccasionFromBuckets(
        state.hijriDayBuckets, month, d, len, gDate.getDay(), gDate.getMonth() + 1, gDate.getDate(), { mode: "calendar" }
      )
      : (publishable.length > 0 && hasDateSpecificOccasion(
        publishable, year, month, d, len, gDate.getDay(), gDate.getMonth() + 1, gDate.getDate(), state.calendarSchedule, { mode: "calendar" }
      )));

    const slot = pool.cells[d - 1];
    const { cell, occDot, gNum, prog, progCnt } = slot;
    cell.hidden = false;
    cell.className = "cal-cell sl" + (isToday ? " today" : "") + (isSel ? " selected" : "") + (hasOccasion ? " has-occasion" : "") + (completedCount > 0 ? " has-progress" : "");
    cell.setAttribute("aria-pressed", String(isSel));
    if (isToday) cell.setAttribute("aria-current", "date");
    else cell.removeAttribute("aria-current");
    cell.dataset.dateKey = dateKey;
    cell.dataset.day = String(d);

    const visibleParts = [String(d), gNumText];
    if (completedCount > 0) visibleParts.push(String(completedCount));
    const labelParts = [`${DOW_NAMES[gDate.getDay()]} ${d} ${HIJRI_MONTHS[month - 1]} ${year}`, gLabel];
    if (isToday) labelParts.push("اليوم");
    if (hasOccasion) labelParts.push("مناسبة خاصة");
    if (completedCount > 0) labelParts.push(formatArCount(completedCount, { one: "عمل مكتمل واحد", two: "عملان مكتملان", few: "أعمال مكتملة", many: "عملاً مكتملاً", other: "عمل مكتمل" }));
    cell.setAttribute("aria-label", buildAccessibleButtonLabel(visibleParts, labelParts.join("، ")));

    occDot.hidden = !hasOccasion;
    gNum.textContent = gNumText;
    if (completedCount > 0) {
      prog.hidden = false;
      prog.title = `أعمال مكتملة: ${completedCount}`;
      progCnt.textContent = String(completedCount);
    } else {
      prog.hidden = true;
      prog.removeAttribute("title");
      progCnt.textContent = "";
    }
  }
  for (let d = len + 1; d <= 30; d++) {
    const { cell, occDot, prog, progCnt } = pool.cells[d - 1];
    cell.hidden = true;
    cell.className = "cal-cell sl";
    cell.setAttribute("aria-pressed", "false");
    cell.removeAttribute("aria-current");
    cell.removeAttribute("aria-label");
    delete cell.dataset.dateKey;
    occDot.hidden = true;
    prog.hidden = true;
    prog.removeAttribute("title");
    progCnt.textContent = "";
  }
}

function renderDayOccasions() {
  const box = $("#dayOccList");
  if (!box) return;
  const { year, month, day } = state.selectedDay;
  const isToday = year === state.hijri.year && month === state.hijri.month && day === state.hijri.day;
  const titleEl = $("#dayOccTitle");
  const baseTitle = `أعمال ومناسبات ${day} ${HIJRI_MONTHS[month - 1]} ${year}`;
  if (titleEl) titleEl.textContent = baseTitle;
  if (!state.dataLoaded) {
    renderDataPending(box);
    return;
  }
  const { items: occs, eveItems = [], dayItems = [] } = getDayMatches(year, month, day);
  box.innerHTML = "";

  if (!occs.length) {
    box.innerHTML = `<p class="cal-occ-empty">لا توجد مناسبة سنوية مقيدة لهذا اليوم.</p>`;
    return;
  }
  if (!eveItems.length) {
    dayItems.forEach(it => box.appendChild(createLibCard(it, !isToday, false, state.selectedDay)));
    return;
  }
  const appendGroup = (groupKey, iconId, label, items) => {
    if (!items.length) return;
    const head = document.createElement("div");
    head.className = `cal-occ-group-head cal-occ-group-${groupKey}`;
    head.dataset.occGroup = groupKey;
    head.dataset.occSection = groupKey;
    head.setAttribute("role", "heading");
    head.setAttribute("aria-level", "4");
    head.innerHTML = `<span class="cal-occ-group-label"><svg class="ms s16" aria-hidden="true"><use href="#${iconId}"/></svg><span>${label}</span></span><span class="cal-occ-group-count">${items.length}</span>`;
    box.appendChild(head);
    items.forEach(it => box.appendChild(createLibCard(it, !isToday, false, state.selectedDay)));
  };
  appendGroup("night", "ic-nights_stay", "أعمال الليلة (تبدأ من غروب اليوم السابق)", eveItems);
  appendGroup("day", "ic-wb_sunny", "أعمال النهار", dayItems);
}

if ($("#calPrev")) {
  $("#calPrev").onclick = () => {
    let { year, month } = state.viewHijri;
    month--; if (month < 1) { month = 12; year--; }
    state.viewHijri = { year, month, day: 1 };
    renderCalendar();
  };
}
if ($("#calNext")) {
  $("#calNext").onclick = () => {
    let { year, month } = state.viewHijri;
    month++; if (month > 12) { month = 1; year++; }
    state.viewHijri = { year, month, day: 1 };
    renderCalendar();
  };
}
if ($("#calTodayBtn")) {
  $("#calTodayBtn").onclick = () => {
    syncHijriRollover();
    state.viewHijri = { ...state.hijri };
    state.selectedDay = { ...state.hijri };
    renderCalendar();
    renderDayOccasions();
    refreshCalendarTools();
  };
}

/* Search Categories (Sidebar + Multi-Facet Filter Sheet) */
function getSearchCategories() {
  const counts = new Map();
  let total = 0;
  let savedCount = 0;
  const items = Array.isArray(state.data) ? state.data : [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!isDiscoverableEntry(it)) continue;
    total++;
    if (isItemInAnyCollection(it.id)) savedCount++;
    const shelf = getCanonicalShelf(it);
    counts.set(shelf, (counts.get(shelf) || 0) + 1);
  }
  const sorted = Array.from(counts.entries())
    .sort(compareCanonicalShelfEntries)
    .map(([tag, count]) => ({ tag, count }));
  return [
    { tag: "الكل", value: "all", count: total },
    { tag: "محفوظاتي", value: "saved", count: savedCount, isSaved: true },
    ...sorted.map(({ tag, count }) => ({ tag, value: tag, count }))
  ];
}

function compareCanonicalShelfEntries(a, b) {
  const pa = CANONICAL_SHELF_ORDER.indexOf(a[0]);
  const pb = CANONICAL_SHELF_ORDER.indexOf(b[0]);
  if (pa !== -1 && pb !== -1) return pa - pb;
  if (pa !== -1) return -1;
  if (pb !== -1) return 1;
  return b[1] - a[1] || a[0].localeCompare(b[0], "ar");
}

function selectSearchCategory(value, fromMobileModal = false) {
  debouncedRenderGlobalSearch.cancel();
  if (value === "saved") {
    state.globalSearchTemporal = "saved";
    state.globalSearchCategory = "all";
  } else if (value === "all" || value === "الكل") {
    state.globalSearchCategory = "all";
    if (state.globalSearchTemporal === "saved") state.globalSearchTemporal = "all";
  } else {
    state.globalSearchCategory = value;
    if (state.globalSearchTemporal === "saved") state.globalSearchTemporal = "all";
  }
  state.globalSearchLimit = GLOBAL_SEARCH_PAGE_SIZE;
  renderSearchCategories();
  renderGlobalSearchResults({ announce: true });
  if (fromMobileModal) closeCatModal(true);
}

let filterSheetDraft = { type: "all", category: "all" };

function buildCategoryButton({ tag, value, count, isSaved }, fromMobileModal) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "cat-item sl";
  b.dataset.value = value;
  const isSavedActive = state.globalSearchTemporal === "saved";
  const activeCat = state.globalSearchCategory || "all";
  const active = isSaved
    ? isSavedActive
    : (value === "all" ? (!isSavedActive && activeCat === "all") : (!isSavedActive && activeCat === value));
  b.setAttribute("aria-pressed", String(active));
  const iconHtml = isSaved
    ? ic(active ? "bookmark-fill" : "bookmark", "s16")
    : ic("check", "s16 cat-item-check");
  b.innerHTML = `
    <span class="cat-item-label">
      ${iconHtml}
      <span class="cat-item-text">${tag}</span>
    </span>
    <span class="cat-count">${count}</span>
  `;
  b.onclick = () => selectSearchCategory(value, fromMobileModal);
  return b;
}

function renderSearchFilterToolbar() {
  const activeType = state.globalSearchType || "all";
  const activeCat = state.globalSearchCategory || "all";
  const activeTemporal = state.globalSearchTemporal || "all";
  const activeFilters = [];
  if (activeTemporal === "saved") {
    activeFilters.push({ facet: "temporal", label: "محفوظاتي", ariaLabel: "إزالة تصفية محفوظاتي" });
  }
  if (activeType !== "all") {
    activeFilters.push({ facet: "type", label: activeType, ariaLabel: `إزالة تصفية النوع: ${activeType}` });
  }
  if (activeCat !== "all" && activeCat !== "الكل") {
    activeFilters.push({ facet: "category", label: activeCat, ariaLabel: `إزالة تصفية التصنيف: ${activeCat}` });
  }

  const badgeEl = $("#searchFilterCountBadge");
  if (badgeEl) {
    badgeEl.textContent = String(activeFilters.length);
    badgeEl.hidden = activeFilters.length === 0;
  }

  const openCatsBtn = $("#openCatsBtn");
  if (openCatsBtn) {
    const label = activeFilters.length > 0
      ? buildAccessibleButtonLabel(
        ["تصفية", String(activeFilters.length)],
        `تصفية الأعمال (${formatArCount(activeFilters.length, { one: "فلتر واحد نشط", two: "فلتران نشطان", few: "فلاتر نشطة", many: "فلتراً نشطاً", other: "فلتر نشط" })})`
      )
      : "تصفية الأعمال حسب النوع والتصنيف";
    openCatsBtn.setAttribute("aria-label", label);
  }

  const pillsEl = $("#searchActivePills");
  if (pillsEl) {
    pillsEl.innerHTML = "";
    if (!activeFilters.length) {
      const summary = document.createElement("span");
      summary.className = "ofb-empty-label";
      summary.textContent = "جميع الأعمال";
      pillsEl.appendChild(summary);
    } else {
      activeFilters.forEach(({ facet, label, ariaLabel }) => {
        const pill = document.createElement("button");
        pill.type = "button";
        pill.className = "ofb-pill sl";
        pill.dataset.facet = facet;
        pill.dataset.value = label;
        pill.setAttribute("aria-label", ariaLabel);
        pill.innerHTML = `<span>${label}</span>${ic("close", "s14")}`;
        pill.onclick = () => {
          if (facet === "type") state.globalSearchType = "all";
          else if (facet === "category") state.globalSearchCategory = "all";
          else if (facet === "temporal") state.globalSearchTemporal = "all";
          state.globalSearchLimit = GLOBAL_SEARCH_PAGE_SIZE;
          renderSearchCategories();
          renderGlobalSearchResults({ announce: true });
          const nextPill = pillsEl.querySelector && pillsEl.querySelector(".ofb-pill");
          const focusTarget = nextPill || $("#openCatsBtn");
          if (focusTarget && typeof focusTarget.focus === "function") focusTarget.focus();
          announceStatus(ariaLabel);
        };
        pillsEl.appendChild(pill);
      });
    }
  }
}

function renderSearchCategories() {
  renderSearchFilterToolbar();
  const desktopList = $("#desktopCatList");
  const desktopTotal = $("#desktopCatsTotal");
  if (!state.dataLoaded) return;
  const cats = getSearchCategories();
  if (desktopList) {
    runWithFocusPreserved(
      desktopList,
      () => {
        desktopList.innerHTML = "";
        cats.forEach(entry => desktopList.appendChild(buildCategoryButton(entry, false)));
      },
      {
        getFocusKey: el => (el && el.dataset && el.dataset.value) ? el.dataset.value : null,
        resolveTarget: (val, c) => Array.from(c.querySelectorAll(".cat-item")).find(b => b.dataset.value === val) || null,
        getFallbackTarget: c => c.querySelector(".cat-item") || null
      }
    );
  }
  if (desktopTotal) {
    const shelfCount = Math.max(0, cats.length - 2);
    desktopTotal.textContent = formatArCount(shelfCount, { one: "تصنيف واحد", two: "تصنيفان", few: "تصنيفات", many: "تصنيفاً", other: "تصنيف" });
  }
  const catRoot = $("#catModalRoot");
  if (catRoot && !catRoot.hidden) {
    renderFilterSheetOptions();
  }
}

function buildFilterSheetOption({ label, count, active, disabled, iconName, facet, value, onSelect }) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "filter-opt sl";
  b.dataset.facet = facet;
  b.dataset.value = value;
  b.dataset.iconName = iconName || "";
  b.setAttribute("aria-pressed", String(active));
  if (disabled) {
    b.disabled = true;
    b.setAttribute("aria-disabled", "true");
  }
  const iconHtml = iconName ? ic(iconName, "s16") : "";
  b.innerHTML = `${iconHtml}<span class="filter-opt-text">${label}</span><span class="filter-opt-count">${count}</span>`;
  b.onclick = onSelect;
  return b;
}

function syncFilterSheetOptionList(container, items, facet) {
  if (!container) return;
  const existing = container.children ? Array.from(container.children) : [];
  const canReuse = existing.length === items.length && existing.every((el, idx) => (
    el && el.dataset && el.dataset.facet === facet && el.dataset.value === items[idx].value
  ));
  if (canReuse) {
    for (let i = 0; i < items.length; i++) {
      const btn = existing[i];
      const opt = items[i];
      const nextPressed = String(opt.active);
      if (btn.getAttribute("aria-pressed") !== nextPressed) {
        btn.setAttribute("aria-pressed", nextPressed);
      }
      if (btn.disabled !== opt.disabled) {
        btn.disabled = opt.disabled;
      }
      if (opt.disabled) {
        btn.setAttribute("aria-disabled", "true");
      } else {
        btn.removeAttribute("aria-disabled");
      }
      const nextIcon = opt.iconName || "";
      if ((btn.dataset.iconName || "") !== nextIcon) {
        btn.dataset.iconName = nextIcon;
        const iconHtml = nextIcon ? ic(nextIcon, "s16") : "";
        btn.innerHTML = `${iconHtml}<span class="filter-opt-text">${opt.label}</span><span class="filter-opt-count">${opt.count}</span>`;
      } else {
        const countEl = typeof btn.querySelector === "function" ? btn.querySelector(".filter-opt-count") : null;
        const nextCount = String(opt.count);
        if (countEl && countEl.textContent !== nextCount) {
          countEl.textContent = nextCount;
        }
      }
      btn.onclick = opt.onSelect;
    }
    return;
  }
  container.innerHTML = "";
  const frag = document.createDocumentFragment();
  for (let i = 0; i < items.length; i++) {
    frag.appendChild(buildFilterSheetOption({ ...items[i], facet }));
  }
  container.appendChild(frag);
}

function computeFilterSheetSnapshot(draftType = "all", draftCategory = "all") {
  const items = Array.isArray(state.data) ? state.data : [];
  const qNorm = normArSearch(state.globalSearch || "");
  const tokens = qNorm ? qNorm.split(" ") : [];
  const baseTemporal = state.globalSearchTemporal === "saved" ? "all" : (state.globalSearchTemporal || "all");

  const baseTypeTotals = new Map();
  const baseCatTotals = new Map();
  const liveTypeCounts = new Map();
  const liveCatCounts = new Map();
  let totalTypeMatches = 0;
  let totalCatMatches = 0;
  let totalSavedCatMatches = 0;
  let combinedCount = 0;

  const targetCatTemporal = draftCategory === "saved" ? "saved" : baseTemporal;
  const targetCatFilter = draftCategory === "saved" ? "all" : draftCategory;

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!isDiscoverableEntry(it)) continue;

    const itemType = typeof it.type === "string" && it.type.trim() ? it.type.trim() : "غير مصنف";
    const shelf = getCanonicalShelf(it);
    baseTypeTotals.set(itemType, (baseTypeTotals.get(itemType) || 0) + 1);
    baseCatTotals.set(shelf, (baseCatTotals.get(shelf) || 0) + 1);

    if (tokens.length) {
      const sf = computeItemSearchFields(it);
      const hay = sf ? sf._sGlobal : normArSearch(`${it.title || ""} ${it.about || ""} ${it.main || ""} ${it.temporal || ""} ${shelf}`);
      if (!matchesAllTokens(hay, tokens)) continue;
    }

    const isSaved = isItemInAnyCollection(it.id);
    const passesBaseTemporal = baseTemporal === "all" || getItemTemporalCategory(it) === baseTemporal;
    const passesTargetCatTemporal = targetCatTemporal === "saved" ? isSaved : passesBaseTemporal;
    const passesTargetCat = targetCatFilter === "all" || targetCatFilter === "الكل" || shelf === targetCatFilter;
    const passesDraftType = draftType === "all" || itemType === draftType;

    if (passesTargetCatTemporal && passesTargetCat) {
      totalTypeMatches++;
      liveTypeCounts.set(itemType, (liveTypeCounts.get(itemType) || 0) + 1);
      if (passesDraftType) combinedCount++;
    }

    if (passesDraftType) {
      if (passesBaseTemporal) {
        totalCatMatches++;
        liveCatCounts.set(shelf, (liveCatCounts.get(shelf) || 0) + 1);
      }
      if (isSaved) {
        totalSavedCatMatches++;
      }
    }
  }

  const orderedTypes = Array.from(baseTypeTotals.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ar"))
    .map(([type]) => ({ type, label: type, count: liveTypeCounts.get(type) || 0 }));
  const types = [{ type: "all", label: "الكل", count: totalTypeMatches }, ...orderedTypes];

  const orderedCats = Array.from(baseCatTotals.entries())
    .sort(compareCanonicalShelfEntries)
    .map(([tag]) => ({ tag, value: tag, count: liveCatCounts.get(tag) || 0 }));

  const cats = [
    { tag: "الكل", value: "all", count: totalCatMatches },
    { tag: "محفوظاتي", value: "saved", count: totalSavedCatMatches, isSaved: true },
    ...orderedCats
  ];

  return { types, cats, combinedCount };
}

function renderFilterSheetOptions() {
  const sheetDialog = $("#catModalDialog") || $("#catModalRoot");
  const typeList = $("#filterTypeList");
  const occList = $("#mobileCatList");
  const { types, cats, combinedCount } = computeFilterSheetSnapshot(filterSheetDraft.type, filterSheetDraft.category);
  const wasResetFocused = typeof document !== "undefined" && document.activeElement === $("#filterResetBtn");

  runWithFocusPreserved(
    sheetDialog,
    () => {
      if (typeList) {
        const typeOpts = types.map(({ type, label, count }) => {
          const active = filterSheetDraft.type === type;
          const disabled = type !== "all" && !active && count === 0;
          return {
            label,
            count,
            active,
            disabled,
            iconName: active ? "check" : "",
            value: type,
            onSelect: () => {
              filterSheetDraft.type = type;
              renderFilterSheetOptions();
            }
          };
        });
        syncFilterSheetOptionList(typeList, typeOpts, "type");
      }

      if (occList) {
        const catOpts = cats.map(({ tag, value, count, isSaved }) => {
          const active = filterSheetDraft.category === value;
          const disabled = value !== "all" && !isSaved && !active && count === 0;
          const iconName = isSaved
            ? (active ? "bookmark-fill" : "bookmark")
            : (active ? "check" : "");
          return {
            label: tag,
            count,
            active,
            disabled,
            iconName,
            value,
            onSelect: () => {
              filterSheetDraft.category = value;
              renderFilterSheetOptions();
            }
          };
        });
        syncFilterSheetOptionList(occList, catOpts, "category");
      }

      const applyBtn = $("#filterApplyBtn");
      if (applyBtn) {
        applyBtn.textContent = `عرض النتائج (${combinedCount})`;
      }
      const resetBtn = $("#filterResetBtn");
      if (resetBtn) {
        resetBtn.disabled = filterSheetDraft.type === "all" && filterSheetDraft.category === "all";
      }
    },
    {
      getFocusKey: el => {
        if (!el) return null;
        if (el.dataset && el.dataset.facet && el.dataset.value !== undefined) {
          return `${el.dataset.facet}::${el.dataset.value}`;
        }
        return el.id || null;
      },
      resolveTarget: (key, c) => {
        if (typeof key === "string" && key.includes("::")) {
          const idx = key.indexOf("::");
          const facet = key.slice(0, idx);
          const value = key.slice(idx + 2);
          return Array.from(c.querySelectorAll(".filter-opt")).find(
            b => b.dataset.facet === facet && b.dataset.value === value && !b.disabled
          ) || null;
        }
        return null;
      },
      getFallbackTarget: () => $("#filterApplyBtn") || $("#catDlgCloseBtn")
    }
  );

  const resetBtnAfter = $("#filterResetBtn");
  if (wasResetFocused && resetBtnAfter && resetBtnAfter.disabled) {
    const applyBtnAfter = $("#filterApplyBtn");
    if (applyBtnAfter && typeof applyBtnAfter.focus === "function") {
      try {
        applyBtnAfter.focus({ preventScroll: true });
      } catch {
        applyBtnAfter.focus();
      }
    }
  }
}

function applyFilterSheet() {
  debouncedRenderGlobalSearch.cancel();
  state.globalSearchType = filterSheetDraft.type || "all";
  if (filterSheetDraft.category === "saved") {
    state.globalSearchTemporal = "saved";
    state.globalSearchCategory = "all";
  } else {
    state.globalSearchCategory = filterSheetDraft.category || "all";
    if (state.globalSearchTemporal === "saved") state.globalSearchTemporal = "all";
  }
  state.globalSearchLimit = GLOBAL_SEARCH_PAGE_SIZE;
  renderSearchCategories();
  renderGlobalSearchResults({ announce: true });
  closeCatModal(true);
  announceStatus("تم تطبيق فلاتر البحث");
}


let catModalOpenToken = 0;

function openCatModal() {
  closeHeaderPopovers();
  dismissToast();
  filterSheetDraft = {
    type: state.globalSearchType || "all",
    category: state.globalSearchTemporal === "saved" ? "saved" : (state.globalSearchCategory || "all")
  };
  renderFilterSheetOptions();
  const root = $("#catModalRoot");
  if (!root) return;
  if (root.hidden) {
    catModalTriggerEl = document.activeElement instanceof HTMLElement ? document.activeElement : $("#openCatsBtn");
  }
  const token = ++catModalOpenToken;
  const reveal = () => {
    if (token !== catModalOpenToken) return;
    setBackgroundInert(true);
    root.hidden = false;
    const activeBtn = $("#filterTypeList .filter-opt[aria-pressed='true']") || $("#mobileCatList .filter-opt[aria-pressed='true']") || $("#catDlgCloseBtn") || $("#catModalDialog");
    if (activeBtn && typeof activeBtn.focus === "function") {
      try {
        activeBtn.focus({ preventScroll: true });
      } catch {
        activeBtn.focus();
      }
    }
  };
  ensureOverlaysCss().then(reveal);
}

function closeCatModal(restoreFocus = true) {
  catModalOpenToken += 1;
  const root = $("#catModalRoot");
  if (!root || root.hidden) return;
  root.hidden = true;
  if (!isAnyOverlayOpen()) setBackgroundInert(false);
  const target = catModalTriggerEl || $("#openCatsBtn");
  catModalTriggerEl = null;
  if (restoreFocus && target && target.isConnected) target.focus({ preventScroll: true });
}

if ($("#openCatsBtn")) $("#openCatsBtn").onclick = openCatModal;
if ($("#catDlgCloseBtn")) $("#catDlgCloseBtn").onclick = () => closeCatModal(true);
if ($("#catModalScrim")) $("#catModalScrim").onclick = () => closeCatModal(true);
if ($("#filterResetBtn")) {
  $("#filterResetBtn").onclick = () => {
    filterSheetDraft = { type: "all", category: "all" };
    renderFilterSheetOptions();
  };
}
if ($("#filterApplyBtn")) {
  $("#filterApplyBtn").onclick = () => applyFilterSheet();
}

const MAFATIH_RECENT_SEARCHES_KEY = typeof RECENT_SEARCHES_KEY === "string" ? RECENT_SEARCHES_KEY : "mafatih_recent_searches_v1";
const MAX_RECENT_SEARCHES = typeof RECENT_SEARCHES_MAX_ITEMS === "number" ? RECENT_SEARCHES_MAX_ITEMS : 8;
const BODY_SEARCH_CHUNK_SIZE = 120;
let bodySearchScanToken = 0;
let activeBodyMatchesById = new Map();
let activeBodyScanQueryNorm = "";
let activeBodyScanComplete = false;
let activeBodyScanInFlight = false;
let activeBodyScanMetaMatches = [];

function loadRecentSearches() {
  try {
    if (typeof localStorage === "undefined" || !localStorage) return [];
    const raw = localStorage.getItem(MAFATIH_RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return normalizeRecentSearchesList(parsed, normArSearch);
  } catch {
    return [];
  }
}

function saveRecentSearches(list) {
  try {
    if (typeof localStorage === "undefined" || !localStorage) return false;
    localStorage.setItem(MAFATIH_RECENT_SEARCHES_KEY, JSON.stringify(list));
    notifyBackupDataChanged();
    return true;
  } catch {
    return false;
  }
}

function addRecentSearch(query) {
  const trimmed = typeof query === "string" ? query.trim() : "";
  const norm = normArSearch(trimmed);
  if (!trimmed || !norm) return state.recentSearches || [];
  const prev = Array.isArray(state.recentSearches) ? state.recentSearches : [];
  const next = [trimmed, ...prev.filter(item => normArSearch(item) !== norm)].slice(0, MAX_RECENT_SEARCHES);
  state.recentSearches = next;
  saveRecentSearches(next);
  renderRecentQueriesTray();
  return next;
}

function removeRecentSearch(query) {
  const norm = normArSearch(query);
  const prev = Array.isArray(state.recentSearches) ? state.recentSearches : [];
  const removedIdx = prev.findIndex(item => normArSearch(item) === norm);
  const listEl = $("#recentQueriesList");
  const hadFocusInList = Boolean(
    listEl &&
    typeof document !== "undefined" &&
    document.activeElement &&
    listEl.contains(document.activeElement)
  );
  const next = prev.filter(item => normArSearch(item) !== norm);
  state.recentSearches = next;
  saveRecentSearches(next);
  renderRecentQueriesTray();
  if (!next.length) hideRecentQueriesTray();
  if (hadFocusInList) {
    const remainingBtns = listEl ? Array.from(listEl.querySelectorAll(".recent-query-remove")) : [];
    const target = remainingBtns.length
      ? remainingBtns[Math.min(Math.max(0, removedIdx), remainingBtns.length - 1)]
      : $("#globalSearchInput");
    if (target && typeof target.focus === "function") {
      try {
        target.focus({ preventScroll: true });
      } catch {
        target.focus();
      }
    }
  }
  announceStatus(`تمت إزالة «${String(query || "").trim()}» من عمليات البحث الأخيرة`);
  return next;
}

function clearAllRecentSearches() {
  state.recentSearches = [];
  saveRecentSearches([]);
  renderRecentQueriesTray();
  hideRecentQueriesTray();
  const inp = $("#globalSearchInput");
  if (inp && typeof inp.focus === "function") inp.focus();
  announceStatus("تم مسح جميع عمليات البحث الأخيرة");
}

function runRecentGlobalSearch(query) {
  const value = String(query || "").trim();
  if (!value) return;
  debouncedRenderGlobalSearch.cancel();
  state.globalSearch = value;
  state.globalSearchLimit = GLOBAL_SEARCH_PAGE_SIZE;
  const inp = $("#globalSearchInput");
  if (inp) inp.value = value;
  if ($("#clearGlobalSearch")) $("#clearGlobalSearch").hidden = false;
  addRecentSearch(value);
  hideRecentQueriesTray();
  renderGlobalSearchResults({ announce: true });
}

function renderRecentQueriesTray() {
  const listEl = $("#recentQueriesList");
  const tray = $("#recentQueriesTray");
  if (!listEl || !tray) return;
  const items = Array.isArray(state.recentSearches) ? state.recentSearches : [];
  listEl.innerHTML = "";
  if (!items.length) {
    tray.hidden = true;
    return;
  }
  items.forEach(q => {
    const row = document.createElement("div");
    row.className = "recent-query-item";
    row.setAttribute("role", "listitem");

    const chipBtn = document.createElement("button");
    chipBtn.type = "button";
    chipBtn.className = "recent-query-chip sl";
    chipBtn.dataset.query = q;
    chipBtn.innerHTML = `${ic("history", "s14")}<span class="recent-query-text">${escapeHtml(q)}</span>`;
    chipBtn.onclick = () => runRecentGlobalSearch(q);

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "recent-query-remove sl";
    removeBtn.setAttribute("aria-label", `إزالة ${q} من البحث الأخير`);
    removeBtn.innerHTML = ic("close", "s14");
    removeBtn.onclick = e => {
      e.stopPropagation();
      removeRecentSearch(q);
    };

    row.appendChild(chipBtn);
    row.appendChild(removeBtn);
    listEl.appendChild(row);
  });
}

function showRecentQueriesTray() {
  const tray = $("#recentQueriesTray");
  if (!tray) return;
  const hasRecents = Array.isArray(state.recentSearches) && state.recentSearches.length > 0;
  const hasQuery = Boolean(normArSearch(state.globalSearch));
  if (hasRecents && !hasQuery) {
    renderRecentQueriesTray();
    tray.hidden = false;
  } else {
    tray.hidden = true;
  }
}

function hideRecentQueriesTray() {
  const tray = $("#recentQueriesTray");
  if (tray) tray.hidden = true;
}

function extractDetailBodyText(detail) {
  if (!detail || typeof detail !== "object") return "";
  const parts = [];
  if (hasArabicText(detail)) {
    parts.push(detail.arabic_text.trim());
  } else if (Array.isArray(detail.arabic_text)) {
    detail.arabic_text.forEach(seg => {
      if (hasValidArabicString(seg)) parts.push(seg.trim());
    });
  }
  if (typeof detail.guide === "string" && detail.guide.trim()) {
    parts.push(detail.guide.trim());
  } else if (detail.guide && typeof detail.guide === "object") {
    const pushGuideVal = val => {
      if (typeof val === "string" && val.trim()) {
        parts.push(val.trim());
      } else if (Array.isArray(val)) {
        for (let i = 0; i < val.length; i++) pushGuideVal(val[i]);
      } else if (val && typeof val === "object") {
        const keys = Object.keys(val);
        for (let i = 0; i < keys.length; i++) pushGuideVal(val[keys[i]]);
      }
    };
    pushGuideVal(detail.guide);
  }
  if (typeof detail.after_ziyarah === "string" && detail.after_ziyarah.trim()) {
    parts.push(detail.after_ziyarah.trim());
  }
  if (Array.isArray(detail.steps)) {
    detail.steps.forEach(st => {
      if (typeof st === "string" && st.trim()) parts.push(st.trim());
      else if (st && typeof st === "object") {
        if (typeof st.title === "string" && st.title.trim()) parts.push(st.title.trim());
        if (typeof st.text === "string" && st.text.trim()) parts.push(st.text.trim());
        if (hasValidArabicString(st.arabic_text)) parts.push(st.arabic_text.trim());
      }
    });
  }
  return parts.join(" ");
}

function isSnippetWhitespaceCode(code) {
  return code === 32 || code === 9 || code === 10 || code === 13 || code === 12 || code === 11 || code === 0xA0 || code === 0xFEFF || (code >= 0x2000 && code <= 0x200A);
}

function normalizeSnippetCharCode(code, ch) {
  const folded = foldArabicCharCode(code, ch);
  if (folded !== ch) return folded;
  if (code >= 65 && code <= 90) return String.fromCharCode(code + 32);
  if (code > 127) return ch.toLowerCase();
  return ch;
}

function findSnippetMatchInNorm(normStr, tokens) {
  const fullPhrase = Array.isArray(tokens) ? tokens.join(" ").trim() : "";
  let matchIdx = fullPhrase ? normStr.indexOf(fullPhrase) : -1;
  let matchLen = fullPhrase.length;
  if (matchIdx === -1 && Array.isArray(tokens)) {
    for (let i = 0; i < tokens.length; i++) {
      const idx = normStr.indexOf(tokens[i]);
      if (idx !== -1) {
        matchIdx = idx;
        matchLen = tokens[i].length;
        break;
      }
    }
  }
  return { matchIdx, matchLen };
}

function mapNormRangeToRawEarlyExit(src, matchIdx, lastNormIdx) {
  let normPos = 0;
  let prevSpace = false;
  let rawMatchStart = -1;
  let rawMatchEnd = -1;
  for (let i = 0; i < src.length; i++) {
    const code = src.charCodeAt(i);
    if (isArabicDiacriticCode(code)) continue;
    if (isSnippetWhitespaceCode(code)) {
      if (prevSpace || normPos === 0) continue;
      prevSpace = true;
      if (normPos === matchIdx) rawMatchStart = i;
      if (normPos === lastNormIdx) {
        rawMatchEnd = i + 1;
        break;
      }
      normPos++;
    } else {
      prevSpace = false;
      if (normPos === matchIdx) rawMatchStart = i;
      if (normPos === lastNormIdx) {
        rawMatchEnd = i + 1;
        break;
      }
      normPos++;
    }
  }
  return { rawMatchStart, rawMatchEnd };
}

function extractHighlightedSnippet(rawText, tokens, maxLen = 140, normText = "") {
  const src = String(rawText || "").replace(/\s+/g, " ").trim();
  if (!src) return "";

  let rawMatchStart = -1;
  let rawMatchEnd = -1;

  if (typeof normText === "string" && normText.length > 0) {
    const { matchIdx, matchLen } = findSnippetMatchInNorm(normText, tokens);
    if (matchIdx === -1) {
      const fallback = src.length > maxLen ? `${src.slice(0, maxLen).trim()}…` : src;
      return escapeHtml(fallback);
    }
    const lastNormIdx = Math.min(normText.length - 1, matchIdx + Math.max(1, matchLen) - 1);
    const mapped = mapNormRangeToRawEarlyExit(src, matchIdx, lastNormIdx);
    if (mapped.rawMatchStart !== -1 && mapped.rawMatchEnd !== -1) {
      rawMatchStart = mapped.rawMatchStart;
      rawMatchEnd = mapped.rawMatchEnd;
    }
  }

  if (rawMatchStart === -1 || rawMatchEnd === -1) {
    const normChars = [];
    const normToRaw = [];
    let prevSpace = false;
    for (let i = 0; i < src.length; i++) {
      const code = src.charCodeAt(i);
      if (isArabicDiacriticCode(code)) continue;
      if (isSnippetWhitespaceCode(code)) {
        if (prevSpace || normChars.length === 0) continue;
        prevSpace = true;
        normChars.push(" ");
        normToRaw.push(i);
      } else {
        prevSpace = false;
        normChars.push(normalizeSnippetCharCode(code, src[i]));
        normToRaw.push(i);
      }
    }
    const normStr = normChars.join("");
    const { matchIdx, matchLen } = findSnippetMatchInNorm(normStr, tokens);
    if (matchIdx === -1) {
      const fallback = src.length > maxLen ? `${src.slice(0, maxLen).trim()}…` : src;
      return escapeHtml(fallback);
    }
    rawMatchStart = normToRaw[matchIdx];
    const lastNormIdx = Math.min(normToRaw.length - 1, matchIdx + Math.max(1, matchLen) - 1);
    rawMatchEnd = normToRaw[lastNormIdx] + 1;
  }

  while (rawMatchEnd < src.length && isArabicDiacriticCode(src.charCodeAt(rawMatchEnd))) {
    rawMatchEnd++;
  }
  const contextPad = Math.max(24, Math.floor((maxLen - (rawMatchEnd - rawMatchStart)) / 2));
  let winStart = Math.max(0, rawMatchStart - contextPad);
  let winEnd = Math.min(src.length, rawMatchEnd + contextPad);
  if (winStart > 0) {
    const sp = src.indexOf(" ", winStart);
    if (sp !== -1 && sp < rawMatchStart) winStart = sp + 1;
  }
  if (winEnd < src.length) {
    const sp = src.lastIndexOf(" ", winEnd);
    if (sp > rawMatchEnd) winEnd = sp;
  }
  const prefix = winStart > 0 ? "…" : "";
  const suffix = winEnd < src.length ? "…" : "";
  const before = escapeHtml(src.slice(winStart, rawMatchStart));
  const hit = escapeHtml(src.slice(rawMatchStart, rawMatchEnd));
  const after = escapeHtml(src.slice(rawMatchEnd, winEnd));
  return `${prefix}${before}<mark class="search-hl">${hit}</mark>${after}${suffix}`;
}

function scheduleIdleSlice(cb) {
  if (typeof requestIdleCallback === "function") {
    return requestIdleCallback(deadline => cb(deadline), { timeout: 60 });
  }
  return setTimeout(() => cb(null), 0);
}

let cachedBodySearchIdbKeys = null;

async function scanCachedDetailsForBodyMatches(tokens, metaMatchedIds, scanToken, onProgress) {
  const byId = new Map();
  if (Array.isArray(state.data)) {
    for (let i = 0; i < state.data.length; i++) {
      const it = state.data[i];
      if (isDiscoverableEntry(it)) byId.set(String(it.id), it);
    }
  }
  const hasBodyIndexCache = typeof bodySearchIndexCache !== "undefined" && bodySearchIndexCache && typeof bodySearchIndexCache.get === "function";
  const hasItemDetailCache = typeof itemDetailCache !== "undefined" && itemDetailCache && typeof itemDetailCache.get === "function";
  const candidateKeySet = new Set();
  if (hasItemDetailCache && typeof itemDetailCache.keys === "function") {
    for (const k of itemDetailCache.keys()) {
      const sk = String(k);
      if (byId.has(sk)) candidateKeySet.add(sk);
    }
  }
  const warmIndexReady = Boolean(
    hasBodyIndexCache &&
    cachedBodySearchIdbKeys &&
    cachedBodySearchIdbKeys.length > 0 &&
    bodySearchIndexCache.size >= cachedBodySearchIdbKeys.length
  );
  let idbKeys;
  if (warmIndexReady) {
    await Promise.resolve();
    if (scanToken !== bodySearchScanToken) return { cancelled: true, totalScanned: 0, matches: new Map() };
    idbKeys = cachedBodySearchIdbKeys;
  } else {
    idbKeys = await readCachedDetailKeysFromIdb();
    if (scanToken !== bodySearchScanToken) return { cancelled: true, totalScanned: 0, matches: new Map() };
    const discoverableKeys = [];
    if (Array.isArray(idbKeys)) {
      for (let i = 0; i < idbKeys.length; i++) {
        const sk = String(idbKeys[i]);
        if (byId.has(sk)) discoverableKeys.push(sk);
      }
    }
    cachedBodySearchIdbKeys = discoverableKeys;
    idbKeys = discoverableKeys;
  }
  for (let i = 0; i < idbKeys.length; i++) {
    const sk = String(idbKeys[i]);
    if (byId.has(sk)) candidateKeySet.add(sk);
  }
  if (hasBodyIndexCache && typeof bodySearchIndexCache.keys === "function") {
    for (const k of bodySearchIndexCache.keys()) {
      const sk = String(k);
      if (byId.has(sk)) candidateKeySet.add(sk);
    }
  }
  const candidateKeys = Array.from(candidateKeySet);
  const totalCached = candidateKeys.length;
  const matches = new Map();
  if (!totalCached) {
    if (typeof onProgress === "function") onProgress({ done: true, scanned: 0, total: 0, matches });
    return { cancelled: false, totalScanned: 0, matches };
  }

  const BODY_SEARCH_SLICE_BUDGET_MS = 10;
  const getNowMs = () => (typeof performance !== "undefined" && typeof performance.now === "function")
    ? performance.now()
    : (typeof Date !== "undefined" ? Date.now() : 0);

  let cursor = 0;
  let sliceDeadline = null;
  let sliceStartMs = getNowMs();
  const prefetchedDetails = new Map();
  while (cursor < totalCached) {
    if (scanToken !== bodySearchScanToken) {
      return { cancelled: true, totalScanned: cursor, matches };
    }
    const batch = candidateKeys.slice(cursor, cursor + BODY_SEARCH_CHUNK_SIZE);
    const missingKeys = [];
    const memDetails = new Map();
    for (let i = 0; i < batch.length; i++) {
      const key = batch[i];
      const it = byId.get(key);
      if (!it) continue;
      if (hasBodyIndexCache && bodySearchIndexCache.has(key)) continue;
      if (prefetchedDetails.has(key)) continue;
      let detail = null;
      if (hasItemDetailCache) {
        detail = itemDetailCache.get(it.id) || itemDetailCache.get(Number(key)) || itemDetailCache.get(key) || null;
      }
      if (detail) {
        memDetails.set(key, detail);
      } else {
        missingKeys.push(key);
      }
    }

    const didIdbBatchRead = missingKeys.length > 0;
    if (didIdbBatchRead) {
      const idbDetails = await readDetailsBatchFromIdb(missingKeys);
      if (scanToken !== bodySearchScanToken) {
        return { cancelled: true, totalScanned: cursor, matches };
      }
      for (let i = 0; i < missingKeys.length; i++) {
        const key = missingKeys[i];
        prefetchedDetails.set(key, idbDetails.get(key) || null);
      }
      sliceStartMs = getNowMs();
    }

    let foundNew = false;
    let batchIdx = 0;
    while (batchIdx < batch.length) {
      let processedInSlice = 0;
      while (batchIdx < batch.length) {
        if (processedInSlice > 0) {
          if (sliceStartMs > 0 && (getNowMs() - sliceStartMs) >= BODY_SEARCH_SLICE_BUDGET_MS) {
            break;
          }
          if (sliceDeadline && typeof sliceDeadline.timeRemaining === "function" && !sliceDeadline.didTimeout && sliceDeadline.timeRemaining() <= 2) {
            break;
          }
        }
        const key = batch[batchIdx++];
        processedInSlice++;
        const it = byId.get(key);
        if (!it) {
          prefetchedDetails.delete(key);
          continue;
        }
        let indexed = hasBodyIndexCache ? bodySearchIndexCache.get(key) : null;
        if (!indexed) {
          const detail = memDetails.get(key) || prefetchedDetails.get(key) || null;
          prefetchedDetails.delete(key);
          if (!detail) continue;
          const rawBody = extractDetailBodyText(detail);
          const normBody = rawBody ? normArSearch(rawBody) : "";
          indexed = { rawBody, normBody };
          if (hasBodyIndexCache) {
            bodySearchIndexCache.set(key, indexed);
          }
        } else {
          prefetchedDetails.delete(key);
        }
        if (!indexed.rawBody) continue;
        if (!matchesAllTokens(indexed.normBody, tokens)) continue;
        matches.set(it.id, {
          item: it,
          rawBody: indexed.rawBody,
          normBody: indexed.normBody,
          snippetHtml: null,
          snippetQueryNorm: "",
          bodyOnly: !metaMatchedIds.has(it.id)
        });
        foundNew = true;
      }
      cursor += processedInSlice;
      if (batchIdx < batch.length) {
        sliceDeadline = await new Promise(resolve => scheduleIdleSlice(resolve));
        if (scanToken !== bodySearchScanToken) {
          return { cancelled: true, totalScanned: cursor, matches };
        }
        sliceStartMs = getNowMs();
      }
    }
    const isDone = cursor >= totalCached;
    if (typeof onProgress === "function" && (isDone || (foundNew && (didIdbBatchRead || (sliceStartMs > 0 && (getNowMs() - sliceStartMs) >= BODY_SEARCH_SLICE_BUDGET_MS))))) {
      onProgress({ done: isDone, scanned: cursor, total: totalCached, matches });
    }
    if (!isDone && (didIdbBatchRead || (sliceStartMs > 0 && (getNowMs() - sliceStartMs) >= BODY_SEARCH_SLICE_BUDGET_MS))) {
      sliceDeadline = await new Promise(resolve => scheduleIdleSlice(resolve));
      if (scanToken !== bodySearchScanToken) {
        return { cancelled: true, totalScanned: cursor, matches };
      }
      sliceStartMs = getNowMs();
    }
  }
  return { cancelled: false, totalScanned: totalCached, matches };
}

function updateBodySearchStatusUi(text, action = null) {
  const statusEl = $("#bodySearchStatus");
  if (!statusEl) return;
  statusEl.textContent = "";
  if (text || (action && action.href && action.label)) {
    if (text) {
      const msgSpan = document.createElement("span");
      msgSpan.textContent = text;
      statusEl.appendChild(msgSpan);
    }
    if (action && action.href && action.label) {
      const link = document.createElement("a");
      link.className = "gs-body-status-link";
      link.href = action.href;
      link.textContent = action.label;
      statusEl.appendChild(link);
    }
    statusEl.hidden = false;
  } else {
    statusEl.hidden = true;
  }
}

function toggleBodyTextSearch(forceState = null) {
  const next = typeof forceState === "boolean" ? forceState : !state.bodyTextSearchEnabled;
  state.bodyTextSearchEnabled = next;
  const toggleBtn = $("#bodySearchToggle");
  if (toggleBtn) toggleBtn.setAttribute("aria-checked", String(next));
  announceStatus(next ? "تم تفعيل البحث في النصوص المحفوظة" : "تم إيقاف البحث في النصوص المحفوظة");
  activeBodyMatchesById = new Map();
  activeBodyScanQueryNorm = "";
  activeBodyScanComplete = false;
  activeBodyScanInFlight = false;
  renderGlobalSearchResults({ announce: true });
}

function createGlobalSearchCard(it, snippetHtml = "") {
  const wrap = document.createElement("div");
  wrap.className = "lib-card-wrap gs-card-wrap";

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "lib-card gs-card sl";
  btn.dataset.itemId = String(it.id);

  const cat = getItemTemporalCategory(it);
  const temporalLabel = getItemTemporalLabel(it);
  const shelf = getCanonicalShelf(it);
  const itemType = typeof it.type === "string" ? it.type.trim() : "";
  const isRedundantType = Boolean(itemType && shelf && itemType.replace(/^ال/, "") === shelf.replace(/^ال/, ""));
  const metaText = shelf
    ? (itemType && !isRedundantType ? `${shelf} • ${itemType}` : shelf)
    : itemType;

  btn.innerHTML = `
    <div class="gs-card-head">
      <div class="lib-title">${escapeHtml(normalizeUiDigits(it.title || ""))}</div>
      <span class="gs-temporal-badge is-${cat}">${escapeHtml(normalizeUiDigits(temporalLabel))}</span>
    </div>
    ${snippetHtml ? `<p class="gs-snippet">${snippetHtml}</p>` : ""}
    <div class="lib-card-foot">
      <div class="lib-meta">${escapeHtml(normalizeUiDigits(metaText))}</div>
    </div>
  `;
  btn.onclick = () => {
    if (normArSearch(state.globalSearch)) addRecentSearch(state.globalSearch);
    openItemReader(it, { dateObj: state.hijri, triggerEl: btn });
  };
  wrap.appendChild(btn);
  return wrap;
}

function buildCombinedSearchEntries(metaMatches, qNorm) {
  const tf = state.globalSearchTemporal || "all";
  const typeF = state.globalSearchType || "all";
  const catF = state.globalSearchCategory || "all";
  const useBodyMatches = Boolean(state.bodyTextSearchEnabled && qNorm && activeBodyMatchesById && activeBodyMatchesById.size > 0);
  const metaIds = new Set(metaMatches.map(it => it.id));
  const combined = metaMatches.map(it => {
    const bodyHit = useBodyMatches ? activeBodyMatchesById.get(it.id) : null;
    return { item: it, bodyHit };
  });

  if (useBodyMatches) {
    activeBodyMatchesById.forEach((hit, id) => {
      if (metaIds.has(id) || !hit || !hit.item || !isDiscoverableEntry(hit.item)) return;
      if (tf === "saved") {
        if (!isItemInAnyCollection(hit.item.id)) return;
      } else if (tf !== "all" && getItemTemporalCategory(hit.item) !== tf) {
        return;
      }
      if (typeF !== "all") {
        const itemType = typeof hit.item.type === "string" ? hit.item.type.trim() : "";
        if (itemType !== typeF) return;
      }
      if (catF !== "all" && catF !== "الكل") {
        if (getCanonicalShelf(hit.item) !== catF) return;
      }
      combined.push({ item: hit.item, bodyHit: hit });
    });
  }

  return combined;
}

function getVisibleSliceSignature(metaMatches, qNorm) {
  const combined = buildCombinedSearchEntries(metaMatches, qNorm);
  const limit = Number.isFinite(state.globalSearchLimit) && state.globalSearchLimit > 0
    ? state.globalSearchLimit
    : GLOBAL_SEARCH_PAGE_SIZE;
  const visible = combined.slice(0, limit);
  let sig = "";
  for (let i = 0; i < visible.length; i++) {
    sig += `${visible[i].item.id},`;
  }
  return sig;
}

function renderGlobalSearchResultsDom(metaMatches, { announce = false } = {}) {
  const grid = $("#globalSearchGrid");
  const countEl = $("#globalSearchCount");
  const loadMoreBtn = $("#globalSearchLoadMoreBtn");
  if (!grid) return;

  const qNorm = normArSearch(state.globalSearch);
  const tf = state.globalSearchTemporal || "all";
  const typeF = state.globalSearchType || "all";
  const catF = state.globalSearchCategory || "all";
  const allActsLabel = $("#searchAllActsLabel");
  if (allActsLabel) {
    if (qNorm) {
      allActsLabel.textContent = `نتائج البحث`;
    } else if (tf === "saved") {
      allActsLabel.textContent = "محفوظاتي";
    } else if (catF !== "all" && catF !== "الكل") {
      allActsLabel.textContent = catF;
    } else if (typeF !== "all") {
      allActsLabel.textContent = typeF;
    } else {
      allActsLabel.textContent = "جميع الأعمال";
    }
  }
  const combined = buildCombinedSearchEntries(metaMatches, qNorm);

  const limit = Number.isFinite(state.globalSearchLimit) && state.globalSearchLimit > 0
    ? state.globalSearchLimit
    : GLOBAL_SEARCH_PAGE_SIZE;
  const visible = combined.slice(0, limit);

  grid.innerHTML = "";
  if (!combined.length) {
    const emptyWrap = document.createElement("div");
    emptyWrap.className = "gs-empty-wrap";
    const emptyMsg = tf === "saved" && !qNorm
      ? "لا توجد أعمال محفوظة بعد. افتح أي عمل واضغط على أيقونة الحفظ لإضافته إلى محفوظاتي."
      : (state.bodyTextSearchEnabled && qNorm
        ? "لا توجد نتائج مطابقة في العناوين أو النصوص المحفوظة محلياً."
        : "لا توجد نتائج مطابقة لبحثك.");
    emptyWrap.innerHTML = `<p class="gs-empty">${emptyMsg}</p>`;
    if (!state.bodyTextSearchEnabled && qNorm) {
      const enableBtn = document.createElement("button");
      enableBtn.type = "button";
      enableBtn.className = "btn tonal sl";
      enableBtn.textContent = "تفعيل البحث في النصوص المحفوظة";
      enableBtn.onclick = () => toggleBodyTextSearch(true);
      emptyWrap.appendChild(enableBtn);
    }
    grid.appendChild(emptyWrap);
    if (countEl) countEl.textContent = "0 عمل";
    if (loadMoreBtn) hideAndMoveFocus(loadMoreBtn, $("#globalSearchInput"));
    if (announce) announceStatus("لا توجد نتائج مطابقة في البحث الشامل");
    return;
  }

  const tokens = qNorm ? qNorm.split(" ") : [];
  const frag = document.createDocumentFragment();
  for (let i = 0; i < visible.length; i++) {
    const entry = visible[i];
    const hit = entry.bodyHit;
    let snippetHtml = "";
    if (hit) {
      if (hit.snippetHtml === null || hit.snippetHtml === undefined || hit.snippetQueryNorm !== qNorm) {
        hit.snippetHtml = hit.rawBody ? extractHighlightedSnippet(hit.rawBody, tokens, 140, hit.normBody) : "";
        hit.snippetQueryNorm = qNorm;
      }
      snippetHtml = hit.snippetHtml;
    }
    frag.appendChild(createGlobalSearchCard(entry.item, snippetHtml));
  }
  grid.appendChild(frag);

  if (countEl) {
    countEl.textContent = visible.length < combined.length
      ? `عرض ${visible.length} من ${formatArCount(combined.length, { one: "عمل واحد", two: "عملين", few: "أعمال", many: "عملاً", other: "عمل" })}`
      : formatArCount(combined.length, { one: "عمل واحد", two: "عملان", few: "أعمال", many: "عملاً", other: "عمل" });
  }

  if (loadMoreBtn) {
    const remaining = combined.length - visible.length;
    if (remaining > 0) {
      loadMoreBtn.textContent = `عرض المزيد (${formatArCount(remaining, { one: "متبقٍ واحد", two: "متبقيان", few: "متبقية", many: "متبقياً", other: "متبقٍ" })})`;
      loadMoreBtn.hidden = false;
    } else {
      hideAndMoveFocus(loadMoreBtn, $("#globalSearchInput"));
    }
  }

  if (announce) {
    announceStatus(`تم العثور على ${formatArCount(combined.length, { one: "نتيجة واحدة", two: "نتيجتين", few: "نتائج", many: "نتيجة", other: "نتيجة" })} في البحث الشامل، يُعرض منها ${visible.length}`);
  }
}

function renderGlobalSearchResults({ announce = false } = {}) {
  const grid = $("#globalSearchGrid");
  const countEl = $("#globalSearchCount");
  const loadMoreBtn = $("#globalSearchLoadMoreBtn");
  if (!grid) return;

  const toggleBtn = $("#bodySearchToggle");
  if (toggleBtn) toggleBtn.setAttribute("aria-checked", String(Boolean(state.bodyTextSearchEnabled)));

  if (!state.dataLoaded) {
    if (countEl) countEl.textContent = "جارٍ التحميل...";
    if (loadMoreBtn) loadMoreBtn.hidden = true;
    renderDataPending(grid);
    return;
  }

  const qNorm = normArSearch(state.globalSearch);
  if (!qNorm) {
    bodySearchScanToken++;
    activeBodyMatchesById = new Map();
    activeBodyScanQueryNorm = "";
    activeBodyScanComplete = false;
    activeBodyScanInFlight = false;
    updateBodySearchStatusUi("");
    showRecentQueriesTray();
  } else {
    hideRecentQueriesTray();
    if (qNorm !== activeBodyScanQueryNorm) {
      activeBodyMatchesById = new Map();
      activeBodyScanQueryNorm = qNorm;
      activeBodyScanComplete = false;
      activeBodyScanInFlight = false;
    }
  }

  const metaMatches = getGlobalSearchMatches(state.globalSearch, state.globalSearchTemporal, state.globalSearchType);
  activeBodyScanMetaMatches = metaMatches;
  renderGlobalSearchResultsDom(metaMatches, { announce });

  if (!state.bodyTextSearchEnabled || !qNorm) {
    bodySearchScanToken++;
    activeBodyScanComplete = false;
    activeBodyScanInFlight = false;
    updateBodySearchStatusUi("");
    return;
  }

  if (qNorm === activeBodyScanQueryNorm && (activeBodyScanComplete || activeBodyScanInFlight)) {
    return;
  }

  let lastVisibleSig = getVisibleSliceSignature(metaMatches, qNorm);
  const tokens = qNorm.split(" ");
  const metaIds = new Set(metaMatches.map(it => it.id));
  const scanToken = ++bodySearchScanToken;
  activeBodyScanComplete = false;
  activeBodyScanInFlight = true;
  updateBodySearchStatusUi("جارٍ البحث في النصوص المحفوظة محلياً...");
  scanCachedDetailsForBodyMatches(tokens, metaIds, scanToken, progress => {
    if (scanToken !== bodySearchScanToken) return;
    activeBodyMatchesById = progress.matches;
    if (progress.total === 0) {
      activeBodyScanComplete = true;
      activeBodyScanInFlight = false;
      updateBodySearchStatusUi(
        "لا توجد نصوص محفوظة محلياً بعد — افتح أي عمل أو ",
        { href: "settings.html?from=calendar#offlineLibraryCard", label: "حمّل مكتبة القراءة دون إنترنت" }
      );
      return;
    }
    if (progress.done) {
      activeBodyScanComplete = true;
      activeBodyScanInFlight = false;
    }
    const currentMeta = activeBodyScanMetaMatches || metaMatches;
    const nextVisibleSig = getVisibleSliceSignature(currentMeta, qNorm);
    if (progress.done || nextVisibleSig !== lastVisibleSig) {
      lastVisibleSig = nextVisibleSig;
      renderGlobalSearchResultsDom(currentMeta, { announce: progress.done });
    }
    if (progress.done) {
      const discoverableCount = state.data.filter(isDiscoverableEntry).length;
      const textCountForms = { one: "نص واحد", two: "نصين", few: "نصوص", many: "نصاً", other: "نص" };
      if (discoverableCount > 0 && progress.total < discoverableCount) {
        updateBodySearchStatusUi(
          `تم فحص ${progress.total} من أصل ${formatArCount(discoverableCount, textCountForms)} محفوظ محلياً — `,
          { href: "settings.html?from=calendar#offlineLibraryCard", label: "استكمال تحميل المكتبة" }
        );
      } else {
        updateBodySearchStatusUi(`تم فحص ${formatArCount(progress.total, textCountForms)} محفوظ محلياً`);
      }
    } else {
      updateBodySearchStatusUi(`جارٍ فحص النصوص المحفوظة (${progress.scanned}/${progress.total})...`);
    }
  }).catch(() => {
    if (scanToken !== bodySearchScanToken) return;
    activeBodyScanInFlight = false;
    updateBodySearchStatusUi("");
  });
}

const debouncedRenderGlobalSearch = debounce(() => renderGlobalSearchResults({ announce: true }), 100);

function openGlobalSearchModal(triggerEl = null) {
  closeHeaderPopovers();
  dismissToast();
  const input = $("#globalSearchInput");
  if (input) {
    state.recentSearches = loadRecentSearches();
    input.value = state.globalSearch || "";
    if ($("#clearGlobalSearch")) $("#clearGlobalSearch").hidden = !state.globalSearch;
    renderGlobalSearchResults({ announce: false });
    input.focus();
    return;
  }
  if (typeof window !== "undefined" && window.location) {
    window.location.href = "calendar.html";
  }
}

if ($("#globalSearchInput")) {
  $("#globalSearchInput").oninput = e => {
    state.globalSearch = e.target.value;
    state.globalSearchLimit = GLOBAL_SEARCH_PAGE_SIZE;
    if (state.globalSearch) {
      if ($("#clearGlobalSearch")) $("#clearGlobalSearch").hidden = false;
      hideRecentQueriesTray();
    } else {
      if ($("#clearGlobalSearch")) hideAndMoveFocus($("#clearGlobalSearch"), $("#globalSearchInput"));
      showRecentQueriesTray();
    }
    debouncedRenderGlobalSearch();
  };
  $("#globalSearchInput").addEventListener("focus", e => {
    if (!normArSearch(e.target.value)) showRecentQueriesTray();
  });
  $("#globalSearchInput").addEventListener("keydown", e => {
    if (e.key === "Enter") {
      e.preventDefault();
      debouncedRenderGlobalSearch.cancel();
      if (normArSearch(e.target.value)) {
        addRecentSearch(e.target.value);
        hideRecentQueriesTray();
      }
      renderGlobalSearchResults({ announce: true });
    }
  });
}
if ($("#clearGlobalSearch")) {
  $("#clearGlobalSearch").onclick = () => {
    debouncedRenderGlobalSearch.cancel();
    bodySearchScanToken++;
    activeBodyMatchesById = new Map();
    activeBodyScanQueryNorm = "";
    activeBodyScanComplete = false;
    activeBodyScanInFlight = false;
    if ($("#globalSearchInput")) $("#globalSearchInput").value = "";
    state.globalSearch = "";
    state.globalSearchLimit = GLOBAL_SEARCH_PAGE_SIZE;
    hideAndMoveFocus($("#clearGlobalSearch"), $("#globalSearchInput"), true);
    renderGlobalSearchResults({ announce: true });
  };
}
if ($("#clearAllRecentQueriesBtn")) {
  $("#clearAllRecentQueriesBtn").onclick = () => clearAllRecentSearches();
}
if ($("#bodySearchToggle")) {
  $("#bodySearchToggle").onclick = () => toggleBodyTextSearch();
}
if ($("#globalSearchLoadMoreBtn")) {
  $("#globalSearchLoadMoreBtn").onclick = () => {
    state.globalSearchLimit = (state.globalSearchLimit || GLOBAL_SEARCH_PAGE_SIZE) + GLOBAL_SEARCH_PAGE_SIZE;
    const qNorm = normArSearch(state.globalSearch);
    if (state.bodyTextSearchEnabled && qNorm && activeBodyScanQueryNorm === qNorm && activeBodyScanComplete) {
      const metaMatches = getGlobalSearchMatches(state.globalSearch, state.globalSearchTemporal, state.globalSearchType);
      renderGlobalSearchResultsDom(metaMatches, { announce: true });
      return;
    }
    renderGlobalSearchResults({ announce: true });
  };
}

function jumpToHijriCalendar(event = null) {
  if (event && typeof event.preventDefault === "function") event.preventDefault();
  const target = $("#tab-calendar");
  if (!target) return false;
  const behavior = prefersReducedMotion() ? "auto" : "smooth";
  if (typeof target.scrollIntoView === "function") {
    target.scrollIntoView({ behavior, block: "start" });
  }
  const focusTarget = $("#calMonthTitle") || $("#calPrev") || target;
  if (focusTarget && typeof focusTarget.focus === "function") {
    if (focusTarget === target && !focusTarget.hasAttribute?.("tabindex")) {
      focusTarget.setAttribute?.("tabindex", "-1");
    }
    focusTarget.focus({ preventScroll: true });
  }
  announceStatus("تم الانتقال إلى التقويم الهجري");
  return true;
}

function jumpBackToSearch(event = null) {
  if (event && typeof event.preventDefault === "function") event.preventDefault();
  const target = $("#tab-search");
  if (!target) return false;
  const behavior = prefersReducedMotion() ? "auto" : "smooth";
  if (typeof target.scrollIntoView === "function") {
    target.scrollIntoView({ behavior, block: "start" });
  }
  const focusTarget = $("#globalSearchInput") || target;
  if (focusTarget && typeof focusTarget.focus === "function") {
    focusTarget.focus({ preventScroll: true });
  }
  announceStatus("تمت العودة إلى البحث");
  return true;
}

if ($("#calendarJumpBtn")) {
  $("#calendarJumpBtn").addEventListener("click", jumpToHijriCalendar);
}
if ($("#calendarBackToSearchBtn")) {
  $("#calendarBackToSearchBtn").addEventListener("click", jumpBackToSearch);
}

let lastConvertedG2H = null;
let calYearSelectPopulated = false;

function ensureCalendarYearOptions() {
  const yearSel = $("#calYearSelect");
  if (!yearSel || calYearSelectPopulated) return;
  calYearSelectPopulated = true;
  const frag = document.createDocumentFragment();
  for (let y = HIJRI_PICKER_MIN_YEAR; y <= HIJRI_PICKER_MAX_YEAR; y++) {
    const opt = document.createElement("option");
    opt.value = String(y);
    opt.textContent = String(y);
    frag.appendChild(opt);
  }
  yearSel.appendChild(frag);
}

function syncCalendarPickerControls(year, month) {
  ensureCalendarYearOptions();
  const monthSel = $("#calMonthSelect");
  const yearSel = $("#calYearSelect");
  if (monthSel) monthSel.value = String(clampHijriMonth(month));
  if (yearSel) yearSel.value = String(clampHijriYear(year));
}

function jumpCalendarToHijriDate(year, month, day = 1) {
  const y = clampHijriYear(year);
  const m = clampHijriMonth(month);
  const d = clampHijriDay(y, m, day, monthLen);
  state.viewHijri = { year: y, month: m };
  state.selectedDay = { year: y, month: m, day: d };
  renderCalendar();
  renderDayOccasions();
  announceStatus(`تم الانتقال إلى ${d} ${HIJRI_MONTHS[m - 1]} ${y}`);
}

function syncConverterDefaults() {
  const hDay = $("#convHijriDay");
  const hMonth = $("#convHijriMonth");
  const hYear = $("#convHijriYear");
  const gInput = $("#convGregInput");
  const src = state.selectedDay || state.hijri;
  if (src) {
    if (hDay && !hDay.dataset.userEdited) hDay.value = String(src.day);
    if (hMonth && !hMonth.dataset.userEdited) hMonth.value = String(src.month);
    if (hYear && !hYear.dataset.userEdited) hYear.value = String(src.year);
  }
  if (gInput && !gInput.dataset.userEdited) {
    gInput.value = TzDate.getCivilDateKey(new Date(), getActiveTimeZone());
  }
  const g2hRes = $("#convG2HResult");
  if (g2hRes && !g2hRes.hidden) {
    runGregorianToHijriConversion();
  }
  const h2gRes = $("#convH2GResult");
  if (h2gRes && !h2gRes.hidden) {
    runHijriToGregorianConversion();
  }
}

function runHijriToGregorianConversion() {
  const hDay = $("#convHijriDay");
  const hMonth = $("#convHijriMonth");
  const hYear = $("#convHijriYear");
  const resEl = $("#convH2GResult");
  if (!hDay || !hMonth || !hYear || !resEl) return null;
  const converted = convertHijriToGregorianDate(
    { year: hYear.value, month: hMonth.value, day: hDay.value },
    { hijriToGregorianFn: hijriToGregorian, monthLenFn: monthLen, formatGregorianDateArFn: formatGregorianDateAr }
  );
  if (!converted) {
    resEl.textContent = "تعذر تحويل التاريخ المدخل.";
    resEl.hidden = false;
    return null;
  }
  hDay.value = String(converted.hijri.day);
  hMonth.value = String(converted.hijri.month);
  hYear.value = String(converted.hijri.year);
  const dow = DOW_NAMES[converted.dayOfWeek] || "";
  resEl.textContent = `${dow} ${converted.gregorianLabel} (${converted.isoDate})`;
  resEl.hidden = false;
  return converted;
}

function runGregorianToHijriConversion() {
  const gInput = $("#convGregInput");
  const resEl = $("#convG2HResult");
  const jumpBtn = $("#convG2HJumpBtn");
  if (!gInput || !resEl) return null;
  const converted = convertGregorianIsoToHijri(gInput.value, {
    gregorianKeyToHijriKeyFn: gregorianKeyToHijriKey,
    hijriOffset: Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0,
    hijriMonths: HIJRI_MONTHS
  });
  if (!converted) {
    lastConvertedG2H = null;
    resEl.textContent = "أدخل تاريخاً ميلادياً صالحاً.";
    resEl.hidden = false;
    if (jumpBtn) jumpBtn.hidden = true;
    return null;
  }
  lastConvertedG2H = converted;
  resEl.textContent = converted.hijriLabel;
  resEl.hidden = false;
  if (jumpBtn) jumpBtn.hidden = false;
  return converted;
}

function renderUpcomingOccasionsCard() {
  const list = $("#upcomingOccList");
  if (!list) return;
  if (!state.dataLoaded || !state.hijriDayBuckets) {
    list.innerHTML = `<p class="cal-occ-empty">جارٍ تحميل المناسبات القادمة...</p>`;
    return;
  }
  const byId = (state.dataById instanceof Map && state.dataById.size === state.data.length)
    ? state.dataById
    : new Map(state.data.map(item => [item.id, item]));
  const upcoming = getUpcomingAnnualOccasions(state.hijri, state.hijriDayBuckets, byId, {
    limit: 6,
    monthLenFn: monthLen,
    diffHijriDaysFn: diffHijriDays,
    isPublishableFn: isPublishablePractice,
    hijriMonths: HIJRI_MONTHS,
    hijriToGregorianFn: hijriToGregorian,
    gregorianKeyToHijriKeyFn: gregorianKeyToHijriKey,
    hijriOffset: state.hijriOffset
  });
  const exportBtn = $("#upcomingOccExportIcsBtn");
  if (exportBtn) {
    exportBtn.disabled = !upcoming.length;
    exportBtn.onclick = async () => {
      if (!upcoming.length) return;
      try {
        const mod = await loadTimetableExportModule();
        const ics = mod.buildUpcomingOccasionsIcs(upcoming, {
          hijriToGregorian,
          calName: "المناسبات الدينية القادمة - مفاتيح الجنان"
        });
        const res = await mod.downloadOrShareExportFile(
          ics,
          `amli-occasions-${state.hijri?.year || "hijri"}.ics`,
          "text/calendar;charset=utf-8",
          "المناسبات الدينية القادمة"
        );
        if (res && res.ok) {
          const msg = res.method === "share" ? "تمت مشاركة ملف المناسبات" : "تم تصدير المناسبات القادمة بصيغة ICS";
          toast(msg, "success");
          announceStatus(msg);
        } else if (!res || !res.cancelled) {
          toast("تعذر تصدير ملف التقويم", "error");
          announceStatus("تعذر تصدير ملف التقويم");
        }
      } catch {
        toast("تعذر تصدير ملف التقويم", "error");
        announceStatus("تعذر تصدير ملف التقويم");
      }
    };
  }
  list.textContent = "";
  if (!upcoming.length) {
    list.innerHTML = `<p class="cal-occ-empty">لا توجد مناسبات قادمة متاحة حالياً.</p>`;
    return;
  }
  const frag = document.createDocumentFragment();
  upcoming.forEach(occ => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cal-upcoming-item sl";
    btn.dataset.year = String(occ.year);
    btn.dataset.month = String(occ.month);
    btn.dataset.day = String(occ.day);
    const whenText = occ.daysUntil === 0
      ? "اليوم"
      : (occ.daysUntil === 1
        ? "غداً"
        : `بعد ${formatArCount(occ.daysUntil, { one: "يوم واحد", two: "يومين", few: "أيام", many: "يوماً", other: "يوم" })}`);
    btn.innerHTML = `
      <span class="cal-upcoming-main">
        <span class="cal-upcoming-date">${escapeHtml(normalizeUiDigits(occ.dateLabel))}</span>
        <span class="cal-upcoming-title">${escapeHtml(normalizeUiDigits(occ.primaryTitle))}</span>
      </span>
      <span class="cal-upcoming-meta">${escapeHtml(whenText)}</span>
    `;
    btn.onclick = () => {
      jumpCalendarToHijriDate(occ.year, occ.month, occ.day);
    };
    frag.appendChild(btn);
  });
  list.appendChild(frag);
}

if ($("#calMonthSelect")) {
  $("#calMonthSelect").onchange = e => {
    const m = clampHijriMonth(e.target.value);
    const y = clampHijriYear(state.viewHijri.year);
    state.viewHijri = { year: y, month: m };
    renderCalendar();
    announceStatus(`${HIJRI_MONTHS[m - 1]} ${y}`);
  };
}
if ($("#calYearSelect")) {
  $("#calYearSelect").onchange = e => {
    const y = clampHijriYear(e.target.value);
    const m = clampHijriMonth(state.viewHijri.month);
    state.viewHijri = { year: y, month: m };
    renderCalendar();
    announceStatus(`${HIJRI_MONTHS[m - 1]} ${y}`);
  };
}
["#convHijriDay", "#convHijriMonth", "#convHijriYear"].forEach(sel => {
  const el = $(sel);
  if (el) el.addEventListener("input", () => { el.dataset.userEdited = "1"; });
});
const convGregInputEl = $("#convGregInput");
if (convGregInputEl) {
  const markGregEdited = () => { convGregInputEl.dataset.userEdited = "1"; };
  convGregInputEl.addEventListener("input", markGregEdited);
  convGregInputEl.addEventListener("change", markGregEdited);
}
if ($("#convH2GBtn")) {
  $("#convH2GBtn").onclick = () => { runHijriToGregorianConversion(); };
}
if ($("#convH2GJumpBtn")) {
  $("#convH2GJumpBtn").onclick = () => {
    const conv = runHijriToGregorianConversion();
    if (conv) jumpCalendarToHijriDate(conv.hijri.year, conv.hijri.month, conv.hijri.day);
  };
}
if ($("#convG2HBtn")) {
  $("#convG2HBtn").onclick = () => { runGregorianToHijriConversion(); };
}
if ($("#convG2HJumpBtn")) {
  $("#convG2HJumpBtn").onclick = () => {
    const conv = lastConvertedG2H || runGregorianToHijriConversion();
    if (conv) jumpCalendarToHijriDate(conv.year, conv.month, conv.day);
  };
}

function refreshCalendarTools() {
  syncConverterDefaults();
  renderUpcomingOccasionsCard();
}

function renderCalendarPage() {
  state.recentSearches = loadRecentSearches();
  renderCalendar();
  renderDayOccasions();
  refreshCalendarTools();
  renderSearchCategories();
  renderGlobalSearchResults({ announce: false });
}

Object.assign(coreHooks, {
  renderCalendar,
  renderDayOccasions,
  refreshCalendarTools,
  renderCalendarPage,
  closeCatModal,
  openGlobalSearchModal
});

let cancelIdleSearchIndex = null;

function scheduleIdleSearchPrecomputation(items) {
  if (typeof cancelIdleSearchIndex === "function") {
    cancelIdleSearchIndex();
    cancelIdleSearchIndex = null;
  }
  if (!Array.isArray(items) || !items.length) return;
  const CHUNK_SIZE = 100;
  let offset = 0;
  const step = () => {
    cancelIdleSearchIndex = null;
    if (offset >= items.length) return;
    const nextEnd = Math.min(items.length, offset + CHUNK_SIZE);
    precomputeSearchFields(items, offset, nextEnd);
    offset = nextEnd;
    if (offset < items.length) {
      cancelIdleSearchIndex = scheduleIdleWork(step, 1500);
    }
  };
  cancelIdleSearchIndex = scheduleIdleWork(step, 1500);
}

bootPage({
  pageId: "calendar",
  catalogNeeds: { index: true, schedule: true, buckets: true },
  onBeforeRender() {
    state.recentSearches = loadRecentSearches();
  },
  onRender() {
    renderCalendarPage();
    state.renderedTabs.calendar = true;
    state.dirtyTabs.calendar = false;
  },
  onCatalogHydrated(items) {
    scheduleIdleSearchPrecomputation(items);
  }
});
