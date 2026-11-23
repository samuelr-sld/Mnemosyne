import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';

// Real Chrome IndexedDB tests (P1-BE-01). Uses the installed Chrome, no browser download.
export default defineConfig({
  publicDir: 'apps/web/public', // the embed worker loads /models and /ort from here
  test: {
    include: ['apps/web/src/**/*.browser.test.ts'],
    browser: { enabled: true, headless: true, provider: playwright({ launchOptions: { channel: 'chrome' } }), instances: [{ browser: 'chromium' }] },
  },
});
