import { describe, expect, it } from 'vitest';

import { LANGUAGES } from '../i18n/language';
import { byVersion, NEWS, NEWS_SHOWN, type NewsEntry, newsToShow, parseSeen, unseenNews } from './news';
import { NEWS_TEXTS } from './news-texts';
import { TOURS } from './tours';

const entry = (id: string, version: string): NewsEntry => ({ id, version });
const news = [entry('d', 'next'), entry('c', '3.2.0'), entry('b', '3.1.0'), entry('a', '3.1.0')];
const ids = (entries: readonly NewsEntry[]) => entries.map(({ id }) => id);

describe('what is new on this device', () => {
  it('is what came since the version last seen, versions skipped included', () => {
    expect(ids(unseenNews(news, ['a', 'b', 'c']))).toEqual(['d']);
    expect(ids(unseenNews(news, ['a']))).toEqual(['d', 'c', 'b']);
  });

  it('is nothing once all has been seen, also when an entry seen has left the list', () => {
    expect(unseenNews(news, ['old', 'a', 'b', 'c', 'd'])).toEqual([]);
  });

  it('is the latest features only, after many versions', () => {
    const many = Array.from({ length: 20 }, (_, index) => entry(`f${20 - index}`, `3.${20 - index}.0`));
    expect(ids(unseenNews(many, ['f1']))).toEqual(ids(many.slice(0, NEWS_SHOWN)));
  });

  it('stays the same when the release gives the entries their version', () => {
    const released = news.map((item) => ({ ...item, version: item.version === 'next' ? '3.3.0' : item.version }));
    expect(ids(unseenNews(released, ['a', 'b', 'c']))).toEqual(['d']);
    expect(unseenNews(released, ids(news))).toEqual([]);
  });
});

describe('newsToShow', () => {
  it('lists what is new, or the latest features when nothing is', () => {
    expect(ids(newsToShow(news, ['a', 'b']))).toEqual(['d', 'c']);
    expect(ids(newsToShow(news, ids(news)))).toEqual(['d', 'c', 'b', 'a']);
  });
});

describe('parseSeen', () => {
  it('reads the record, and takes one it cannot read as none', () => {
    expect(parseSeen('["a","b"]')).toEqual(['a', 'b']);
    for (const broken of [null, '', '{', '{"a":1}', 'null', '3']) {
      expect(parseSeen(broken)).toEqual([]);
    }
    expect(parseSeen('["a",3,null]')).toEqual(['a']);
  });
});

describe('byVersion', () => {
  it('groups the features of a version, in their order', () => {
    expect(byVersion(news).map(({ version, news }) => [version, ...ids(news)])).toEqual([
      ['next', 'd'],
      ['3.2.0', 'c'],
      ['3.1.0', 'b', 'a'],
    ]);
  });
});

describe('the features listed', () => {
  it('have an id of their own, and come with the newest version first', () => {
    const list: readonly NewsEntry[] = NEWS;
    expect(new Set(ids(list)).size).toBe(list.length);
    const rank = ({ version }: NewsEntry) =>
      version === 'next'
        ? Infinity
        : version.split('.').reduce((total, part) => total * 1000 + Number.parseInt(part, 10), 0);
    const ranks = list.map(rank);
    expect(ranks.some(Number.isNaN)).toBe(false);
    expect(ranks).toEqual([...ranks].sort((a, b) => b - a));
  });

  it('have their words in every language, for each step of their tour', () => {
    // A missing language, feature or step also fails the type check; this one says which, and finds an empty text.
    for (const { id } of NEWS) {
      const steps = TOURS[id]?.steps.length ?? 0;
      expect(steps, id).toBeLessThanOrEqual(3);
      for (const language of LANGUAGES) {
        const texts = NEWS_TEXTS[id][language];
        expect(texts.steps, `${id}, ${language}`).toHaveLength(steps);
        for (const text of [texts.title, texts.text, ...texts.steps.flat()]) {
          expect(text.trim(), `${id}, ${language}`).not.toBe('');
        }
      }
    }
  });

  it('have words of their own in each language', () => {
    for (const { id } of NEWS) {
      const { en, fr, vi } = NEWS_TEXTS[id];
      expect(new Set([en.text, fr.text, vi.text]).size, id).toBe(3);
    }
  });
});
