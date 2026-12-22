import { ExtensionId } from '../extension-id';
import { noteDefaultProperties } from '../note-config';
import { pageMarkdownToText } from '../services/utils';
import { ArtBoardItem } from '../store/models';

const MIN_PAGE_ROWS = 3;
/** The smallest a card can be resized to: below it a note, a list or a flow can no longer be read. */
const MIN_CARD_ROWS = 5;
export const MIN_CARD_COLUMNS = 2;
/** The tallest a page's card grows by itself; past it the page scrolls inside, or the card is resized. */
const MAX_PAGE_ROWS = 14;
/** A page card's title and padding, and one line of its text with the space after it, in pixels. */
const PAGE_CHROME = 60;
const PAGE_LINE = 25;
/** The characters of a line at a card's default width. */
const PAGE_LINE_CHARS = 46;
/** The lines an image stands for: its height is not known from the text. */
const PAGE_IMAGE_LINES = 7;

/** A page's stored height until it is resized, which stands for "as tall as its text": no card can be 0 rows high. */
export const PAGE_AUTO_ROWS = noteDefaultProperties[ExtensionId.Page].gridPosition.rows;
/** A sheet's stored height until it is resized, which stands for "as tall as its rows". */
export const SHEET_AUTO_ROWS = noteDefaultProperties[ExtensionId.Sheet].gridPosition.rows;

/** The most sheet lines a card grows to; past them the sheet scrolls inside it. */
const MAX_SHEET_LINES = 12;
/** A grid card's title, column names and padding, and one line of the grid, in pixels. */
const SHEET_CHROME = 104;
const SHEET_LINE = 32;
/** One board row and the gap after it (board.scss: --c2-masonry--row-height, --c2-masonry--gap). */
const BOARD_ROW = 20;
const BOARD_GAP = 16;

/** A card that follows its content: a page left at its text's height, a sheet at its rows'. */
function followsContent(item: ArtBoardItem): boolean {
  return (
    (item.extensionId === ExtensionId.Page && item.gridPosition.rows === PAGE_AUTO_ROWS) ||
    ((item.extensionId === ExtensionId.Sheet || item.extensionId === ExtensionId.Table) &&
      item.gridPosition.rows === SHEET_AUTO_ROWS)
  );
}

/**
 * The rows a card spans. Notes, lists and flows keep their stored height; a page card is as tall as its text (up to
 * MAX_PAGE_ROWS) and a sheet card as its rows (up to MAX_SHEET_LINES), until it is resized. `contentSize` is only called for such a card:
 * a page's lines (pageLines), a sheet's lines (sheet-doc.ts sheetLines). Reading either means parsing the note's data.
 */
export function cardRows(item: ArtBoardItem, contentSize: () => number): number {
  if (!followsContent(item)) {
    return item.gridPosition.rows;
  }
  if (item.extensionId === ExtensionId.Sheet || item.extensionId === ExtensionId.Table) {
    const height = SHEET_CHROME + SHEET_LINE * Math.min(MAX_SHEET_LINES, Math.max(1, contentSize()));
    return Math.max(MIN_CARD_ROWS, Math.ceil((height + BOARD_GAP) / (BOARD_ROW + BOARD_GAP)));
  }
  const height = PAGE_CHROME + PAGE_LINE * contentSize();
  return Math.min(MAX_PAGE_ROWS, Math.max(MIN_PAGE_ROWS, Math.ceil((height + BOARD_GAP) / (BOARD_ROW + BOARD_GAP))));
}

/** About how many lines a page takes on its card, from its Markdown: the card's height is set before it is drawn. */
export function pageLines(markdown: string): number {
  const count = (pattern: RegExp) => markdown.match(pattern)?.length ?? 0;
  const text = pageMarkdownToText(markdown);
  const lines = text
    ? text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / PAGE_LINE_CHARS)), 0)
    : 0;
  // A heading and a table's row are taller than a line of text; a code block has a header and padding.
  const taller = count(/^#{1,6}\s/gm) + count(/^[ \t]*\|/gm) / 2 + count(/^(`{3,}|~{3,})/gm);
  return Math.ceil(lines + taller + PAGE_IMAGE_LINES * count(/!\[[^\]]*\]\(/g));
}

/** The rows to store for a card the board laid out `tileRows` high: a card left at its content's height keeps following it. */
export function storedRows(item: ArtBoardItem, tileRows: number, contentSize: () => number): number {
  return followsContent(item) && tileRows === cardRows(item, contentSize) ? item.gridPosition.rows : tileRows;
}

/** The fewest rows a resize can leave a card: a page keeps the height of an empty one's card. */
export function minCardRows(item: ArtBoardItem): number {
  return item.extensionId === ExtensionId.Page ? MIN_PAGE_ROWS : MIN_CARD_ROWS;
}
