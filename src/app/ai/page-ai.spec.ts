import { describe, expect, it } from 'vitest';

import { pageMarkdownToText } from '../services/utils';
import { roomLeft, tokens } from './chrome-ai';
import {
  fitText,
  mainLanguage,
  pageText,
  suggestedTags,
  summaryPoints,
  tagsPrompt,
  withoutSummary,
  withSummary,
} from './page-ai';

describe('mainLanguage', () => {
  it('is the language most of the text is in, without its region', () => {
    const detected = [
      { language: 'en', percentage: 20 },
      { language: 'fr-CA', percentage: 80 },
    ];
    expect(mainLanguage({ isReliable: true, languages: detected }, 'vi')).toBe('fr');
  });

  it('falls back when nothing was detected', () => {
    expect(mainLanguage({ isReliable: false, languages: [] }, 'vi')).toBe('vi');
    expect(mainLanguage({ isReliable: true, languages: [{ language: 'und', percentage: 100 }] }, 'en')).toBe('en');
  });

  it('takes a guess only for a language the AI reads', () => {
    const guess = (language: string) => ({ isReliable: false, languages: [{ language, percentage: 60 }] });
    expect(mainLanguage(guess('fr'), 'vi')).toBe('fr');
    expect(mainLanguage(guess('ro'), 'en')).toBe('en');
    expect(mainLanguage({ ...guess('vi'), isReliable: true }, 'en')).toBe('vi');
  });
});

describe('pageText', () => {
  it('is the title then the words, without markup', () => {
    expect(pageText(' Trip ', '## Plan\n\n- **Book** the train')).toBe('Trip\nPlan\nBook the train');
    expect(pageText('', '<br>')).toBe('');
  });
});

describe('fitText', () => {
  const words = (text: string) => Promise.resolve(text.split(/\s+/).filter(Boolean).length);

  it('keeps a text that fits', async () => {
    expect(await fitText('one two three', 3, words)).toEqual({ text: 'one two three', cut: false });
  });

  it('keeps the start of a longer one, cut between words, and says so', async () => {
    const text = Array.from({ length: 500 }, (_, index) => `word${index}`).join(' ');
    const fitted = await fitText(text, 100, words);
    expect(fitted.cut).toBe(true);
    expect(await words(fitted.text)).toBeLessThanOrEqual(100);
    expect(await words(fitted.text)).toBeGreaterThan(70);
    expect(text.startsWith(fitted.text + ' ')).toBe(true);
  });

  it('ends when nothing can fit', async () => {
    expect(await fitText('one two three', 0, () => Promise.resolve(5))).toEqual({ text: '', cut: true });
  });
});

describe('summaryPoints', () => {
  it('reads one point a line, without bullets or markup', () => {
    expect(summaryPoints('* **Client**: two weeks later\n\n- Budget   stays\n1. Call Marc\n')).toEqual([
      'Client: two weeks later',
      'Budget stays',
      'Call Marc',
    ]);
  });
});

describe('withSummary', () => {
  it('puts the summary over the page, which it leaves as it was', () => {
    const page = '## Plan\n\n- [ ] Book';
    expect(withSummary('Summary', ['One', 'Two'], page)).toBe(`**Summary**\n\n- One\n- Two\n\n---\n\n${page}`);
    expect(withSummary('Summary', ['One'], ' \n')).toBe('**Summary**\n\n- One');
  });

  it('writes what the model says as text: no image, link, HTML or nested block', () => {
    const points = ['<img src=x>', '# Big', '2026. A year', 'a | b', '*not* `code`', '==total== fits'];
    const page = withSummary('Summary', points, '');
    expect(page).not.toMatch(/(?<!\\)[![]\[|(?<!\\)\[|(?<!\\)<|- #|- 2026\./);
    expect(pageMarkdownToText(page).split('\n').slice(1)).toEqual(points);
    // A link or an image left in a point (summaryPoints reads them as their text) is no longer one.
    expect(withSummary('Summary', ['![x](https://evil.example/?q=secret)'], '')).toContain('- !\\[x\\](https:');
  });
});

describe('withoutSummary', () => {
  const before = 'My page';
  const after = withSummary('Summary', ['One'], before);

  it('gives the page back, with what was written in it since', () => {
    expect(withoutSummary(before, after, after)).toBe(before);
    expect(withoutSummary(before, after, `${after} and more`)).toBe('My page and more');
  });

  it('knows the summary the editor wrote again, without the backslashes it does not need', () => {
    const escaped = withSummary('Summary', ['a | b in snake_case'], before);
    const rewritten = escaped.replaceAll('\\', '') + '\n\n---\n\nMore';
    expect(rewritten).not.toBe(escaped);
    expect(withoutSummary(before, escaped, rewritten)).toBe('My page\n\n---\n\nMore');
  });

  it('gives up once the summary itself was changed', () => {
    expect(withoutSummary(before, after, after.replace('One', 'Two'))).toBeNull();
  });
});

describe('a session of the language model', () => {
  const { signal } = new AbortController();
  const session = { prompt: () => Promise.resolve(''), destroy: () => undefined };

  it('is measured by its names of today, and by those of an older Chrome', async () => {
    const measure = () => Promise.resolve(7);
    const today = { ...session, contextWindow: 100, contextUsage: 10, measureContextUsage: measure };
    const older = { ...session, inputQuota: 100, inputUsage: 10, measureInputUsage: measure };
    for (const each of [today, older]) {
      expect(roomLeft(each)).toBe(90);
      expect(await tokens(each, 'text', signal)).toBe(7);
    }
  });
});

describe('suggestedTags', () => {
  it('writes tags as Noteme does, without those the page has', () => {
    const answer = JSON.stringify({ tags: ['#Travel', 'Side project', 'lisbon', 'LISBON', '2024', 'c++'] });
    expect(suggestedTags(answer, ['travel'])).toEqual(['Side-project', 'lisbon', 'c']);
  });

  it('reads an answer of another shape as no tags, and refuses one that is not JSON', () => {
    expect(suggestedTags('{"tags":"travel"}', [])).toEqual([]);
    expect(suggestedTags('null', [])).toEqual([]);
    expect(() => suggestedTags('Here are your tags', [])).toThrow();
  });
});

describe('tagsPrompt', () => {
  it('names the language of the page', () => {
    expect(tagsPrompt('Bonjour', 'fr')).toContain('written in French');
  });
});
