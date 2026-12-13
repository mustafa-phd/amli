// Lazy ES module: Contextual Tasbih Engine, Worship Tracker Tab (#tab-tracker) & My Library Tab (#tab-library).
import {
  coreHooks,
  lazyHooks,
  state,
  $,
  $$,
  ic,
  setSvgIcon,
  escapeHtml,
  announceStatus,
  hideAndMoveFocus,
  toast,
  buildAccessibleButtonLabel,
  OBLIGATORY_PRAYER_IDS,
  TASBIH_STATE_KEY,
  DEFAULT_COLLECTION_ID,
  TASBIH_PRESETS,
  getTasbihPreset,
  getTasbihStageInfo,
  TASBIH_PRESET_ORDER,
  STATION_TASBIH_PRESETS,
  normalizeTasbihState,
  saveTasbihState,
  loadTasbihState,
  syncTasbihFabBadge,
  buildTasbihLaunchButtonsHtml,
  getDefaultCollection,
  getSavedReadingProgress
} from "./state.798089b3.js";

const addHijriDays = (...a) => coreHooks.addHijriDays?.(...a);
const hijriToGregorian = (...a) => coreHooks.hijriToGregorian?.(...a);
const getHijriDateKey = (...a) => coreHooks.getHijriDateKey?.(...a);
const isValidDateObj = (...a) => coreHooks.isValidDateObj?.(...a);
const resolveHijriDate = (...a) => coreHooks.resolveHijriDate?.(...a);
const setStepChecked = (...a) => coreHooks.setStepChecked?.(...a);
const toggleItemCompleteAll = (...a) => coreHooks.toggleItemCompleteAll?.(...a);
const getCompletionAriaLabel = (...a) => coreHooks.getCompletionAriaLabel?.(...a);
const getIslamicDayKey = (...a) => coreHooks.getIslamicDayKey?.(...a);
const getDailyStationProgress = (...a) => coreHooks.getDailyStationProgress?.(...a);
const recordWorshipDhikr = (...a) => coreHooks.recordWorshipDhikr?.(...a);
const getWorshipDayObligatoryCount = (...a) => coreHooks.getWorshipDayObligatoryCount?.(...a);
const computeWorshipStreaks = (...a) => coreHooks.computeWorshipStreaks?.(...a);
const resetWorshipHistory = (...a) => coreHooks.resetWorshipHistory?.(...a);
const setDailyStationStepChecked = (...a) => coreHooks.setDailyStationStepChecked?.(...a);
const toggleDailyStationCompleteAll = (...a) => coreHooks.toggleDailyStationCompleteAll?.(...a);
const fmtTime = (...a) => coreHooks.fmtTime?.(...a);
const buildWorshipStations = (...a) => coreHooks.buildWorshipStations?.(...a);
const getStationTotalSteps = (...a) => coreHooks.getStationTotalSteps?.(...a);
const refreshWorshipProgressUI = (...a) => coreHooks.refreshWorshipProgressUI?.(...a);
const renderDataPending = (...a) => coreHooks.renderDataPending?.(...a);
const renderCalendar = (...a) => coreHooks.renderCalendar?.(...a);
const renderDayOccasions = (...a) => coreHooks.renderDayOccasions?.(...a);
const renderOtherDeeds = (...a) => coreHooks.renderOtherDeeds?.(...a);
const createLibCard = (...a) => coreHooks.createLibCard?.(...a);
const getAccordionItems = (...a) => coreHooks.getAccordionItems?.(...a);
const openTasbihInTracker = (...a) => coreHooks.openTasbihInTracker?.(...a);
const getRequiredDetailBuckets = (...a) => coreHooks.getRequiredDetailBuckets?.(...a);
const getCachedDetailBuckets = (...a) => coreHooks.getCachedDetailBuckets?.(...a);
const downloadOfflineLibraryPack = (...a) => coreHooks.downloadOfflineLibraryPack?.(...a);
const scheduleIdleChunkWarming = (...a) => coreHooks.scheduleIdleChunkWarming?.(...a);
const openItemReader = (...a) => coreHooks.openItemReader?.(...a);
const bindModalQiblaLauncher = (...a) => coreHooks.bindModalQiblaLauncher?.(...a);
const syncProgressViews = (...a) => coreHooks.syncProgressViews?.(...a);

/* Contextual Tasbih Presets & Counter Engine */
function vibrateTasbih(kind) {
  try {
    if (state.tasbih && state.tasbih.haptic === false) return;
    if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
    if (kind === "complete") navigator.vibrate([40, 60, 40, 60, 80]);
    else if (kind === "stage") navigator.vibrate([25, 40, 25]);
    else navigator.vibrate(15);
  } catch {}
}

function setTasbihHaptic(enabled) {
  state.tasbih.haptic = Boolean(enabled);
  saveTasbihState();
  renderTasbihUI();
}


