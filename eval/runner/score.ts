// Spec Section 7.4 / Table 9. Pure scoring, no I/O, so it can be tested against a hand-written fixture.
// Assumed dataset shape (Sam to confirm against the frozen file): an array of
//   { id: string, text: string, planted: { category: string, value: string }[] }
// A clean prompt has planted: []. Items are matched by value, not offsets.
export interface Planted { category: string; value: string }
export interface Prompt { id: string; text: string; planted: Planted[] }
export interface Span { start: number; end: number }

export interface Score {
  prompts: { planted: number; clean: number };
  recallByCategory: Record<string, { found: number; total: number; recall: number }>;
  secretRecall: number | null; // over secretCategories only
  nonSecretRecall: number | null; // names and addresses: reported as measured
  falsePositiveRate: number | null; // clean prompts with at least one detection
  precision: number | null; // detections overlapping a planted value / all detections
}

const overlaps = (a: Span, b: Span) => a.start < b.end && a.end > b.start;
const ratio = (n: number, d: number) => (d === 0 ? null : n / d);

function occurrences(text: string, value: string): Span[] {
  const out: Span[] = [];
  if (!value) return out;
  for (let i = text.indexOf(value); i !== -1; i = text.indexOf(value, i + value.length)) out.push({ start: i, end: i + value.length });
  return out;
}

export function score(dataset: Prompt[], detect: (text: string) => Span[], secretCategories: ReadonlySet<string>): Score {
  const byCat: Record<string, { found: number; total: number }> = {};
  let cleanTotal = 0, cleanHit = 0, plantedPrompts = 0, detections = 0, correct = 0;
  for (const p of dataset) {
    const found = detect(p.text);
    detections += found.length;
    const planted = p.planted.flatMap((x) => occurrences(p.text, x.value));
    correct += found.filter((d) => planted.some((o) => overlaps(d, o))).length;
    if (p.planted.length === 0) {
      cleanTotal++;
      if (found.length) cleanHit++;
      continue;
    }
    plantedPrompts++;
    for (const x of p.planted) {
      const c = (byCat[x.category] ??= { found: 0, total: 0 });
      c.total++;
      if (occurrences(p.text, x.value).some((o) => found.some((d) => overlaps(d, o)))) c.found++;
    }
  }
  const sum = (pick: (cat: string) => boolean) => {
    let f = 0, t = 0;
    for (const [cat, c] of Object.entries(byCat)) if (pick(cat)) { f += c.found; t += c.total; }
    return ratio(f, t);
  };
  return {
    prompts: { planted: plantedPrompts, clean: cleanTotal },
    recallByCategory: Object.fromEntries(Object.entries(byCat).map(([k, c]) => [k, { ...c, recall: c.found / c.total }])),
    secretRecall: sum((c) => secretCategories.has(c)),
    nonSecretRecall: sum((c) => !secretCategories.has(c)),
    falsePositiveRate: ratio(cleanHit, cleanTotal),
    precision: ratio(correct, detections),
  };
}
