import { useCallback, useEffect, useState } from 'react';

export type ThemeMode = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'mnemosyne-theme';

export const THEME_COLORS: Record<ThemeMode, string> = {
  light: '#FCFBF7',
  dark: '#14120F',
};

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function getSafeStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) {
    return storage;
  }
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function readStoredTheme(storage?: StorageLike | null): ThemeMode | null {
  const target = getSafeStorage(storage);
  if (!target) {
    return null;
  }
  try {
    const raw = target.getItem(THEME_STORAGE_KEY);
    return raw === 'light' || raw === 'dark' ? raw : null;
  } catch {
    return null;
  }
}

export function writeStoredTheme(theme: ThemeMode, storage?: StorageLike | null): void {
  const target = getSafeStorage(storage);
  if (!target) {
    return;
  }
  try {
    target.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage quota or private-mode failures.
  }
}

export function readSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function resolveInitialTheme(
  storage?: StorageLike | null,
  prefersDark: boolean = readSystemPrefersDark()
): ThemeMode {
  const stored = readStoredTheme(storage);
  if (stored) {
    return stored;
  }
  return prefersDark ? 'dark' : 'light';
}

export function applyThemeToDocument(theme: ThemeMode): void {
  if (typeof document === 'undefined') {
    return;
  }
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', THEME_COLORS[theme]);
  }
}

export interface ThemeState {
  theme: ThemeMode;
  hasExplicitPreference: boolean;
  setTheme: (next: ThemeMode) => void;
  toggleTheme: () => void;
}

/**
 * Manages the active theme, defaulting to the system color-scheme preference
 * until the user toggles explicitly, then persisting per browser.
 */
export function useTheme(): ThemeState {
  const [hasExplicitPreference, setHasExplicitPreference] = useState<boolean>(
    () => readStoredTheme() !== null
  );
  const [theme, setThemeState] = useState<ThemeMode>(() => resolveInitialTheme());

  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  useEffect(() => {
    if (hasExplicitPreference) {
      return undefined;
    }
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return undefined;
    }
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent) => {
      setThemeState(event.matches ? 'dark' : 'light');
    };
    media.addEventListener('change', onChange);
    return () => {
      media.removeEventListener('change', onChange);
    };
  }, [hasExplicitPreference]);

  const setTheme = useCallback((next: ThemeMode) => {
    writeStoredTheme(next);
    setHasExplicitPreference(true);
    setThemeState(next);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next: ThemeMode = prev === 'light' ? 'dark' : 'light';
      writeStoredTheme(next);
      return next;
    });
    setHasExplicitPreference(true);
  }, []);

  return {
    theme,
    hasExplicitPreference,
    setTheme,
    toggleTheme,
  };
}