function selectTasbihPreset(presetId, { forceReset = true } = {}) {
  if (!TASBIH_PRESETS[presetId]) return;
  const samePreset = state.tasbih.presetId === presetId;
  if (!samePreset || forceReset || state.tasbih.completed) {
    state.tasbih = {
      presetId,
      stage: 0,
      count: 0,
      completed: false,
      customTarget: state.tasbih.customTarget,
      haptic: state.tasbih.haptic !== false
    };
    saveTasbihState();
  }
  syncTasbihFabBadge();
  renderTasbihUI();
}

function setTasbihCustomTarget(rawVal) {
  const str = String(rawVal ?? "").trim();
  if (!str) {
    state.tasbih.customTarget = null;
    state.tasbih.completed = false;
  } else {
    const num = Number.parseInt(str, 10);
    if (Number.isInteger(num) && num > 0) {
      const clamped = Math.min(10000, num);
      state.tasbih.customTarget = clamped;
      state.tasbih.completed = state.tasbih.presetId === "custom" && state.tasbih.count >= clamped;
    }
  }
  saveTasbihState();
  renderTasbihUI();
}

function tapTasbih() {
  const info = getTasbihStageInfo(state.tasbih);
  if (state.tasbih.completed) {
    return { event: "already_complete", ...info };
  }
  state.tasbih.count += 1;
  let event = "tap";

  if (info.target && state.tasbih.count >= info.target) {
    if (info.stageIndex < info.preset.stages.length - 1) {
      state.tasbih.stage = info.stageIndex + 1;
      state.tasbih.count = 0;
      event = "stage";
      vibrateTasbih("stage");
      const nextStage = info.preset.stages[state.tasbih.stage];
      announceStatus(`الانتقال إلى ${nextStage.label} (${nextStage.target} مرة)`);
    } else {
      state.tasbih.count = info.target;
      state.tasbih.completed = true;
      event = "complete";
      vibrateTasbih("complete");
      announceStatus(info.preset.completeMsg);
    }
  } else {
    vibrateTasbih("tap");
  }

  if (typeof recordWorshipDhikr === "function") {
    recordWorshipDhikr(1, event === "complete");
  }
  saveTasbihState();
  syncTasbihFabBadge();
  renderTasbihUI();
  if (typeof renderTrackerHistory === "function" && state.renderedTabs && state.renderedTabs.tracker) {
    renderTrackerHistory();
  }
  return { event, ...getTasbihStageInfo(state.tasbih) };
}

function undoTasbih() {
  const info = getTasbihStageInfo(state.tasbih);
  if (state.tasbih.completed) {
    state.tasbih.completed = false;
    state.tasbih.count = Math.max(0, state.tasbih.count - 1);
  } else if (state.tasbih.count > 0) {
    state.tasbih.count -= 1;
  } else if (state.tasbih.stage > 0) {
    state.tasbih.stage -= 1;
    const prevTarget = info.preset.stages[state.tasbih.stage].target || 1;
    state.tasbih.count = Math.max(0, prevTarget - 1);
  } else {
    return;
  }
  if (typeof recordWorshipDhikr === "function") {
    recordWorshipDhikr(-1, false);
  }
  saveTasbihState();
  syncTasbihFabBadge();
  renderTasbihUI();
  if (typeof renderTrackerHistory === "function" && state.renderedTabs && state.renderedTabs.tracker) {
    renderTrackerHistory();
  }
}

function resetTasbih() {
  state.tasbih.stage = 0;
  state.tasbih.count = 0;
  state.tasbih.completed = false;
  saveTasbihState();
  syncTasbihFabBadge();
  renderTasbihUI();
  announceStatus("تم تصفير عداد التسبيح");
}

