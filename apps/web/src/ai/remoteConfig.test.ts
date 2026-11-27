import { beforeEach, describe, expect, it, vi } from 'vitest';

const remote: Record<string, string> = {};
const fetchAndActivate = vi.fn(async () => true);
const isSupported = vi.fn(async () => true);
vi.mock('firebase/remote-config', () => ({
  isSupported: () => isSupported(),
  getRemoteConfig: () => ({}),
  ensureInitialized: async () => {},
  fetchAndActivate: () => fetchAndActivate(),
  getValue: (_rc: unknown, key: string) => ({ asString: () => remote[key] ?? '' }),
}));
vi.mock('./firebase', () => ({ getDefaultApp: () => ({}) }));

const defaults = { maxChatTurns: 10, historyTurns: 3 };
const load = () => import('./remoteConfig');

beforeEach(() => {
  for (const k of Object.keys(remote)) delete remote[k];
  vi.resetModules();
  vi.stubGlobal('navigator', { onLine: true });
  fetchAndActivate.mockReset().mockResolvedValue(true);
  isSupported.mockResolvedValue(true);
});

describe('Remote Config', () => {
  it('gives the defaults before the first load, and when nothing is set in the console', async () => {
    remote.max_chat_turns = '20';
    const rc = await load();
    expect(rc.chatLimits()).toEqual(defaults);
    expect(rc.cloudModel()).toBe('gemini-3.5-flash-lite');
    delete remote.max_chat_turns;
    await rc.loadRemoteConfig();
    expect(rc.chatLimits()).toEqual(defaults);
    expect(rc.cloudModel()).toBe('gemini-3.5-flash-lite');
  });

  it('uses values that are in range', async () => {
    Object.assign(remote, { cloud_model: 'gemini-9.9-flash', max_chat_turns: '50', history_turns: ' 1 ' });
    const rc = await load();
    await rc.loadRemoteConfig();
    expect(fetchAndActivate).toHaveBeenCalledTimes(1);
    expect(rc.cloudModel()).toBe('gemini-9.9-flash');
    expect(rc.chatLimits()).toEqual({ maxChatTurns: 50, historyTurns: 1 });
  });

  it.each(['0', '-1', '51', '2.5', 'ten', '1e9', ''])('falls back to the default for the number "%s"', async (value) => {
    Object.assign(remote, { max_chat_turns: value, history_turns: value });
    const rc = await load();
    await rc.loadRemoteConfig();
    expect(rc.chatLimits()).toEqual(defaults);
  });

  it('caps history_turns lower than max_chat_turns', async () => {
    Object.assign(remote, { max_chat_turns: '7', history_turns: '7' });
    const rc = await load();
    await rc.loadRemoteConfig();
    expect(rc.chatLimits()).toEqual({ maxChatTurns: 7, historyTurns: 3 });
  });

  it.each(['gpt-4', 'gemini-', 'gemini-3 flash', 'models/gemini-3.5-flash', 'gemini-' + 'a'.repeat(61)])('rejects the model name "%s"', async (value) => {
    remote.cloud_model = value;
    const rc = await load();
    await rc.loadRemoteConfig();
    expect(rc.cloudModel()).toBe('gemini-3.5-flash-lite');
  });

  it('does not fetch while offline, but keeps values activated earlier', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    remote.max_chat_turns = '12';
    const rc = await load();
    await rc.loadRemoteConfig();
    expect(fetchAndActivate).not.toHaveBeenCalled();
    expect(rc.chatLimits().maxChatTurns).toBe(12);
  });

  it('a failed fetch rejects for the caller to log, and the getters still answer', async () => {
    fetchAndActivate.mockRejectedValue(new Error('network'));
    const rc = await load();
    await expect(rc.loadRemoteConfig()).rejects.toThrow('network');
    expect(rc.chatLimits()).toEqual(defaults);
  });

  it('stays on the defaults where Remote Config is not supported', async () => {
    isSupported.mockResolvedValue(false);
    const rc = await load();
    await rc.loadRemoteConfig();
    expect(fetchAndActivate).not.toHaveBeenCalled();
    expect(rc.chatLimits()).toEqual(defaults);
  });
});
