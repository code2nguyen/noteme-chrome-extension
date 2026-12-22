import { describe, expect, it } from 'vitest';
import { ItemData } from '../store/models';
import { DataType } from '../store/models/data-type';
import { homePreview } from './home-preview';

const data = (dataType: DataType, value: unknown, title?: string) =>
  ({
    id: 'x',
    dataType,
    data: typeof value === 'string' ? value : JSON.stringify(value),
    properties: title ? { title } : {},
  }) as ItemData;

describe('homePreview', () => {
  it('reads a quick note’s first line as its title, and a page’s lines under its own', () => {
    expect(homePreview('Note', data(DataType.MARKDOWN, '**Milk**\n- [x] oat'))).toEqual({ title: 'Milk', text: 'oat' });
    expect(homePreview('Page', data(DataType.PAGE, '## Plan\n\nGo', 'Trip'))).toEqual({
      title: 'Trip',
      text: 'Plan\nGo',
    });
  });

  it('shows the first tasks of a list and counts them all, archived ones left out', () => {
    const tasks = Array.from({ length: 30 }, (_, index) => ({ label: `t${index}`, done: index < 2 }));
    const preview = homePreview(
      'List',
      data(DataType.TODO, [...tasks, { label: 'late', dropped: true }, { label: 'gone', done: true, archived: true }]),
    );
    expect(preview).toMatchObject({ title: '', closed: 3, total: 31 });
    expect(preview.tasks).toHaveLength(10);
    expect(preview.tasks?.[0]).toEqual({ label: 't0', closed: true });
  });

  it('shows the top left of a sheet or a table, a formula as a mark', () => {
    const sheet = {
      columns: [{ label: 'Item' }, { label: 'Price' }],
      data: [
        ['Tea', '3'],
        ['', ''],
        ['Sum', '=B1'],
      ],
    };
    expect(homePreview('Sheet', data(DataType.SHEET, sheet, 'Costs'))).toEqual({
      title: 'Costs',
      columns: 2,
      header: ['Item', 'Price'],
      rows: [
        ['Tea', '3'],
        ['Sum', 'ƒ'],
      ],
    });
    const columns = Array.from({ length: 9 }, (_, index) => ({ id: `c${index}`, label: '' }));
    const rows = Array.from({ length: 50 }, (_, index) => ({ id: `r${index}`, c0: 'a' }));
    const table = homePreview('Table', data(DataType.TABLE, { columns, rows }));
    expect(table).toMatchObject({ columns: 4, header: [] });
    expect(table.rows).toHaveLength(8);
    expect(table.rows?.[0]).toEqual(['a', '', '', '']);
  });

  it('shows the boxes of a flow, and nothing of damaged data', () => {
    const flow = {
      nodes: [
        { id: '1', label: 'Start' },
        { id: '2', label: ' ' },
      ],
      edges: [],
    };
    expect(homePreview('Flow', data(DataType.FLOW, flow))).toEqual({ title: '', boxes: ['Start'] });
    expect(homePreview('Flow', data(DataType.FLOW, '{'))).toEqual({ title: '', boxes: [] });
    expect(homePreview('List', data(DataType.TODO, '{'))).toMatchObject({ tasks: [], total: 0 });
  });
});
