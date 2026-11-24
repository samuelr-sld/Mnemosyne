// Transformers.js stores every file it loads in Cache Storage. When a model file was missing and the host answered with
// index.html (HTTP 200), it cached that HTML and every later embed failed with "Unexpected token '<'". The files are
// precached by the service worker, so the browser cache is switched off in the worker and any old entry is dropped.
export const LEGACY_MODEL_CACHE = 'transformers-cache';

export async function dropLegacyModelCache(): Promise<void> {
  try {
    await caches.delete(LEGACY_MODEL_CACHE);
  } catch {
    // Cache Storage can be unavailable (private mode); embeddings still work without it.
  }
}
