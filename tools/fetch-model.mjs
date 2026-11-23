// One-time setup: puts the MiniLM weights and the ONNX WASM runtime under apps/web/public so the app never fetches them
// from a CDN at runtime (invariant 7). Run with `pnpm fetch:model`. Both folders are gitignored.
import { copyFileSync, existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = join(dirname(fileURLToPath(import.meta.url)), '..', 'apps', 'web');
const MODEL = 'Xenova/all-MiniLM-L6-v2';
const FILES = ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/model_quantized.onnx'];

for (const f of FILES) {
  const out = join(web, 'public', 'models', MODEL, f);
  if (existsSync(out)) continue;
  const res = await fetch(`https://huggingface.co/${MODEL}/resolve/main/${f}`);
  if (!res.ok) throw new Error(`${f}: HTTP ${res.status}`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, Buffer.from(await res.arrayBuffer()));
  console.log('downloaded', f);
}

// The runtime transformers.js uses; copied from node_modules so its version always matches the installed package.
// pnpm keeps onnxruntime-web next to transformers inside .pnpm, so step out of the realpath of the symlinked package.
const ort = join(realpathSync(join(web, 'node_modules', '@huggingface', 'transformers')), '..', '..', 'onnxruntime-web');
mkdirSync(join(web, 'public', 'ort'), { recursive: true });
for (const f of ['ort-wasm-simd-threaded.asyncify.mjs', 'ort-wasm-simd-threaded.asyncify.wasm']) {
  copyFileSync(join(ort, 'dist', f), join(web, 'public', 'ort', f));
}
console.log('model files ready');
