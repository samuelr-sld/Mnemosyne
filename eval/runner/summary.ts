// Card P3-BE-01: renders eval/results/summary.md from aggregate result files. Pure (no I/O); summary.mjs reads and writes.
// Labelling rule: only the first-contact file is held out. Every other result is labelled in-sample, whatever it says of
// itself (spec 7.4, recorded deviation R6). Only aggregate fields are rendered, never free-text notes or per-prompt data.

export interface Result {
  mode: string;
  datasetSha256?: string; // required in the baseline
  ranAt: string;
  codeRef?: string;
  prompts: { planted: number; clean: number };
  recallByCategory: Record<string, { found: number; total: number; recall: number }>;
  secretRecall: number | null;
  nonSecretRecall: number | null;
  falsePositiveRate: number | null;
  blockingFalsePositiveRate?: number | null;
  suggestionFalsePositiveRate?: number | null;
  precision: number | null;
  // Two harness shapes: per-chunk timings (2026-11-24), or flat per-PROMPT timings with a count of incomplete prompts
  // (2026-11-25). The two units are never mixed up or converted.
  nano?: {
    prompts?: number;
    complete?: number;
    incomplete?: number;
    latencyMsPerChunk?: { median: number; p95: number; n: number };
    latencyMedianMs?: number;
    latencyP95Ms?: number;
  };
}
export interface Source { file: string; result: Result }
export interface Inputs { baseline: Source; rules: Source; full: Source }

const SECRET_TARGET = 0.95; // CLAUDE.md, Evaluation targets
const FPR_TARGET = 0.05;
const NOT_MEASURED = 'not measured';

// Two decimals, never in the flattering direction: scores are cut, error rates are raised. The epsilon absorbs float noise.
const score = (x: number | null | undefined) => (x == null ? NOT_MEASURED : `${(Math.floor(x * 10000 + 1e-6) / 100).toFixed(2)}%`);
const errorRate = (x: number | null | undefined) => (x == null ? NOT_MEASURED : `${(Math.ceil(x * 10000 - 1e-6) / 100).toFixed(2)}%`);

// A rules_only run has no Nano, so every false positive is blocking and none is a suggestion, even in files from before
// the split was recorded. A full run without the split stays unmeasured.
const blocking = (r: Result) => r.blockingFalsePositiveRate ?? (r.mode === 'rules_only' ? r.falsePositiveRate : undefined);
const suggestion = (r: Result) => (r.mode === 'rules_only' ? undefined : r.suggestionFalsePositiveRate);
const suggestionCell = (r: Result) => (r.mode === 'rules_only' ? 'none (no Nano)' : errorRate(suggestion(r)));

const delta = (full: number | null | undefined, rules: number | null | undefined) => {
  if (full == null || rules == null) return NOT_MEASURED;
  const points = Math.round((full - rules) * 10000) / 100;
  return `${points > 0 ? '+' : ''}${points.toFixed(2)} points`;
};

function latencySection(nano: Result['nano']): string[] {
  const chunk = nano?.latencyMsPerChunk;
  if (chunk) {
    return [table(['Per chunk of about 200 tokens', 'Value'], [['Median', `${chunk.median} ms`], ['p95', `${chunk.p95} ms`], ['Chunks timed', `${chunk.n}`]])];
  }
  if (nano?.latencyMedianMs == null || nano.latencyP95Ms == null) return ['Not measured in this run.'];
  return [
    table(['Per prompt (whole Nano pass)', 'Value'], [['Median', `${nano.latencyMedianMs} ms`], ['p95', `${nano.latencyP95Ms} ms`]]),
    '',
    'Latency per chunk of about 200 tokens: not recorded in this run. Do not quote the figures above as per chunk.',
  ];
}

function completionLine(nano: Result['nano']): string {
  if (nano?.prompts != null && nano.incomplete != null) return `Nano was incomplete on ${nano.incomplete} of ${nano.prompts} prompts.`;
  if (nano?.prompts != null && nano.complete != null) {
    return `Nano completed on ${nano.complete} of ${nano.prompts} prompts; the others were not completed by the model.`;
  }
  return 'Nano completion count: not recorded in this run.';
}

const row = (cells: string[]) => `| ${cells.join(' | ')} |`;
const table = (head: string[], rows: string[][]) => [row(head), row(head.map(() => '---')), ...rows.map(row)].join('\n');

export function check({ baseline, rules, full }: Inputs): void {
  const expect = (s: Source, mode: string) => {
    if (s.result?.mode !== mode) throw new Error(`${s.file}: expected a ${mode} result, got ${s.result?.mode}`);
    if (!s.result.recallByCategory || !s.result.prompts) throw new Error(`${s.file}: not a results file`);
  };
  expect(baseline, 'rules_only');
  expect(rules, 'rules_only');
  expect(full, 'full');
  if (!/(^|[\\/])first-contact-[^\\/]*$/.test(baseline.file)) throw new Error('the baseline must be a first-contact-*.json file');
  if (/(^|[\\/])first-contact-[^\\/]*$/.test(rules.file)) throw new Error('--rules must be an in-sample run, not the first-contact baseline');
  if (!baseline.result.datasetSha256) throw new Error(`${baseline.file}: the baseline records no dataset hash`);
  // A different hash is refused. A run without a hash must at least have the baseline's prompt and per-category counts,
  // and the summary then says the dataset was not checked by hash.
  const shape = (r: Result) =>
    JSON.stringify([r.prompts.planted, r.prompts.clean, Object.entries(r.recallByCategory).map(([c, s]) => `${c}:${s.total}`).sort()]);
  for (const s of [rules, full]) {
    const hash = s.result.datasetSha256;
    if (hash ? hash !== baseline.result.datasetSha256 : shape(s.result) !== shape(baseline.result)) {
      throw new Error(`${s.file}: scored on a different dataset than the baseline`);
    }
  }
}

