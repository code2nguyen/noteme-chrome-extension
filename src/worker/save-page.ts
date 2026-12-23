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
  text: string;
  /** The selection is inside one link: its words, as a right-click on a Mac selects them. */
  inLink: boolean;
}

/**
 * Run in the page, in the extension's own world, where the page's scripts cannot answer for it: the selection with its
 * line breaks, `limit` characters at most. Chrome sends this function there as text: it can use nothing around it.
 */
export function readSelection(limit: number): PageSelection {
  const active = document.activeElement;
  if (active instanceof HTMLTextAreaElement && active.selectionStart < active.selectionEnd) {
    return { text: active.value.slice(active.selectionStart, active.selectionEnd).slice(0, limit), inLink: false };
  }
  const selection = getSelection();
  const around = selection?.rangeCount ? selection.getRangeAt(0).commonAncestorContainer : null;
  const element = around instanceof Element ? around : around?.parentElement;
  return { text: String(selection ?? '').slice(0, limit), inLink: !!element?.closest('a[href]') };
}

/** How much `readSelection` is asked for: one character more than is kept says there was more. */
export const READ_LIMIT = MAX_SELECTION + 1;

const squash = (text: string): string => text.replace(/\s+/g, '');

/**
 * Whether the selection read in the page is the one that was clicked, `selectionText`, which has lost its line breaks:
 * the page may have changed it since, or it was in a place that could not be read.
 */
export function sameSelection(read: string, selectionText: string): boolean {
  const [ours, clicked] = [squash(read), squash(selectionText)];
  return ours !== '' && (read.length >= READ_LIMIT ? clicked.startsWith(ours) : clicked === ours);
}

/** What the notepad reads as a block at the start of a line: a heading, a bullet, a checkbox, an image. */
const BLOCK = /^(?=[#-] |(?:[-+]\s+)?\[[ xX]\](?:\s|$)| {0,3}!\[)(\s*)/;

/**
 * Words as the notepad's markdown that reads as those words: its marks (`**`, `~~`, `==`, `\`), its tags and what
 * starts a block get a backslash, as the notepad writes them itself.
 */
export function asWords(text: string): string {
  return text
    .split('\n')
    .map((line) =>
      line
        .replace(/[\\*<]|~{2,}|={2,}/g, (marks) => [...marks].map((mark) => '\\' + mark).join(''))
        .replace(BLOCK, '$1\\'),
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
 * or a bracket opened nowhere in it, for the sentence's, so those are percent-encoded. Undefined for any other address
 * (`javascript:`, `data:`, `file:`, Chrome's own).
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
  if (url.href.length > MAX_ADDRESS) {
    return url.href;
  }
  // A "?" with nothing after it asks for nothing.
  let kept = !url.search && url.href.endsWith('?') && !url.hash ? url.href.slice(0, -1) : url.href;
  let end = '';
  const count = (char: string) => kept.split(char).length;
  while (
    /[.,;:!?'"*]$/.test(kept) ||
    (kept.endsWith(')') && count(')') > count('(')) ||
    (kept.endsWith(']') && count(']') > count('['))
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
  const inPage = read && sameSelection(read.text, clicked) ? read : undefined;
  const selected = inPage?.text ?? clicked;
  const cut = selected.length > MAX_SELECTION;
  const words = cut ? `${cleanText(start(selected))}\n${texts['save.cut'](MAX_SELECTION)}` : cleanText(selected);

  // A right-click on a link selects its words on a Mac: both are the link. Words that go beyond it are what was meant,
  // wherever in them the click fell. Not known, both are kept.
  const link = inPage && !inPage.inLink ? undefined : address(click.linkUrl);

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
