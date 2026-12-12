import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA_PATH = path.join(ROOT, "data", "mafatih_full.json");
const LINT_SCRIPT = path.join(ROOT, "scripts", "lint_localization.py");
const NORMALIZE_SCRIPT = path.join(ROOT, "scripts", "normalize_localization.py");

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

test("all 8 doctrinal honorific entries use accurate non-Imam titles", () => {
  const items = JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));
  const byId = new Map(items.map((it) => [it.id, it]));
  const honorificIds = [205, 224, 283, 284, 329, 330, 413, 679];

  for (const id of honorificIds) {
    const title = byId.get(id).title;
    assert.ok(!title.includes("الإمام"), `ID ${id} must not use 'الإمام': ${title}`);
    assert.ok(!title.includes("امام"), `ID ${id} must not use 'امام': ${title}`);
  }
});

test("all 9 required arabic_text entries plus ID 189 preserve Arabic supplications without Persian prose", () => {
  const items = JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));
  const byId = new Map(items.map((it) => [it.id, it]));
  const expectedArabicSnippets = [
    [3, "وتقول أيضاً ثلاث مرات:"],
    [52, "وتقول أيضاً عشر مرات:"],
    [115, "ثم ادعُ بما شئت من الدعاء."],
    [177, "اليوم الثالث عشر:"],
    [179, "بِذلِكَ"],
    [189, "وتقول بدل «سُبْحانَ اللّهِ»"],
    [216, "وقال تعالى:"],
    [488, "واذكر حاجتك بدلاً من"],
    [528, "وعلى الثانية:"],
    [548, "وأيضاً لدفع شرّ العقرب يُقرأ:"],
  ];

  for (const [id, snippet] of expectedArabicSnippets) {
    const text = byId.get(id).arabic_text;
    assert.ok(text.includes(snippet), `ID ${id} missing localized Arabic instruction: ${snippet}`);
  }
  assert.ok(!byId.get(179).arabic_text.endsWith("شب"), "ID 179 must not end with trailing Persian 'شب'");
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
        const it = items.find((x) => x.id === 211);
        it.title = "خواص آب نيسان";
        it.guide.niyyah = `استقبال القبلة والوقوف أو الجلوس بأدب، ثم استحضار نية الإتيان بـ «${it.title}» قربةً إلى الله تعالى.`;
      },
    },
    {
      name: "Open-taa spelling in title",
      expectedCategory: "open_taa",
      mutate: (items) => {
        const it = items.find((x) => x.id === 436);
        it.title = "كيفيت سجده";
        it.guide.niyyah = `استقبال القبلة والوقوف أو الجلوس بأدب، ثم استحضار نية الإتيان بـ «${it.title}» قربةً إلى الله تعالى.`;
      },
    },
    {
      name: "Broken calque in title",
      expectedCategory: "calque",
      mutate: (items) => {
        const it = items.find((x) => x.id === 440);
        it.title = "صلاة العصر و تعقيبات و نوافل ذلك";
        it.guide.niyyah = `استقبال القبلة والوقوف أو الجلوس بأدب، ثم استحضار نية الإتيان بـ «${it.title}» قربةً إلى الله تعالى.`;
      },
    },
    {
      name: "Doctrinal honorific error",
      expectedCategory: "honorific",
      mutate: (items) => {
        const it = items.find((x) => x.id === 283);
        it.title = "فضائل الإمام سلمان رضي الله عنه";
        it.guide.niyyah = `استقبال القبلة والوقوف أو الجلوس بأدب، ثم استحضار نية الإتيان بـ «${it.title}» قربةً إلى الله تعالى.`;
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
      name: "Stale guide.niyyah quote",
      expectedCategory: "niyyah_sync",
      mutate: (items) => {
        items.find((x) => x.id === 2).guide.niyyah =
          "استقبال القبلة والوقوف أو الجلوس بأدب، ثم استحضار نية الإتيان بـ «مقدمه» قربةً إلى الله تعالى.";
      },
    },
    {
      name: "Broken buildWorshipStations routing keyword",
      expectedCategory: "routing_worship",
      mutate: (items) => {
        const it = items.find((x) => x.id === 15);
        it.title = "دعاء يوم مبارك";
        it.guide.niyyah = `استقبال القبلة والوقوف أو الجلوس بأدب، ثم استحضار نية الإتيان بـ «${it.title}» قربةً إلى الله تعالى.`;
      },
    },
    {
      name: "Broken getDayMatches calendar routing keyword",
      expectedCategory: "routing_calendar",
      mutate: (items) => {
        const it = items.find((x) => x.id === 196);
        it.title = "أعمال ليلة ويوم مبارك";
        it.guide.niyyah = `استقبال القبلة والوقوف أو الجلوس بأدب، ثم استحضار نية الإتيان بـ «${it.title}» قربةً إلى الله تعالى.`;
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
