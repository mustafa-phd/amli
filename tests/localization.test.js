import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fullDataset from "../data/mafatih_full.json" with { type: "json" };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA_PATH = path.join(ROOT, "data", "mafatih_full.json");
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

test("dataset has zero (نماز) labels and 70 صلوات ركعتية entries", () => {
  const namaz = fullDataset.filter((it) => (it.type || "").includes("نماز"));
  assert.equal(namaz.length, 0);

  const rakahPrayers = fullDataset.filter((it) => it.type === "صلوات ركعتية");
  assert.equal(rakahPrayers.length, 70);
});

test("dataset omits standard guide.niyyah across all 700 entries", () => {
  const withNiyyah = fullDataset.filter(
    (it) => it.guide && Object.prototype.hasOwnProperty.call(it.guide, "niyyah")
  );
  assert.equal(withNiyyah.length, 0);

  const taqibat = fullDataset.filter((it) => it.type === "تعقيبات");
  assert.equal(taqibat.length, 12);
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

test("all 700 titles contain zero Persian characters/words, open-taa spellings, or broken calques", () => {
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
    items.find((x) => x.id === 2).guide.niyyah = "استحضار نية خاصة لـ «{title}» قربةً إلى الله تعالى.";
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
        const it = items.find((x) => x.id === 2);
        it.guide.niyyah = `استقبال القبلة والوقوف أو الجلوس بأدب، ثم استحضار نية الإتيان بـ «${it.title}» قربةً إلى الله تعالى.`;
      },
    },
    {
      name: "Empty guide.niyyah",
      expectedCategory: "niyyah_invalid",
      mutate: (items) => {
        items.find((x) => x.id === 2).guide.niyyah = "   ";
      },
    },
    {
      name: "Defective custom guide.niyyah with Persian word",
      expectedCategory: "niyyah_custom_localization",
      mutate: (items) => {
        items.find((x) => x.id === 2).guide.niyyah = "نية خاصة لـ نماز الصبح";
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
