// On-demand ES module: Tasbih presets, state normalizers, WebAudio synthesis, haptics & persistence (split from state.js).
import {
  coreHooks,
  lazyHooks,
  state,
  TASBIH_STATE_KEY,
  ic,
  announceStatus,
  isPlainRecord,
  isSafeObjectKey,
  readLocalStorageJson,
  writeLocalStorageJson,
  notifyBackupDataChanged
} from "./state.js";

const TASBIH_PRESETS = {
  custom: {
    id: "custom",
    name: "الذكر الحر",
    shortTag: "حر",
    launchLabel: "فتح الذكر الحر",
    stages: [
      { label: "الذكر الحر", target: null }
    ],
    completeMsg: "تقبل الله! بلغت الهدف المحدد للذكر"
  },
  zahra: {
    id: "zahra",
    name: "تسبيح الزهراء",
    shortTag: "100",
    launchLabel: "بدء تسبيح الزهراء",
    stages: [
      { label: "الله أكبر", target: 34 },
      { label: "الحمد لله", target: 33 },
      { label: "سبحان الله", target: 33 }
    ],
    completeMsg: "تقبل الله! أتممت تسبيح السيدة الزهراء عليها السلام"
  },
  tasbihat4: {
    id: "tasbihat4",
    name: "التسبيحات الأربع",
    shortTag: "100",
    launchLabel: "بدء التسبيحات الأربع",
    stages: [
      { label: "سبحان الله والحمد لله ولا إله إلا الله والله أكبر", target: 100 }
    ],
    completeMsg: "تقبل الله! أتممت التسبيحات الأربع"
  },
  jafar_tasbihat: {
    id: "jafar_tasbihat",
    name: "تسبيحات صلاة جعفر الطيار",
    shortTag: "300",
    launchLabel: "بدء تسبيحات صلاة جعفر الطيار",
    stages: [
      { label: "الركعة الأولى — التسبيحات الأربع", target: 75 },
      { label: "الركعة الثانية — التسبيحات الأربع", target: 75 },
      { label: "الركعة الثالثة — التسبيحات الأربع", target: 75 },
      { label: "الركعة الرابعة — التسبيحات الأربع", target: 75 }
    ],
    completeMsg: "تقبل الله! أتممت تسبيحات صلاة جعفر الطيار عليه السلام"
  },
  istighfar70: {
    id: "istighfar70",
    name: "الاستغفار 70",
    shortTag: "70",
    launchLabel: "بدء الاستغفار 70 مرة",
    stages: [
      { label: "أستغفر الله ربي وأتوب إليه", target: 70 }
    ],
    completeMsg: "تقبل الله! أتممت الاستغفار 70 مرة"
  },
  istighfar100: {
    id: "istighfar100",
    name: "الاستغفار 100",
    shortTag: "100",
    launchLabel: "بدء الاستغفار 100 مرة",
    stages: [
      { label: "أستغفر الله ربي وأتوب إليه", target: 100 }
    ],
    completeMsg: "تقبل الله! أتممت الاستغفار 100 مرة"
  },
  istighfar400: {
    id: "istighfar400",
    name: "استغفار زيادة العلم والمال",
    shortTag: "400",
    launchLabel: "بدء الاستغفار 400 مرة",
    stages: [
      { label: "أستغفر الله الذي لا إله إلا هو الحي القيوم الرحمن الرحيم بديع السماوات والأرض", target: 400 }
    ],
    completeMsg: "تقبل الله! أتممت استغفار زيادة العلم والمال"
  },
  afw300: {
    id: "afw300",
    name: "العفو 300",
    shortTag: "300",
    launchLabel: "بدء «العفو» 300 مرة",
    stages: [
      { label: "العفو", target: 300 }
    ],
    completeMsg: "تقبل الله! أتممت قول «العفو» 300 مرة"
  },
  salawat100: {
    id: "salawat100",
    name: "الصلاة على محمد وآل محمد",
    shortTag: "100",
    launchLabel: "بدء الصلاة على محمد وآل محمد",
    stages: [
      { label: "اللهم صل على محمد وآل محمد", target: 100 }
    ],
    completeMsg: "تقبل الله! أتممت الصلاة على محمد وآل محمد"
  },
  salawat70: {
    id: "salawat70",
    name: "صلوات ليلة الرغائب",
    shortTag: "70",
    launchLabel: "بدء صلوات ليلة الرغائب",
    stages: [
      { label: "اللهم صل على محمد النبي الأمي وعلى آله", target: 70 }
    ],
    completeMsg: "تقبل الله! أتممت صلوات ليلة الرغائب"
  },
  istighatha_zahra: {
    id: "istighatha_zahra",
    name: "استغاثة السيدة الزهراء",
    shortTag: "100",
    launchLabel: "بدء استغاثة السيدة الزهراء",
    stages: [
      { label: "يا مولاتي يا فاطمة أغيثيني", target: 100 }
    ],
    completeMsg: "تقبل الله! أتممت استغاثة السيدة فاطمة الزهراء عليها السلام"
  },
  iyyaka_nabudu: {
    id: "iyyaka_nabudu",
    name: "إياك نعبد وإياك نستعين",
    shortTag: "100",
    launchLabel: "بدء «إياك نعبد وإياك نستعين»",
    stages: [
      { label: "إياك نعبد وإياك نستعين", target: 100 }
    ],
    completeMsg: "تقبل الله! أتممت تكرار «إياك نعبد وإياك نستعين»"
  },
  rabb_ighfir: {
    id: "rabb_ighfir",
    name: "تسبيح صلاة العفو والاستغفار",
    shortTag: "150",
    launchLabel: "بدء تسبيح صلاة العفو والاستغفار",
    stages: [
      { label: "الركعة الأولى — رب اغفر لي", target: 75 },
      { label: "الركعة الثانية — رب اغفر لي", target: 75 }
    ],
    completeMsg: "تقبل الله! أتممت تسبيح صلاة العفو والاستغفار"
  },
  arafah_eve_tasbihat1000: {
    id: "arafah_eve_tasbihat1000",
    name: "تسبيحات ليلة عرفة",
    shortTag: "1000",
    launchLabel: "بدء تسبيحات ليلة عرفة",
    stages: [
      { label: "التسبيحات العشر في ليلة عرفة", target: 1000 }
    ],
    completeMsg: "تقبل الله! أتممت تسبيحات ليلة عرفة"
  },
  arafah_tasbihat: {
    id: "arafah_tasbihat",
    name: "تسبيحات يوم عرفة",
    shortTag: "200",
    launchLabel: "بدء تسبيحات يوم عرفة",
    stages: [
      { label: "سبحان الله والحمد لله ولا إله إلا الله والله أكبر", target: 100 },
      { label: "لا إله إلا الله وحده لا شريك له له الملك وله الحمد يحيي ويميت ويميت ويحيي وهو حي لا يموت بيده الخير وهو على كل شيء قدير", target: 10 },
      { label: "أستغفر الله الذي لا إله إلا هو الحي القيوم وأتوب إليه", target: 10 },
      { label: "يا الله", target: 10 },
      { label: "يا رحمن", target: 10 },
      { label: "يا رحيم", target: 10 },
      { label: "يا بديع السماوات والأرض يا ذا الجلال والإكرام", target: 10 },
      { label: "يا حي يا قيوم", target: 10 },
      { label: "يا حنان يا منان", target: 10 },
      { label: "يا لا إله إلا أنت", target: 10 },
      { label: "آمين", target: 10 }
    ],
    completeMsg: "تقبل الله! أتممت تسبيحات يوم عرفة"
  },
  ramadan_tasbihat10: {
    id: "ramadan_tasbihat10",
    name: "تسبيحات أيام شهر رمضان",
    shortTag: "10",
    launchLabel: "بدء تسبيحات أيام شهر رمضان",
    stages: [
      { label: "التسبيحات العشر في شهر رمضان", target: 10 }
    ],
    completeMsg: "تقبل الله! أتممت تسبيحات أيام شهر رمضان"
  },
  ramadan_sahar: {
    id: "ramadan_sahar",
    name: "تسبيحات السحر في رمضان",
    shortTag: "10",
    launchLabel: "بدء تسبيحات السحر في رمضان",
    stages: [
      { label: "سبحان من يعلم جوارح القلوب", target: 10 }
    ],
    completeMsg: "تقبل الله! أتممت تسبيحات السحر في رمضان"
  },
  dhulhijjah_tahlil10: {
    id: "dhulhijjah_tahlil10",
    name: "تهليلات عشر ذي الحجة",
    shortTag: "10",
    launchLabel: "بدء تهليلات عشر ذي الحجة",
    stages: [
      { label: "لا إله إلا الله عدد الليالي والدهور", target: 10 }
    ],
    completeMsg: "تقبل الله! أتممت تهليلات العشر الأوائل من ذي الحجة"
  },
  laan100: {
    id: "laan100",
    name: "لعن قتلة أمير المؤمنين",
    shortTag: "100",
    launchLabel: "بدء لعن قتلة أمير المؤمنين",
    stages: [
      { label: "اللهم العن قتلة أمير المؤمنين", target: 100 }
    ],
    completeMsg: "تقبل الله! أتممت الذكر المأثور"
  },
  qadr76: {
    id: "qadr76",
    name: "سورة القدر 76",
    shortTag: "76",
    launchLabel: "بدء عداد سورة القدر",
    stages: [
      { label: "سورة القدر", target: 76 }
    ],
    completeMsg: "تقبل الله! أتممت قراءة سورة القدر 76 مرة"
  },
  qadr1000: {
    id: "qadr1000",
    name: "سورة القدر 1000",
    shortTag: "1000",
    launchLabel: "بدء عداد سورة القدر 1000 مرة",
    stages: [
      { label: "سورة القدر", target: 1000 }
    ],
    completeMsg: "تقبل الله! أتممت قراءة سورة القدر 1000 مرة"
  },
  qadr10: {
    id: "qadr10",
    name: "سورة القدر 10",
    shortTag: "10",
    launchLabel: "بدء عداد سورة القدر 10 مرات",
    stages: [
      { label: "سورة القدر", target: 10 }
    ],
    completeMsg: "تقبل الله! أتممت قراءة سورة القدر 10 مرات"
  },
  tawhid100: {
    id: "tawhid100",
    name: "سورة التوحيد 100",
    shortTag: "100",
    launchLabel: "بدء عداد سورة التوحيد 100 مرة",
    stages: [
      { label: "سورة التوحيد", target: 100 }
    ],
    completeMsg: "تقبل الله! أتممت قراءة سورة التوحيد 100 مرة"
  },
  tawhid70: {
    id: "tawhid70",
    name: "سورة التوحيد 70",
    shortTag: "70",
    launchLabel: "بدء عداد سورة التوحيد 70 مرة",
    stages: [
      { label: "سورة التوحيد", target: 70 }
    ],
    completeMsg: "تقبل الله! أتممت قراءة سورة التوحيد 70 مرة"
  },
  tawhid12: {
    id: "tawhid12",
    name: "سورة التوحيد 12",
    shortTag: "12",
    launchLabel: "بدء عداد سورة التوحيد 12 مرة",
    stages: [
      { label: "سورة التوحيد", target: 12 }
    ],
    completeMsg: "تقبل الله! أتممت قراءة سورة التوحيد 12 مرة"
  },
  first_month_prayer: {
    id: "first_month_prayer",
    name: "صلاة أول الشهر",
    shortTag: "60",
    launchLabel: "بدء عداد صلاة أول الشهر",
    stages: [
      { label: "الركعة الأولى — سورة التوحيد", target: 30 },
      { label: "الركعة الثانية — سورة القدر", target: 30 }
    ],
    completeMsg: "تقبل الله! أتممت قراءة صلاة أول الشهر"
  },
  shahada100: {
    id: "shahada100",
    name: "آية الشهادة 100",
    shortTag: "100",
    launchLabel: "بدء عداد آية الشهادة",
    stages: [
      { label: "شهد الله أنه لا إله إلا هو والملائكة وأولو العلم قائماً بالقسط", target: 100 }
    ],
    completeMsg: "تقبل الله! أتممت قراءة آية الشهادة 100 مرة"
  },
  insan10: {
    id: "insan10",
    name: "سورة الإنسان 10",
    shortTag: "10",
    launchLabel: "بدء عداد سورة الإنسان",
    stages: [
      { label: "سورة الإنسان", target: 10 }
    ],
    completeMsg: "تقبل الله! أتممت قراءة سورة الإنسان 10 مرات"
  },
  safar_dua10: {
    id: "safar_dua10",
    name: "دعاء شهر صفر 10",
    shortTag: "10",
    launchLabel: "بدء عداد دعاء شهر صفر",
    stages: [
      { label: "دعاء شهر صفر لدفع البلاء", target: 10 }
    ],
    completeMsg: "تقبل الله! أتممت قراءة دعاء شهر صفر 10 مرات"
  },
  nisan70: {
    id: "nisan70",
    name: "أذكار ماء نيسان 70",
    shortTag: "70",
    launchLabel: "بدء عداد أذكار ماء نيسان",
    stages: [
      { label: "أذكار ماء نيسان", target: 70 }
    ],
    completeMsg: "تقبل الله! أتممت أذكار ماء نيسان 70 مرة"
  },
  takbirat3: {
    id: "takbirat3",
    name: "التكبيرات الثلاث بعد الصلاة",
    shortTag: "3",
    launchLabel: "بدء التكبيرات الثلاث بعد الصلاة",
    stages: [
      { label: "الله أكبر", target: 3 }
    ],
    completeMsg: "تقبل الله! أتممت التكبيرات الثلاث بعد الصلاة"
  },
  basmala_hawqala7: {
    id: "basmala_hawqala7",
    name: "البسملة والحوقلة 7",
    shortTag: "7",
    launchLabel: "بدء البسملة والحوقلة 7 مرات",
    stages: [
      { label: "بسم الله الرحمن الرحيم لا حول ولا قوة إلا بالله العلي العظيم", target: 7 }
    ],
    completeMsg: "تقبل الله! أتممت البسملة والحوقلة 7 مرات"
  },
  shukr100: {
    id: "shukr100",
    name: "سجدة الشكر 100",
    shortTag: "100",
    launchLabel: "بدء ذكر سجدة الشكر 100 مرة",
    stages: [
      { label: "شكراً لله", target: 100 }
    ],
    completeMsg: "تقبل الله! أتممت ذكر سجدة الشكر 100 مرة"
  }
};