function renderTasbihSurface(prefix) {
  const id = name => $(`#${prefix}${name}`);
  const presetList = id("PresetList");
  const stagesEl = id("Stages");
  const customRow = id("CustomRow");
  const customInput = id("CustomTargetInput");
  const completeBanner = id("CompleteBanner");
  const completeMsg = id("CompleteMsg");
  const dhikrLabel = id("DhikrLabel");
  const tapBtn = id("TapBtn");
  const countMain = id("CountMain");
  const countSub = id("CountSub");
  const tapHint = id("TapHint");
  const totalLine = id("TotalLine");
  const ringFill = id("RingFill");
  const undoBtn = id("UndoBtn");
  const hapticToggle = id("HapticToggle");
  const dailyTotalPill = id("DailyTotal");
  if (!presetList || !tapBtn) return;

  const info = getTasbihStageInfo(state.tasbih);
  const { preset, stageIndex, stage, target, totalTarget, totalCount } = info;

  presetList.innerHTML = TASBIH_PRESET_ORDER.map(pid => {
    const p = TASBIH_PRESETS[pid];
    const active = p.id === preset.id;
    const presetAria = buildAccessibleButtonLabel([p.name, p.shortTag], "اختيار صيغة التسبيح");
    return `<button type="button" class="tasbih-preset-btn sl" data-tasbih-preset="${p.id}" aria-pressed="${active}" aria-label="${presetAria}"><span>${p.name}</span> <span class="tasbih-preset-tag">${p.shortTag}</span></button>`;
  }).join("");
  $$(".tasbih-preset-btn", presetList).forEach(btn => {
    btn.onclick = () => selectTasbihPreset(btn.dataset.tasbihPreset, { forceReset: true });
  });

  if (preset.stages.length > 1) {
    stagesEl.hidden = false;
    stagesEl.innerHTML = preset.stages.map((s, idx) => {
      const isDone = state.tasbih.completed || idx < stageIndex;
      const isActive = !state.tasbih.completed && idx === stageIndex;
      const stageDoneCount = isDone ? s.target : (isActive ? state.tasbih.count : 0);
      return `<div class="tasbih-stage-pill${isDone ? " done" : (isActive ? " active" : "")}"><span>${s.label}</span><span class="tasbih-stage-num">${stageDoneCount}/${s.target}</span></div>`;
    }).join("");
  } else {
    stagesEl.hidden = true;
    stagesEl.innerHTML = "";
  }

  customRow.hidden = preset.id !== "custom";
  if (preset.id === "custom" && customInput && document.activeElement !== customInput) {
    customInput.value = state.tasbih.customTarget ? String(state.tasbih.customTarget) : "";
  }

  completeBanner.hidden = !state.tasbih.completed;
  if (completeMsg) completeMsg.textContent = preset.completeMsg;

  const countStr = String(state.tasbih.count);
  const subStr = target ? `من ${target}` : "عدّ حر";
  const hintStr = state.tasbih.completed ? "اكتمل الذكر" : "اضغط للتسبيح";
  dhikrLabel.textContent = stage.label;
  countMain.textContent = countStr;
  countSub.textContent = subStr;
  tapHint.textContent = hintStr;
  tapBtn.classList.toggle("is-complete", state.tasbih.completed);
  tapBtn.setAttribute("aria-label", buildAccessibleButtonLabel(
    [countStr, subStr, hintStr],
    state.tasbih.completed ? `اكتمل ${stage.label}` : `تسبيح ${stage.label}`
  ));

  if (preset.stages.length > 1 && totalTarget) {
    totalLine.hidden = false;
    totalLine.textContent = `المجموع الكلي: ${totalCount} / ${totalTarget}`;
  } else {
    totalLine.hidden = true;
    totalLine.textContent = "";
  }

  if (ringFill) {
    const circumference = 534.07;
    const ratio = target ? Math.min(1, state.tasbih.count / target) : 0;
    ringFill.setAttribute("stroke-dashoffset", String((circumference * (1 - ratio)).toFixed(2)));
  }

  if (undoBtn) {
    undoBtn.disabled = totalCount === 0 && !state.tasbih.completed;
  }

  if (hapticToggle) {
    hapticToggle.checked = state.tasbih.haptic !== false;
  }

  if (dailyTotalPill && typeof computeWorshipStreaks === "function") {
    const stats = computeWorshipStreaks(state.worshipHistory);
    dailyTotalPill.textContent = stats.todayTasbihSessions > 0
      ? `تسبيح اليوم: ${stats.todayDhikrTotal} (${stats.todayTasbihSessions} مكتمل)`
      : `تسبيح اليوم: ${stats.todayDhikrTotal}`;
  }
}

function renderTasbihUI() {
  renderTasbihSurface("tasbih");
  renderTasbihSurface("trackerTasbih");
}


/* Worship Tracker & Streak History Tab (#tab-tracker) */
const OBLIGATORY_SHORT_LABELS = {
  subh: "الصبح",
  dhuhr: "الظهر",
  asr: "العصر",
  maghrib: "المغرب",
  isha: "العشاء"
};
const ARABIC_SHORT_DOW = ["أحد", "إثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة", "سبت"];

