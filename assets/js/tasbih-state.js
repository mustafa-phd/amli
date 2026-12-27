// On-demand ES module: Tasbih presets, state normalizers, WebAudio synthesis, haptics & persistence (split from state.js).
import { coreHooks, lazyHooks, state, TASBIH_STATE_KEY, DEDICATED_TASBIH_DEED_PRESET_MAP, getDedicatedTasbihPresetId, announceStatus, isPlainRecord, safeGetStorageItem, safeSetStorageItem, notifyBackupDataChanged, clearTimer } from "./state.js";
import { createDefaultTasbihState, isSafeObjectKey, buildTasbihLaunchButtonsHtml } from "./ui-helpers.js";

const TASBIH_PRESET_CATALOG = [
  ["custom", null, "الذكر الحر", "حر", "فتح الذكر الحر", [["الذكر الحر", null]], "تقبل الله! بلغت الهدف المحدد للذكر"],
  ["zahra", "dhikr", "تسبيح الزهراء", "100", "بدء تسبيح الزهراء", [["الله أكبر", 34], ["الحمد لله", 33], ["سبحان الله", 33]], "تقبل الله! أتممت تسبيح السيدة الزهراء عليها السلام"],
  ["tasbihat4", "dhikr", "التسبيحات الأربع", "100", "بدء التسبيحات الأربع", [["سبحان الله والحمد لله ولا إله إلا الله والله أكبر", 100]], "تقبل الله! أتممت التسبيحات الأربع"],
  ["istighfar70", "dhikr", "الاستغفار 70", "70", "بدء الاستغفار 70 مرة", [["أستغفر الله ربي وأتوب إليه", 70]], "تقبل الله! أتممت الاستغفار 70 مرة"],
  ["istighfar100", "dhikr", "الاستغفار 100", "100", "بدء الاستغفار 100 مرة", [["أستغفر الله ربي وأتوب إليه", 100]], "تقبل الله! أتممت الاستغفار 100 مرة"],
  ["istighfar400", "dhikr", "استغفار زيادة العلم والمال", "400", "بدء الاستغفار 400 مرة", [["أستغفر الله الذي لا إله إلا هو الحي القيوم الرحمن الرحيم بديع السماوات والأرض", 400]], "تقبل الله! أتممت استغفار زيادة العلم والمال"],
  ["rabb_ighfir75", "dhikr", "رب اغفر لي 75", "75", "بدء رب اغفر لي 75 مرة", [["رَبِّ اغْفِرْ لِي", 75]], "تقبل الله! أتممت الاستغفار «رب اغفر لي» 75 مرة"],
  ["afw300", "dhikr", "العفو 300", "300", "بدء «العفو» 300 مرة", [["العفو", 300]], "تقبل الله! أتممت قول «العفو» 300 مرة"],
  ["salawat100", "dhikr", "الصلاة على محمد وآل محمد", "100", "بدء الصلاة على محمد وآل محمد", [["اللهم صل على محمد وآل محمد", 100]], "تقبل الله! أتممت الصلاة على محمد وآل محمد"],
  ["takbirat3", "dhikr", "التكبيرات الثلاث بعد الصلاة", "3", "بدء التكبيرات الثلاث بعد الصلاة", [["الله أكبر", 3]], "تقبل الله! أتممت التكبيرات الثلاث بعد الصلاة"],
  ["basmala_hawqala7", "dhikr", "البسملة والحوقلة 7", "7", "بدء البسملة والحوقلة 7 مرات", [["بسم الله الرحمن الرحيم لا حول ولا قوة إلا بالله العلي العظيم", 7]], "تقبل الله! أتممت البسملة والحوقلة 7 مرات"],
  ["shukr100", "dhikr", "سجدة الشكر 100", "100", "بدء ذكر سجدة الشكر 100 مرة", [["شكراً لله", 100]], "تقبل الله! أتممت ذكر سجدة الشكر 100 مرة"],
  ["istighatha_zahra", "dhikr", "استغاثة السيدة الزهراء", "100", "بدء استغاثة السيدة الزهراء", [["يا مولاتي يا فاطمة أغيثيني", 100]], "تقبل الله! أتممت استغاثة السيدة فاطمة الزهراء عليها السلام"],
  ["qadr10", "recitation", "سورة القدر 10", "10", "بدء عداد سورة القدر 10 مرات", [["سورة القدر", 10]], "تقبل الله! أتممت قراءة سورة القدر 10 مرات"],
  ["qadr76", "recitation", "سورة القدر 76", "76", "بدء عداد سورة القدر", [["سورة القدر", 76]], "تقبل الله! أتممت قراءة سورة القدر 76 مرة"],
  ["qadr1000", "recitation", "سورة القدر 1000", "1000", "بدء عداد سورة القدر 1000 مرة", [["سورة القدر", 1000]], "تقبل الله! أتممت قراءة سورة القدر 1000 مرة"],
  ["tawhid12", "recitation", "سورة التوحيد 12", "12", "بدء عداد سورة التوحيد 12 مرة", [["سورة التوحيد", 12]], "تقبل الله! أتممت قراءة سورة التوحيد 12 مرة"],
  ["tawhid70", "recitation", "سورة التوحيد 70", "70", "بدء عداد سورة التوحيد 70 مرة", [["سورة التوحيد", 70]], "تقبل الله! أتممت قراءة سورة التوحيد 70 مرة"],
  ["tawhid100", "recitation", "سورة التوحيد 100", "100", "بدء عداد سورة التوحيد 100 مرة", [["سورة التوحيد", 100]], "تقبل الله! أتممت قراءة سورة التوحيد 100 مرة"],
  ["insan10", "recitation", "سورة الإنسان 10", "10", "بدء عداد سورة الإنسان", [["سورة الإنسان", 10]], "تقبل الله! أتممت قراءة سورة الإنسان 10 مرات"],
  ["shahada100", "recitation", "آية الشهادة 100", "100", "بدء عداد آية الشهادة", [["شهد الله أنه لا إله إلا هو والملائكة وأولو العلم قائماً بالقسط", 100]], "تقبل الله! أتممت قراءة آية الشهادة 100 مرة"],
  ["arafah_eve_tasbihat1000", "occasion", "تسبيحات ليلة عرفة", "1000", "بدء تسبيحات ليلة عرفة", [["التسبيحات العشر في ليلة عرفة", 1000]], "تقبل الله! أتممت تسبيحات ليلة عرفة"],
  ["arafah_tasbihat", "occasion", "تسبيحات يوم عرفة", "200", "بدء تسبيحات يوم عرفة", [
    ["سبحان الله والحمد لله ولا إله إلا الله والله أكبر", 100],
    ["لا إله إلا الله وحده لا شريك له له الملك وله الحمد يحيي ويميت ويميت ويحيي وهو حي لا يموت بيده الخير وهو على كل شيء قدير", 10],
    ["أستغفر الله الذي لا إله إلا هو الحي القيوم وأتوب إليه", 10],
    ["يا الله", 10],
    ["يا رحمن", 10],
    ["يا رحيم", 10],
    ["يا بديع السماوات والأرض يا ذا الجلال والإكرام", 10],
    ["يا حي يا قيوم", 10],
    ["يا حنان يا منان", 10],
    ["يا لا إله إلا أنت", 10],
    ["آمين", 10]
  ], "تقبل الله! أتممت تسبيحات يوم عرفة"],
  ["ramadan_tasbihat10", "occasion", "تسبيحات أيام شهر رمضان", "10", "بدء تسبيحات أيام شهر رمضان", [["التسبيحات العشر في شهر رمضان", 10]], "تقبل الله! أتممت تسبيحات أيام شهر رمضان"],
  ["ramadan_sahar", "occasion", "تسبيحات السحر في رمضان", "10", "بدء تسبيحات السحر في رمضان", [["سبحان من يعلم جوارح القلوب", 10]], "تقبل الله! أتممت تسبيحات السحر في رمضان"],
  ["dhulhijjah_tahlil10", "occasion", "تهليلات عشر ذي الحجة", "10", "بدء تهليلات عشر ذي الحجة", [["لا إله إلا الله عدد الليالي والدهور", 10]], "تقبل الله! أتممت تهليلات العشر الأوائل من ذي الحجة"],
  ["salawat70", "occasion", "صلوات ليلة الرغائب", "70", "بدء صلوات ليلة الرغائب", [["اللهم صل على محمد النبي الأمي وعلى آله", 70]], "تقبل الله! أتممت صلوات ليلة الرغائب"],
  ["laan100", "occasion", "لعن قتلة أمير المؤمنين", "100", "بدء لعن قتلة أمير المؤمنين", [["اللهم العن قتلة أمير المؤمنين", 100]], "تقبل الله! أتممت الذكر المأثور"],
  ["jafar_tasbihat", "complex", "تسبيحات صلاة جعفر الطيار", "300", "بدء تسبيحات صلاة جعفر الطيار", [
    ["الركعة الأولى — التسبيحات الأربع", 75],
    ["الركعة الثانية — التسبيحات الأربع", 75],
    ["الركعة الثالثة — التسبيحات الأربع", 75],
    ["الركعة الرابعة — التسبيحات الأربع", 75]
  ], "تقبل الله! أتممت تسبيحات صلاة جعفر الطيار عليه السلام"],
  ["first_month_prayer", "complex", "صلاة أول الشهر", "60", "بدء عداد صلاة أول الشهر", [
    ["الركعة الأولى — سورة التوحيد", 30],
    ["الركعة الثانية — سورة القدر", 30]
  ], "تقبل الله! أتممت قراءة صلاة أول الشهر"],
  ["iyyaka_nabudu", "complex", "إياك نعبد وإياك نستعين", "100", "بدء «إياك نعبد وإياك نستعين»", [["إياك نعبد وإياك نستعين", 100]], "تقبل الله! أتممت تكرار «إياك نعبد وإياك نستعين»"]
];

