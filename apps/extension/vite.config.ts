import { defineConfig } from 'vite';

// One self-contained file for the MV3 service worker; manifest.json points at dist/serviceWorker.js.
export default defineConfig({
  build: {
    lib: { entry: 'serviceWorker.ts', formats: ['iife'], name: 'serviceWorker', fileName: () => 'serviceWorker.js' },
    minify: false,
  },
});
