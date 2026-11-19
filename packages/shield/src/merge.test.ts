import type { DetectionTier, Finding } from '@hybrid/contracts';
import { describe, expect, it } from 'vitest';
import { mergeFindings, redact } from './merge';

const f = (start: number, end: number, category: string, tier: DetectionTier = 'hard'): Finding => ({ start, end, category, tier, source: 'rules' });
const spans = (xs: Finding[]) => xs.map((x) => [x.start, x.end, x.category, x.tier]);

describe('mergeFindings (G4)', () => {
  it('sorts by start ascending', () => {
    expect(spans(mergeFindings([f(20, 25, 'email'), f(0, 5, 'phone')]))).toEqual([[0, 5, 'phone', 'hard'], [20, 25, 'email', 'hard']]);
  });

  it('merges a nested match into the outer one, keeping the outer label', () => {
    expect(spans(mergeFindings([f(5, 10, 'email'), f(0, 20, 'connection_string')]))).toEqual([[0, 20, 'connection_string', 'hard']]);
  });

  it('merges a partial overlap into the union span', () => {
    expect(spans(mergeFindings([f(0, 10, 'api_key'), f(6, 16, 'credential')]))).toEqual([[0, 16, 'api_key', 'hard']]);
  });

  it('chains overlaps: a-b and b-c overlap, a and c do not', () => {
    expect(spans(mergeFindings([f(0, 10, 'a'), f(8, 18, 'b'), f(16, 26, 'c')]))).toEqual([[0, 26, 'a', 'hard']]);
  });

  it('prefers the longer match when two start at the same offset', () => {
    expect(spans(mergeFindings([f(0, 5, 'short'), f(0, 12, 'long')]))).toEqual([[0, 12, 'long', 'hard']]);
  });

  it('keeps the first of two identical spans (stable)', () => {
    expect(spans(mergeFindings([f(0, 5, 'env_secret'), f(0, 5, 'credential')]))).toEqual([[0, 5, 'env_secret', 'hard']]);
  });

  it('does not merge spans that only touch', () => {
    expect(mergeFindings([f(0, 5, 'a'), f(5, 9, 'b')])).toHaveLength(2);
  });

  it('lets the hard tier win over an earlier, longer soft match', () => {
    expect(spans(mergeFindings([f(0, 30, 'name_with_affiliation', 'soft'), f(10, 20, 'email')]))).toEqual([[0, 30, 'email', 'hard']]);
  });

  it('keeps a lone soft match soft', () => {
    expect(spans(mergeFindings([f(0, 9, 'name_with_affiliation', 'soft')]))).toEqual([[0, 9, 'name_with_affiliation', 'soft']]);
  });

  it('returns nothing for nothing and does not mutate its input', () => {
    expect(mergeFindings([])).toEqual([]);
    const input = [f(6, 16, 'b'), f(0, 10, 'a')];
    mergeFindings(input);
    expect(spans(input)).toEqual([[6, 16, 'b', 'hard'], [0, 10, 'a', 'hard']]);
  });
});

describe('redact', () => {
  it('replaces each finding and reports detections with the placeholder', () => {
    const text = 'a@x.com and 09170000000!';
    const found = [f(0, 7, 'email'), f(12, 23, 'phone')];
    const out = redact(text, found, (x) => `<${x.category}>`);
    expect(out.text).toBe('<email> and <phone>!');
    expect(out.detections.map((d) => [d.start, d.end, d.placeholder])).toEqual([[0, 7, '<email>'], [12, 23, '<phone>']]);
  });

  it('passes the matched text to the placeholder function', () => {
    const seen: string[] = [];
    redact('xx secret yy', [f(3, 9, 'credential')], (_x, v) => (seen.push(v), '#'));
    expect(seen).toEqual(['secret']);
  });
});
