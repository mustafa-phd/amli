import test from "node:test";
import assert from "node:assert/strict";
import fullDataset from "../data/mafatih_full.json" with { type: "json" };

const HONORIFIC_IDS = [205, 224, 283, 284, 329, 330, 413, 679];
const CLEANED_ARABIC_TEXT_IDS = [3, 52, 115, 177, 179, 216, 488, 528, 548];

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

test("all 9 cleaned arabic_text entries contain zero embedded Persian instructions", () => {
  const byId = new Map(fullDataset.map((it) => [it.id, it]));
  const persianArRe =
    /[پچژگ]|(?:^|\s)(نيز|نیز|فرموده|بخوان|سيزدهم|سیزدهم|دوّم|سوّم|بجهت|به جاى|به جای|شَرِواحدة)(?:\s|$|:)|بِذلِكَ شب$/u;

  for (const id of CLEANED_ARABIC_TEXT_IDS) {
    const item = byId.get(id);
    assert.ok(item && item.arabic_text, `Missing arabic_text for id=${id}`);
    assert.ok(
      !persianArRe.test(item.arabic_text),
      `Persian instruction remains in arabic_text for id=${id}`
    );
  }
});
