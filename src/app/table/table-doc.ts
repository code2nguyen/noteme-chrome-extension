export interface NoteTableColumn {
  id: string;
  label: string;
  width?: number;
}

/** A row has a stable key and one text value per column ID. */
export type NoteTableRow = Record<string, string> & { id: string };

export interface TableStyle {
  headerBackground: boolean;
  alternatingRows: boolean;
}

export const DEFAULT_TABLE_STYLE: TableStyle = { headerBackground: false, alternatingRows: false };

export interface TableDoc {
  columns: NoteTableColumn[];
  rows: NoteTableRow[];
  style: TableStyle;
  /** Whether column widths should adapt to a narrower card. Absent on older tables. */
  fitColumns?: boolean;
}

export const TABLE_MIN_COLUMN_WIDTH = 100;

/** Fixed tracks retain their widths; the last track fills any unused width, even after every column is resized. */
export function tableColumnTrack(column: NoteTableColumn, last: boolean): string {
  if (!column.width) return '1fr';
  const width = `${Math.max(TABLE_MIN_COLUMN_WIDTH, column.width)}px`;
  return last ? `minmax(${width}, 1fr)` : width;
}

export function tableMinWidth(columns: readonly NoteTableColumn[]): number {
  return columns.reduce((total, column) => total + Math.max(TABLE_MIN_COLUMN_WIDTH, column.width ?? 0), 0);
}

/** Shrink preferred widths proportionally, without changing their stored values or going below the column minimum. */
export function fitTableWidths(columns: readonly NoteTableColumn[], available: number): (number | undefined)[] {
  const total = tableMinWidth(columns);
  const minimum = TABLE_MIN_COLUMN_WIDTH * columns.length;
  if (available <= 0 || total <= available || total <= minimum) return columns.map((column) => column.width);
  const scale = Math.max(0, (available - minimum) / (total - minimum));
  return columns.map((column) =>
    column.width === undefined
      ? undefined
      : Math.floor(TABLE_MIN_COLUMN_WIDTH + Math.max(0, column.width - TABLE_MIN_COLUMN_WIDTH) * scale),
  );
}

export function newTable(): TableDoc {
  return {
    columns: [
      { id: 'column-1', label: '' },
      { id: 'column-2', label: '' },
    ],
    rows: [{ id: 'row-1' }, { id: 'row-2' }, { id: 'row-3' }],
    style: { ...DEFAULT_TABLE_STYLE },
    fitColumns: true,
  };
}

export function parseTable(data: string | null | undefined): TableDoc {
  try {
    const table = JSON.parse(data || 'null') as TableDoc | null;
    if (
      table &&
      Array.isArray(table.columns) &&
      table.columns.length &&
      table.columns.every((column) => column && typeof column.id === 'string' && typeof column.label === 'string') &&
      Array.isArray(table.rows) &&
      table.rows.every((row) => row && typeof row.id === 'string')
    ) {
      return {
        ...table,
        style: {
          headerBackground: table.style?.headerBackground === true,
          alternatingRows: table.style?.alternatingRows === true,
        },
        fitColumns: typeof table.fitColumns === 'boolean' ? table.fitColumns : undefined,
      };
    }
  } catch {
    // A damaged record can still be opened as an empty table.
  }
  return newTable();
}

export function tableText(table: TableDoc): string {
  const line = (values: string[]) =>
    values
      .map((value) => String(value ?? '').trim())
      .filter(Boolean)
      .join(' · ');
  return [
    line(table.columns.map((column) => column.label)),
    ...table.rows.map((row) => line(table.columns.map((column) => row[column.id]))),
  ]
    .filter(Boolean)
    .join('\n');
}