export function summarize(inputs: Inputs): string {
  check(inputs);
  const { baseline, rules, full } = inputs;
  const b = baseline.result;
  const r = rules.result;
  const f = full.result;
  const head = ['Metric', 'rules_only, first-contact (held out)', 'rules_only, in-sample', 'full, in-sample'];
  const three = (name: string, pick: (x: Result) => string) => [name, pick(b), pick(r), pick(f)];
  const categories = [...new Set([b, r, f].flatMap((x) => Object.keys(x.recallByCategory)))].sort();
  const recallOf = (x: Result, c: string) => {
    const s = x.recallByCategory[c];
    return s ? `${score(s.recall)} (${s.found}/${s.total})` : NOT_MEASURED;
  };
  const target = (value: number | null | undefined, ok: (v: number) => boolean) => (value == null ? NOT_MEASURED : ok(value) ? 'met' : 'not met');
  const sameCode = !!r.codeRef && r.codeRef === f.codeRef;
  const unhashed = [rules, full].filter((s) => !s.result.datasetSha256);

  return [
    '# Shield evaluation summary',
    '',
    'Generated by `pnpm eval:summary`. Do not edit by hand.',
    '',
    `Dataset: ${b.prompts.planted + b.prompts.clean} synthetic prompts (${b.prompts.planted} with planted items, ${b.prompts.clean} clean), SHA-256 \`${b.datasetSha256}\`.`,
    ...unhashed.map(
      (s) => `\`${s.file}\` records no dataset hash. Its prompt and per-category counts match the baseline, but its dataset was not checked by hash.`,
    ),
    '',
    '**Only the first-contact column is held out.** It was scored before any tuning. Every "in-sample" number was measured after',
    'the dataset became visible to the developer agent, so it is not evidence of how the Shield does on unseen text. Quote an',
    'in-sample number only with the first-contact baseline next to it.',
    '',
    '## Headline',
    '',
    table(head, [
      three('Secret recall', (x) => score(x.secretRecall)),
      three('Recall, all other categories', (x) => score(x.nonSecretRecall)),
      three('False-positive rate, any detection', (x) => errorRate(x.falsePositiveRate)),
      three('Blocking false-positive rate (redacted without asking)', (x) => errorRate(blocking(x))),
      three('Suggestion false-positive rate (Nano, user reviews)', suggestionCell),
      three('Precision', (x) => score(x.precision)),
    ]),
    '',
    'False-positive rates are the share of clean prompts with at least one such detection. One prompt can count in both parts.',
    '',
    '## Targets',
    '',
    'The 5% target applies to what is redacted without asking (contract change 002).',
    '',
    table(['Target', 'first-contact (held out)', 'rules_only, in-sample', 'full, in-sample'], [
      three(`Secret recall at least ${SECRET_TARGET * 100}%`, (x) => target(x.secretRecall, (v) => v >= SECRET_TARGET)),
      three(`Blocking false-positive rate at most ${FPR_TARGET * 100}%`, (x) => target(blocking(x), (v) => v <= FPR_TARGET)),
    ]),
    '',
    '## Full versus rules_only (both in-sample)',
    '',
    sameCode
      ? `Both runs record code \`${r.codeRef}\`, so the difference is what the on-device model adds.`
      : `**Caution:** the runs do not record the same code (rules_only: \`${r.codeRef ?? 'not recorded'}\`, full: \`${f.codeRef ?? 'not recorded'}\`). The difference may include code changes as well as the on-device model.`,
    '',
    table(['Metric (in-sample)', 'rules_only', 'full', 'full minus rules_only'], [
      ['Secret recall', score(r.secretRecall), score(f.secretRecall), delta(f.secretRecall, r.secretRecall)],
      ['Recall, all other categories', score(r.nonSecretRecall), score(f.nonSecretRecall), delta(f.nonSecretRecall, r.nonSecretRecall)],
      ['False-positive rate, any detection', errorRate(r.falsePositiveRate), errorRate(f.falsePositiveRate), delta(f.falsePositiveRate, r.falsePositiveRate)],
      ['Blocking false-positive rate', errorRate(blocking(r)), errorRate(blocking(f)), delta(blocking(f), blocking(r))],
      ['Precision', score(r.precision), score(f.precision), delta(f.precision, r.precision)],
    ]),
    '',
    '## Recall by category',
    '',
    table(head.map((h, i) => (i === 0 ? 'Category' : h)), categories.map((c) => three(c, (x) => recallOf(x, c)))),
    '',
    '## On-device latency (full run, in-sample)',
    '',
    ...latencySection(f.nano),
    '',
    completionLine(f.nano),
    '',
    '## Not measured',
    '',
    '- A separate offline run: no results file for it.',
    '',
    '## Sources',
    '',
    table(['Role', 'File', 'Run at', 'Code'], (
      [['first-contact (held out)', baseline], ['rules_only, in-sample', rules], ['full, in-sample', full]] as const
    ).map(([role, s]) => [role, `\`${s.file}\``, s.result.ranAt, s.result.codeRef ?? 'not recorded'])),
    '',
  ].join('\n');
}
