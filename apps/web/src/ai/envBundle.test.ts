import { expect, it } from 'vitest';

// Vite inlines the whole env object, every VITE_ value in it, wherever import.meta.env is not followed by a property name.
// A deployed bundle would then publish the App Check debug token.
const sources = import.meta.glob<string>(['../**/*.{ts,tsx}', '!../**/*.test.ts'], { query: '?raw', import: 'default', eager: true });
const code = (s: string) => s.replace(/\/\/.*$/gm, '');

it('never uses import.meta.env as a whole object', () => {
  expect(Object.keys(sources).length).toBeGreaterThan(20);
  expect(Object.entries(sources).filter(([, s]) => /import\.meta\.env(?!\.\w)/.test(code(s))).map(([f]) => f)).toEqual([]);
});

it('reads the App Check debug token behind the dev-server flag only', () => {
  const uses = Object.values(sources).flatMap((s) => code(s).split('\n').filter((l) => l.includes('VITE_APPCHECK_DEBUG_TOKEN')));
  expect(uses).toHaveLength(1);
  expect(uses[0]).toContain('import.meta.env.DEV && import.meta.env.VITE_APPCHECK_DEBUG_TOKEN');
});
