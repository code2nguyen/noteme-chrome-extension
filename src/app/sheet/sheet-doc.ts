/**
 * A sheet note: c2-spreadsheet's columns, inputs and cell styles, stored as JSON in the note's data (the title is in
 * `properties.title`, as for a list). JSON rather than a pipe table: a sheet keeps its column widths and formats.
 */

import type { SpreadsheetCellStyle, SpreadsheetColumn } from '@c2n/components/spreadsheet';

export interface SheetDoc {
  /** One entry per column: its name (`label`), and the width, format and alignment the user gave it. */
  columns: SpreadsheetColumn[];
  /** Raw inputs row by row; a formula is a string starting with `=`. */
  data: string[][];
  rows: number;
  /** Cell styles by address (`B3`). */
  styles: Record<string, SpreadsheetCellStyle>;
  /** The formula bar and the totals of the selection, shown or not. */
  formulaBar: boolean;
  summary: boolean;
  /** Absent on sheets created before responsive column sizing. */
  fitColumns?: boolean;
}

/** A new sheet: three columns to name and three rows to fill. */
export function newSheet(): SheetDoc {
  return { columns: [{}, {}, {}], data: [], rows: 3, styles: {}, formulaBar: false, summary: false, fitColumns: true };
}

const DEFAULT_COLUMN_MINIMUM = 96;
const minimumWidth = (column: SpreadsheetColumn) =>
  Math.max(column.minWidth ?? 32, column.width === undefined ? DEFAULT_COLUMN_MINIMUM : 0);
const preferredWidth = (column: SpreadsheetColumn) => Math.max(minimumWidth(column), column.width ?? 0);

export function sheetMinWidth(columns: readonly SpreadsheetColumn[]): number {
  return columns.reduce((total, column) => total + preferredWidth(column), 0);
}

/** Use the available space without changing the saved column widths. Unresized columns share the spare space;
 * when all have a preferred width, the last column fills the remainder. */
export function sheetColumnWidths(columns: readonly SpreadsheetColumn[], available: number, fit: boolean): number[] {
  const widths = columns.map(preferredWidth);
  if (!widths.length || available <= 0) return widths;
  const total = sheetMinWidth(columns);
  const budget = Math.floor(available);
  if (total > budget) {
    if (!fit) return widths;
    const minimums = columns.map(minimumWidth);
    const minimum = minimums.reduce((sum, width) => sum + width, 0);
    const scale = total > minimum ? Math.max(0, (budget - minimum) / (total - minimum)) : 0;
    const fitted = widths.map((width, index) => Math.floor(minimums[index] + (width - minimums[index]) * scale));
    fitted[fitted.length - 1] += Math.max(0, budget - fitted.reduce((sum, width) => sum + width, 0));
    return fitted;
  }
  const flexible = columns.flatMap((column, index) => (column.width === undefined ? [index] : []));
  const recipients = flexible.length ? flexible : [columns.length - 1];
  let spare = budget - total;
  recipients.forEach((index, position) => {
    const extra = Math.floor(spare / (recipients.length - position));
    widths[index] += extra;
    spare -= extra;
  });
  return widths;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/** A cell's input as stored: text, whatever the sheet or the stored JSON holds it as. */
export const cellText = (value: unknown): string => (value == null ? '' : String(value));

/** Read a stored sheet defensively: anything malformed falls back to a new sheet's part rather than breaking the card. */
export function parseSheet(data: string | null | undefined): SheetDoc {
  let raw: unknown;
  try {
    raw = JSON.parse(data || 'null');
  } catch {
    return newSheet();
  }
  if (!isObject(raw)) {
    return newSheet();
  }
  const fresh = newSheet();
  const columns = Array.isArray(raw['columns'])
    ? raw['columns'].map((column) => (isObject(column) ? column : {}))
    : fresh.columns;
  const rowsOf = Array.isArray(raw['data']) ? raw['data'] : [];
  const cells = rowsOf.map((row) => (Array.isArray(row) ? row.map(cellText) : []));
  const rows =
    typeof raw['rows'] === 'number' && raw['rows'] > 0 ? Math.floor(raw['rows']) : Math.max(fresh.rows, cells.length);
  return {
    columns: columns.length ? (columns as SpreadsheetColumn[]) : fresh.columns,
    data: cells,
    rows: Math.max(rows, cells.length, 1),
    styles: isObject(raw['styles']) ? (raw['styles'] as Record<string, SpreadsheetCellStyle>) : {},
    formulaBar: raw['formulaBar'] === true,
    summary: raw['summary'] === true,
    fitColumns: typeof raw['fitColumns'] === 'boolean' ? raw['fitColumns'] : undefined,
  };
}

export function serializeSheet(sheet: SheetDoc): string {
  return JSON.stringify(sheet);
}

/** The lines a sheet's card shows: its rows, plus the formula bar and the totals bar when they are on. */
export function sheetLines(sheet: SheetDoc): number {
  return sheet.rows + (sheet.formulaBar ? 1 : 0) + (sheet.summary ? 1 : 0);
}

/**
 * The sheet as text, for the search, the Older notes and the Archive: the column names, then each row's cells joined
 * by " · ". A formula's input says little to a reader and is left out.
 */
export function sheetText(sheet: SheetDoc): string {
  const line = (cells: readonly string[]) =>
    cells
      .map((cell) => cell.trim())
      .filter((cell) => cell && !cell.startsWith('='))
      .join(' · ');
  const header = line(sheet.columns.map((column) => cellText(column.label)));
  return [header, ...sheet.data.map(line)].filter(Boolean).join('\n');
}

/** The sheet as a GitHub pipe table, which a page pastes as a table: the column names, then the rows, formulas included. */
export function sheetToMarkdown(sheet: SheetDoc): string {
  const width = Math.max(1, sheet.columns.length, ...sheet.data.map((row) => row.length));
  const cell = (text: string | undefined) => (text ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
  const line = (cells: (string | undefined)[]) =>
    `| ${Array.from({ length: width }, (_, index) => cell(cells[index])).join(' | ')} |`;
  const lines = [
    line(sheet.columns.map((column) => column.label)),
    `| ${Array.from({ length: width }, () => '---').join(' | ')} |`,
  ];
  for (let row = 0; row < sheet.rows; row++) {
    lines.push(line(sheet.data[row] ?? []));
  }
  return lines.join('\n');
}
