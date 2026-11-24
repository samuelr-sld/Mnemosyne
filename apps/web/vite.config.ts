import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { modelFilesPlugin } from '../../tools/model-files.mjs';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    modelFilesPlugin(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'autoUpdate',
      manifest: false, // public/manifest.webmanifest is the source of truth
      injectManifest: {
        globPatterns: ['**/*.{html,js,mjs,css,wasm,onnx,json,png,svg,webmanifest}'],
        globIgnores: ['screenshots/**'],
        maximumFileSizeToCacheInBytes: 40 * 1024 * 1024, // R11: the ORT WASM is ~27 MB, the Workbox default is 2 MiB
      },
    }),
  ],
  server: {
    port: 5173,
  },
});
