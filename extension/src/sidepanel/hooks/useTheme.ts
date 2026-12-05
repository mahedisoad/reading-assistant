import { useEffect, useState } from 'react';
import {
  applyDocumentTheme,
  getSystemPrefersDark,
  normalizeThemeMode,
  resolveTheme,
  writeCachedThemeMode,
  type ResolvedTheme,
} from '../../shared/theme';
import type { ThemeMode } from '../../shared/types';

export function useTheme(themeSetting: ThemeMode | undefined): {
  themeMode: ThemeMode;
  resolvedTheme: ResolvedTheme;
} {
  const themeMode = normalizeThemeMode(themeSetting);
  const [prefersDark, setPrefersDark] = useState<boolean>(() => getSystemPrefersDark());

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (ev: MediaQueryListEvent) => {
      setPrefersDark(ev.matches);
    };
    setPrefersDark(mq.matches);
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  const resolvedTheme = resolveTheme(themeMode, prefersDark);

  useEffect(() => {
    applyDocumentTheme(resolvedTheme);
    writeCachedThemeMode(themeMode);
  }, [resolvedTheme, themeMode]);

  return { themeMode, resolvedTheme };
}
