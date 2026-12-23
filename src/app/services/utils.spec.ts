import { describe, expect, it } from 'vitest';
import { cutShort, markdownToText } from './utils';

describe('markdownToText', () => {
  it('takes the tags of a note out of its words, but not one written as words', () => {
    expect(markdownToText('<u>temp</u> is <mark data-color="2">full</mark>')).toBe('temp is full');
    expect(markdownToText('\\<u>temp\\</u>')).toBe('<u>temp</u>');
    // An escaped backslash, then a tag; then a tag escaped after one.
    expect(markdownToText('C:\\\\<u>temp</u> is full')).toBe('C:\\temp is full');
    expect(markdownToText('C:\\\\\\<u>')).toBe('C:\\<u>');
  });
});

describe('cutShort', () => {
  it('leaves a line that fits as it is', () => {
    expect(cutShort('Call the bank', 13)).toBe('Call the bank');
  });

  it('cuts after a whole word, without the punctuation it would leave before the ellipsis', () => {
    expect(cutShort('Call the bank about the new card before Friday', 40)).toBe(
      'Call the bank about the new card before…',
    );
    expect(cutShort('Call the bank about the new card before Friday', 28)).toBe('Call the bank about the new…');
    expect(cutShort('Groceries: apples, pears, milk, bread', 34)).toBe('Groceries: apples, pears, milk…');
  });

  it('cuts a link, or a line without spaces, where it falls', () => {
    expect(cutShort('https://example.com/a/very/long/address', 20)).toBe('https://example.com…');
    expect(cutShort('See https://example.com/a/very/long/address', 20)).toBe('See https://example…');
    expect(cutShort('明日の会議の資料を準備してから電話する', 10)).toBe('明日の会議の資料を…');
  });

  it('never halves an emoji', () => {
    expect(cutShort('🍎🍐🍊🍋🍌🍉', 4)).toBe('🍎🍐🍊…');
    // One seen on screen, several code points: a flag, a family, a skin tone.
    expect(cutShort('🇻🇳🇫🇷🇯🇵🇧🇷', 3)).toBe('🇻🇳🇫🇷…');
    expect(cutShort('👨‍👩‍👧👨‍👩‍👧👨‍👩‍👧', 2)).toBe('👨‍👩‍👧…');
    expect(cutShort('👍🏽👍🏽', 2)).toBe('👍🏽👍🏽');
  });
});
