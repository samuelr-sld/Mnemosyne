import type { NetworkStatus } from '@hybrid/contracts';

// Contract change 009. navigator.onLine can stay true while every request fails, so a cloud call that cannot reach the
// network also counts as offline, for a short while: with no probe request, only a new call can tell it is back.

const RETRY_AFTER_MS = 30_000;

// A request that never got an answer. The AI SDK keeps only fetch's message (Chrome, Firefox); an HTTP error from a
// reached server has code 'fetch-error' and does not count.
// shortcut: a reCAPTCHA script that never loads leaves the first call pending, and a reCAPTCHA failure is not counted
// (a wrong site key raises the same error). Add a timeout if a hang is seen.
const isNetworkError = (e: unknown): boolean => {
  const { code, message = '' } = (e ?? {}) as { code?: string; message?: string };
  return code !== 'fetch-error' && /Failed to fetch|NetworkError when attempting|appCheck\/fetch-network-error/.test(message);
};

export function createNetworkStatus(
  target: EventTarget | undefined = globalThis.window,
  isOnline = () => navigator.onLine,
): NetworkStatus & { watch<T>(call: () => Promise<T>): Promise<T> } {
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((l) => l());
  let retry: ReturnType<typeof setTimeout> | undefined; // set while a failed call counts as offline
  const clear = () => {
    clearTimeout(retry);
    retry = undefined;
  };
  target?.addEventListener('online', () => {
    clear();
    notify();
  });
  target?.addEventListener('offline', notify);

  return {
    isOffline: () => !isOnline() || retry !== undefined,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    async watch(call) {
      try {
        const result = await call();
        if (retry !== undefined) {
          clear();
          notify();
        }
        return result;
      } catch (e) {
        if (!isNetworkError(e)) throw e;
        clear();
        retry = setTimeout(() => {
          clear();
          notify();
        }, RETRY_AFTER_MS);
        notify();
        throw new Error('Offline: cloud calls are unavailable.', { cause: e });
      }
    },
  };
}
