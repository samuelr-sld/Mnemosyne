import { afterEach, expect, it, vi } from 'vitest';
import { createEmbedder } from './embedClient';

afterEach(() => vi.unstubAllGlobals());

const crashWith = (event: { message?: string }) =>
  vi.stubGlobal('Worker', class {
    onerror?: (e: { message?: string }) => void;
    postMessage() { queueMicrotask(() => this.onerror?.(event)); }
    terminate() {}
  });

it('names a load failure instead of printing "undefined" (the browser sends a bare Event)', async () => {
  crashWith({});
  await expect(createEmbedder()(['q'])).rejects.toThrow('embedding worker crashed: the worker script did not load');
});

it('passes a real worker error message through', async () => {
  crashWith({ message: 'Uncaught RangeError: out of memory' });
  await expect(createEmbedder()(['q'])).rejects.toThrow('out of memory');
});
