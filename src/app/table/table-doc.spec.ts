import { describe, expect, it } from 'vitest';
import { DEFAULT_TABLE_STYLE, fitTableWidths, newTable, parseTable, tableText } from './table-doc';
import { getText } from '../services/utils';
import { DataType } from '../store/models/data-type';

describe('table notes', () => {
  it('keeps keyed rows and columns through storage', () => {
    const table = {
      columns: [
        { id: 'item', label: 'Item' },
        { id: 'location', label: 'Location', width: 140 },
      ],
      rows: [{ id: 'row-1', item: 'Books', location: '=Office' }],
      style: { headerBackground: true, alternatingRows: true },
    };
    expect(parseTable(JSON.stringify(table))).toEqual(table);
    expect(tableText(table)).toBe('Item · Location\nBooks · =Office');
    expect(getText(JSON.stringify(table), DataType.TABLE, { title: 'Inventory' })).toBe(
      'Inventory\nItem · Location\nBooks · =Office',
    );
  });

  it('gives existing tables the original plain appearance and retains independent style choices', () => {
    const { style: _style, ...legacy } = newTable();
    expect(parseTable(JSON.stringify(legacy)).style).toEqual(DEFAULT_TABLE_STYLE);
    expect(parseTable(JSON.stringify({ ...legacy, style: { alternatingRows: true } })).style).toEqual({
      headerBackground: false,
      alternatingRows: true,
    });
  });

  it('opens missing or malformed table data as an empty editable table', () => {
    expect(parseTable(null)).toEqual(newTable());
    expect(parseTable('not json')).toEqual(newTable());
    expect(parseTable('{"columns":[null],"rows":[]}')).toEqual(newTable());
  });

  it('fits preferred widths into a smaller card while respecting minimums and flexible columns', () => {
    const columns = [
      { id: 'one', label: '', width: 400 },
      { id: 'two', label: '', width: 200 },
      { id: 'three', label: '' },
    ];
    expect(fitTableWidths(columns, 800)).toEqual([400, 200, undefined]);
    expect(fitTableWidths(columns, 400)).toEqual([175, 125, undefined]);
    expect(fitTableWidths(columns, 250)).toEqual([100, 100, undefined]);
  });
});
