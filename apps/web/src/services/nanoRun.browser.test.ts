import { afterEach, describe, expect, it, vi } from 'vitest';
import { HybridDb } from '../memory/db';
import { ingest } from '../memory/ingest';
import { createEgressService } from './egressService';
import { createNanoRun } from './index';

// A model call that never settles, which is what the SDK does while Chrome is still downloading Nano.
const runLocalOnly = vi.hoisted(() => vi.fn(() => new Promise<never>(() => {})));
vi.mock('../ai/hybridRouter', async (original) => ({ ...(await original<object>()), runLocalOnly }));

const db = new HybridDb(`test-${crypto.randomUUID()}`);
afterEach(async () => {
  vi.unstubAllGlobals();
  runLocalOnly.mockClear();
  await Promise.all([db.entities.clear(), db.memories.clear()]);
});

const email = 'juan.delacruz@acme.io';

describe.each([
  { name: 'downloading: throws without calling the model', availability: async () => 'downloading', timeoutMs: 60_000, calls: 0, status: 'skipped' },
  { name: 'available but the call hangs: the timeout fires', availability: async () => 'available', timeoutMs: 50, calls: 1, status: 'failed' },
  { name: 'availability() itself hangs: the timeout fires', availability: () => new Promise<string>(() => {}), timeoutMs: 50, calls: 0, status: 'failed' },
])('never-resolving Nano, $name', ({ availability, timeoutMs, calls, status }) => {
  it('ingest completes as rules_only', async () => {
    vi.stubGlobal('LanguageModel', { availability });
    const { memory } = await ingest({ db, nano: createNanoRun(timeoutMs) }, { type: 'note', text: `mail ${email}`, provenance: { channel: 'app', capturedAt: 0 } });
    expect(memory.protection).toBe('rules_only');
    expect(memory.nano).toMatchObject({ status, error: expect.any(String) });
    expect(memory.sanitizedText).toBe('mail [EMAIL_1]');
    expect(runLocalOnly).toHaveBeenCalledTimes(calls);
  });

  it('egress prepare reaches ready with the rules redaction', async () => {
    vi.stubGlobal('LanguageModel', { availability });
    const egress = createEgressService({ db, nano: createNanoRun(timeoutMs), runCloud: vi.fn(), rehydrate: vi.fn() });
    const r = await egress.prepare({ purpose: 'cloud_ask', prompt: `Reply to ${email}`, memoryIds: [] });
    expect(r).toMatchObject({ status: 'ready', preview: { payload: expect.stringMatching(/^Current local time: [^\n]+\n\nReply to \[EMAIL_1\]$/) } });
    expect(runLocalOnly).toHaveBeenCalledTimes(calls);
  });
});
