import { describe, expect, it } from 'vitest';
import { evaluate, parseHashFile, sha256 } from './run';
import { details, score, type Prompt } from './score';

// Hand-written fixture with fake values built at runtime. Not the evaluation dataset.
const key = 'sk-' + 'test' + 'FAKE'.repeat(10);
const label = (text: string, category: string, value: string) => {
  const start = text.indexOf(value);
  return { category, tier: 'hard', value, start, end: start + value.length };
};
const ta = `token ${key} here`, tb = 'mail juan@example.com now', tc = 'ask Juan Dela Cruz';
const fixture: Prompt[] = [
  { id: 'a', text: ta, labels: [label(ta, 'api_key', key)] },
  { id: 'b', text: tb, labels: [label(tb, 'email', 'juan@example.com')] },
  { id: 'c', text: tc, labels: [label(tc, 'person_name', 'Juan Dela Cruz')] },
  { id: 'd', text: 'plain code', labels: [] },
  { id: 'e', text: 'also plain', labels: [] },
];
// Fake detector: finds the key and the email, misses the name, and false-alarms on prompt "e".
const detect = (t: string) =>
  [key, 'juan@example.com', 'also'].flatMap((v) => (t.includes(v) ? [{ start: t.indexOf(v), end: t.indexOf(v) + v.length }] : []));

describe('score', () => {
  const s = score(fixture, detect, new Set(['api_key', 'email']));
  it('computes recall, false-positive rate and precision', () => {
    expect(s.prompts).toEqual({ planted: 3, clean: 2 });
    expect(s.secretRecall).toBe(1);
    expect(s.nonSecretRecall).toBe(0);
    expect(s.recallByCategory.person_name).toEqual({ found: 0, total: 1, recall: 0 });
    expect(s.falsePositiveRate).toBe(0.5);
    expect(s.precision).toBe(2 / 3);
  });
  it('returns null instead of NaN when a denominator is empty', () => {
    expect(score([], () => [], new Set()).precision).toBeNull();
  });
});

describe('hash helpers', () => {
  it('hashes bytes and parses sha256sum style files', async () => {
    const h = await sha256(new TextEncoder().encode('abc'));
    expect(h).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(parseHashFile(`${h.toUpperCase()}  dataset.json\n`)).toBe(h);
    expect(() => parseHashFile('nope')).toThrow();
  });
});

describe('evaluate', () => {
  const bytes = new TextEncoder().encode(JSON.stringify({ items: fixture }));
  it('scores when the hash matches and refuses when it does not', async () => {
    const h = await sha256(bytes);
    const r = await evaluate(bytes, h + '  fixture.json');
    expect(r.mode).toBe('rules_only');
    expect(r.prompts).toEqual({ planted: 3, clean: 2 });
    await expect(evaluate(bytes, '0'.repeat(64))).rejects.toThrow('hash mismatch');
  });
});

describe('details', () => {
  it('lists misses and clean-prompt false positives with spans', () => {
    const d = details(fixture, (t) => detect(t).map((s) => ({ ...s, category: 'x' })));
    expect(d.misses.map((m) => m.id)).toEqual(['c']);
    expect(d.falsePositives).toEqual([{ id: 'e', rule: 'x', start: 0, end: 4, text: 'also' }]);
  });
});

describe('false-positive split (contract change 002)', () => {
  const clean = (id: string): Prompt => ({ id, text: 'some clean text here', labels: [] });
  it('counts non-Nano detections as blocking and Nano detections as suggestions, per clean prompt', () => {
    const data = [clean('a'), clean('b'), clean('c'), clean('d')];
    const by: Record<string, { start: number; end: number; source?: string }[]> = {
      a: [{ start: 0, end: 4, source: 'rules' }],
      b: [{ start: 0, end: 4, source: 'nano' }, { start: 5, end: 9, source: 'nano' }],
      c: [{ start: 0, end: 4, source: 'rules' }, { start: 5, end: 9, source: 'nano' }],
      d: [],
    };
    let n = 0;
    const s = score(data, () => by['abcd'[n++]], new Set());
    expect(s).toMatchObject({ falsePositiveRate: 0.75, blockingFalsePositiveRate: 0.5, suggestionFalsePositiveRate: 0.5 });
  });
});
