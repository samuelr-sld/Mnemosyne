import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';

// Real Chrome IndexedDB tests (P1-BE-01). Uses the installed Chrome, no browser download.
export default defineConfig({
  publicDir: 'apps/web/public', // the embed worker loads /models and /ort from here
  // Only the worker imports transformers, so Vite would find it mid-run, re-optimize and reload the page. Scanning the worker up
  // front prebundles it. (optimizeDeps.include cannot be used: the repo root cannot resolve packages installed under apps/web.)
  optimizeDeps: { entries: ['apps/web/src/**/*.browser.test.ts', 'apps/web/src/memory/embedWorker.ts', 'apps/web/src/memory/parsers.ts'] },
  test: {
    include: ['apps/web/src/**/*.browser.test.ts'],
    browser: { enabled: true, headless: true, provider: playwright({ launchOptions: { channel: 'chrome' } }), instances: [{ browser: 'chromium' }] },
  },
});