const TASBIH_PRESETS = Object.create(null);
const TASBIH_PRESET_ORDER = [];
const TASBIH_PRESET_GROUPS = Object.create(null);
for (const [id, group, name, shortTag, launchLabel, stages, completeMsg] of TASBIH_PRESET_CATALOG) {
  TASBIH_PRESETS[id] = Object.freeze({
    id,
    name,
    shortTag,
    launchLabel,
    stages: Object.freeze(stages.map(([label, target]) => Object.freeze({ label, target }))),
    completeMsg
  });
  TASBIH_PRESET_ORDER.push(id);
  if (group) TASBIH_PRESET_GROUPS[id] = group;
}
Object.freeze(TASBIH_PRESETS);
Object.freeze(TASBIH_PRESET_ORDER);
Object.freeze(TASBIH_PRESET_GROUPS);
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
  209: ["first_month_prayer"],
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
  364: ["afw300"],
  504: ["rabb_ighfir75"],
  703: ["rabb_ighfir75"]
});

const DEDICATED_TASBIH_DEED_IDS = Object.freeze(new Set(
  Object.keys(DEDICATED_TASBIH_DEED_PRESET_MAP).map(Number)
));

// تقسيم المسبحة: ذكر وتسبيح، قراءة سور وآيات (ليست تسبيحاً)، تسبيحات المناسبات، أعمال مركّبة
const TASBIH_GROUP_DEFS = Object.freeze([
  Object.freeze({ key: "dhikr", label: "التسبيحات والأذكار" }),
  Object.freeze({ key: "recitation", label: "عدّاد قراءة سور وآيات — ليست تسبيحاً" }),
  Object.freeze({ key: "occasion", label: "تسبيحات المناسبات" }),
  Object.freeze({ key: "complex", label: "أعمال مركّبة — عدّاد مساعد" })
]);

