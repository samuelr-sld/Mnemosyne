import { describe, expect, it, vi } from 'vitest';
import type { Chunk } from '@hybrid/contracts';
import { embedChunks, rank, RETRIEVAL_THRESHOLD, TOP_K } from './retrieval';

const unit = (...xs: number[]) => {
  const v = new Float32Array(384);
  xs.forEach((x, i) => (v[i] = x));
  return v;
};
const chunk = (index: number, embedding: Float32Array): Chunk => ({ memoryId: 'm', index, text: `c${index}`, embedding });

describe('embedChunks with a stalled embed (S6)', () => {
  const zero = (v: Float32Array) => v.every((x) => x === 0);

  it('gives up after 60 s and returns zero vectors, as for a failed embed', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      let chunks: Awaited<ReturnType<typeof embedChunks>> | undefined;
      void embedChunks(() => new Promise(() => {}), 'a short note').then((c) => (chunks = c));
      await vi.advanceTimersByTimeAsync(59_999);
      expect(chunks).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      expect(chunks).toHaveLength(1);
      expect(chunks![0].text).toBe('a short note');
      expect(zero(chunks![0].embedding)).toBe(true);
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });

  it('times each batch, so a slow file that keeps moving gets all its vectors', async () => {
    vi.useFakeTimers();
    try {
      const slow = (texts: string[]) => new Promise<Float32Array[]>((ok) => setTimeout(() => ok(texts.map(() => unit(1))), 50_000));
      const done = embedChunks(slow, 'x'.repeat(8000)); // more than one batch of 8 chunks
      await vi.advanceTimersByTimeAsync(100_000);
      const chunks = await done;
      expect(chunks.length).toBeGreaterThan(8);
      expect(chunks.some((c) => zero(c.embedding))).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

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
