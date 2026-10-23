import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * WCAG 2.1 AA asks for 4.5:1 on normal text. jsdom cannot measure colours, so the design tokens are checked
 * directly: if someone lightens a text colour (or darkens a background) past the limit, this fails.
 */

const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');
const token = (name: string): string => {
  const match = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})\\s*;`).exec(css);
  if (!match) throw new Error(`Token --${name} not found in index.css`);
  return match[1]!.toLowerCase();
};

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((channel) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (lighter + 0.05) / (darker + 0.05);
};

describe('text contrast (WCAG 2.1 AA, 4.5:1)', () => {
  const surfaces = ['background', 'card'] as const;

  it.each([
    ['foreground', 'foreground'],
    ['muted text', 'muted-foreground'],
    ['primary links', 'primary'],
    ['destructive text', 'destructive'],
    ['info text', 'info'],
    ['warning text', 'warning'],
    ['ink-400 (optional labels, captions, placeholders)', 'color-ink-400'],
    ['ink-500', 'color-ink-500'],
    ['ink-600', 'color-ink-600'],
    ['brand-700 (links)', 'color-brand-700'],
    ['saffron-700 (help text)', 'color-saffron-700'],
  ])('%s is readable on the page and on cards', (_label, name) => {
    for (const surface of surfaces) expect(contrast(token(name), token(surface))).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    ['button labels', 'primary-foreground', 'primary'],
    ['destructive button labels', 'destructive-foreground', 'destructive'],
    ['muted text on muted panels', 'muted-foreground', 'muted'],
    ['accent notes', 'accent-foreground', 'accent'],
    ['badges', 'color-brand-800', 'color-brand-50'],
    ['amber help text on its notice', 'color-saffron-700', 'color-saffron-50'],
    ['white on brand-600', 'primary-foreground', 'color-brand-600'],
  ])('%s are readable', (_label, foreground, background) => {
    expect(contrast(token(foreground), token(background))).toBeGreaterThanOrEqual(4.5);
  });
});
