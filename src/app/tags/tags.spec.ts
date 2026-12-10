import { describe, expect, it } from 'vitest';

import {
  cleanTags,
  formatTags,
  hashtags,
  hasTag,
  matchingTags,
  MAX_TAG_RESULTS,
  normalizeTag,
  parseTags,
  searchTerms,
  TAG_LENGTH,
  TAG_TONES,
  tagsInUse,
  tagTone,
} from './tags';

describe('hashtags', () => {
  it('reads the #words of a text, anywhere in it', () => {
    expect(hashtags('Call the dentist #personal\n#work: review the #Q1-plan')).toEqual(['personal', 'work', 'Q1-plan']);
  });

  it('takes letters of any language, digits, _ and -', () => {
    expect(hashtags('#việc_nhà #café #日本 #side-project')).toEqual(['việc_nhà', 'café', '日本', 'side-project']);
  });

  it('keeps each tag once whatever its case, spelt as first written', () => {
    expect(hashtags('#Work then #work and #WORK, #ideas')).toEqual(['Work', 'ideas']);
  });

  it('is not fooled by headings, a # inside a word, links, entities or numbers', () => {
    expect(hashtags('# Title\n## Part\nC# and F#, page.html#top, https://a.b/#x, &#39;, issue #42, #2024')).toEqual([]);
  });

  it('drops the punctuation that ends a sentence, and cuts a long tag', () => {
    expect(hashtags('Done #work. Next: #ideas-, (#travel)')).toEqual(['work', 'ideas', 'travel']);
    expect(hashtags('#' + 'x'.repeat(50))[0]).toHaveLength(TAG_LENGTH);
  });

  it('cuts a long tag between characters, never ending it in - or _', () => {
    expect(hashtags('#' + 'x'.repeat(TAG_LENGTH - 1) + '-tail')[0]).toBe('x'.repeat(TAG_LENGTH - 1));
    const astral = hashtags('#' + '𝒳'.repeat(40))[0];
    expect([...astral]).toHaveLength(TAG_LENGTH);
    expect(astral).toBe('𝒳'.repeat(TAG_LENGTH));
  });

  it('has no limit on how many', () => {
    const many = Array.from({ length: 12 }, (_, i) => `tag${i}`);
    expect(hashtags(many.map((tag) => '#' + tag).join(' '))).toEqual(many);
  });
});

describe('normalizeTag and hasTag', () => {
  it('read words searched for as a tag, # aside, case aside', () => {
    expect(normalizeTag('  #work ')).toBe('work');
    expect(normalizeTag(' # ')).toBe('');
    expect(hasTag(['Work'], 'WORK')).toBe(true);
    expect(hasTag(['Work'], 'Ideas')).toBe(false);
  });
});

describe('tagsInUse', () => {
  it('counts the notes of each tag, the most used first, then by name', () => {
    expect(tagsInUse([['Work', 'Ideas'], ['work', 'Travel'], ['Ideas', 'Work'], ['Art']])).toEqual([
      { tag: 'Work', count: 3 },
      { tag: 'Ideas', count: 2 },
      { tag: 'Art', count: 1 },
      { tag: 'Travel', count: 1 },
    ]);
  });
});

describe('tagTone', () => {
  it('gives a tag the same tone whatever its case, among the tones there are', () => {
    expect(tagTone('Work')).toBe(tagTone('work'));
    for (const tag of ['a', 'Work', 'Ideas', 'Travel', 'Recipes', 'Groceries', 'Money']) {
      expect(tagTone(tag)).toBeGreaterThanOrEqual(0);
      expect(tagTone(tag)).toBeLessThan(TAG_TONES);
    }
  });
});

describe('matchingTags', () => {
  const uses = tagsInUse([['Work', 'Homework', 'Travel', 'Art', 'Artwork', 'Workshop']]);

  it('finds the tags holding the words, those starting with them first, # aside', () => {
    expect(matchingTags(uses, 'wor').map(({ tag }) => tag)).toEqual(['Work', 'Workshop', 'Artwork']);
    expect(matchingTags(uses, '#TRA').map(({ tag }) => tag)).toEqual(['Travel']);
  });

  it(`offers at most ${MAX_TAG_RESULTS}, and none for no words`, () => {
    expect(matchingTags(uses, 'r').length).toBe(MAX_TAG_RESULTS);
    expect(matchingTags(uses, ' # ')).toEqual([]);
  });
});

describe('searchTerms', () => {
  it('splits a search into its tags and its other words', () => {
    expect(searchTerms('#Work bilan report')).toEqual({ tags: ['work'], words: 'bilan report' });
    expect(searchTerms('bilan #work  report #q3')).toEqual({ tags: ['work', 'q3'], words: 'bilan report' });
    expect(searchTerms('C# tips')).toEqual({ tags: [], words: 'C# tips' });
  });

  it('keeps a hashtag that is no tag among the words', () => {
    expect(searchTerms('#2024')).toEqual({ tags: [], words: '#2024' });
    expect(searchTerms('#work issue #42')).toEqual({ tags: ['work'], words: 'issue #42' });
  });
});

describe('the tags field of a page or a flow', () => {
  it('reads tags written with or without "#", apart by spaces or commas, each once', () => {
    expect(parseTags(' #work travel,#Work  ##ideas, ')).toEqual(['work', 'travel', 'ideas']);
    expect(parseTags('')).toEqual([]);
  });

  it('reads each as a hashtag is read, so that searching for it finds it', () => {
    expect(parseTags('c++ 2024 work! side-project')).toEqual(['c', 'work', 'side-project']);
    for (const tag of parseTags('c++ work! side-project')) {
      expect(searchTerms('#' + tag).tags).toEqual([tag]);
    }
  });

  it('shows them back to edit', () => {
    expect(formatTags(['work', 'travel'])).toBe('#work #travel');
  });

  it('keeps a stored tag of TAG_LENGTH characters whole, whatever their script', () => {
    const astral = '𝒳'.repeat(TAG_LENGTH);
    expect(cleanTags([astral])).toEqual([astral]);
    expect(parseTags('#' + astral)).toEqual([astral]);
    expect(normalizeTag('#' + astral + '𝒳')).toBe(astral);
  });

  it('reads stored tags defensively', () => {
    expect(cleanTags(['work', 3, null, '', '#Work', 'ideas'])).toEqual(['work', 'ideas']);
    expect(cleanTags('work')).toEqual([]);
  });
});