const TASBIH_PRESET_ORDER = [
  "custom",
  "zahra",
  "tasbihat4",
  "jafar_tasbihat",
  "istighfar70",
  "istighfar100",
  "istighfar400",
  "afw300",
  "salawat100",
  "salawat70",
  "shukr100",
  "basmala_hawqala7",
  "takbirat3",
  "istighatha_zahra",
  "iyyaka_nabudu",
  "rabb_ighfir",
  "arafah_eve_tasbihat1000",
  "arafah_tasbihat",
  "ramadan_tasbihat10",
  "ramadan_sahar",
  "dhulhijjah_tahlil10",
  "laan100",
  "qadr76",
  "qadr1000",
  "qadr10",
  "tawhid100",
  "tawhid70",
  "tawhid12",
  "first_month_prayer",
  "shahada100",
  "insan10",
  "safar_dua10",
  "nisan70"
];
const TASBIH_CUSTOM_PRESETS_MAX = 20;
const TASBIH_CUSTOM_LABEL_MAX = 60;
const TASBIH_CUSTOM_STAGES_MAX = 10;
const DEED_TASBIH_PRESETS = Object.freeze({
  3: ["zahra"],
  4: ["zahra"],
  5: ["zahra", "istighfar70"],
  6: ["zahra"],
  7: ["zahra"],
  8: ["zahra"],
  20: ["jafar_tasbihat"],
  23: ["zahra", "tawhid100"],
  26: ["tawhid100"],
  27: ["tasbihat4"],
  28: ["shahada100"],
  30: ["insan10"],
  31: ["tawhid70"],
  34: ["iyyaka_nabudu"],
  35: ["jafar_tasbihat"],
  96: ["istighfar70", "tawhid100"],
  106: ["salawat70"],
  119: ["salawat100", "tawhid100"],
  145: ["ramadan_sahar"],
  147: ["ramadan_tasbihat10"],
  159: ["istighfar70"],
  160: ["istighfar100", "laan100"],
  173: ["qadr1000"],
  179: ["istighfar70"],
  184: ["dhulhijjah_tahlil10"],
  185: ["zahra"],
  186: ["arafah_eve_tasbihat1000"],
  188: ["arafah_tasbihat"],
  197: ["safar_dua10"],
  209: ["first_month_prayer"],
  211: ["nisan70"],
  413: ["zahra"],
  415: ["takbirat3"],
  422: ["tawhid12"],
  426: ["zahra"],
  427: ["qadr76"],
  429: ["basmala_hawqala7"],
  436: ["shukr100"],
  439: ["zahra"],
  467: ["istighfar400"],
  471: ["qadr10"],
  482: ["salawat100"],
  484: ["istighfar70"],
  496: ["istighatha_zahra"],
  498: ["iyyaka_nabudu", "zahra", "salawat100"],
  499: ["iyyaka_nabudu"],
  502: ["istighfar70"],
  504: ["rabb_ighfir"]
});
const STATION_TASBIH_PRESETS = {
  subh: ["zahra"],
  dhuhr: ["zahra"],
  asr: ["zahra"],
  maghrib: ["zahra"],
  isha: ["zahra"],
  nafila_asr: ["istighfar70"],
  layl: ["istighfar70", "afw300", "zahra"]
};

