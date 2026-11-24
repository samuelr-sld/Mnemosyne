// Regression guard for the port: the spike detector (pii/detector.mjs, scan7) is the reference. On the spike's own
// rows (pii/testdata.js, written for the spike, not the evaluation set) every span it reports must still be covered
// by a merged finding of the same tier. New detections are allowed (new categories) and are listed for review.
// shortcut: depends on the pii/ spike folder; delete this file when pii/ is retired.
import { describe, expect, it } from 'vitest';
import { findRules } from './merge';
// @ts-expect-error untyped spike module
import { scan7 } from '../../../pii/detector.mjs';
// @ts-expect-error untyped CommonJS spike data
import * as spikeData from '../../../pii/testdata.js';

interface OldSpan { cat: string; tier: 'hard' | 'soft'; start: number; end: number }
const old = scan7 as (t: string) => { spans: OldSpan[] };
const data = ((spikeData as { default?: unknown }).default ?? spikeData) as Record<string, [string, string[]][]>;

describe('port matches the spike detector', () => {
  for (const name of ['DEV', 'HELDOUT', 'GPT1', 'GPT2', 'GPT3']) {
    it(`${name}: every spike span is still covered`, () => {
      const rows = data[name];
      expect(rows.length).toBeGreaterThan(0);
      const uncovered: string[] = [];
      for (const [text] of rows) {
        const found = findRules(text).findings;
        for (const o of old(text).spans) {
          if (o.cat === 'email' && /example(\.| \(dot\) )(com|org|net)$/i.test(text.slice(o.start, o.end))) continue; // reserved domains are no longer flagged
          const ok = found.some((n) => n.start <= o.start && n.end >= o.end && (o.tier === 'soft' || n.tier === 'hard'));
          if (!ok) uncovered.push(`${o.tier}/${o.cat} "${text.slice(o.start, o.end)}" in "${text.slice(0, 60)}"`);
        }
      }
      expect(uncovered).toEqual([]);
    });
  }
});
