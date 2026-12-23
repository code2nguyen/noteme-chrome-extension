/**
 * "Save to Noteme", in the menu of a right-click on a web page: the note it makes, from what Chrome says was clicked.
 * Pure functions, run by the worker, and the one function it runs in the page to read the selection. All that comes
 * from a page is untrusted: it goes in the note as the words it is, never as the notepad's markdown.
 */
import type { Language } from '../app/i18n/language';
import { noteLabel } from '../app/services/search-index';
import { cutShort } from '../app/services/utils';
import { WORKER_TEXTS } from './texts';

export const SAVE_MENU_ID = 'save-to-noteme';

const WEB_PAGES = ['http://*/*', 'https://*/*'];

/**
 * The menu's one item. On web pages only: not on Chrome's own pages, nor on Noteme's. On selected words, on a link to
 * a web page, and on the page itself, which for Chrome is anywhere else but on an image, a video or a text field.
 */
export function saveMenuItem(language: Language) {
  return {
    title: WORKER_TEXTS[language]['save.menu'],
    contexts: ['page', 'selection', 'link'],
    documentUrlPatterns: WEB_PAGES,
    // Read for links (and media) only.
    targetUrlPatterns: WEB_PAGES,
  } satisfies Omit<chrome.contextMenus.CreateProperties, 'id'>;
}

/** The most characters of a selection kept in a note: some fifteen printed pages. The note says where it was cut. */
export const MAX_SELECTION = 50_000;
/** The most characters of a page's title: what is left out is an "…". */
export const MAX_TITLE = 300;
/** The longest address kept: cut, it would open something else. */
export const MAX_ADDRESS = 8_000;

/** What was selected in the page. */
export interface PageSelection {
  /** Its words with their line breaks, up to MAX_SELECTION characters. */
  text: string;
  /** There was more. */
  cut: boolean;
  /** The link clicked is one among the words selected, which go beyond it: they are what was meant. */
  linkInWords: boolean;
}

/**
 * Run in the page, in the extension's own world, where the page's scripts cannot answer for it: the selection with its
 * line breaks, `limit` characters at most, and where the link clicked is in it, if one was. Chrome sends this function
 * there as text: it can use nothing around it.
 */
export function readSelection(limit: number, linkUrl: string): PageSelection {
  const active = document.activeElement;
  const selection = getSelection();
  const inField = active instanceof HTMLTextAreaElement && active.selectionStart < active.selectionEnd;
  const all = inField ? active.value.slice(active.selectionStart, active.selectionEnd) : String(selection ?? '');
  // Never half a character: Chrome would not give it back as it is.
  const text = all.slice(0, limit).replace(/[\uD800-\uDBFF]$/, '');
  const squash = (words: string) => words.replace(/\s+/g, '');
  const range = !inField && selection?.rangeCount ? selection.getRangeAt(0) : null;
  const links = linkUrl
    ? [...document.querySelectorAll<HTMLAnchorElement>('a[href]')].filter((link) => link.href === linkUrl)
    : [];
  return {
    text,
    cut: all.length > limit,
    // Only when sure: a link out of the selection, in a web component (not found here), without words of its own (an
    // icon) or whose words cannot be selected may be what was clicked, the selection only being left as it was.
    linkInWords:
      !!range &&
      !range.collapsed &&
      links.length > 0 &&
      links.every((link) => {
        const words = squash(link.innerText);
        return (
          words !== '' &&
          getComputedStyle(link).userSelect !== 'none' &&
          range.intersectsNode(link) &&
          !words.includes(squash(text))
        );
      }),
  };
}

const squash = (text: string): string => text.replace(/\s+/g, '');

/**
 * Whether the selection read in the page is the one that was clicked, `selectionText`, which has lost its line breaks:
 * the page may have changed it since, or it was in a place that could not be read.
 */
export function sameSelection({ text, cut }: Pick<PageSelection, 'text' | 'cut'>, selectionText: string): boolean {
  const [ours, clicked] = [squash(text), squash(selectionText)];
  return ours !== '' && (cut ? clicked.startsWith(ours) : clicked === ours);
}

