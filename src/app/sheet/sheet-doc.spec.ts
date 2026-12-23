import { describe, expect, it } from 'vitest';

import {
  newSheet,
  parseSheet,
  serializeSheet,
  sheetColumnWidths,
  sheetLines,
  sheetText,
  sheetToMarkdown,
} from './sheet-doc';

describe('sheet-doc', () => {
  it('reads back what it stored', () => {
    const sheet = {
      columns: [{ label: 'Item' }, { label: 'Cost', format: 'currency' as const, width: 120 }],
      data: [
        ['Hotel', '420'],
        ['Total', '=SUM(B1:B1)'],
      ],
      rows: 4,
      styles: { A2: { bold: true } },
      formulaBar: true,
      summary: false,
    };
    expect(parseSheet(serializeSheet(sheet))).toEqual(sheet);
  });

  it('falls back to a new sheet on anything malformed', () => {
    expect(parseSheet(null)).toEqual(newSheet());
    expect(parseSheet('not json')).toEqual(newSheet());
    expect(parseSheet('[1,2]')).toEqual(newSheet());
    expect(parseSheet('{"data":[["a",3,null]],"rows":-2}')).toEqual({
      ...newSheet(),
      data: [['a', '3', '']],
      fitColumns: undefined,
    });
  });

  it('reads a column whose label is not text', () => {
    expect(sheetText(parseSheet('{"columns": [{"label": 2030}], "data": [["a"]]}'))).toBe('2030\na');
  });

  it('fills a resized card while preserving the preferred column widths', () => {
    const columns = [{ width: 240 }, { width: 120 }, { width: 180 }];
    expect(sheetColumnWidths(columns, 600, true)).toEqual([240, 120, 240]);
    expect(sheetColumnWidths(columns, 318, true).reduce((sum, width) => sum + width)).toBe(318);
    expect(sheetColumnWidths(columns, 90, true)).toEqual([32, 32, 32]);
    expect(sheetColumnWidths(columns, 318, false)).toEqual([240, 120, 180]);
    expect(columns).toEqual([{ width: 240 }, { width: 120 }, { width: 180 }]);
    expect(sheetColumnWidths([{}, {}, {}], 401, true)).toEqual([133, 134, 134]);
    expect(sheetColumnWidths([{ width: 140 }, {}, {}], 500, true)).toEqual([140, 180, 180]);
    expect(parseSheet(serializeSheet({ ...newSheet(), columns, fitColumns: false })).fitColumns).toBe(false);
  });

  it('counts its lines with the formula bar and the totals', () => {
    expect(sheetLines({ ...newSheet(), rows: 5, formulaBar: true, summary: true })).toBe(7);
  });

  it('reads as its column names and cells, without formulas', () => {
    const sheet = {
      ...newSheet(),
      columns: [{ label: 'Item' }, { label: 'Cost' }],
      data: [
        ['Hotel', '420'],
        ['Total', '=SUM(B1)'],
      ],
    };
    expect(sheetText(sheet)).toBe('Item · Cost\nHotel · 420\nTotal');
  });

  it('copies as a pipe table a page reads back', () => {
    const sheet = { ...newSheet(), columns: [{ label: 'Item' }, {}], data: [['a|b', '=SUM(B2:B2)']], rows: 2 };
    expect(sheetToMarkdown(sheet)).toBe('| Item |  |\n| --- | --- |\n| a\\|b | =SUM(B2:B2) |\n|  |  |');
  });
});
