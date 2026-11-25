import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build, defineConfig, type Plugin } from 'vite';

const root = fileURLToPath(new URL('.', import.meta.url));

// The popup (popup/popup.html loading popup/popup.ts) is a page, so it is built after the worker's library build, into
// dist/popup/popup.html, which manifest.json points at. Asset URLs are relative because the page lives under dist/.
const popup: Plugin = {
  name: 'popup',
  async closeBundle() {
    const input = `${root}popup/popup.html`;
    if (!existsSync(input)) return console.warn('popup/popup.html not found: the extension is built without a popup.');
    await build({
      configFile: false,
      root,
      base: './',
      publicDir: false,
      build: { outDir: 'dist', emptyOutDir: false, minify: false, modulePreload: false, rolldownOptions: { input } },
    });
  },
};

// One self-contained file for the MV3 service worker; manifest.json points at dist/serviceWorker.js.
export default defineConfig({
  plugins: [popup],
  build: {
    lib: { entry: 'serviceWorker.ts', formats: ['iife'], name: 'serviceWorker', fileName: () => 'serviceWorker.js' },
    minify: false,
  },
});
