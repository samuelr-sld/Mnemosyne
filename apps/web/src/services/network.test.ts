import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createNetworkStatus } from './network';

const OFFLINE = 'Offline: cloud calls are unavailable.';
// The shapes the SDKs throw (firebase 13.4.0): code and message only.
const sdkError = (code: string, message: string) => Object.assign(new Error(message), { code });
const fetchFailed = () => Promise.reject(sdkError('error', 'AI: Error fetching from https://example.test: Failed to fetch (AI/error).'));

function setup() {
  const target = new EventTarget();
  let online = true;
  const network = createNetworkStatus(target, () => online);
  const seen: boolean[] = [];
  network.subscribe(() => seen.push(network.isOffline()));
  const go = (value: boolean) => {
    online = value;
    target.dispatchEvent(new Event(value ? 'online' : 'offline'));
  };
  return { network, seen, go };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('network status (contract change 009)', () => {
  it('turns a network failure into the offline message and reports offline while navigator says online', async () => {
    const { network, seen } = setup();
    for (const call of [
      fetchFailed,
      () => Promise.reject(sdkError('appCheck/fetch-network-error', 'AppCheck: Fetch failed (appCheck/fetch-network-error).')),
    ]) {
      await expect(network.watch(call)).rejects.toThrow(OFFLINE);
      expect(network.isOffline()).toBe(true);
    }
    expect(seen).toEqual([true, true]);
  });

  it('leaves server and other errors alone', async () => {
    const { network, seen } = setup();
    for (const error of [
      sdkError('fetch-error', 'AI: Error fetching from https://example.test: [429 ] Quota: Failed to fetch (AI/fetch-error).'),
      sdkError('appCheck/recaptcha-error', 'AppCheck: ReCAPTCHA error. (appCheck/recaptcha-error).'),
      new Error('App Check is not configured'),
    ]) {
      await expect(network.watch(() => Promise.reject(error))).rejects.toBe(error);
    }
    expect(network.isOffline()).toBe(false);
    expect(seen).toEqual([]);
  });

  it('clears after 30 s, on a successful call and on the online event, and follows the offline event', async () => {
    const { network, seen, go } = setup();
    await expect(network.watch(fetchFailed)).rejects.toThrow(OFFLINE);
    vi.advanceTimersByTime(29_999);
    expect(network.isOffline()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(network.isOffline()).toBe(false);

    await expect(network.watch(fetchFailed)).rejects.toThrow(OFFLINE);
    await expect(network.watch(async () => 'ok')).resolves.toBe('ok');
    expect(network.isOffline()).toBe(false);

    await expect(network.watch(fetchFailed)).rejects.toThrow(OFFLINE);
    go(true);
    expect(network.isOffline()).toBe(false);

    go(false);
    expect(network.isOffline()).toBe(true);
    expect(seen).toEqual([true, false, true, false, true, false, true]);
  });
});