/** What the notepad reads as a block at the start of a line: a heading, a bullet, a checkbox. */
const BLOCK = /^(?=[#-] |(?:[-+]\s+)?\[[ xX]\](?:\s|$))/;

/**
 * Words as the notepad's markdown that reads as those words: its marks (`**`, `~~`, `==`, `\`), its tags, its images
 * and what starts a block get a backslash. An image is one for the notepad on a line of its own only, but anywhere for
 * Noteme's search (`markdownToText`).
 */
export function asWords(text: string): string {
  return text
    .split('\n')
    .map((line) =>
      line
        .replace(/[\\*<]|~{2,}|={2,}|!(?=\[)/g, (marks) => [...marks].map((mark) => '\\' + mark).join(''))
        .replace(BLOCK, '\\'),
    )
    .join('\n');
}

/** Control characters: nothing to see, and the notepad has no use for them. */
const CONTROL = /[\u0000-\u0008\u000E-\u001F\u007F]/g;

function cleanText(text: string): string {
  return (
    text
      .replace(/\r\n?|[\u000B\u000C\u2028\u2029]/g, '\n')
      .replace(CONTROL, '')
      .split('\n')
      .map((line) => line.trimEnd())
      .join('\n')
      // One blank line between two paragraphs. The first line keeps its indent.
      .replace(/\n{3,}/g, '\n\n')
      .replace(/^\n+|\n+$/g, '')
  );
}

/** The start of a text too long, up to a whole word when one ends near there, and never half a character. */
function start(text: string): string {
  const kept = text.slice(0, MAX_SELECTION).replace(/[\uD800-\uDBFF]$/, '');
  const lastWord = /\s\S*$/.exec(kept.slice(-100));
  return lastWord ? kept.slice(0, kept.length - lastWord[0].length) : kept;
}

/**
 * A web address (http or https), whole and as the notepad links it: it takes the punctuation at the end of an address,
 * or a bracket opened nowhere in it, for the sentence's, so those are percent-encoded: browsers and servers read them as
 * the same. Not so for what could then lead elsewhere: the "?" a query starts with, and the route of an app (`#/…`,
 * `#!…`), which its own script reads; that one stays as it is, its link maybe a character short, its text whole.
 * Undefined for any other address (`javascript:`, `data:`, `file:`, Chrome's own).
 */
export function webAddress(address: string | undefined): string | undefined {
  let url: URL;
  try {
    url = new URL(address ?? '');
  } catch {
    return undefined;
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !url.hostname) {
    return undefined;
  }
  if (url.href.length > MAX_ADDRESS || /^#[/!]/.test(url.hash)) {
    return url.href;
  }
  // A "?" with nothing after it asks for nothing.
  let kept = !url.search && url.href.endsWith('?') && !url.hash ? url.href.slice(0, -1) : url.href;
  let end = '';
  // The "?" that starts the query, if there is one.
  const query = kept.split('#')[0].indexOf('?');
  const count = (char: string) => kept.split(char).length;
  while (
    kept.length - 1 !== query &&
    (/[.,;:!?'"*]$/.test(kept) ||
      (kept.endsWith(')') && count(')') > count('(')) ||
      (kept.endsWith(']') && count(']') > count('[')))
  ) {
    end = `%${kept
      .charCodeAt(kept.length - 1)
      .toString(16)
      .toUpperCase()}${end}`;
    kept = kept.slice(0, -1);
  }
  return kept + end;
}

/** What Chrome says of the click: the parts of `OnClickData` and `Tab` the note is made of. */
export interface PageClick {
  selectionText?: string;
  linkUrl?: string;
  pageUrl?: string;
  title?: string;
}

export interface PageNote {
  /** The note, as notepad markdown. */
  markdown: string;
  /** Its first line, as words. */
  label: string;
  /** The end of the selection was left out. */
  cut: boolean;
}

/**
 * The note a click saves: the words selected, or the link, then the page's title with its address under it, which the
 * notepad draws as a link (it has no link on words). `read` is the selection as read in the page, when it could be.
 * Undefined when there is nothing to save.
 */
export function pageNote(click: PageClick, read: PageSelection | undefined, language: Language): PageNote | undefined {
  const texts = WORKER_TEXTS[language];
  const address = (url: string | undefined) => {
    const kept = webAddress(url);
    return kept && kept.length > MAX_ADDRESS ? texts['save.longAddress'] : kept;
  };
  const clicked = click.selectionText ?? '';
  const inPage = read && sameSelection(read, clicked) ? read : undefined;
  const selected = inPage?.text ?? clicked;
  const cut = inPage ? inPage.cut : selected.length > MAX_SELECTION;
  const words = cut ? `${cleanText(start(selected))}\n${texts['save.cut'](MAX_SELECTION)}` : cleanText(selected);

  // A right-click on a link selects its words on a Mac: both are the link. It is left out only when the page says it is
  // one among the words selected; not known, both are kept.
  const link = inPage?.linkInWords ? undefined : address(click.linkUrl);

  const page = address(click.pageUrl);
  const title = cutShort((click.title ?? '').replace(CONTROL, '').replace(/\s+/g, ' ').trim(), MAX_TITLE);
  // A page without a title has its address for one.
  const named = title && !(page && /^https?:\/\/(.*?)\/?$/.exec(page)?.[1] === title.replace(/\/$/, ''));

  const parts = [
    [words, link],
    [named ? title : '', page],
  ].map((lines) => lines.filter(Boolean).join('\n'));
  const text = parts.filter(Boolean).join('\n\n');
  return text ? { markdown: asWords(text), label: noteLabel(text), cut } : undefined;
}
