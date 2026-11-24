// Pinned runtime files (R-A, invariant 7). Hashes are of the exact bytes the app was tested with; a mismatch means a
// changed upstream file, a truncated download, or an HTML error page saved as a model file.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const MODEL = 'Xenova/all-MiniLM-L6-v2';
export const MODEL_FILES = {
  'config.json': '7135149f7cffa1a573466c6e4d8423ed73b62fd2332c575bf738a0d033f70df7',
  'tokenizer.json': 'da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0',
  'tokenizer_config.json': '9261e7d79b44c8195c1cada2b453e55b00aeb81e907a6664974b4d7776172ab3',
  'onnx/model_quantized.onnx': 'afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1',
};
// Copied from the installed onnxruntime-web, so these pin the version in pnpm-lock.yaml.
export const ORT_FILES = {
  'ort-wasm-simd-threaded.asyncify.mjs': '0966b6105cd936744498aa60df7a22cbd47af3374dbc64a9ab561c08a71e3611',
  'ort-wasm-simd-threaded.asyncify.wasm': '49871f5a4409519797e127440868a6d1923339d9185907f301a5b2a1d90af082',
};

export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

// [relative path under public/, expected hash]
export const expectedFiles = () => [
  ...Object.entries(MODEL_FILES).map(([f, h]) => [`models/${MODEL}/${f}`, h]),
  ...Object.entries(ORT_FILES).map(([f, h]) => [`ort/${f}`, h]),
];

// Returns a list of problems, empty when every file is present and matches its hash.
export function checkModelFiles(publicDir) {
  const problems = [];
  for (const [rel, want] of expectedFiles()) {
    const file = join(publicDir, rel);
    if (!existsSync(file)) problems.push(`missing ${rel}`);
    else if (sha256(readFileSync(file)) !== want) problems.push(`hash mismatch ${rel}`);
  }
  return problems;
}

// Vite plugin: a build without the model files would ship an app that cannot embed or answer offline, so fail it. In dev
// and preview a missing file under /models or /ort is a 404, never index.html (Transformers.js would cache the HTML).
export function modelFilesPlugin() {
  let publicDir = '';
  const notFound = (dir) => (req, res, next) => {
    const url = (req.url ?? '').split('?')[0];
    if ((url.startsWith('/models/') || url.startsWith('/ort/')) && !existsSync(join(dir(), decodeURIComponent(url)))) {
      res.statusCode = 404;
      res.end('not found');
    } else next();
  };
  return {
    name: 'model-files',
    configResolved(c) {
      publicDir = c.publicDir;
    },
    buildStart() {
      if (this.meta.watchMode) return;
      const problems = checkModelFiles(publicDir);
      if (problems.length) this.error(`model files are not ready (${problems.join('; ')}). Run: pnpm fetch:model`);
    },
    configureServer: (s) => void s.middlewares.use(notFound(() => publicDir)),
    configurePreviewServer: (s) => void s.middlewares.use(notFound(() => join(s.config.build.outDir))),
  };
}
