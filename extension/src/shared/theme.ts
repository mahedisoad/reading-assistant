import type { ThemeMode } from './types';

export type ResolvedTheme = 'light' | 'dark';

export const THEME_CACHE_KEY = 'ra_theme_cache';

export function normalizeThemeMode(raw: unknown): ThemeMode {
  if (raw === 'light' || raw === 'dark' || raw === 'system') {
    return raw;
  }
  return 'system';
}

export function resolveTheme(theme: ThemeMode | undefined, prefersDark: boolean): ResolvedTheme {
  const mode = normalizeThemeMode(theme);
  if (mode === 'light') return 'light';
  if (mode === 'dark') return 'dark';
  return prefersDark ? 'dark' : 'light';
}

export function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function applyDocumentTheme(resolved: ResolvedTheme): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-theme', resolved);
  document.documentElement.style.colorScheme = resolved;
}

export function readCachedThemeMode(): ThemeMode | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const val = localStorage.getItem(THEME_CACHE_KEY);
    if (val === 'light' || val === 'dark' || val === 'system') {
      return val;
    }
    return null;
  } catch {
    return null;
  }
}

export function writeCachedThemeMode(mode: ThemeMode): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(THEME_CACHE_KEY, mode);
  } catch {
    // Ignore storage quota or sandbox errors
  }
}
