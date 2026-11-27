import { describe, expect, it } from 'vitest';
import {
  buildEvalSlideSvg,
  EVAL_CATEGORY_HIGHLIGHTS,
  EVAL_DELTA_ROWS,
  EVAL_HEADLINE_ROWS,
  EVAL_LATENCY,
  EVAL_SLIDE_META,
} from './evalSlideData';

describe('evalSlideData (P4-FE-01)', () => {
  it('carries exact summary.md headline, delta, latency, and provenance values', () => {
    expect(EVAL_SLIDE_META.datasetSha256).toBe(
      '8db4aa8923e9e9102bc4c275c4a6599b85b2b5e049ebbc78c34ead3e6bf079d9'
    );

    const secretRow = EVAL_HEADLINE_ROWS.find((r) => r.metric === 'Secret recall');
    expect(secretRow?.heldOut).toBe('91.01%');
    expect(secretRow?.rulesOnlyInSample).toBe('100.00%');
    expect(secretRow?.fullInSample).toBe('100.00%');

    const blockingRow = EVAL_HEADLINE_ROWS.find((r) => r.metric.startsWith('Blocking false-positive'));
    expect(blockingRow?.heldOut).toBe('38.75%');
    expect(blockingRow?.rulesOnlyInSample).toBe('2.50%');
    expect(blockingRow?.fullInSample).toBe('2.50%');

    const suggestionRow = EVAL_HEADLINE_ROWS.find((r) =>
      r.metric.startsWith('Suggestion false-positive')
    );
    expect(suggestionRow?.fullInSample).toBe('46.25%');

    const recallOtherDelta = EVAL_DELTA_ROWS.find(
      (r) => r.metric === 'Recall, all other categories'
    );
    expect(recallOtherDelta?.delta).toBe('+26.89 points');

    const personName = EVAL_CATEGORY_HIGHLIGHTS.find((c) => c.category === 'person_name');
    expect(personName?.fullInSample).toBe('93.54% (58/62)');

    expect(EVAL_LATENCY.median).toBe('2076 ms');
    expect(EVAL_LATENCY.p95).toBe('12023 ms');
    expect(EVAL_LATENCY.scope.toLowerCase()).toContain('per prompt');
  });

  it('builds a valid 16:9 SVG slide with held-out vs in-sample labels and no em-dashes', () => {
    const svg = buildEvalSlideSvg();
    expect(svg.startsWith('<svg ')).toBe(true);
    expect(svg.endsWith('</svg>')).toBe(true);
    expect(svg).toContain('viewBox="0 0 1600 900"');
    expect(svg).toContain('held out');
    expect(svg).toContain('in-sample');
    expect(svg).toContain('91.01%');
    expect(svg).toContain('38.75%');
    expect(svg).toContain('2.50%');
    expect(svg).toContain('46.25%');
    expect(svg).toContain('2076 ms');
    expect(svg).toContain('12023 ms');
    expect(svg).toContain('per prompt');
    expect(svg).toContain('+26.89 points');
    expect(svg).not.toContain('\u2014');
    expect(svg).not.toContain('2076 ms per chunk');
  });
});
