// One-time setup: puts the MiniLM weights and the ONNX WASM runtime under apps/web/public so the app never fetches them
// from a CDN at runtime (invariant 7). Run with `pnpm fetch:model`. Both folders are gitignored. Every file is checked
// against the pinned SHA-256 in model-files.mjs before it is kept; `pnpm build` fails if any file is missing or wrong.
import { copyFileSync, existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkModelFiles, MODEL, MODEL_FILES, ORT_FILES, sha256 } from './model-files.mjs';

const web = join(dirname(fileURLToPath(import.meta.url)), '..', 'apps', 'web');
const pub = join(web, 'public');

for (const [f, want] of Object.entries(MODEL_FILES)) {
  const out = join(pub, 'models', MODEL, f);
  // A file that fails its hash (for example an HTML error page saved earlier) is replaced, not trusted.
  if (existsSync(out) && !checkModelFiles(pub).includes(`hash mismatch models/${MODEL}/${f}`)) continue;
  const res = await fetch(`https://huggingface.co/${MODEL}/resolve/main/${f}`);
  if (!res.ok) throw new Error(`${f}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (sha256(buf) !== want) throw new Error(`${f}: SHA-256 does not match the pinned value; not saved`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, buf);
  console.log('downloaded', f);
}

// The runtime transformers.js uses; copied from node_modules so its version always matches the installed package.
// pnpm keeps onnxruntime-web next to transformers inside .pnpm, so step out of the realpath of the symlinked package.
const ort = join(realpathSync(join(web, 'node_modules', '@huggingface', 'transformers')), '..', '..', 'onnxruntime-web');
mkdirSync(join(pub, 'ort'), { recursive: true });
for (const f of Object.keys(ORT_FILES)) copyFileSync(join(ort, 'dist', f), join(pub, 'ort', f));

const problems = checkModelFiles(pub);
if (problems.length) {
  for (const p of problems.filter((p) => p.startsWith('hash mismatch ort/'))) rmSync(join(pub, p.slice('hash mismatch '.length)));
  throw new Error(`model files failed verification: ${problems.join('; ')} (the installed onnxruntime-web may differ from the pinned one)`);
}
console.log('model files ready and verified');
