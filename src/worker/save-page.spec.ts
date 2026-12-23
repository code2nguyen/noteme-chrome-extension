import { describe, expect, it } from 'vitest';
import { LANGUAGES } from '../app/i18n/language';
import { markdownToText } from '../app/services/utils';
import {
  asWords,
  MAX_ADDRESS,
  MAX_SELECTION,
  MAX_TITLE,
  pageNote,
  sameSelection,
  saveMenuItem,
  webAddress,
} from './save-page';
import { WORKER_TEXTS } from './texts';

const page = { pageUrl: 'https://example.com/bread', title: 'How to bake bread' };
const PAGE = 'How to bake bread\nhttps://example.com/bread';

describe('pageNote', () => {
  it('saves the page: its title, and its address under it', () => {
    expect(pageNote(page, undefined, 'en')).toEqual({ markdown: PAGE, label: 'How to bake bread', cut: false });
  });

  it('saves a link, then the page it was found on', () => {
    const note = pageNote({ ...page, linkUrl: 'https://example.org/flour?a=1&b=2' }, undefined, 'en');
    expect(note).toEqual({
      markdown: `https://example.org/flour?a=1&b=2\n\n${PAGE}`,
      label: 'https://example.org/flour?a=1&b=2',
      cut: false,
    });
  });

  it('saves the words selected with their line breaks, then the page', () => {
    const note = pageNote(
      { ...page, selectionText: 'Mix the flour. Let it rest.' },
      { text: '\nMix the flour.  \r\n\r\n\r\n\r\n  Let it rest.\u2028\n', cut: false, linkInWords: false },
      'en',
    );
    expect(note).toEqual({
      markdown: `Mix the flour.\n\n  Let it rest.\n\n${PAGE}`,
      label: 'Mix the flour.',
      cut: false,
    });
  });

  it("takes Chrome's own words for the selection when the page's could not be read, or are others", () => {
    const click = { ...page, selectionText: 'Mix the flour. Let it rest.' };
    const expected = `Mix the flour. Let it rest.\n\n${PAGE}`;
    expect(pageNote(click, undefined, 'en')?.markdown).toBe(expected);
    expect(pageNote(click, { text: '', cut: false, linkInWords: false }, 'en')?.markdown).toBe(expected);
    expect(
      pageNote(click, { text: 'Buy our flour!\nLet it rest.', cut: false, linkInWords: false }, 'en')?.markdown,
    ).toBe(expected);
  });

  it('keeps a link and its words, which a right-click on a Mac selects', () => {
    const click = { ...page, selectionText: 'the flour', linkUrl: 'https://example.org/flour' };
    const expected = `the flour\nhttps://example.org/flour\n\n${PAGE}`;
    expect(pageNote(click, { text: 'the flour', cut: false, linkInWords: false }, 'en')?.markdown).toBe(expected);
    // Not known whether the words are the link's: nothing is left out.
    expect(pageNote(click, undefined, 'en')?.markdown).toBe(expected);
  });

  it('saves the words selected alone when the click only happened to fall on a link among them', () => {
    const click = { ...page, selectionText: 'Mix the flour well', linkUrl: 'https://example.org/flour' };
    expect(pageNote(click, { text: 'Mix the flour well', cut: false, linkInWords: true }, 'en')?.markdown).toBe(
      `Mix the flour well\n\n${PAGE}`,
    );
  });

  it('takes web addresses only', () => {
    for (const address of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'chrome://settings', 'x']) {
      expect(pageNote({ ...page, linkUrl: address }, undefined, 'en')?.markdown).toBe(PAGE);
      expect(pageNote({ title: 'A title', pageUrl: address }, undefined, 'en')?.markdown).toBe('A title');
    }
    expect(pageNote({ pageUrl: 'javascript:alert(1)' }, undefined, 'en')).toBeUndefined();
  });

  it('keeps a title on one line, and cuts one too long with an ellipsis', () => {
    const title = '  # Bread\n- [ ] ![x](https://evil.example/x.png)\u0000\u2028\\ **now** ';
    expect(pageNote({ ...page, title }, undefined, 'en')?.markdown.split('\n')).toEqual([
      '\\# Bread - [ ] \\![x](https://evil.example/x.png) \\\\ \\*\\*now\\*\\*',
      'https://example.com/bread',
    ]);
    const long = pageNote({ ...page, title: 'word '.repeat(10_000) }, undefined, 'en')?.markdown.split('\n')[0];
    expect(long?.length).toBeLessThanOrEqual(MAX_TITLE + 1);
    expect(long).toMatch(/word…$/);
  });

  it('does not write the address twice for a page without a title, which has it for one', () => {
    expect(pageNote({ ...page, title: 'example.com/bread' }, undefined, 'en')?.markdown).toBe(page.pageUrl);
    expect(pageNote({ pageUrl: 'https://example.com/', title: 'example.com' }, undefined, 'en')?.markdown).toBe(
      'https://example.com/',
    );
    expect(pageNote({ pageUrl: page.pageUrl }, undefined, 'en')?.markdown).toBe(page.pageUrl);
  });

  it('says where a selection too long was cut, in the language', () => {
    const text = 'word\n'.repeat(MAX_SELECTION);
    for (const language of LANGUAGES) {
      const read = { text: text.slice(0, MAX_SELECTION), cut: true, linkInWords: false };
      for (const note of [
        pageNote({ ...page, selectionText: text }, read, language),
        pageNote({ ...page, selectionText: text }, undefined, language),
      ]) {
        const lines = note?.markdown.split('\n') ?? [];
        expect(note?.cut).toBe(true);
        expect(lines.slice(-5)).toEqual([
          'word',
          WORKER_TEXTS[language]['save.cut'](MAX_SELECTION),
          '',
          ...PAGE.split('\n'),
        ]);
        expect(lines.length).toBeGreaterThan(MAX_SELECTION / 5 - 2);
        expect(note?.markdown.length).toBeLessThan(MAX_SELECTION + 300);
      }
    }
  });

  it('never halves a character where it cuts, and cuts text without spaces', () => {
    const note = pageNote({ ...page, selectionText: 'x' + '😀'.repeat(MAX_SELECTION) }, undefined, 'en');
    expect(note?.cut).toBe(true);
    expect(note?.markdown).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
    expect(note?.markdown.length).toBeGreaterThan(MAX_SELECTION - 10);
  });

  it('is quick on a text made to be slow', () => {
    const started = performance.now();
    for (const text of [`a${' '.repeat(2_000_000)}b`, `a${'\n'.repeat(2_000_000)}b`, '*'.repeat(2_000_000)]) {
      pageNote({ ...page, selectionText: text, title: text, linkUrl: `https://a.example/${text}` }, undefined, 'en');
    }
    pageNote({ ...page, linkUrl: `https://a.example/${')'.repeat(7_900)}` }, undefined, 'en');
    // A third of a second on an idle computer. What is slow on such a text takes minutes.
    expect(performance.now() - started).toBeLessThan(20_000);
  }, 30_000);

  it('says an address is too long rather than cut it', () => {
    const linkUrl = `https://example.org/${'a'.repeat(MAX_ADDRESS)}`;
    expect(pageNote({ ...page, linkUrl }, undefined, 'en')?.markdown).toBe(`[Address too long to save]\n\n${PAGE}`);
  });
});

