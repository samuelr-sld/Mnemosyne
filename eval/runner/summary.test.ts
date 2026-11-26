import { describe, expect, it } from 'vitest';
import { summarize, type Inputs, type Result } from './summary';

// Hand-written numbers, not from any real run.
const result = (over: Partial<Result>): Result => ({
  mode: 'rules_only',
  datasetSha256: 'a'.repeat(64),
  ranAt: '2026-01-01T00:00:00.000Z',
  codeRef: 'abc1234',
  prompts: { planted: 6, clean: 4 },
  recallByCategory: { api_key: { found: 2, total: 3, recall: 2 / 3 } },
  secretRecall: 2 / 3,
  nonSecretRecall: 0.5,
  falsePositiveRate: 0.25,
  precision: 0.8,
  ...over,
});
const inputs = (full: Partial<Result> = {}, rules: Partial<Result> = {}): Inputs => ({
  baseline: { file: 'eval/results/first-contact-rules.json', result: result({ codeRef: undefined }) },
  rules: { file: 'eval/results/rules-in-sample-x.json', result: result(rules) },
  full: {
    file: 'eval/results/full-in-sample-x.json',
    result: result({
      mode: 'full',
      secretRecall: 1,
      nonSecretRecall: 0.75,
      falsePositiveRate: 0.5,
      blockingFalsePositiveRate: 0.25,
      suggestionFalsePositiveRate: 0.5,
      nano: { prompts: 10, complete: 9, latencyMsPerChunk: { median: 1500, p95: 9000, n: 12 } },
      ...full,
    }),
  },
});
const line = (md: string, start: string) => md.split('\n').filter((l) => l.startsWith(`| ${start} |`));

describe('summarize', () => {
  const md = summarize(inputs());

  it('puts the held-out baseline first and labels every other column in-sample', () => {
    expect(md).toContain('| Metric | rules_only, first-contact (held out) | rules_only, in-sample | full, in-sample |');
    for (const heading of md.split('\n').filter((l) => /^\| (Metric|Category|Target)\b/.test(l))) expect(heading).toContain('in-sample');
  });

  it('shows recall, both false-positive rates, the delta and the latency', () => {
    expect(line(md, 'Blocking false-positive rate (redacted without asking)')[0]).toBe(
      '| Blocking false-positive rate (redacted without asking) | 25.00% | 25.00% | 25.00% |',
    );
    expect(line(md, 'Suggestion false-positive rate (Nano, user reviews)')[0]).toContain('| none (no Nano) | none (no Nano) | 50.00% |');
    expect(line(md, 'Secret recall')[1]).toBe('| Secret recall | 66.66% | 100.00% | +33.33 points |');
    expect(line(md, 'api_key')[0]).toContain('66.66% (2/3)');
    expect(md).toContain('| Median | 1500 ms |');
    expect(md).toContain('| p95 | 9000 ms |');
    expect(md).toContain('Nano completed on 9 of 10 prompts');
  });

  it('never rounds in the flattering direction, so a near miss does not read as a pass', () => {
    const near = summarize(inputs({ secretRecall: 0.949999, blockingFalsePositiveRate: 0.050001 }));
    expect(line(near, 'Secret recall')[0]).toContain('94.99%');
    expect(line(near, 'Blocking false-positive rate (redacted without asking)')[0]).toContain('5.01%');
    expect(line(near, 'Secret recall at least 95%')[0]).toMatch(/not met \|$/);
    expect(line(near, 'Blocking false-positive rate at most 5%')[0]).toMatch(/not met \|$/);
  });

  it('keeps exact values exact', () => {
    expect(summarize(inputs({ falsePositiveRate: 0.3875 }))).toContain('| 38.75% |');
  });

  it('says "not measured" for a full run without the split or latency, instead of guessing', () => {
    const old = summarize(inputs({ blockingFalsePositiveRate: undefined, suggestionFalsePositiveRate: undefined, nano: undefined }));
    expect(line(old, 'Blocking false-positive rate (redacted without asking)')[0]).toMatch(/not measured \|$/);
    expect(line(old, 'Suggestion false-positive rate (Nano, user reviews)')[0]).toMatch(/not measured \|$/);
    expect(old).toContain('Not measured in this run.');
  });

  it('labels flat latency as per prompt, never per chunk, and reports incomplete prompts', () => {
    const flat = summarize(inputs({ nano: { prompts: 10, incomplete: 0, latencyMedianMs: 1500, latencyP95Ms: 9000 } }));
    expect(flat).toContain('| Per prompt (whole Nano pass) | Value |');
    expect(flat).toContain('| Median | 1500 ms |');
    expect(flat).toContain('| p95 | 9000 ms |');
    expect(flat).not.toContain('| Per chunk');
    expect(flat).toContain('Latency per chunk of about 200 tokens: not recorded in this run.');
    expect(flat).toContain('Nano was incomplete on 0 of 10 prompts.');
  });

  it('accepts a run without a dataset hash only when its counts match the baseline, and says so', () => {
    const md2 = summarize(inputs({ datasetSha256: undefined }));
    expect(md2).toContain('`eval/results/full-in-sample-x.json` records no dataset hash.');
    expect(md).not.toContain('records no dataset hash');
    expect(() => summarize(inputs({ datasetSha256: undefined, prompts: { planted: 6, clean: 5 } }))).toThrow('different dataset');
    expect(() => summarize(inputs({ datasetSha256: undefined, recallByCategory: { api_key: { found: 2, total: 4, recall: 0.5 } } }))).toThrow(
      'different dataset',
    );
    const bare = inputs();
    bare.baseline.result.datasetSha256 = undefined;
    expect(() => summarize(bare)).toThrow('baseline records no dataset hash');
  });

  it('warns when the two compared runs do not record the same code', () => {
    expect(md).toContain('Both runs record code `abc1234`');
    expect(summarize(inputs({ codeRef: 'def5678' }))).toContain('**Caution:**');
    expect(summarize(inputs({ codeRef: undefined }, { codeRef: undefined }))).toContain('**Caution:**');
  });

  it('refuses wrong or mismatched inputs', () => {
    expect(() => summarize(inputs({ mode: 'rules_only' }))).toThrow('expected a full result');
    expect(() => summarize(inputs({ datasetSha256: 'b'.repeat(64) }))).toThrow('different dataset');
    const swapped = inputs();
    swapped.baseline.file = 'eval/results/rules-in-sample-x.json';
    expect(() => summarize(swapped)).toThrow('first-contact');
    const reused = inputs();
    reused.rules.file = 'eval/results/first-contact-rules.json';
    expect(() => summarize(reused)).toThrow('not the first-contact baseline');
  });
});
