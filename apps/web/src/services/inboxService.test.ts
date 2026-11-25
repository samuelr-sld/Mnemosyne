import { afterEach, describe, expect, it, vi } from 'vitest';
import { createExtensionSend, createInboxService } from './inboxService';

const ID = 'hobeaekohanfaoelehgjplnkglpodlbm';
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const service = (send = createExtensionSend(ID, 20)) =>
  createInboxService({ send, has: async () => false, list: async () => [], add: vi.fn(), lock: (run) => run() });

const expectAbsentAndSilent = async () => {
  const logs = [vi.spyOn(console, 'error'), vi.spyOn(console, 'warn')];
  const s = service();
  expect(await s.status()).toEqual({ installed: false, pending: 0 });
  expect(await s.sync()).toEqual([]);
  for (const log of logs) expect(log).not.toHaveBeenCalled();
};

describe('extension not installed', () => {
  it('no chrome.runtime at all', expectAbsentAndSilent);

  it('another extension exposes sendMessage but ours is missing: lastError is read', async () => {
    let reads = 0;
    vi.stubGlobal('chrome', {
      runtime: {
        get lastError() {
          reads++;
          return { message: 'Could not establish connection. Receiving end does not exist.' };
        },
        sendMessage: (_id: string, _m: unknown, cb: (r: unknown) => void) => cb(undefined),
      },
    });
    await expectAbsentAndSilent();
    expect(reads).toBe(2);
  });

  it('sendMessage throws', async () => {
    vi.stubGlobal('chrome', {
      runtime: {
        sendMessage: () => {
          throw new Error('Invalid extension id');
        },
      },
    });
    await expectAbsentAndSilent();
  });

  it('the worker never answers', async () => {
    vi.stubGlobal('chrome', { runtime: { sendMessage: () => {} } });
    await expectAbsentAndSilent();
  });

  it('the extension refuses this origin', async () => {
    expect(await service(async () => ({ ok: false, error: 'forbidden' })).status()).toEqual({ installed: false, pending: 0 });
  });
});

describe('status', () => {
  it('counts well-formed items without acking', async () => {
    const item = { id: 'a', kind: 'selection', text: 't', siteUrl: '', title: '', capturedAt: 1 };
    const send = vi.fn(async () => ({ ok: true, items: [item, { id: 'bad' }, null] }));
    expect(await service(send).status()).toEqual({ installed: true, pending: 1 });
    expect(send.mock.calls).toEqual([[{ type: 'drain' }]]);
  });
});
