const { scan7 } = require("./detector.js");
const { baselineScan } = require("./baseline.js");
const { DEV, HELDOUT, GPT1, GPT2, GPT3 } = require("./testdata.js");

function score(label, tests, fn, ignore = []) {
  let exact = 0, missed = 0, fp = 0;
  const rows = [];
  const per = {};
  const t0 = process.hrtime.bigint();
  for (const [text, expectedRaw] of tests) {
    const expected = expectedRaw.filter((c) => !ignore.includes(c));
    const got = fn(text).filter((c) => !ignore.includes(c));
    const miss = expected.filter((c) => !got.includes(c));
    const extra = got.filter((c) => !expected.includes(c));
    for (const c of expected) { per[c] ??= { tp: 0, fn: 0, fp: 0 }; got.includes(c) ? per[c].tp++ : per[c].fn++; }
    for (const c of extra) { per[c] ??= { tp: 0, fn: 0, fp: 0 }; per[c].fp++; }
    missed += miss.length; fp += extra.length;
    if (!miss.length && !extra.length) exact++;
    else rows.push({ text: text.slice(0, 70).replace(/\n/g, " "), expected: expected.join(","), got: got.join(","), miss: miss.join(","), extra: extra.join(",") });
  }
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  console.log(`${label}: exact ${exact}/${tests.length} | missed ${missed} | false positives ${fp} | ${ms.toFixed(1)} ms total`);
  return { rows, per };
}

const mode = process.argv[2] || "all";
const HARD_ONLY = ["name_with_affiliation"];
const show = (r) => { if (r.rows.length) console.table(r.rows); };

if (mode === "all" || mode === "baseline") {
  console.log("--- BASELINE (scan6 regex, hard categories only) ---");
  show(score("baseline DEV", DEV, baselineScan, HARD_ONLY));
  show(score("baseline HELDOUT", HELDOUT, baselineScan, HARD_ONLY));
}
if (mode === "all" || mode === "new") {
  console.log("--- NEW detector, hard tier only ---");
  show(score("new DEV hard", DEV, (t) => scan7(t).hard, HARD_ONLY));
  show(score("new HELDOUT hard", HELDOUT, (t) => scan7(t).hard, HARD_ONLY));
  show(score("new GPT1 hard", GPT1, (t) => scan7(t).hard, HARD_ONLY));
  show(score("new GPT2 hard", GPT2, (t) => scan7(t).hard, HARD_ONLY));
  show(score("new GPT3 hard", GPT3, (t) => scan7(t).hard, HARD_ONLY));
  console.log("--- NEW detector, soft tier only (name_with_affiliation) ---");
  const only = ["email", "phone", "credential", "id_number", "address", "payment_card"];
  show(score("new DEV soft", DEV, (t) => scan7(t).soft, only));
  show(score("new HELDOUT soft", HELDOUT, (t) => scan7(t).soft, only));
  show(score("new GPT1 soft", GPT1, (t) => scan7(t).soft, only));
  show(score("new GPT2 soft", GPT2, (t) => scan7(t).soft, only));
  show(score("new GPT3 soft", GPT3, (t) => scan7(t).soft, only));
}
