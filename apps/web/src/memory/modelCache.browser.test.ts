import { expect, it } from 'vitest';
import { dropLegacyModelCache, LEGACY_MODEL_CACHE } from './modelCache';

it('discards a poisoned transformers-cache that holds index.html for config.json', async () => {
  const cache = await caches.open(LEGACY_MODEL_CACHE);
  await cache.put('/models/Xenova/all-MiniLM-L6-v2/config.json', new Response('<!doctype html><html></html>', { status: 200 }));
  expect(await caches.has(LEGACY_MODEL_CACHE)).toBe(true);
  await dropLegacyModelCache();
  expect(await caches.has(LEGACY_MODEL_CACHE)).toBe(false);
});