const DEDICATED_TASBIH_DEED_IDS = Object.freeze(new Set([
  145, // تسبيحات السحر في شهر رمضان
  147, // تسبيحات كل يوم من شهر رمضان
  184, // تهليلات أمير المؤمنين في العشر الأوائل من ذي الحجة
  188, // تسبيحات رسول الله في يوم عرفة
  197, // دعاء شهر صفر لدفع البلاء (10 مرات)
  413, // تسبيح السيدة الزهراء عليها السلام
  415, // استحباب التكبيرات الثلاث بعد الفراغ من الصلاة
  422, // فضيلة سورة التوحيد بعد كل صلاة
  427, // فضيلة سورة القدر وكيفية توزيعها 76 مرة
  429, // فضيلة البسملة والحوقلة (7 مرات)
  436, // كيفية سجدة الشكر (100 مرة)
  467  // الاستغفار لزيادة العلم والمال (400 مرة)
]));

function getDedicatedTasbihPresetId(item) {
  if (!item || item.id == null) return null;
  const numId = Number(item.id);
  const isDedicated = DEDICATED_TASBIH_DEED_IDS.has(numId)
    || String(item.type || "").trim() === "تسبيحات وتهليلات واستغفار";
  if (!isDedicated) return null;
  const presetIds = DEED_TASBIH_PRESETS[numId];
  if (!Array.isArray(presetIds) || presetIds.length !== 1) return null;
  const pid = presetIds[0];
  return typeof pid === "string" && Object.hasOwn(TASBIH_PRESETS, pid) ? pid : null;
}

