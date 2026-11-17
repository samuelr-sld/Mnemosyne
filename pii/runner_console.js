// scoreSet(tests, label): score any array of [text, [labels]] across all categories.
// Failures are printed as full-text JSON (no console truncation) and copied to the clipboard when possible.
globalThis.scoreSet = function (tests, label = "SET") {
  let exact = 0, missed = 0, fp = 0;
  const fails = [];
  for (const [text, expected] of tests) {
    const got = scan7(text).cats;
    const miss = expected.filter((c) => !got.includes(c));
    const extra = got.filter((c) => !expected.includes(c));
    missed += miss.length; fp += extra.length;
    if (!miss.length && !extra.length) exact++;
    else fails.push({ text, expected, got, miss, extra });
  }
  console.log(`${label}: exact ${exact}/${tests.length} | missed labels ${missed} | false positives ${fp}`);
  if (fails.length) {
    const json = JSON.stringify(fails, null, 1);
    console.log(json);
    if (typeof copy === "function") { copy(json); console.log("(failures copied to clipboard)"); }
  }
  return fails;
};

(function runPII() {
  const IGNORE_FOR_HARD = ["name_with_affiliation"];
  const IGNORE_FOR_SOFT = ["email", "phone", "credential", "id_number", "address", "payment_card"];
  function score(label, tests, pick, ignore) {
    let exact = 0, missed = 0, fp = 0;
    const rows = [];
    const t0 = performance.now();
    for (const [text, expectedRaw] of tests) {
      const expected = expectedRaw.filter((c) => !ignore.includes(c));
      const got = pick(text).filter((c) => !ignore.includes(c));
      const miss = expected.filter((c) => !got.includes(c));
      const extra = got.filter((c) => !expected.includes(c));
      missed += miss.length; fp += extra.length;
      if (!miss.length && !extra.length) exact++;
      else rows.push({ text: text.slice(0, 70).replace(/\n/g, " "), expected: expected.join(","), got: got.join(","), miss: miss.join(","), extra: extra.join(",") });
    }
    console.log(`${label}: exact ${exact}/${tests.length} | missed ${missed} | false positives ${fp} | ${(performance.now() - t0).toFixed(1)} ms total`);
    if (rows.length) console.table(rows);
  }
  score("DEV hard tier", DEV, (t) => scan7(t).hard, IGNORE_FOR_HARD);
  score("HELDOUT hard tier", HELDOUT, (t) => scan7(t).hard, IGNORE_FOR_HARD);
  score("GPT1 hard tier", GPT1, (t) => scan7(t).hard, IGNORE_FOR_HARD);
  score("GPT2 hard tier", GPT2, (t) => scan7(t).hard, IGNORE_FOR_HARD);
  score("GPT3 hard tier", GPT3, (t) => scan7(t).hard, IGNORE_FOR_HARD);
  score("DEV soft tier", DEV, (t) => scan7(t).soft, IGNORE_FOR_SOFT);
  score("HELDOUT soft tier", HELDOUT, (t) => scan7(t).soft, IGNORE_FOR_SOFT);
  score("GPT1 soft tier", GPT1, (t) => scan7(t).soft, IGNORE_FOR_SOFT);
  score("GPT2 soft tier", GPT2, (t) => scan7(t).soft, IGNORE_FOR_SOFT);
  score("GPT3 soft tier", GPT3, (t) => scan7(t).soft, IGNORE_FOR_SOFT);
  console.log("Ready: scan7('text') and scoreSet(yourArray, 'label') are now available.");
})();
