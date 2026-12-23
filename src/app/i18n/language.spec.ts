import { describe, expect, it } from 'vitest';

import { BACKUP_TEXTS } from '../backup/texts';
import { localeTag, numberText, resolveLanguage } from './language';
import { CATALOGS } from './messages/all';

describe('resolveLanguage', () => {
  it('keeps a chosen language, whatever the browser says', () => {
    expect(resolveLanguage('fr', ['en-US'])).toBe('fr');
    expect(resolveLanguage('vi', [])).toBe('vi');
  });

  it('on Auto, takes the first browser language Noteme speaks, else English', () => {
    expect(resolveLanguage('auto', ['de-DE', 'fr-CA', 'en'])).toBe('fr');
    expect(resolveLanguage('auto', ['vi-VN'])).toBe('vi');
    expect(resolveLanguage('auto', ['de', 'ja'])).toBe('en');
    expect(resolveLanguage('auto', [])).toBe('en');
  });
});

describe('localeTag', () => {
  it("keeps the browser's region for its own language, the bare language otherwise", () => {
    expect(localeTag('en', ['en-GB', 'fr-FR'])).toBe('en-GB');
    expect(localeTag('fr', ['en-GB', 'fr-FR'])).toBe('fr-FR');
    expect(localeTag('vi', ['en-GB'])).toBe('vi');
  });
});

describe('catalogs', () => {
  it.each([
    ['every tab’s', CATALOGS],
    ['the backup’s', BACKUP_TEXTS],
  ])('have the same keys in every language, with no empty message: %s', (_, texts) => {
    const keys = Object.keys(texts.en).sort();
    for (const catalog of Object.values(texts)) {
      expect(Object.keys(catalog).sort()).toEqual(keys);
      for (const message of Object.values(catalog)) {
        expect(typeof message === 'function' || (message as string).trim().length > 0).toBe(true);
      }
    }
  });
});

it('writes numbers as each language does', () => {
  expect(BACKUP_TEXTS.en['backup.notes'](1500)).toBe('1,500 notes');
  expect(BACKUP_TEXTS.fr['backup.notes'](1500)).toMatch(/^1\s500 notes$/);
  expect(numberText('vi', 1500)).toBe('1.500');
});