// إشعارات تعليمية تظهر في المسبحة لما يحتاج بياناً، مع رابط صفحة العمل (aml.html) ليُقرأ أولاً
const TASBIH_PRESET_GUIDE = Object.freeze({
  afw300: { deedId: 364, note: "«العفو» ثلاثمائة مرة من دعاء قنوت صلاة الوتر؛ افتح العمل لتعرف موضعه بين أذكار القنوت." },
  shukr100: { deedId: 436, note: "يُقال «شكراً لله» مئة مرة في سجدة الشكر بعد الصلاة (وأقلّه ثلاث مرات)؛ افتح العمل لمعرفة كيفية السجدة وأدعيتها." },
  istighatha_zahra: { deedId: 496, note: "يُقال «يا مولاتي يا فاطمة أغيثيني» مئة مرة في سجود صلاة الاستغاثة بالسيدة فاطمة الزهراء عليها السلام؛ افتح العمل لمعرفة الصلاة والدعاء." },
  qadr10: { deedId: 471, note: "عدّاد لقراءة سورة القدر (قرآن وليس تسبيحاً): تُقرأ السورة كاملة ثم يُحسب العدّ، كما في الركعة الثانية من صلاة ليلة الدفن؛ افتح العمل لمعرفة موضعها." },
  qadr76: { deedId: 427, note: "عدّاد لقراءة سورة القدر (قرآن وليس تسبيحاً): تُقرأ 76 مرة موزّعة على أوقات اليوم والليلة لا دفعة واحدة؛ افتح العمل لمعرفة التوزيع." },
  qadr1000: { deedId: 173, note: "عدّاد لقراءة سورة القدر (قرآن وليس تسبيحاً) من أعمال الليلة الثالثة والعشرين من رمضان؛ افتح العمل لمعرفة تفاصيله." },
  tawhid12: { deedId: 422, note: "عدّاد لقراءة سورة التوحيد (قرآن وليس تسبيحاً) بعد الصلاة؛ افتح العمل لمعرفة فضله وعدده." },
  tawhid70: { deedId: 31, note: "عدّاد لقراءة سورة التوحيد (قرآن وليس تسبيحاً): سبعين مرة في كل ركعة بعد الفاتحة في صلاة الإمام الجواد عليه السلام؛ افتح العمل أولاً." },
  tawhid100: { deedId: 26, note: "عدّاد لقراءة سورة التوحيد (قرآن وليس تسبيحاً): مئة مرة في كل ركعة بعد الفاتحة كما في صلاة الإمام زين العابدين عليه السلام؛ افتح العمل أولاً." },
  insan10: { deedId: 30, note: "عدّاد لقراءة سورة الإنسان «هل أتى» (قرآن وليس تسبيحاً): عشر مرات في كل ركعة بعد الفاتحة في صلاة الإمام الرضا عليه السلام؛ افتح العمل أولاً." },
  shahada100: { deedId: 28, note: "عدّاد لتلاوة آية الشهادة «شهد الله أنه لا إله إلا هو…» (آية وليست تسبيحاً): مئة مرة في كل ركعة بعد الفاتحة في صلاة الإمام الصادق عليه السلام؛ افتح العمل أولاً." },
  arafah_eve_tasbihat1000: { deedId: 186, note: "من أعمال ليلة عرفة: صيغة الذكر موجودة في نص العمل؛ اقرأها من صفحة العمل أولاً قبل العدّ." },
  arafah_tasbihat: { deedId: 188, note: "تسبيحات رسول الله صلى الله عليه وآله في يوم عرفة: مراحلها مرتبة كما في نص العمل؛ افتح العمل أولاً لتقرأ الصيغ ثم عُدّ كل مرحلة." },
  ramadan_tasbihat10: { deedId: 147, note: "«التسبيحات العشر» المأثورة في كل يوم من شهر رمضان صيغٌ مختلفة؛ اقرأ صيغها من صفحة العمل أولاً ثم عُدّ مرّات ترديدها هنا." },
  ramadan_sahar: { deedId: 145, note: "تسبيحات السحر في شهر رمضان («سبحان من يعلم جوارح القلوب…»)؛ افتح العمل لقراءة الصيغ كاملة." },
  dhulhijjah_tahlil10: { deedId: 184, note: "تهليلات أمير المؤمنين عليه السلام في العشر الأوائل من ذي الحجة صيغٌ متعددة تبدأ بـ«لا إله إلا الله عدد الليالي والدهور»؛ افتح العمل لقراءتها كاملة." },
  salawat70: { deedId: 106, note: "من أعمال ليلة الرغائب (أول ليلة جمعة من رجب)؛ افتح العمل لمعرفة موضع هذا العدد فيها." },
  laan100: { deedId: 160, note: "من أعمال ليلة التاسع عشر من شهر رمضان؛ افتح العمل لمعرفة نصّ الذكر وسائر أعمال الليلة." },
  jafar_tasbihat: { deedId: 35, note: "عدّاد مساعد داخل صلاة جعفر الطيار: التسبيحات الأربع خمس وسبعون مرة في كل ركعة موزّعة على مواضع القيام والركوع والسجود؛ افتح العمل أولاً لتعرف الترتيب." },
  first_month_prayer: { deedId: 209, note: "عدّاد مساعد في صلاة أول الشهر: سورة التوحيد ثلاثين مرة في الركعة الأولى وسورة القدر ثلاثين مرة في الثانية بعد الفاتحة (قراءة وليست تسبيحاً)؛ افتح العمل أولاً." },
  iyyaka_nabudu: { deedId: 34, note: "عدّاد مساعد في صلاة الإمام صاحب الزمان عليه السلام: «إياك نعبد وإياك نستعين» مئة مرة في كل ركعة أثناء قراءة الفاتحة؛ افتح العمل أولاً." }
});

