import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAskService } from './askService';
import { createNanoRun } from './index';
import { nanoStatus } from './nanoStatus';

const runLocalOnly = vi.hoisted(() => vi.fn(async () => ({ text: 'ok' })));
vi.mock('../ai/hybridRouter', async (original) => ({ ...(await original<object>()), runLocalOnly }));

afterEach(() => {
  vi.unstubAllGlobals();
  runLocalOnly.mockClear();
});

const ask = (initModel = async () => {}) =>
  createAskService({ chats: { put: async () => '' } as never, status: nanoStatus, initModel, retrieve: async () => [], runLocal: runLocalOnly as never });
const chrome = (availability: () => Promise<string>) => vi.stubGlobal('LanguageModel', { availability });

describe.each([
  { chromeSays: 'available', shown: 'ready' },
  { chromeSays: 'downloadable', shown: 'needs_download' },
  { chromeSays: 'downloading', shown: 'downloading' },
  { chromeSays: 'unavailable', shown: 'unavailable' },
  { chromeSays: 'something-new', shown: 'unavailable' },
  { chromeSays: 'no Prompt API', shown: 'unavailable' },
  { chromeSays: 'a throw', shown: 'unavailable' },
])('Chrome: $chromeSays', ({ chromeSays, shown }) => {
  const stub = () => {
    if (chromeSays === 'no Prompt API') return;
    chrome(async () => {
      if (chromeSays === 'a throw') throw new Error('boom');
      return chromeSays;
    });
  };

  // A fresh service has had no Enable click: the clean-profile bug was 'needs_download' here while capture ran Nano.
  it(`UI shows ${shown}, and the pipeline and Ask act on the same value`, async () => {
    stub();
    expect(await ask().localStatus()).toBe(shown);
    if (shown === 'ready') {
      await expect(createNanoRun()('p', {})).resolves.toBe('ok');
      await expect(ask().askLocal('q')).resolves.toMatchObject({ answer: 'ok' });
      expect(runLocalOnly).toHaveBeenCalledTimes(2);
    } else {
      await expect(createNanoRun()('p', {})).rejects.toMatchObject({ name: 'NanoUnavailableError', message: expect.stringContaining(shown) });
      await expect(ask().askLocal('q')).rejects.toThrow('not ready');
      expect(runLocalOnly).not.toHaveBeenCalled();
    }
  });
});

describe('during enableLocal', () => {
  it('shows downloading while Chrome still says downloadable, then ready once Chrome has the model', async () => {
    let state = 'downloadable';
    chrome(async () => state);
    const seen: string[] = [];
    const service = ask(async () => {
      seen.push(await service.localStatus());
      state = 'available';
      seen.push(await service.localStatus()); // usable already, even though the call has not returned
    });
    await expect(service.enableLocal()).resolves.toBe('ready');
    expect(seen).toEqual(['downloading', 'ready']);
  });

  it('does not claim ready when the download call returns but Chrome has no model', async () => {
    chrome(async () => 'downloadable');
    await expect(ask().enableLocal()).resolves.toBe('needs_download');
  });
});
