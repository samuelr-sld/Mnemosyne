import { beforeEach, describe, expect, it, vi } from 'vitest';

// G2: App Check is initialized only on the cloud path, and before the cloud AI instance exists.
const calls: string[] = [];
vi.mock('firebase/app', () => ({ initializeApp: (_c: unknown, name?: string) => (calls.push(`app:${name ?? 'default'}`), { name }) }));
vi.mock('firebase/app-check', () => ({
  initializeAppCheck: () => (calls.push('initAppCheck'), {}),
  getToken: async () => void calls.push('getToken'),
  ReCaptchaEnterpriseProvider: class {},
}));
vi.mock('firebase/ai', () => ({
  GoogleAIBackend: class {},
  getAI: (app: { name?: string }, opts: { useLimitedUseAppCheckTokens?: boolean }) => (calls.push(`getAI:${app.name ?? 'default'}:${!!opts.useLimitedUseAppCheckTokens}`), {}),
}));
vi.stubGlobal('location', { hostname: 'app.example.test' });

beforeEach(() => {
  calls.length = 0;
  vi.resetModules();
  vi.unstubAllEnvs();
});

describe('App Check ordering (G2)', () => {
  it('the on-device AI never touches App Check', async () => {
    const { getAi } = await import('./firebase');
    getAi();
    expect(calls).toEqual(['app:default', 'getAI:default:false']);
  });

  it('the cloud path creates app, App Check, token, then the AI instance, once', async () => {
    vi.stubEnv('VITE_RECAPTCHA_SITE_KEY', 'test-site-key');
    const { getAi, ensureAppCheck } = await import('./firebase');
    getAi(); // an earlier on-device getAI() must not matter
    calls.length = 0;
    await Promise.all([ensureAppCheck(), ensureAppCheck()]);
    expect(calls).toEqual(['app:cloud', 'initAppCheck', 'getToken', 'getAI:cloud:true']);
  });

  it('without a site key the cloud path refuses, initializes nothing and retries next time', async () => {
    const { ensureAppCheck } = await import('./firebase');
    await expect(ensureAppCheck()).rejects.toThrow(/not configured/);
    expect(calls).toEqual([]);
    vi.stubEnv('VITE_RECAPTCHA_SITE_KEY', 'test-site-key');
    await expect(ensureAppCheck()).resolves.toBeDefined();
  });
});
