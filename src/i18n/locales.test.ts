import { describe, expect, it } from 'vitest';
import i18n, { LANGUAGES, LANGUAGE_STORAGE_KEY, resources } from './index';
import en from './locales/en.json';
import hi from './locales/hi.json';
import te from './locales/te.json';

type Tree = { [key: string]: string | Tree };

/** "nav.finishVerification" style paths for every string in a locale file. */
function flatten(tree: Tree, prefix = ''): Record<string, string> {
  return Object.entries(tree).reduce<Record<string, string>>((out, [key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === 'string' ? { ...out, [path]: value } : { ...out, ...flatten(value, path) };
  }, {});
}

const placeholders = (text: string) => [...text.matchAll(/{{\s*(\w+)\s*}}/g)].map((match) => match[1]!).sort();

const source = flatten(en as Tree);
const translations = { hi: flatten(hi as Tree), te: flatten(te as Tree) };

describe.each(Object.entries(translations))('%s locale', (code, strings) => {
  it('has exactly the same keys as English', () => {
    const missing = Object.keys(source).filter((key) => !(key in strings));
    const extra = Object.keys(strings).filter((key) => !(key in source));
    expect({ missing, extra }).toEqual({ missing: [], extra: [] });
  });

  it('keeps every {{placeholder}} the English text uses', () => {
    const broken = Object.keys(source).filter((key) => placeholders(source[key]!).join() !== placeholders(strings[key] ?? '').join());
    expect(broken).toEqual([]);
  });

  it('has no empty strings', () => {
    expect(Object.entries(strings).filter(([, text]) => text.trim() === '')).toEqual([]);
    expect(code).toBeTruthy();
  });
});

describe('language switching', () => {
  it('offers English, Hindi and Telugu, each with a bundled translation', () => {
    expect(LANGUAGES.map((language) => language.code)).toEqual(['en', 'hi', 'te']);
    for (const language of LANGUAGES) expect(resources[language.code]).toBeDefined();
  });

  it('switches language, remembers the choice and updates <html lang>', async () => {
    await i18n.changeLanguage('hi');
    expect(i18n.t('common.next')).toBe((hi as { common: { next: string } }).common.next);
    expect(document.documentElement.lang).toBe('hi');
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('hi');

    await i18n.changeLanguage('en');
    expect(document.documentElement.lang).toBe('en');
    expect(i18n.t('common.next')).toBe((en as { common: { next: string } }).common.next);
  });

  it('falls back to English for a language it does not have', async () => {
    await i18n.changeLanguage('fr');
    expect(i18n.t('common.next')).toBe((en as { common: { next: string } }).common.next);
    await i18n.changeLanguage('en');
  });
});