function getTasbihPresetGuide(presetId) {
  return typeof presetId === "string" && Object.hasOwn(TASBIH_PRESET_GUIDE, presetId) ? TASBIH_PRESET_GUIDE[presetId] : null;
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

const TASBIH_DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

function computeTasbihTotalCount(preset, stageIndex, count) {
  let priorCount = 0;
  for (let i = 0; i < stageIndex; i++) {
    priorCount += preset.stages[i].target || 0;
  }
  return priorCount + (Number(count) || 0);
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
  const totalCount = computeTasbihTotalCount(preset, stageIndex, tasbih.count);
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
  const entryTotalCount = computeTasbihTotalCount(preset, stage, count);
  const rawDateKey = typeof src.todayDateKey === "string" ? src.todayDateKey.trim() : "";
  const todayDateKey = entryTotalCount > 0 && TASBIH_DATE_KEY_RE.test(rawDateKey) ? rawDateKey : "";
  const todayCount = todayDateKey && Number.isInteger(src.todayCount) && src.todayCount >= 0
    ? Math.min(src.todayCount, entryTotalCount)
    : 0;
  const todayCompleted = Boolean(completed && todayDateKey && src.todayCompleted && todayCount > 0);
  return { stage, count, completed, todayDateKey, todayCount, todayCompleted };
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
    todayDateKey: activeEntry.todayDateKey,
    todayCount: activeEntry.todayCount,
    todayCompleted: activeEntry.todayCompleted,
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
let lastWrittenTasbihStateRaw = null;
const tasbihLocalDirtyFields = new Set();

function clearTasbihSaveTimer() {
  tasbihStateSaveTimerId = clearTimer(tasbihStateSaveTimerId);
}

function parseTasbihStateRaw(raw) {
  if (raw == null || raw === "") return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed === undefined ? null : normalizeTasbihState(parsed);
  } catch {
    return null;
  }
}

function readTasbihStateFromStorage() {
  return parseTasbihStateRaw(safeGetStorageItem(TASBIH_STATE_KEY));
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
  let needsFullProgressNorm = tasbihLocalDirtyFields.size === 0;
  if (tasbihLocalDirtyFields.size > 0) {
    if (tasbihLocalDirtyFields.has("customPresets") || tasbihLocalDirtyFields.has("customTarget")) {
      needsFullProgressNorm = true;
    }
    const currentRaw = safeGetStorageItem(TASBIH_STATE_KEY, { fresh: true });
    if (currentRaw !== lastWrittenTasbihStateRaw) {
      const latest = parseTasbihStateRaw(currentRaw);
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
      lastWrittenTasbihStateRaw = currentRaw;
      needsFullProgressNorm = true;
    }
    tasbihLocalDirtyFields.clear();
  }
  const activePresetId = typeof state.tasbih.presetId === "string" && isSafeObjectKey(state.tasbih.presetId)
    ? state.tasbih.presetId
    : "";
  if (activePresetId) {
    state.tasbih.presetProgress[activePresetId] = normalizeTasbihPresetEntry(
      {
        stage: Number.isInteger(state.tasbih.stage) && state.tasbih.stage >= 0 ? state.tasbih.stage : 0,
        count: Number.isInteger(state.tasbih.count) && state.tasbih.count >= 0 ? state.tasbih.count : 0,
        completed: Boolean(state.tasbih.completed),
        todayDateKey: typeof state.tasbih.todayDateKey === "string" ? state.tasbih.todayDateKey : "",
        todayCount: Number.isInteger(state.tasbih.todayCount) && state.tasbih.todayCount >= 0 ? state.tasbih.todayCount : 0,
        todayCompleted: Boolean(state.tasbih.todayCompleted)
      },
      activePresetId,
      state.tasbih.customTarget,
      state.tasbih.customPresets
    );
  }
  if (needsFullProgressNorm) {
    state.tasbih.presetProgress = normalizeTasbihPresetProgress(
      state.tasbih.presetProgress,
      state.tasbih.customTarget,
      state.tasbih.customPresets
    );
  }
  try {
    const serialized = JSON.stringify(state.tasbih);
    if (serialized === lastWrittenTasbihStateRaw) return;
    if (safeSetStorageItem(TASBIH_STATE_KEY, serialized)) {
      lastWrittenTasbihStateRaw = serialized;
      notifyBackupDataChanged();
    }
  } catch {}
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
  const raw = safeGetStorageItem(TASBIH_STATE_KEY);
  lastWrittenTasbihStateRaw = raw;
  state.tasbih = parseTasbihStateRaw(raw) || createDefaultTasbihState();
  if (!tasbihStateDirty) tasbihLocalDirtyFields.clear();
}

function ensureTasbihStateLoaded() {
  if (tasbihStateHydrated || tasbihStateDirty) return state.tasbih;
  tasbihStateHydrated = true;
  const raw = safeGetStorageItem(TASBIH_STATE_KEY);
  lastWrittenTasbihStateRaw = raw;
  const saved = parseTasbihStateRaw(raw);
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
    const currentRaw = safeGetStorageItem(TASBIH_STATE_KEY, { fresh: true });
    if (currentRaw !== lastWrittenTasbihStateRaw) {
      const latest = parseTasbihStateRaw(currentRaw);
      if (latest) state.tasbih = latest;
      lastWrittenTasbihStateRaw = currentRaw;
    }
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

Object.assign(coreHooks, {
  flushTasbihStateSave
});

export {
  TASBIH_STATE_KEY,
  TASBIH_PRESETS,
  TASBIH_PRESET_ORDER,
  TASBIH_CUSTOM_PRESETS_MAX,
  TASBIH_CUSTOM_STAGES_MAX,
  DEED_TASBIH_PRESETS,
  TASBIH_GROUP_DEFS,
  TASBIH_PRESET_GROUPS,
  TASBIH_PRESET_GUIDE,
  getTasbihPresetGuide,
  DEDICATED_TASBIH_DEED_IDS,
  getDedicatedTasbihPresetId,
  sanitizeTasbihCustomLabel,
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
