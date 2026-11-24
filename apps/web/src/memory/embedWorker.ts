import { env, pipeline, type FeatureExtractionPipeline } from '@huggingface/transformers';
import { dropLegacyModelCache } from './modelCache';

// Web Worker: quantized all-MiniLM-L6-v2 through Transformers.js (spec 8.1, routing table 8). Not generative, so it does
// not go through Firebase AI Logic. Weights and WASM come from this origin (`pnpm fetch:model`), never a CDN (invariant 7).
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = '/models/';
env.useBrowserCache = false; // the service worker precache is the only cache (see modelCache.ts)
void dropLegacyModelCache();
const wasm = env.backends.onnx.wasm!;
wasm.wasmPaths = { mjs: '/ort/ort-wasm-simd-threaded.asyncify.mjs', wasm: '/ort/ort-wasm-simd-threaded.asyncify.wasm' };
wasm.numThreads = 1; // threads need cross-origin isolation headers, which Firebase Hosting does not send by default

let extractor: Promise<FeatureExtractionPipeline> | undefined;

self.onmessage = async ({ data: { id, texts } }: MessageEvent<{ id: number; texts: string[] }>) => {
  try {
    extractor ??= pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', { dtype: 'q8', device: 'wasm' });
    const out = await (await extractor)(texts, { pooling: 'mean', normalize: true }); // L2-normalized, so dot product = cosine
    const flat = out.data as Float32Array;
    const dim = out.dims[1];
    // Copies, so each vector owns its buffer (a view over one big buffer would be stored whole by IndexedDB).
    self.postMessage({ id, vectors: texts.map((_, i) => flat.slice(i * dim, (i + 1) * dim)) });
  } catch (e) {
    extractor = undefined; // a failed load can be retried on the next call
    self.postMessage({ id, error: e instanceof Error ? e.message : String(e) });
  }
};
