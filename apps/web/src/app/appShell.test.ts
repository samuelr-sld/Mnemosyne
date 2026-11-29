import { describe, expect, it } from 'vitest';
import {
  readSidebarExpandedPreference,
  SIDEBAR_STORAGE_KEY,
  writeSidebarExpandedPreference,
} from './AppShell';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

describe('AppShell sidebar persistence helpers', () => {
  it('defaults expanded on desktop viewports and stays collapsed below 1024px', () => {
    const storage = createMemoryStorage();
    expect(readSidebarExpandedPreference(1280, storage)).toBe(true);
    expect(readSidebarExpandedPreference(768, storage)).toBe(false);
    expect(
      readSidebarExpandedPreference(768, createMemoryStorage({ [SIDEBAR_STORAGE_KEY]: 'true' }))
    ).toBe(false);
  });

  it('persists and restores sidebar expanded state with try/catch safety', () => {
    const storage = createMemoryStorage();
    writeSidebarExpandedPreference(false, storage);
    expect(readSidebarExpandedPreference(1280, storage)).toBe(false);

    writeSidebarExpandedPreference(true, storage);
    expect(readSidebarExpandedPreference(1280, storage)).toBe(true);

    const throwingStorage = {
      getItem: () => {
        throw new Error('storage blocked');
      },
      setItem: () => {
        throw new Error('storage blocked');
      },
    };
    expect(() => writeSidebarExpandedPreference(false, throwingStorage)).not.toThrow();
    expect(readSidebarExpandedPreference(1280, throwingStorage)).toBe(true);
  });
});
