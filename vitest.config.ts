import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/src/**/*.test.ts', 'tools/**/*.test.ts', 'apps/web/src/**/*.test.ts', 'eval/runner/**/*.test.ts'],
    exclude: ['apps/web/src/**/*.browser.test.ts', 'node_modules/**'],
    typecheck: { enabled: true, include: ['packages/*/src/**/*.test-d.ts'] },
  },
});