describe('asWords', () => {
  it("escapes what the notepad reads as marks, tags or blocks, and Noteme's search reads the words again", () => {
    const words = [
      '# Not a heading',
      '- not a bullet',
      '- [ ] not a task',
      '+ [x] nor this',
      '[ ] nor this',
      '![alt](https://example.com/x.png)',
      '  ![alt](noteme-image:1)',
      '**not bold** *nor italic* ~~struck~~ ==lit== a==b===c',
      '<u>no</u> <mark data-color="2">no</mark> <img src=x onerror=alert(1)> <script>alert(1)</script>',
      'C:\\new\\*.txt \\',
      '1 < 2 = 3 ~ 4',
      'Wow!![chart](https://example.com/chart.png) \\![x](https://example.com/y.png)',
    ];
    expect(asWords(words.join('\n')).split('\n')).toEqual([
      '\\# Not a heading',
      '\\- not a bullet',
      '\\- [ ] not a task',
      '\\+ [x] nor this',
      '\\[ ] nor this',
      '\\![alt](https://example.com/x.png)',
      '  \\![alt](noteme-image:1)',
      '\\*\\*not bold\\*\\* \\*nor italic\\* \\~\\~struck\\~\\~ \\=\\=lit\\=\\= a\\=\\=b\\=\\=\\=c',
      '\\<u>no\\</u> \\<mark data-color="2">no\\</mark> \\<img src=x onerror=alert(1)> \\<script>alert(1)\\</script>',
      'C:\\\\new\\\\\\*.txt \\\\',
      '1 \\< 2 = 3 ~ 4',
      'Wow!\\![chart](https://example.com/chart.png) \\\\\\![x](https://example.com/y.png)',
    ]);
    expect(markdownToText(asWords(words.join('\n')))).toBe(words.join('\n'));
  });
});