function createDefaultTasbihState() {
  return {
    presetId: "custom",
    stage: 0,
    count: 0,
    completed: false,
    customTarget: null,
    haptic: true,
    sound: false,
    fullAreaTap: false,
    customLabel: "",
    customPresets: [],
    presetProgress: {}
  };
}

function sanitizeTasbihCustomLabel(raw) {
  if (typeof raw !== "string") return "";
  return raw.replace(/\s+/g, " ").trim().slice(0, TASBIH_CUSTOM_LABEL_MAX);
}

function normalizeTasbihCustomStages(rawStages) {
  if (!Array.isArray(rawStages) || !rawStages.length) return null;
  const out = [];
  for (let i = 0; i < rawStages.length && out.length < TASBIH_CUSTOM_STAGES_MAX; i++) {
    const st = rawStages[i];
    if (!isPlainRecord(st)) continue;
    const label = sanitizeTasbihCustomLabel(st.label);
    if (!label) continue;
    const target = Number.isInteger(st.target) && st.target >= 1 && st.target <= 10000
      ? st.target
      : null;
    out.push({ label, target });
  }
  return out.length > 1 ? out : null;
}

function normalizeTasbihCustomPresets(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  const seenIds = new Set();
  for (let i = 0; i < rawList.length && out.length < TASBIH_CUSTOM_PRESETS_MAX; i++) {
    const entry = rawList[i];
    if (!isPlainRecord(entry)) continue;
    const label = sanitizeTasbihCustomLabel(entry.label);
    if (!label) continue;
    const stages = normalizeTasbihCustomStages(entry.stages);
    const target = stages
      ? stages.reduce((sum, s) => sum + (s.target || 0), 0) || null
      : (Number.isInteger(entry.target) && entry.target >= 1 && entry.target <= 10000
        ? entry.target
        : null);
    const rawId = typeof entry.id === "string" ? entry.id.trim() : "";
    const id = /^custom:[a-z0-9_-]{1,40}$/i.test(rawId)
      ? rawId
      : `custom:dhikr_${out.length + 1}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    const normalizedEntry = { id, label, target };
    if (stages) normalizedEntry.stages = stages;
    out.push(normalizedEntry);
  }
  return out;
}

function getTasbihPreset(presetId = state.tasbih.presetId, tasbih = state.tasbih) {
  if (typeof presetId === "string" && Object.hasOwn(TASBIH_PRESETS, presetId)) {
    return TASBIH_PRESETS[presetId];
  }
  const saved = tasbih && Array.isArray(tasbih.customPresets) ? tasbih.customPresets : [];
  const match = typeof presetId === "string" ? saved.find(p => p && p.id === presetId) : null;
  if (match) {
    const customStages = Array.isArray(match.stages) && match.stages.length > 1
      ? match.stages
      : [{ label: match.label, target: match.target }];
    const totalT = customStages.reduce((sum, s) => sum + (s.target || 0), 0);
    return {
      id: match.id,
      name: match.label,
      shortTag: totalT > 0 ? String(totalT) : "حر",
      launchLabel: `بدء ${match.label}`,
      stages: customStages,
      completeMsg: `تقبل الله! أتممت ${match.label}`,
      isCustomSaved: true
    };
  }
  return TASBIH_PRESETS.custom;
}

function getTasbihStageInfo(tasbih = state.tasbih) {
  const preset = getTasbihPreset(tasbih.presetId, tasbih);
  const stageIndex = Math.max(0, Math.min(preset.stages.length - 1, Number(tasbih.stage) || 0));
  const rawStage = preset.stages[stageIndex];
  const customLabel = preset.id === "custom" ? sanitizeTasbihCustomLabel(tasbih.customLabel) : "";
  const stage = customLabel ? { ...rawStage, label: customLabel } : rawStage;
  const target = preset.id === "custom"
    ? (Number.isInteger(tasbih.customTarget) && tasbih.customTarget > 0 ? tasbih.customTarget : null)
    : stage.target;
  const totalTarget = preset.id === "custom"
    ? target
    : preset.stages.reduce((sum, s) => sum + (s.target || 0), 0);
  let priorCount = 0;
  for (let i = 0; i < stageIndex; i++) {
    priorCount += preset.stages[i].target || 0;
  }
  const totalCount = priorCount + (Number(tasbih.count) || 0);
  return { preset, stageIndex, stage, target, totalTarget, totalCount };
}

function normalizeTasbihPresetEntry(rawEntry, presetId, customTarget, customPresets) {
  const preset = getTasbihPreset(presetId, { customPresets });
  const src = isPlainRecord(rawEntry) ? rawEntry : {};
  const stage = Number.isInteger(src.stage) && src.stage >= 0 && src.stage < preset.stages.length ? src.stage : 0;
  const maxStageTarget = presetId === "custom" ? customTarget : preset.stages[stage].target;
  let count = Number.isInteger(src.count) && src.count >= 0 ? src.count : 0;
  if (maxStageTarget && count > maxStageTarget) count = maxStageTarget;
  const completed = Boolean(src.completed && maxStageTarget && stage === preset.stages.length - 1 && count >= maxStageTarget);
  return { stage, count, completed };
}

function normalizeTasbihPresetProgress(rawMap, customTarget, customPresets) {
  const out = {};
  if (!isPlainRecord(rawMap)) return out;
  const validCustomIds = new Set(Array.isArray(customPresets) ? customPresets.map(p => p?.id).filter(Boolean) : []);
  for (const key of Object.keys(rawMap)) {
    if (!isSafeObjectKey(key)) continue;
    if (!Object.hasOwn(TASBIH_PRESETS, key) && !validCustomIds.has(key)) continue;
    out[key] = normalizeTasbihPresetEntry(rawMap[key], key, customTarget, customPresets);
  }
  return out;
}

function normalizeTasbihState(raw) {
  if (!raw || typeof raw !== "object") return createDefaultTasbihState();
  const customPresets = normalizeTasbihCustomPresets(raw.customPresets);
  const customLabel = sanitizeTasbihCustomLabel(raw.customLabel);
  const isSavedCustom = typeof raw.presetId === "string" && customPresets.some(p => p.id === raw.presetId);
  const presetId = typeof raw.presetId === "string" && (Object.hasOwn(TASBIH_PRESETS, raw.presetId) || isSavedCustom)
    ? raw.presetId
    : "custom";
  const customTarget = Number.isInteger(raw.customTarget) && raw.customTarget > 0 && raw.customTarget <= 10000
    ? raw.customTarget
    : null;
  const activeEntry = normalizeTasbihPresetEntry(raw, presetId, customTarget, customPresets);
  const presetProgress = normalizeTasbihPresetProgress(raw.presetProgress, customTarget, customPresets);
  presetProgress[presetId] = { ...activeEntry };
  return {
    presetId,
    stage: activeEntry.stage,
    count: activeEntry.count,
    completed: activeEntry.completed,
    customTarget,
    haptic: raw.haptic !== false,
    sound: raw.sound === true,
    fullAreaTap: raw.fullAreaTap === true,
    customLabel,
    customPresets,
    presetProgress
  };
}

const TASBIH_STATE_SAVE_DEBOUNCE_MS = 1200;
const TASBIH_MERGEABLE_FIELDS = ["haptic", "sound", "fullAreaTap", "customTarget", "customLabel", "customPresets"];
let tasbihStateSaveTimerId = null;
let tasbihStateDirty = false;
let tasbihStateHydrated = false;
const tasbihLocalDirtyFields = new Set();

function clearTasbihSaveTimer() {
  if (tasbihStateSaveTimerId !== null) {
    clearTimeout(tasbihStateSaveTimerId);
    tasbihStateSaveTimerId = null;
  }
}

function readTasbihStateFromStorage() {
  const parsed = readLocalStorageJson(TASBIH_STATE_KEY, undefined);
  return parsed === undefined ? null : normalizeTasbihState(parsed);
}

function markTasbihDirtyFields(...fields) {
  for (const f of fields) {
    if (f) tasbihLocalDirtyFields.add(f);
  }
}

function writeTasbihStateNow() {
  tasbihStateHydrated = true;
  if (!isPlainRecord(state.tasbih.presetProgress)) {
    state.tasbih.presetProgress = {};
  }
  if (tasbihLocalDirtyFields.size > 0) {
    const latest = readTasbihStateFromStorage();
    if (latest) {
      for (const field of TASBIH_MERGEABLE_FIELDS) {
        if (!tasbihLocalDirtyFields.has(field)) {
          state.tasbih[field] = latest[field];
        }
      }
      if (isPlainRecord(latest.presetProgress)) {
        state.tasbih.presetProgress = { ...latest.presetProgress, ...state.tasbih.presetProgress };
      }
    }
    tasbihLocalDirtyFields.clear();
  }
  if (typeof state.tasbih.presetId === "string" && isSafeObjectKey(state.tasbih.presetId)) {
    state.tasbih.presetProgress[state.tasbih.presetId] = {
      stage: Number.isInteger(state.tasbih.stage) && state.tasbih.stage >= 0 ? state.tasbih.stage : 0,
      count: Number.isInteger(state.tasbih.count) && state.tasbih.count >= 0 ? state.tasbih.count : 0,
      completed: Boolean(state.tasbih.completed)
    };
  }
  state.tasbih.presetProgress = normalizeTasbihPresetProgress(
    state.tasbih.presetProgress,
    state.tasbih.customTarget,
    state.tasbih.customPresets
  );
  writeLocalStorageJson(TASBIH_STATE_KEY, state.tasbih);
  notifyBackupDataChanged();
}

function saveTasbihState() {
  clearTasbihSaveTimer();
  tasbihStateDirty = false;
  writeTasbihStateNow();
}

function scheduleTasbihStateSave() {
  tasbihStateDirty = true;
  clearTasbihSaveTimer();
  tasbihStateSaveTimerId = setTimeout(() => {
    tasbihStateSaveTimerId = null;
    flushTasbihStateSave();
  }, TASBIH_STATE_SAVE_DEBOUNCE_MS);
}

function flushTasbihStateSave() {
  clearTasbihSaveTimer();
  if (!tasbihStateDirty) return false;
  tasbihStateDirty = false;
  writeTasbihStateNow();
  return true;
}

function loadTasbihState() {
  tasbihStateHydrated = true;
  state.tasbih = normalizeTasbihState(readLocalStorageJson(TASBIH_STATE_KEY, null));
  if (!tasbihStateDirty) tasbihLocalDirtyFields.clear();
}

function ensureTasbihStateLoaded() {
  if (tasbihStateHydrated || tasbihStateDirty) return state.tasbih;
  tasbihStateHydrated = true;
  const saved = readTasbihStateFromStorage();
  if (saved) state.tasbih = saved;
  return state.tasbih;
}

function vibrateTasbih(kind) {
  try {
    if (state.tasbih && state.tasbih.haptic === false) return;
    if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
    if (kind === "complete") navigator.vibrate([40, 60, 40, 60, 80]);
    else if (kind === "stage") navigator.vibrate([25, 40, 25]);
    else navigator.vibrate(15);
  } catch {}
}

let tasbihAudioCtx = null;

function getOrCreateTasbihAudioContext() {
  if (typeof window === "undefined") return null;
  const AudioCtx = window.AudioContext;
  if (typeof AudioCtx !== "function") return null;
  try {
    if (!tasbihAudioCtx) {
      tasbihAudioCtx = new AudioCtx();
    }
    if (tasbihAudioCtx.state === "suspended" && typeof tasbihAudioCtx.resume === "function") {
      tasbihAudioCtx.resume().catch(() => {});
    }
    return tasbihAudioCtx;
  } catch {
    return null;
  }
}

function playTasbihSound(kind = "tap") {
  try {
    if (!state.tasbih || state.tasbih.sound !== true) return false;
    const ctx = getOrCreateTasbihAudioContext();
    if (!ctx || typeof ctx.createOscillator !== "function" || typeof ctx.createGain !== "function") {
      return false;
    }
    const now = typeof ctx.currentTime === "number" ? ctx.currentTime : 0;
    const playTone = (freq, startOffset, duration, peakGain, endFreq = null) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + startOffset);
      if (endFreq !== null && typeof osc.frequency.exponentialRampToValueAtTime === "function") {
        osc.frequency.exponentialRampToValueAtTime(endFreq, now + startOffset + duration);
      }
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.linearRampToValueAtTime(peakGain, now + startOffset + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.01);
    };

    if (kind === "complete") {
      playTone(523.25, 0, 0.14, 0.14);
      playTone(659.25, 0.11, 0.16, 0.14);
      playTone(783.99, 0.23, 0.24, 0.16);
    } else if (kind === "stage") {
      playTone(523.25, 0, 0.09, 0.12);
      playTone(659.25, 0.08, 0.12, 0.13);
    } else {
      playTone(880, 0, 0.032, 0.09, 620);
    }
    return true;
  } catch {
    return false;
  }
}

function updateTasbihPref(field, enabled, afterUpdate = null) {
  if (!tasbihStateDirty) {
    const latest = readTasbihStateFromStorage();
    if (latest) state.tasbih = latest;
  }
  const nextVal = Boolean(enabled);
  state.tasbih[field] = nextVal;
  if (afterUpdate) afterUpdate(nextVal);
  markTasbihDirtyFields(field);
  saveTasbihState();
  coreHooks.syncSettingsTasbihControls?.();
  lazyHooks.renderTasbihUI?.();
  return nextVal;
}

function setTasbihSound(enabled) {
  return updateTasbihPref("sound", enabled, on => {
    if (on) getOrCreateTasbihAudioContext();
  });
}

function setTasbihHaptic(enabled) {
  return updateTasbihPref("haptic", enabled);
}

function setTasbihFullAreaTap(enabled) {
  return updateTasbihPref("fullAreaTap", enabled, on => {
    announceStatus(on ? "تم تفعيل التسبيح بلمس كامل النافذة" : "تم إيقاف التسبيح بلمس كامل النافذة");
  });
}

function buildTasbihLaunchButtonsHtml(stationId) {
  const presetIds = typeof stationId === "string" && Object.hasOwn(STATION_TASBIH_PRESETS, stationId)
    ? STATION_TASBIH_PRESETS[stationId]
    : null;
  if (!presetIds || !presetIds.length) return "";
  return `<div class="tasbih-launch-group">` + presetIds.map(pid => {
    const p = typeof pid === "string" && Object.hasOwn(TASBIH_PRESETS, pid) ? TASBIH_PRESETS[pid] : null;
    if (!p) return "";
    return `<button type="button" class="tasbih-launch-btn sl" data-tasbih-preset="${p.id}" aria-label="${p.launchLabel}">${ic("tasbih", "s16")}<span>${p.launchLabel}</span></button>`;
  }).join("") + `</div>`;
}

Object.assign(coreHooks, {
  flushTasbihStateSave,
  loadTasbihState
});

export {
  TASBIH_STATE_KEY,
  TASBIH_PRESETS,
  TASBIH_PRESET_ORDER,
  TASBIH_CUSTOM_PRESETS_MAX,
  TASBIH_CUSTOM_LABEL_MAX,
  TASBIH_CUSTOM_STAGES_MAX,
  DEED_TASBIH_PRESETS,
  STATION_TASBIH_PRESETS,
  DEDICATED_TASBIH_DEED_IDS,
  getDedicatedTasbihPresetId,
  createDefaultTasbihState,
  sanitizeTasbihCustomLabel,
  normalizeTasbihCustomStages,
  normalizeTasbihCustomPresets,
  getTasbihPreset,
  getTasbihStageInfo,
  normalizeTasbihPresetEntry,
  normalizeTasbihPresetProgress,
  normalizeTasbihState,
  readTasbihStateFromStorage,
  markTasbihDirtyFields,
  saveTasbihState,
  scheduleTasbihStateSave,
  flushTasbihStateSave,
  loadTasbihState,
  ensureTasbihStateLoaded,
  vibrateTasbih,
  playTasbihSound,
  setTasbihSound,
  setTasbihHaptic,
  setTasbihFullAreaTap,
  buildTasbihLaunchButtonsHtml
};
