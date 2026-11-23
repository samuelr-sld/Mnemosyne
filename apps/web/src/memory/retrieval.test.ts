import { describe, expect, it } from 'vitest';
import type { Chunk } from '@hybrid/contracts';
import { rank, RETRIEVAL_THRESHOLD, TOP_K } from './retrieval';

const unit = (...xs: number[]) => {
  const v = new Float32Array(384);
  xs.forEach((x, i) => (v[i] = x));
  return v;
};
const chunk = (index: number, embedding: Float32Array): Chunk => ({ memoryId: 'm', index, text: `c${index}`, embedding });

describe('rank', () => {
  const query = unit(1);

  it('returns the best chunks first with their dot-product score', () => {
    const out = rank(query, [chunk(0, unit(0.5, 0.866)), chunk(1, unit(1)), chunk(2, unit(0.8, 0.6))]);
    expect(out.map((c) => c.chunkIndex)).toEqual([1, 2, 0]);
    expect(out[0].score).toBeCloseTo(1);
    expect(out[1].score).toBeCloseTo(0.8);
  });

  it('drops chunks below the threshold, and keeps one exactly on it', () => {
    const out = rank(query, [chunk(0, unit(0.25, 0.9)), chunk(1, unit(0.5, 0.8))], 0.5);
    expect(out.map((c) => c.chunkIndex)).toEqual([1]);
  });

  it('returns nothing when no chunk clears the threshold', () => {
    expect(rank(query, [chunk(0, unit(0, 1))])).toEqual([]);
  });

  it('caps the result at TOP_K', () => {
    const many = Array.from({ length: 10 }, (_, i) => chunk(i, unit(1)));
    expect(TOP_K).toBe(4);
    expect(rank(query, many, RETRIEVAL_THRESHOLD)).toHaveLength(4);
  });
});