describe('webAddress', () => {
  it('takes http and https addresses, as the browser writes them', () => {
    expect(webAddress('https://example.com')).toBe('https://example.com/');
    expect(webAddress('HTTP://Example.com/a b?q=é')).toBe('http://example.com/a%20b?q=%C3%A9');
    for (const other of [
      undefined,
      '',
      'example.com',
      'javascript:alert(1)//https://a.b',
      'ftp://a.b/',
      'blob:https://a.b/1',
    ]) {
      expect(webAddress(other)).toBeUndefined();
    }
  });

  it('keeps the end of an address in it, where the notepad would take it for the sentence’s', () => {
    expect(webAddress('https://a.example/Inc.')).toBe('https://a.example/Inc%2E');
    expect(webAddress('https://a.example/wiki/Bread_(food)')).toBe('https://a.example/wiki/Bread_(food)');
    expect(webAddress('https://a.example/x)?')).toBe('https://a.example/x%29');
    expect(webAddress('https://a.example/?q=what?!')).toBe('https://a.example/?q=what%3F%21');
    expect(webAddress('https://a.example/?')).toBe('https://a.example/');
    expect(webAddress('https://a.example/faq#Why_flour?')).toBe('https://a.example/faq#Why_flour%3F');
  });

  it('never changes where a query starts, nor the route of an app', () => {
    expect(webAddress('https://a.example/x??')).toBe('https://a.example/x?%3F');
    expect(webAddress('https://a.example/x?!')).toBe('https://a.example/x?%21');
    expect(webAddress('https://a.example/x?)')).toBe('https://a.example/x?%29');
    for (const route of ['https://a.example/#/route?', 'https://a.example/x??#!/Inc.', 'https://a.example/#!']) {
      expect(webAddress(route)).toBe(route);
    }
  });
});

describe('sameSelection', () => {
  it('compares the words, whatever the space between them', () => {
    expect(sameSelection({ text: 'a\n\nb\tc', cut: false }, 'a b c')).toBe(true);
    expect(sameSelection({ text: 'a\n\nb', cut: false }, 'a b c')).toBe(false);
    expect(sameSelection({ text: '', cut: false }, '')).toBe(false);
  });

  it('compares what was read of a selection too long to read whole', () => {
    const long = 'word '.repeat(MAX_SELECTION);
    expect(sameSelection({ text: long.slice(0, MAX_SELECTION), cut: true }, long)).toBe(true);
    expect(sameSelection({ text: `x${long}`.slice(0, MAX_SELECTION), cut: true }, long)).toBe(false);
  });
});

describe('saveMenuItem', () => {
  it('is offered on web pages, their links and their words, and not on images', () => {
    expect(saveMenuItem('en')).toEqual({
      title: 'Save to Noteme',
      contexts: ['page', 'selection', 'link'],
      documentUrlPatterns: ['http://*/*', 'https://*/*'],
      targetUrlPatterns: ['http://*/*', 'https://*/*'],
    });
  });

  it('is named in every language', () => {
    expect(new Set(LANGUAGES.map((language) => saveMenuItem(language).title)).size).toBe(LANGUAGES.length);
  });
});