function renderTrackerChecklist(now = new Date()) {
  const obGrid = $("#trackerObligatoryGrid");
  const nafList = $("#trackerNawafilList");
  const obBadge = $("#trackerTodayObligatoryBadge");
  const nafSummary = $("#trackerNawafilSummaryLabel");
  if (!obGrid) return;

  const hijriKey = getHijriDateKey(state.hijri) || getIslamicDayKey(now);
  const stations = state.stations.length ? state.stations : buildWorshipStations(now);
  const stationMap = new Map(stations.map(s => [s.id, s]));

  let obDone = 0;
  obGrid.innerHTML = "";
  OBLIGATORY_PRAYER_IDS.forEach(pid => {
    const st = stationMap.get(pid);
    const totalSteps = st ? getStationTotalSteps(st) : 0;
    const prog = getDailyStationProgress(hijriKey, pid);
    if (prog.done) obDone++;
    const shortLabel = OBLIGATORY_SHORT_LABELS[pid] || (st ? st.name : pid);
    const timeStr = st ? fmtTime(st.time) : "";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tracker-prayer-btn sl";
    btn.dataset.stationId = pid;
    btn.setAttribute("aria-pressed", String(prog.done));
    btn.setAttribute(
      "aria-label",
      buildAccessibleButtonLabel([shortLabel, timeStr], prog.done ? "إلغاء الإكمال" : "تحديد كمكتمل")
    );
    btn.innerHTML = `
      <span class="tracker-prayer-icon">${ic(prog.done ? "check_circle-fill" : "radio_button_unchecked", "s20")}</span>
      <span class="tracker-prayer-name">${shortLabel}</span>
      <span class="tracker-prayer-time">${timeStr}</span>
    `;
    btn.onclick = () => {
      const res = toggleDailyStationCompleteAll(hijriKey, pid, totalSteps);
      syncProgressViews(hijriKey);
      const label = st ? st.name : OBLIGATORY_SHORT_LABELS[pid];
      const msg = res.done ? `تم إتمام «${label}»` : `تم إلغاء إتمام «${label}»`;
      toast(msg);
      announceStatus(msg);
    };
    obGrid.appendChild(btn);
  });

  if (obBadge) {
    obBadge.textContent = `${obDone}/5 فرائض`;
    obBadge.classList.toggle("complete", obDone >= 5);
  }

  if (nafList) {
    const obligatorySet = new Set(OBLIGATORY_PRAYER_IDS);
    const nawafil = stations.filter(st => !obligatorySet.has(st.id));
    let nafDone = 0;
    nafList.innerHTML = "";
    nawafil.forEach(st => {
      const totalSteps = getStationTotalSteps(st);
      const prog = getDailyStationProgress(hijriKey, st.id);
      if (prog.done) nafDone++;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tracker-nafila-btn sl";
      btn.dataset.stationId = st.id;
      btn.setAttribute("aria-pressed", String(prog.done));
      btn.setAttribute("aria-label", getCompletionAriaLabel(st.name, prog.done));
      btn.innerHTML = `<span>${st.name}</span>${ic(prog.done ? "check_circle-fill" : "radio_button_unchecked", "s18")}`;
      btn.onclick = () => {
        const res = toggleDailyStationCompleteAll(hijriKey, st.id, totalSteps);
        syncProgressViews(hijriKey);
        const msg = res.done ? `تم إتمام «${st.name}»` : `تم إلغاء إتمام «${st.name}»`;
        toast(msg);
        announceStatus(msg);
      };
      nafList.appendChild(btn);
    });
    if (nafSummary) {
      nafSummary.textContent = `النوافل والأعمال اليومية (${nafDone}/${nawafil.length})`;
    }
  }
}

function renderTrackerHistory(now) {
  const grid = $("#trackerHistoryGrid");
  const curVal = $("#trackerCurrentStreakVal");
  const longVal = $("#trackerLongestStreakVal");
  const dhikrVal = $("#trackerTodayDhikrVal");
  const rangeBtn = $("#trackerHistoryRangeBtn");
  if (!grid) return;

  const refNow = isValidDateObj(now) ? now : new Date();
  const stats = computeWorshipStreaks(state.worshipHistory, now);
  if (curVal) curVal.textContent = String(stats.currentStreak);
  if (longVal) longVal.textContent = String(stats.longestStreak);
  if (dhikrVal) dhikrVal.textContent = String(stats.todayDhikrTotal);

  const days = state.historyRangeDays === 30 ? 30 : 7;
  grid.classList.toggle("is-30", days === 30);
  if (rangeBtn) {
    rangeBtn.textContent = days === 30 ? "عرض 7 أيام" : "عرض 30 يوماً";
    rangeBtn.setAttribute("aria-expanded", String(days === 30));
  }

  const todayHijri = resolveHijriDate(now) || state.hijri;
  const todayKey = getHijriDateKey(todayHijri);
  const cells = [];
  for (let i = days - 1; i >= 0; i--) {
    const h = addHijriDays(todayHijri, -i);
    const key = getHijriDateKey(h);
    const gregDate = typeof hijriToGregorian === "function"
      ? hijriToGregorian(h.year, h.month, h.day, refNow)
      : new Date(refNow.getFullYear(), refNow.getMonth(), refNow.getDate() - i);
    const count = getWorshipDayObligatoryCount(state.worshipHistory, key);
    const isComplete = count >= 5;
    const isPartial = count > 0 && count < 5;
    const isToday = key === todayKey;
    const dowLabel = isToday ? "اليوم" : (ARABIC_SHORT_DOW[gregDate.getDay()] || "");
    const dayNum = `${h.day}/${h.month}`;
    const dotsHtml = OBLIGATORY_PRAYER_IDS.map(pid => {
      const on = Boolean(state.worshipHistory[key]?.stations?.[pid]?.done);
      return `<span class="history-dot${on ? " on" : ""}"></span>`;
    }).join("");
    cells.push(`
      <div class="history-cell${isToday ? " is-today" : ""}${isComplete ? " is-complete" : (isPartial ? " is-partial" : "")}" data-date-key="${key}" aria-label="${key}: ${count} من 5 فرائض">
        <span class="history-day-lbl">${dowLabel}</span>
        <span class="history-date-num">${dayNum}</span>
        <span class="history-dots" aria-hidden="true">${dotsHtml}</span>
        <span class="history-count-lbl">${count}/5</span>
      </div>
    `);
  }
  grid.innerHTML = cells.join("");
}

