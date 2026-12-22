import { describe, expect, it, vi } from 'vitest';

import { ExtensionId } from '../extension-id';
import { noteDefaultProperties } from '../note-config';
import { ArtBoardItem } from '../store/models';
import { cardRows, pageLines, storedRows } from './card-rows';

const newItem = (kind: ExtensionId, rows?: number): ArtBoardItem => {
  const defaults = structuredClone(noteDefaultProperties[kind]);
  return {
    ...defaults,
    id: 'x',
    modifiedDate: '2026-01-01T00:00:00.000Z',
    gridPosition: { ...defaults.gridPosition, ...(rows === undefined ? {} : { rows }) },
  };
};

describe('card rows', () => {
  it('a new page card is as tall as its text, up to fourteen rows', () => {
    const page = newItem(ExtensionId.Page);
    expect(cardRows(page, () => 0)).toBe(3);
    expect(cardRows(page, () => 8)).toBe(8);
    expect(cardRows(page, () => 500)).toBe(14);
  });

  it('counts the lines of a page: wrapped text, and more for headings, table rows, code and images', () => {
    expect(pageLines('')).toBe(0);
    expect(pageLines('One line')).toBe(1);
    expect(pageLines('word '.repeat(20))).toBe(3);
    expect(pageLines('# Title\n\n- one\n- two')).toBe(4);
    expect(pageLines('| a | b |\n| --- | --- |\n| 1 | 2 |')).toBe(4);
    expect(pageLines('```sh\nls\n```')).toBe(3);
    expect(pageLines('![](noteme-image:x)')).toBeGreaterThanOrEqual(7);
  });

  it('a page resized to any height keeps it, the tallest it grows to included', () => {
    const page = newItem(ExtensionId.Page);
    for (const rows of [2, 4, 9, 14]) {
      const stored = storedRows(page, rows, () => 0);
      expect(cardRows({ ...page, gridPosition: { ...page.gridPosition, rows: stored } }, () => 0)).toBe(rows);
    }
  });

  it('a page card left at the height of its text keeps following it', () => {
    const page = newItem(ExtensionId.Page);
    expect(
      storedRows(
        page,
        cardRows(page, () => 100),
        () => 100,
      ),
    ).toBe(page.gridPosition.rows);
  });

  it('notes and flows keep their stored height', () => {
    expect(cardRows(newItem(ExtensionId.TextNote), () => 0)).toBe(10);
    expect(storedRows(newItem(ExtensionId.Flow), 7, () => 0)).toBe(7);
  });

  it('a new sheet card is as tall as its rows, up to twelve, until it is resized', () => {
    const sheet = newItem(ExtensionId.Sheet);
    expect(cardRows(sheet, () => 3)).toBe(6);
    expect(cardRows(sheet, () => 12)).toBe(14);
    expect(cardRows(sheet, () => 40)).toBe(14);
    expect(storedRows(sheet, 6, () => 3)).toBe(0);
    expect(storedRows(sheet, 11, () => 3)).toBe(11);
    expect(cardRows(newItem(ExtensionId.Sheet, 11), () => 3)).toBe(11);
  });

  it('a table card follows its rows until resized', () => {
    const table = newItem(ExtensionId.Table);
    expect(cardRows(table, () => 3)).toBe(6);
    expect(cardRows(table, () => 12)).toBe(14);
    expect(storedRows(table, 6, () => 3)).toBe(0);
    expect(cardRows(newItem(ExtensionId.Table, 11), () => 3)).toBe(11);
  });

  it('reads a page text only for a card that follows its text', () => {
    const length = vi.fn(() => 100);
    cardRows(newItem(ExtensionId.Page, 4), length);
    storedRows(newItem(ExtensionId.Page, 4), 5, length);
    cardRows(newItem(ExtensionId.TextNote), length);
    storedRows(newItem(ExtensionId.Flow), 7, length);
    expect(length).not.toHaveBeenCalled();
    cardRows(newItem(ExtensionId.Page), length);
    expect(length).toHaveBeenCalledTimes(1);
  });
});
