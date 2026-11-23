// Spec Section 7.4 / Table 9. Pure scoring, no I/O, so it can be tested against a hand-written fixture.
// Dataset shape, checked against the frozen file's structure: { items: Prompt[] }, each item
//   { id, split, genre, language, text, labels: { category, tier, value, start, end }[] }
// A clean prompt has labels: []. Scoring uses the label offsets (UTF-16, start inclusive, end exclusive).
export interface Span { start: number; end: number }
export interface Label extends Span { category: string; tier: string; value: string }
export interface Prompt { id: string; text: string; labels: Label[] }

export interface Score {
  prompts: { planted: number; clean: number };
  recallByCategory: Record<string, { found: number; total: number; recall: number }>;
  secretRecall: number | null; // over secretCategories only
  nonSecretRecall: number | null; // every other category (contact, IDs, names, addresses): reported as measured
  falsePositiveRate: number | null; // clean prompts with at least one detection
  precision: number | null; // detections overlapping a planted value / all detections
}

const overlaps = (a: Span, b: Span) => a.start < b.end && a.end > b.start;
const ratio = (n: number, d: number) => (d === 0 ? null : n / d);

export function score(dataset: Prompt[], detect: (text: string) => Span[], secretCategories: ReadonlySet<string>): Score {
  const byCat: Record<string, { found: number; total: number }> = {};
  let cleanTotal = 0, cleanHit = 0, plantedPrompts = 0, detections = 0, correct = 0;
  for (const p of dataset) {
    const found = detect(p.text);
    detections += found.length;
    correct += found.filter((d) => p.labels.some((l) => overlaps(d, l))).length;
    if (p.labels.length === 0) {
      cleanTotal++;
      if (found.length) cleanHit++;
      continue;
    }
    plantedPrompts++;
    for (const l of p.labels) {
      const c = (byCat[l.category] ??= { found: 0, total: 0 });
      c.total++;
      if (found.some((d) => overlaps(d, l))) c.found++;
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

export interface Detected extends Span { category: string }
// Per-prompt diagnostics for tuning: planted labels no detection overlaps, and detections inside clean prompts.
export function details(dataset: Prompt[], detect: (text: string) => Detected[]) {
  const misses: { id: string; category: string; tier: string; value: string; start: number; end: number }[] = [];
  const falsePositives: { id: string; rule: string; start: number; end: number; text: string }[] = [];
  for (const p of dataset) {
    const found = detect(p.text);
    for (const l of p.labels) {
      if (!found.some((d) => overlaps(d, l))) misses.push({ id: p.id, category: l.category, tier: l.tier, value: l.value, start: l.start, end: l.end });
    }
    if (p.labels.length === 0) for (const d of found) falsePositives.push({ id: p.id, rule: d.category, start: d.start, end: d.end, text: p.text.slice(d.start, d.end) });
  }
  return { misses, falsePositives };
}