function renderTrackerTab() {
  const now = new Date();
  renderTrackerChecklist(now);
  renderTrackerHistory(now);
  renderTasbihUI();
}


/* My Library Tab (#tab-library) */
function hideLibraryCollectionForms() {
  const f1 = $("#libNewColForm");
  const f2 = $("#libRenameColForm");
  const f3 = $("#libDeleteColConfirm");
  if (f1) f1.hidden = true;
  if (f2) f2.hidden = true;
  if (f3) f3.hidden = true;
}

function getCatalogItemById(id) {
  const num = Number(id);
  if (!Number.isInteger(num) || !Array.isArray(state.data)) return null;
  return state.data.find(it => it && Number(it.id) === num) || null;
}

function renderLibraryRecent() {
  const grid = $("#libraryRecentGrid");
  if (!grid) return;
  if (!state.dataLoaded) {
    renderDataPending(grid);
    return;
  }
  const mergedMap = new Map();
  (state.recentReads || []).forEach(r => {
    if (r && Number.isInteger(Number(r.id))) {
      mergedMap.set(Number(r.id), Number(r.updatedAt) || 0);
    }
  });
  Object.entries(state.readingProgress || {}).forEach(([k, v]) => {
    const id = Number(k);
    const ts = v && Number.isFinite(Number(v.updatedAt)) ? Number(v.updatedAt) : 0;
    if (Number.isInteger(id) && (!mergedMap.has(id) || ts > mergedMap.get(id))) {
      mergedMap.set(id, ts);
    }
  });
  const sortedIds = Array.from(mergedMap.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id);
  const items = sortedIds.map(id => getCatalogItemById(id)).filter(Boolean).slice(0, 12);

  grid.innerHTML = "";
  if (!items.length) {
    grid.innerHTML = `<div class="fav-empty" role="status">${ic("history", "s20")}<p>لم تقرأ أي عمل بعد. ستظهر هنا آخر الأدعية والزيارات التي فتحتها للعودة إليها بسرعة.</p></div>`;
    return;
  }
  items.forEach(it => {
    const card = createLibCard(it, false, true, null);
    const savedProg = getSavedReadingProgress(it.id);
    if (savedProg) {
      const pct = Math.max(1, Math.min(99, Math.round(savedProg.ratio * 100)));
      const foot = $(".card-prog-foot", card);
      if (foot) {
        const pill = document.createElement("span");
        pill.className = "lib-progress-pill";
        pill.textContent = `قراءة ${pct}%`;
        foot.appendChild(pill);
      }
    }
    grid.appendChild(card);
  });
}

function renderOfflineLibraryCard() {
  const card = $("#offlineLibraryCard");
  if (!card) return;
  const btn = $("#offlinePackDownloadBtn");
  const btnLabel = $("#offlinePackBtnLabel");
  const badge = $("#offlinePackReadyBadge");
  const statusEl = $("#offlinePackStatusText");
  const progWrap = $("#offlinePackProgressWrap");
  const progBar = $("#offlinePackProgressBar");

  const pack = state.offlinePack;
  const buckets = getRequiredDetailBuckets();
  const total = buckets.length || pack.totalBuckets || 15;
  const cachedCount = Math.min(total, pack.cachedBuckets ? pack.cachedBuckets.size : 0);
  const pct = total > 0 ? Math.round((cachedCount / total) * 100) : 0;
  const isReady = state.dataLoaded && total > 0 && cachedCount >= total;

  if (progWrap) {
    progWrap.setAttribute("aria-valuemax", String(total));
    progWrap.setAttribute("aria-valuenow", String(cachedCount));
  }
  if (progBar) {
    progBar.style.width = `${pct}%`;
  }
  if (badge) {
    badge.hidden = !isReady;
  }
  if (btn) {
    btn.hidden = isReady;
    btn.disabled = !state.dataLoaded || pack.downloading;
  }
  if (btnLabel) {
    if (pack.downloading) {
      btnLabel.textContent = `جارٍ التحميل (${cachedCount}/${total})...`;
    } else if (pack.error && cachedCount > 0) {
      btnLabel.textContent = `استئناف التحميل (${cachedCount}/${total})`;
    } else {
      btnLabel.textContent = "تحميل المكتبة (~1.3 م.ب)";
    }
  }
  if (statusEl) {
    if (!state.dataLoaded) {
      statusEl.textContent = "جارٍ تحضير قائمة الأعمال...";
    } else if (isReady) {
      const totalItems = Array.isArray(state.data) ? state.data.length : 696;
      statusEl.textContent = `تم حفظ جميع الحزم (${cachedCount} من ${total} • ${totalItems} عملاً) للقراءة دون إنترنت.`;
    } else if (pack.downloading) {
      statusEl.textContent = `جارٍ تنزيل حزم القراءة دون إنترنت: ${cachedCount} من ${total} حزمة (~1.3 م.ب)...`;
    } else if (pack.error) {
      statusEl.textContent = `توقف التحميل عند ${cachedCount} من ${total} حزمة. أعد المحاولة للاستئناف عند توفر الاتصال.`;
    } else {
      statusEl.textContent = `تم حفظ ${cachedCount} من ${total} حزمة (~1.3 م.ب) لقراءة جميع الأعمال دون إنترنت.`;
    }
  }
}

