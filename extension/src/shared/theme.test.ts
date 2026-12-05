import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { normalizeThemeMode, resolveTheme } from './theme';

function parseCssBlockVars(css: string, selectorRegex: RegExp): Record<string, string> {
  const match = css.match(selectorRegex);
  if (!match?.[1]) {
    throw new Error(`Could not find CSS block matching ${selectorRegex}`);
  }
  const vars: Record<string, string> = {};
  const varRe = /(--ra-[a-z0-9-]+)\s*:\s*([^;]+);/gi;
  let m: RegExpExecArray | null;
  while ((m = varRe.exec(match[1])) !== null) {
    vars[m[1]] = m[2].trim();
  }
  return vars;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length !== 6) {
    throw new Error(`Expected 6-digit hex color, got "${hex}"`);
  }
  const num = Number.parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(hexToRgb(fgHex));
  const l2 = relativeLuminance(hexToRgb(bgHex));
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('theme resolution', () => {
  it('resolves system, light, dark, and invalid inputs', () => {
    expect(normalizeThemeMode(undefined)).toBe('system');
    expect(normalizeThemeMode('invalid')).toBe('system');
    expect(normalizeThemeMode('light')).toBe('light');
    expect(normalizeThemeMode('dark')).toBe('dark');

    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme(undefined, true)).toBe('dark');
  });
});

describe('WCAG AA contrast check for design tokens', () => {
  const cssPath = path.resolve(__dirname, '../sidepanel/index.css');
  const css = fs.readFileSync(cssPath, 'utf8');
  const lightVars = parseCssBlockVars(css, /:root\s*\{([\s\S]*?)\n\}/);
  const darkVars = parseCssBlockVars(css, /\[data-theme="dark"\]\s*\{([\s\S]*?)\n\}/);

  const pairs: ReadonlyArray<[string, string]> = [
    ['--ra-text', '--ra-bg'],
    ['--ra-text', '--ra-surface'],
    ['--ra-text', '--ra-card-muted'],
    ['--ra-text-secondary', '--ra-bg'],
    ['--ra-text-secondary', '--ra-surface'],
    ['--ra-text-secondary', '--ra-card-muted'],
    ['--ra-text-muted', '--ra-bg'],
    ['--ra-text-muted', '--ra-surface'],
    ['--ra-primary-text', '--ra-primary'],
    ['--ra-primary-text', '--ra-primary-hover'],
    ['--ra-primary-soft-text', '--ra-primary-soft'],
    ['--ra-link', '--ra-bg'],
    ['--ra-link', '--ra-surface'],
    ['--ra-error-text', '--ra-error-bg'],
    ['--ra-error-strong', '--ra-surface'],
    ['--ra-success-text', '--ra-success-bg'],
    ['--ra-warning-text', '--ra-warning-bg'],
    ['--ra-bg-card-title', '--ra-bg-card-bg'],
    ['--ra-bg-card-text', '--ra-bg-card-bg'],
    ['--ra-code-text', '--ra-code-bg'],
    ['--ra-highlight-text', '--ra-highlight-bg'],
  ];

  it.each(['light', 'dark'] as const)(
    'meets >= 4.5:1 contrast for all text/background token pairs in %s theme',
    (themeName) => {
      const vars = themeName === 'light' ? lightVars : darkVars;
      for (const [fgVar, bgVar] of pairs) {
        const fg = vars[fgVar];
        const bg = vars[bgVar];
        expect(fg, `Missing ${fgVar} in ${themeName}`).toBeTruthy();
        expect(bg, `Missing ${bgVar} in ${themeName}`).toBeTruthy();
        const ratio = contrastRatio(fg, bg);
        expect(
          ratio,
          `${themeName} ${fgVar} (${fg}) on ${bgVar} (${bg}) has contrast ${ratio.toFixed(2)} < 4.5`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    },
  );
});
