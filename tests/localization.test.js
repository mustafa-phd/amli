import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fullDataset from "../data/mafatih_full.json" with { type: "json" };
import indexDataset from "../data/mafatih_index.json" with { type: "json" };
import localizationMap from "../data/localization_map.json" with { type: "json" };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA_PATH = path.join(ROOT, "data", "mafatih_full.json");
const INDEX_PATH = path.join(ROOT, "data", "mafatih_index.json");
const LINT_SCRIPT = path.join(ROOT, "scripts", "lint_localization.py");
const NORMALIZE_SCRIPT = path.join(ROOT, "scripts", "normalize_localization.py");

const HONORIFIC_IDS = [205, 224, 283, 284, 329, 330, 413, 679];
const CLEANED_ARABIC_TEXT_IDS = [3, 52, 115, 177, 179, 189, 216, 488, 528, 548];

function runLint(extraArgs = []) {
  return spawnSync("python3", [LINT_SCRIPT, "--json", ...extraArgs], {
    cwd: ROOT,
    encoding: "utf8",
  });
}

function withMutatedDataset(mutateFn) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "amli-lint-"));
  const tmpFile = path.join(tmpDir, "mafatih_full.json");
  try {
    const items = JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));
    mutateFn(items);
    fs.writeFileSync(tmpFile, JSON.stringify(items), "utf8");
    return runLint(["--data", tmpFile]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

test("dataset has zero (نماز) labels and 64 صلوات ركعتية entries", () => {
  const namaz = fullDataset.filter((it) => (it.type || "").includes("نماز"));
  assert.equal(namaz.length, 0);

  const rakahPrayers = fullDataset.filter((it) => it.type === "صلوات ركعتية");
  assert.equal(rakahPrayers.length, 64);
});

test("dataset omits standard boilerplate guide.niyyah while permitting custom authored niyyah", () => {
  const niyyahGeneralRe =
    /^استقبال القبلة والوقوف أو الجلوس بأدب، ثم استحضار نية الإتيان بـ «[^»]+» قربةً إلى الله تعالى\.$/;
  const niyyahTaqibRe =
    /^البقاء في مصلاك متجهاً للقبلة بعد التسليم مباشرة بنية تعقيب الصلاة بـ «[^»]+»\.$/;

  const withBoilerplateNiyyah = fullDataset.filter((it) => {
    const n = it.guide && typeof it.guide.niyyah === "string" ? it.guide.niyyah.trim() : "";
    return niyyahGeneralRe.test(n) || niyyahTaqibRe.test(n);
  });
  assert.equal(withBoilerplateNiyyah.length, 0);

  const taqibat = fullDataset.filter((it) => it.type === "تعقيبات");
  assert.equal(taqibat.length, 16);
});

test("non-Imam entries do not carry the الإمام honorific", () => {
  const byId = new Map(fullDataset.map((it) => [it.id, it]));
  for (const id of HONORIFIC_IDS) {
    const item = byId.get(id);
    assert.ok(item, `Missing id=${id}`);
    assert.ok(
      !item.title.includes("الإمام") && !item.title.includes("امام"),
      `Unexpected الإمام honorific on id=${id}: ${item.title}`
    );
  }
});

test("all 696 titles contain zero Persian characters/words, open-taa spellings, or broken calques", () => {
  const openTaaRe =
    /(?:^|\s)(ولادت|وفات|كيفيت|كيفيّت|مجعوليت|مداومت|تربت|حكايت|جلالت|غيبت|عبرت|وصيّت|وصيت|شهادت|نيابت|غفلت|قرائت|فراغت|عافيت|آخرت|كفايت|عسرت|عُسْرت|حجت|حجّت|قوت|قوّت|كربت|وحشت|شدت|مذمت|زراعت|مناجات|مُناجات|خدمت)(?:\s|$)/u;
  const persianRe =
    /[پچژگیک]|(?:^|\s)(نماز|آب|نزد|بيماريها|ناخوشيها|بيمارى|آبله|ريزى|رسيده|زيادى|ايشان|فرزند|مادر|سختى|تيزى|كرى|سرفه|ورمهاى|دشوار|زائيدن|زنان|قرقره|شكم|اندام|زخم|ايمنى|دزد|تنها|بودن|خانه|كيك|امردشوار|تراشيدن|ريش|نوشتن|سوختن|خواندن|فراموشى|خداوند|نفر|نسخه|بخدمت|دستور|جناب|حضرة|حصرت|بجهت|نيز|فرموده|بخوان|سيزدهم|دوّم|سوّم|مريضى|ختنه|قضاى|عاشوراى|دُعاى|او)(?:\s|$)/u;
  const calqueRe =
    /معروف إلى|ذلك الإمام|فضيلة ذلك|نوافل ذلك|نافله ذلك|أعمال ذلك|وقت ذلك|طلب ذلك|لالأموات|لالمغفرة|لالأب|إلى ائمه|إلى نيابت|إلى قرآن|إلى حسنين|المختصة إلى|قبل من صلاة|بعد فارغ من|ليلة ليلة|لفرج و الفرج|الضيق نفس|على في خانه|خمس آية|توسل إلى|توسل أخرى/u;

  for (const it of fullDataset) {
    assert.ok(!openTaaRe.test(it.title), `Open-taa found in id=${it.id}: ${it.title}`);
    assert.ok(!persianRe.test(it.title), `Persian term found in id=${it.id}: ${it.title}`);
    assert.ok(!calqueRe.test(it.title), `Broken calque found in id=${it.id}: ${it.title}`);
  }
});

test("all 9 cleaned arabic_text entries plus ID 189 contain zero embedded Persian instructions", () => {
  const byId = new Map(fullDataset.map((it) => [it.id, it]));
  const persianArRe =
    /[پچژگ]|(?:^|\s)(نيز|نیز|فرموده|بخوان|سيزدهم|سیزدهم|دوّم|سوّم|بجهت|به جاى|به جای|بجاى|بجاي|كه|شَرِواحدة)(?:\s|$|:)|بِذلِكَ شب$|إلى به آخر/u;

  for (const id of CLEANED_ARABIC_TEXT_IDS) {
    const item = byId.get(id);
    assert.ok(item && item.arabic_text, `Missing arabic_text for id=${id}`);
    assert.ok(
      !persianArRe.test(item.arabic_text),
      `Persian instruction remains in arabic_text for id=${id}`
    );
  }
  assert.ok(
    byId.get(189).arabic_text.includes("وتقول بدل «سُبْحانَ اللّهِ»"),
    "ID 189 missing localized Arabic instruction"
  );
  assert.ok(!byId.get(179).arabic_text.endsWith("شب"), "ID 179 must not end with trailing Persian 'شب'");
});

test("lint_localization.py exits 0 with zero errors on data/mafatih_full.json and index sync", () => {
  const res = runLint(["--check-index"]);
  assert.equal(res.status, 0, `Expected exit 0, got ${res.status}: ${res.stdout}\n${res.stderr}`);
  const report = JSON.parse(res.stdout);
  assert.equal(report.ok, true);
  assert.equal(report.error_count, 0);
});

test("normalize_localization.py --check confirms dataset is already normalized and idempotent", () => {
  const res = spawnSync("python3", [NORMALIZE_SCRIPT, "--check"], {
    cwd: ROOT,
    encoding: "utf8",
  });
  assert.equal(res.status, 0, `Expected idempotent exit 0, got ${res.status}: ${res.stdout}\n${res.stderr}`);
});

test("lint_localization.py accepts valid custom guide.niyyah with {title} interpolation", () => {
  const res = withMutatedDataset((items) => {
    items.find((x) => x.id === 3).guide.niyyah = "استحضار نية خاصة لـ «{title}» قربةً إلى الله تعالى.";
  });
  assert.equal(res.status, 0, `Expected exit 0 for valid custom niyyah, got ${res.status}: ${res.stdout}`);
  const report = JSON.parse(res.stdout);
  assert.equal(report.ok, true);
});

test("lint_localization.py exits non-zero on synthetic localization and routing regressions", () => {
  const cases = [
    {
      name: "(نماز) in type",
      expectedCategory: "namaz_type",
      mutate: (items) => {
        items.find((x) => x.id === 20).type = "صلوات ركعتية (نماز)";
      },
    },
    {
      name: "Persian word in title",
      expectedCategory: "persian_title",
      mutate: (items) => {
        items.find((x) => x.id === 211).title = "خواص آب نيسان";
      },
    },
    {
      name: "Open-taa spelling in title",
      expectedCategory: "open_taa",
      mutate: (items) => {
        items.find((x) => x.id === 436).title = "كيفيت سجده";
      },
    },
    {
      name: "Broken calque in title",
      expectedCategory: "calque",
      mutate: (items) => {
        items.find((x) => x.id === 440).title = "صلاة العصر و تعقيبات و نوافل ذلك";
      },
    },
    {
      name: "Doctrinal honorific error",
      expectedCategory: "honorific",
      mutate: (items) => {
        items.find((x) => x.id === 283).title = "فضائل الإمام سلمان رضي الله عنه";
      },
    },
    {
      name: "Persian prose in arabic_text",
      expectedCategory: "persian_arabic_text",
      mutate: (items) => {
        items.find((x) => x.id === 3).arabic_text += " و نيز تقول: سبحان الله";
      },
    },
    {
      name: "Redundant static standard guide.niyyah",
      expectedCategory: "niyyah_redundant",
      mutate: (items) => {
        const it = items.find((x) => x.id === 3);
        it.guide.niyyah = `استقبال القبلة والوقوف أو الجلوس بأدب، ثم استحضار نية الإتيان بـ «${it.title}» قربةً إلى الله تعالى.`;
      },
    },
    {
      name: "Empty guide.niyyah",
      expectedCategory: "niyyah_invalid",
      mutate: (items) => {
        items.find((x) => x.id === 3).guide.niyyah = "   ";
      },
    },
    {
      name: "Defective custom guide.niyyah with Persian word",
      expectedCategory: "niyyah_custom_localization",
      mutate: (items) => {
        items.find((x) => x.id === 3).guide.niyyah = "نية خاصة لـ نماز الصبح";
      },
    },
    {
      name: "Broken buildWorshipStations routing keyword",
      expectedCategory: "routing_worship",
      mutate: (items) => {
        items.find((x) => x.id === 15).title = "دعاء يوم مبارك";
      },
    },
    {
      name: "Broken getDayMatches calendar routing keyword",
      expectedCategory: "routing_calendar",
      mutate: (items) => {
        items.find((x) => x.id === 196).title = "أعمال ليلة ويوم مبارك";
      },
    },
    {
      name: "Unambiguous dotless-ya (U+0649) in title",
      expectedCategory: "dotless_ya_title",
      mutate: (items) => {
        items.find((x) => x.id === 75).title = "دعاء الهِى بحق من ناجاك";
      },
    },
    {
      name: "Unambiguous dotless-ya (U+0649) in about",
      expectedCategory: "dotless_ya_about",
      mutate: (items) => {
        items.find((x) => x.id === 3).about = "دعاء مأثور فى طلب الحاجة";
      },
    },
    {
      name: "Unambiguous dotless-ya (U+0649) in arabic_text",
      expectedCategory: "dotless_ya_arabic_text",
      mutate: (items) => {
        items.find((x) => x.id === 3).arabic_text += " اَللّهُمَّ اِنّى اَسْئَلُكَ بِنَفْسى";
      },
    },
    {
      name: "Misspelled Quranic surah title (سورة يسَّ)",
      expectedCategory: "surah_title_typo",
      mutate: (items) => {
        items.find((x) => x.id === 391).title = "فضيلة سورة يسَّ";
      },
    },
    {
      name: "Misspelled Quranic surah title (سورة النَّبَاء)",
      expectedCategory: "surah_title_typo",
      mutate: (items) => {
        items.find((x) => x.id === 396).title = "فضيلة سورة النَّبَاء";
      },
    },
    {
      name: "Misspelled Quranic surah title (سورة والشّمس)",
      expectedCategory: "surah_title_typo",
      mutate: (items) => {
        items.find((x) => x.id === 398).title = "فضيلة سورة والشّمس";
      },
    },
    {
      name: "OCR double-colon spacing defect in arabic_text",
      expectedCategory: "ocr_spacing",
      mutate: (items) => {
        items.find((x) => x.id === 3).arabic_text += " تقول:: سبحان الله";
      },
    },
    {
      name: "OCR split شَي ء spacing defect in arabic_text",
      expectedCategory: "ocr_spacing",
      mutate: (items) => {
        items.find((x) => x.id === 3).arabic_text += " عَلى كُلِّ شَي ءٍ قَديرٌ";
      },
    },
    {
      name: "OCR glued كُلِّشَيء spacing defect in arabic_text",
      expectedCategory: "ocr_spacing",
      mutate: (items) => {
        items.find((x) => x.id === 3).arabic_text += " عَلى كُلِّشَيءٍ قَديرٌ";
      },
    },
    {
      name: "OCR spaced-waw defect in arabic_text",
      expectedCategory: "ocr_spacing",
      mutate: (items) => {
        items.find((x) => x.id === 3).arabic_text += " وَ قُلْ سُبْحَانَ اللَّهِ";
      },
    },
    {
      name: "Archaic hamza اَسْئَلُكَ defect in arabic_text",
      expectedCategory: "archaic_hamza",
      mutate: (items) => {
        items.find((x) => x.id === 3).arabic_text += " اَللّهُمَّ اِنّي اَسْئَلُكَ";
      },
    },
    {
      name: "Unknown U+0649 token outside ALIF_MAQSURA_ALLOWLIST",
      expectedCategory: "dotless_ya_arabic_text",
      mutate: (items) => {
        items.find((x) => x.id === 3).arabic_text += " قَلَمَى";
      },
    },
  ];

  for (const tc of cases) {
    const res = withMutatedDataset(tc.mutate);
    assert.notEqual(res.status, 0, `Expected non-zero exit for synthetic case: ${tc.name}`);
    const report = JSON.parse(res.stdout);
    assert.equal(report.ok, false, `Expected report.ok=false for: ${tc.name}`);
    const categories = new Set(report.errors.map((e) => e.category));
    assert.ok(
      categories.has(tc.expectedCategory),
      `Expected category '${tc.expectedCategory}' for ${tc.name}, got: ${[...categories].join(", ")}`
    );
  }
});

test("entries 75, 391, 396, and 398 display corrected titles and about summaries in full and index datasets", () => {
  const expected = {
    75: {
      title: "دعاء إلهي بحق من ناجاك",
    },
    391: {
      title: "فضيلة سورة يس",
      about: "بيان فضيلة قراءة سورة يس وما ورد عن أهل البيت عليهم السلام في ثواب تلاوتها وآثارها الروحية.",
    },
    396: {
      title: "فضيلة سورة النبأ",
      about: "بيان فضيلة قراءة سورة النبأ وما ورد عن أهل البيت عليهم السلام في ثواب تلاوتها وآثارها الروحية.",
    },
    398: {
      title: "فضيلة سورة الشمس",
      about: "بيان فضيلة قراءة سورة الشمس وما ورد عن أهل البيت عليهم السلام في ثواب تلاوتها وآثارها الروحية.",
    },
  };

  const fullById = new Map(fullDataset.map((it) => [it.id, it]));
  const indexById = new Map(indexDataset.map((it) => [it.id, it]));

  for (const [idStr, exp] of Object.entries(expected)) {
    const id = Number(idStr);
    const fullItem = fullById.get(id);
    const idxItem = indexById.get(id);
    assert.ok(fullItem, `Missing id=${id} in mafatih_full.json`);
    assert.ok(idxItem, `Missing id=${id} in mafatih_index.json`);
    assert.equal(fullItem.title, exp.title);
    assert.equal(idxItem.title, exp.title);
    if (exp.about) {
      assert.equal(fullItem.about, exp.about);
      assert.equal(idxItem.about, exp.about);
    }
  }

  // Residual dotless-ya fixed in localization_map.json for id 488
  const repl488 = localizationMap.arabic_text_replacements["488"][0].to;
  assert.ok(repl488.includes("وَافْعَلْ بي"), `Expected بي in id=488 map replacement, got: ${repl488}`);
  assert.ok(!repl488.includes("بى"), `Residual dotless-ya بى remains in id=488 map replacement: ${repl488}`);
});

test("all 14 standardized bare-noun titles include Arabic definite article الـ in full and index datasets", () => {
  const expectedTitles = {
    50: "دعاء الصباح",
    52: "دعاء العشرات",
    53: "دعاء السمات",
    54: "دعاء المشلول",
    56: "دعاء المجير",
    58: "دعاء الجوشن الكبير",
    59: "دعاء الجوشن الصغير",
    65: "دعاء الفرج المأثور",
    67: "دعاء النور (بسم الله النور)",
    134: "دعاء الحج في شهر رمضان",
    136: "دعاء الافتتاح",
    387: "سورة العنكبوت",
    388: "سورة الروم",
    389: "سورة الدخان",
  };

  const fullById = new Map(fullDataset.map((it) => [it.id, it]));
  const indexById = new Map(indexDataset.map((it) => [it.id, it]));

  for (const [idStr, expectedTitle] of Object.entries(expectedTitles)) {
    const id = Number(idStr);
    assert.equal(fullById.get(id)?.title, expectedTitle, `Mismatch in mafatih_full.json for id=${id}`);
    assert.equal(indexById.get(id)?.title, expectedTitle, `Mismatch in mafatih_index.json for id=${id}`);
  }
});

test("homographs and verified Quranic quotations are disambiguated without false conversions", () => {
  const fullById = new Map(fullDataset.map((it) => [it.id, it]));

  // Homographs: yaa vs genuine alif maqsura
  assert.ok(fullById.get(644).arabic_text.includes("اَسْري"), "id=644 should use اَسْري (my bondage)");
  assert.ok(fullById.get(698).arabic_text.includes("اَسْرى"), "id=698 should preserve اَسْرى (Quran 17:1)");
  assert.ok(fullById.get(387).arabic_text.includes("اَرْضي"), "id=387 should use اَرْضي (My earth)");
  assert.ok(fullById.get(149).arabic_text.includes("اَرْضى"), "id=149 should preserve اَرْضى (most pleasing)");
  assert.ok(fullById.get(13).arabic_text.includes("لا يُحْصي"), "id=13 should use active يُحْصي");
  assert.ok(fullById.get(189).arabic_text.includes("لا يُحْصى"), "id=189 should preserve passive يُحْصى");
  assert.ok(fullById.get(15).arabic_text.includes("اَنّي اَشْهَدُ"), "id=15 should use اَنّي (that I)");
  assert.ok(fullById.get(35).arabic_text.includes("وَاَنّى لِخَليقَتِكَ"), "id=35 should preserve وَاَنّى (how/whence)");

  // Passive سُئِلَ and verified Quranic quotations preserved
  assert.ok(fullById.get(30).arabic_text.includes("سُئِلَ"), "id=30 should preserve passive سُئِلَ");
  assert.ok(fullById.get(387).arabic_text.includes("وَلَئِنْ سَئَلْتَهُمْ"), "id=387 should preserve Quran 29:61/63");
  assert.ok(fullById.get(522).arabic_text.includes("يَسْئَلُونَكَ عَنِ الْجِبالِ"), "id=522 should preserve Quran 20:105");
});

test("lint_localization.py preserves passive سُئِلَ and Quranic exemptions without false positives", () => {
  const res = withMutatedDataset((items) => {
    items.find((x) => x.id === 3).arabic_text += " يَا خَيْرَ مَنْ سُئِلَ وَوَلَئِنْ سَئَلْتَهُمْ";
  });
  assert.equal(res.status, 0, `False positive on passive سُئِلَ or Quranic exemption: ${res.stdout}\n${res.stderr}`);
  const report = JSON.parse(res.stdout);
  assert.equal(report.ok, true);
});

test("lint_localization.py preserves genuine Arabic alif maqsura words without false positives", () => {
  const res = withMutatedDataset((items) => {
    items.find((x) => x.id === 3).arabic_text +=
      " على إلى تعالى حتى صلى موسى عيسى تُصَلَّى يُؤْتَى هُدىً مَوْلىً مُنى مَرْضَى كَفى يَحْيَى العشى";
  });
  assert.equal(res.status, 0, `False positive on genuine alif maqsura: ${res.stdout}\n${res.stderr}`);
  const report = JSON.parse(res.stdout);
  assert.equal(report.ok, true);
});

test("lint_localization.py --check-index detects about field sync drift between full and index datasets", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "amli-idx-drift-"));
  const tmpIdx = path.join(tmpDir, "mafatih_index.json");
  try {
    const idxItems = JSON.parse(fs.readFileSync(INDEX_PATH, "utf8"));
    idxItems.find((x) => x.id === 391).about = "ملخص غير متطابق";
    fs.writeFileSync(tmpIdx, JSON.stringify(idxItems), "utf8");
    const res = runLint(["--check-index", "--index", tmpIdx]);
    assert.notEqual(res.status, 0, "Expected non-zero exit when mafatih_index.json about field drifts");
    const report = JSON.parse(res.stdout);
    assert.equal(report.ok, false);
    assert.ok(
      report.errors.some((e) => e.category === "index_sync" && e.id === 391 && e.message.includes("'about'")),
      `Expected index_sync error on about for id=391, got: ${JSON.stringify(report.errors)}`
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