async function refreshOfflinePackStatus() {
  if (!state.dataLoaded) {
    renderOfflineLibraryCard();
    return;
  }
  const buckets = getRequiredDetailBuckets();
  const cachedSet = await getCachedDetailBuckets(buckets);
  state.offlinePack.totalBuckets = buckets.length;
  state.offlinePack.cachedBuckets = new Set(cachedSet);
  state.offlinePack.probed = true;
  renderOfflineLibraryCard();
}

function renderLibraryTab() {
  renderOfflineLibraryCard();
  if (state.dataLoaded && !state.offlinePack.downloading) {
    refreshOfflinePackStatus();
  }
  const chipsEl = $("#libraryCollectionChips");
  const grid = $("#libraryCollectionGrid");
  const manageBar = $("#libraryCollectionManageBar");
  const activeNameEl = $("#libraryActiveColName");
  const activeCountEl = $("#libraryActiveColCount");
  if (!chipsEl || !grid) return;

  if (!state.collections.some(c => c.id === state.activeLibraryCollectionId)) {
    state.activeLibraryCollectionId = DEFAULT_COLLECTION_ID;
  }
  const activeCol = state.collections.find(c => c.id === state.activeLibraryCollectionId) || getDefaultCollection();

  chipsEl.innerHTML = "";
  state.collections.forEach(col => {
    const b = document.createElement("button");
    b.type = "button";
    const isActive = col.id === activeCol.id;
    b.className = "chip sl" + (isActive ? " active" : "");
    b.dataset.colId = col.id;
    b.setAttribute("aria-pressed", String(isActive));
    const iconHtml = col.isDefault ? ic(isActive ? "bookmark-fill" : "bookmark", "s16") : "";
    b.innerHTML = `${iconHtml}<span>${escapeHtml(col.name)}</span><span class="chip-count">${col.items.length}</span>`;
    b.onclick = () => {
      state.activeLibraryCollectionId = col.id;
      hideLibraryCollectionForms();
      renderLibraryTab();
    };
    chipsEl.appendChild(b);
  });

  if (manageBar) {
    const isCustom = !activeCol.isDefault && activeCol.id !== DEFAULT_COLLECTION_ID;
    manageBar.hidden = !isCustom;
    if (activeNameEl) activeNameEl.textContent = activeCol.name;
    if (activeCountEl) activeCountEl.textContent = `${activeCol.items.length} عمل`;
  }

  if (!state.dataLoaded) {
    renderDataPending(grid);
  } else {
    const items = activeCol.items.map(id => getCatalogItemById(id)).filter(Boolean);
    grid.innerHTML = "";
    if (!items.length) {
      grid.innerHTML = `<div class="fav-empty" role="status">${ic("collections_bookmark", "s20")}<p>لا توجد أعمال محفوظة في «${escapeHtml(activeCol.name)}» بعد. افتح أي عمل واضغط على أيقونة الحفظ لإضافته هنا.</p></div>`;
    } else {
      items.forEach(it => grid.appendChild(createLibCard(it, false, true, null)));
    }
  }
  renderLibraryRecent();
}


