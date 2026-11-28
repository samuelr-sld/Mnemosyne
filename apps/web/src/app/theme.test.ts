import { describe, expect, it } from 'vitest';
import {
  THEME_COLORS,
  THEME_STORAGE_KEY,
  readStoredTheme,
  resolveInitialTheme,
  writeStoredTheme,
} from './theme';

function makeMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

describe('app/theme (Gilded Marble light & dark system)', () => {
  it('defaults to light when no preference is stored and system does not prefer dark', () => {
    const storage = makeMemoryStorage();
    expect(readStoredTheme(storage)).toBeNull();
    expect(resolveInitialTheme(storage, false)).toBe('light');
  });

  it('follows system dark preference until the user sets an explicit choice', () => {
    const storage = makeMemoryStorage();
    expect(resolveInitialTheme(storage, true)).toBe('dark');

    writeStoredTheme('light', storage);
    expect(readStoredTheme(storage)).toBe('light');
    expect(resolveInitialTheme(storage, true)).toBe('light');
  });

  it('ignores invalid stored theme values and falls back cleanly', () => {
    const storage = makeMemoryStorage({ [THEME_STORAGE_KEY]: 'sepia' });
    expect(readStoredTheme(storage)).toBeNull();
    expect(resolveInitialTheme(storage, false)).toBe('light');
    expect(resolveInitialTheme(storage, true)).toBe('dark');
  });

  it('defines Marble Ivory and Obsidian Onyx theme-color values', () => {
    expect(THEME_COLORS.light).toBe('#FCFBF7');
    expect(THEME_COLORS.dark).toBe('#14120F');
  });
});