let trackerTasbihUIInitialized = false;
function initTrackerTasbihUI() {
  if (trackerTasbihUIInitialized || typeof document === "undefined") return;
  trackerTasbihUIInitialized = true;
  if ($("#tasbihTapBtn")) $("#tasbihTapBtn").onclick = () => tapTasbih();
  if ($("#tasbihUndoBtn")) $("#tasbihUndoBtn").onclick = () => undoTasbih();
  if ($("#tasbihResetBtn")) $("#tasbihResetBtn").onclick = () => resetTasbih();
  if ($("#tasbihCustomTargetInput")) {
    $("#tasbihCustomTargetInput").oninput = e => setTasbihCustomTarget(e.target.value);
  }
  
  if ($("#trackerTasbihTapBtn")) $("#trackerTasbihTapBtn").onclick = () => tapTasbih();
  if ($("#trackerTasbihUndoBtn")) $("#trackerTasbihUndoBtn").onclick = () => undoTasbih();
  if ($("#trackerTasbihResetBtn")) $("#trackerTasbihResetBtn").onclick = () => resetTasbih();
  if ($("#trackerTasbihCustomTargetInput")) {
    $("#trackerTasbihCustomTargetInput").oninput = e => setTasbihCustomTarget(e.target.value);
  }
  if ($("#trackerTasbihHapticToggle")) {
    $("#trackerTasbihHapticToggle").onchange = e => setTasbihHaptic(e.target.checked);
  }
  
  if ($("#trackerHistoryRangeBtn")) {
    $("#trackerHistoryRangeBtn").onclick = () => {
      state.historyRangeDays = state.historyRangeDays === 30 ? 7 : 30;
      renderTrackerHistory();
      announceStatus(state.historyRangeDays === 30 ? "تم توسيع السجل إلى 30 يوماً" : "تم تقليص السجل إلى 7 أيام");
    };
  }
  if ($("#trackerResetAskBtn")) {
    $("#trackerResetAskBtn").onclick = () => {
      const box = $("#trackerResetConfirmBox");
      if (box) {
        box.hidden = false;
        const cancelBtn = $("#trackerResetCancelBtn");
        if (cancelBtn) cancelBtn.focus();
      }
    };
  }
  if ($("#trackerResetCancelBtn")) {
    $("#trackerResetCancelBtn").onclick = () => {
      hideAndMoveFocus($("#trackerResetConfirmBox"), $("#trackerResetAskBtn"));
    };
  }
  if ($("#trackerResetConfirmBtn")) {
    $("#trackerResetConfirmBtn").onclick = () => {
      resetWorshipHistory();
      hideAndMoveFocus($("#trackerResetConfirmBox"), $("#trackerResetAskBtn"));
      syncProgressViews(getHijriDateKey(state.hijri));
      renderTrackerTab();
      toast("تم تصفير سجل المتابعة");
      announceStatus("تم تصفير سجل المتابعة والأذكار");
    };
  }
  
  if ($("#offlinePackDownloadBtn")) {
    $("#offlinePackDownloadBtn").onclick = async () => {
      if (!state.dataLoaded || state.offlinePack.downloading) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        state.offlinePack.error = true;
        renderOfflineLibraryCard();
        toast("تعذر التحميل: لا يوجد اتصال بالإنترنت");
        return;
      }
      state.offlinePack.downloading = true;
      state.offlinePack.error = false;
      const controller = new AbortController();
      state.offlinePack.abortController = controller;
      renderOfflineLibraryCard();
      try {
        const res = await downloadOfflineLibraryPack({
          signal: controller.signal,
          onProgress: () => renderOfflineLibraryCard()
        });
        state.offlinePack.downloading = false;
        state.offlinePack.abortController = null;
        if (res.complete) {
          state.offlinePack.error = false;
          renderOfflineLibraryCard();
          toast("أصبحت المكتبة كاملة جاهزة للقراءة دون إنترنت");
          announceStatus("تم تحميل جميع حزم المكتبة للقراءة دون إنترنت");
        } else {
          state.offlinePack.error = res.failed.length > 0;
          renderOfflineLibraryCard();
          if (res.failed.length > 0) {
            toast("تعذر إكمال بعض الحزم. يمكنك الاستئناف لاحقاً");
          }
        }
      } catch {
        state.offlinePack.downloading = false;
        state.offlinePack.abortController = null;
        state.offlinePack.error = true;
        renderOfflineLibraryCard();
        toast("تعذر إكمال تحميل المكتبة دون إنترنت");
      }
    };
  }
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("online", () => {
      if (state.dataLoaded && !state.offlinePack.downloading) {
        scheduleIdleChunkWarming();
        renderOfflineLibraryCard();
      }
    });
  }
  
  if ($("#libNewColToggleBtn")) {
    $("#libNewColToggleBtn").onclick = () => {
      const form = $("#libNewColForm");
      if (!form) return;
      const willShow = form.hidden;
      hideLibraryCollectionForms();
      form.hidden = !willShow;
      if (willShow) {
        const inp = $("#libNewColInput");
        if (inp) { inp.value = ""; inp.focus(); }
      }
    };
  }
  if ($("#libNewColCancelBtn")) {
    $("#libNewColCancelBtn").onclick = () => {
      hideAndMoveFocus($("#libNewColForm"), $("#libNewColToggleBtn"));
    };
  }
  if ($("#libNewColForm")) {
    $("#libNewColForm").onsubmit = async e => {
      e.preventDefault();
      const inp = $("#libNewColInput");
      const res = await coreHooks.createCollection(inp ? inp.value : "");
      if (!res.ok) {
        toast(res.reason === "duplicate" ? "يوجد مجموعة بهذا الاسم بالفعل" : "أدخل اسماً للمجموعة");
        return;
      }
      state.activeLibraryCollectionId = res.collection.id;
      hideLibraryCollectionForms();
      renderLibraryTab();
      toast(`تم إنشاء مجموعة «${res.collection.name}»`);
      announceStatus(`تم إنشاء مجموعة ${res.collection.name}`);
    };
  }
  if ($("#libRenameColBtn")) {
    $("#libRenameColBtn").onclick = () => {
      const activeCol = state.collections.find(c => c.id === state.activeLibraryCollectionId);
      if (!activeCol || activeCol.isDefault) return;
      hideLibraryCollectionForms();
      const form = $("#libRenameColForm");
      const inp = $("#libRenameColInput");
      if (form && inp) {
        inp.value = activeCol.name;
        form.hidden = false;
        inp.focus();
        inp.select();
      }
    };
  }
  if ($("#libRenameColCancelBtn")) {
    $("#libRenameColCancelBtn").onclick = () => {
      hideAndMoveFocus($("#libRenameColForm"), $("#libRenameColBtn"));
    };
  }
  if ($("#libRenameColForm")) {
    $("#libRenameColForm").onsubmit = async e => {
      e.preventDefault();
      const inp = $("#libRenameColInput");
      const res = await coreHooks.renameCollection(state.activeLibraryCollectionId, inp ? inp.value : "");
      if (!res.ok) {
        toast(res.reason === "duplicate" ? "يوجد مجموعة بهذا الاسم بالفعل" : "أدخل اسماً صالحاً للمجموعة");
        return;
      }
      hideLibraryCollectionForms();
      renderLibraryTab();
      toast(`تم تغيير الاسم إلى «${res.collection.name}»`);
      announceStatus(`تمت إعادة تسمية المجموعة إلى ${res.collection.name}`);
    };
  }
  if ($("#libDeleteColBtn")) {
    $("#libDeleteColBtn").onclick = () => {
      const activeCol = state.collections.find(c => c.id === state.activeLibraryCollectionId);
      if (!activeCol || activeCol.isDefault) return;
      hideLibraryCollectionForms();
      const box = $("#libDeleteColConfirm");
      const msg = $("#libDeleteColConfirmMsg");
      if (msg) msg.textContent = `هل تريد حذف مجموعة «${activeCol.name}»؟`;
      if (box) {
        box.hidden = false;
        const cancelBtn = $("#libDeleteColCancelBtn");
        if (cancelBtn) cancelBtn.focus();
      }
    };
  }
  if ($("#libDeleteColCancelBtn")) {
    $("#libDeleteColCancelBtn").onclick = () => {
      hideAndMoveFocus($("#libDeleteColConfirm"), $("#libDeleteColBtn"));
    };
  }
  if ($("#libDeleteColConfirmBtn")) {
    $("#libDeleteColConfirmBtn").onclick = async () => {
      const res = await coreHooks.deleteCollection(state.activeLibraryCollectionId);
      hideLibraryCollectionForms();
      if (res.ok) {
        renderLibraryTab();
        toast(`تم حذف مجموعة «${res.deleted.name}»`);
        announceStatus(`تم حذف مجموعة ${res.deleted.name}`);
      }
    };
  }
}

lazyHooks.TASBIH_PRESETS = TASBIH_PRESETS;
lazyHooks.selectTasbihPreset = selectTasbihPreset;
lazyHooks.renderTasbihUI = renderTasbihUI;
lazyHooks.renderTrackerChecklist = renderTrackerChecklist;
lazyHooks.renderTrackerTab = renderTrackerTab;
lazyHooks.renderLibraryRecent = renderLibraryRecent;
lazyHooks.renderOfflineLibraryCard = renderOfflineLibraryCard;
lazyHooks.renderLibraryTab = renderLibraryTab;
lazyHooks.tapTasbih = tapTasbih;
lazyHooks.undoTasbih = undoTasbih;
lazyHooks.resetTasbih = resetTasbih;
lazyHooks.setTasbihCustomTarget = setTasbihCustomTarget;
lazyHooks.setTasbihHaptic = setTasbihHaptic;

if (typeof document !== "undefined" && !globalThis.__AMLI_TEST_MODE__) {
  initTrackerTasbihUI();
}

export {
  TASBIH_PRESETS,
  getTasbihPreset,
  getTasbihStageInfo,
  vibrateTasbih,
  setTasbihHaptic,
  selectTasbihPreset,
  setTasbihCustomTarget,
  tapTasbih,
  undoTasbih,
  resetTasbih,
  renderTasbihSurface,
  renderTasbihUI,
  OBLIGATORY_SHORT_LABELS,
  ARABIC_SHORT_DOW,
  renderTrackerChecklist,
  renderTrackerHistory,
  renderTrackerTab,
  hideLibraryCollectionForms,
  getCatalogItemById,
  renderLibraryRecent,
  renderOfflineLibraryCard,
  refreshOfflinePackStatus,
  renderLibraryTab,
  initTrackerTasbihUI,
  TASBIH_PRESET_ORDER,
  STATION_TASBIH_PRESETS,
  normalizeTasbihState,
  saveTasbihState,
  loadTasbihState,
  syncTasbihFabBadge,
  buildTasbihLaunchButtonsHtml
};
