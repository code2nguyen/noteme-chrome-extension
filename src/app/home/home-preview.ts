import type { NoteKind } from '../board/older-notes';
import { parseFlow } from '../flow/flow-doc';
import { getText, plainLine } from '../services/utils';
import { cellText, parseSheet } from '../sheet/sheet-doc';
import { ItemData } from '../store/models';
import { parseTable } from '../table/table-doc';
import { listedTasks, parseTasks } from '../todo/todo-doc';

// What a slide has room for at most; it clips the rest anyway.
const MAX_LINES = 16;
const MAX_TASKS = 10;
const MAX_ROWS = 8;
const MAX_COLUMNS = 4;
const MAX_BOXES = 12;

/**
 * What a slide of Home draws of a note, each kind in its own shape, as plain data for plain markup: the editors the
 * board draws them with are far too heavy for a new tab.
 */
export interface HomePreview {
  /** Empty when the note has no title: the slide names it in the app's language. */
  title: string;
  /** A quick note or a page: the lines under its title. */
  text?: string;
  /** A to-do list: its first tasks, and how many of all of them are closed. */
  tasks?: { label: string; closed: boolean }[];
  closed?: number;
  total?: number;
  /** A sheet or a table: its first rows, each as wide as `columns`; the header is empty when no column is named. */
  header?: string[];
  rows?: string[][];
  columns?: number;
  /** A flow: the labels of its first boxes. */
  boxes?: string[];
}

export function homePreview(kind: NoteKind, data: ItemData): HomePreview {
  const title = data.properties?.title?.trim() ?? '';
  switch (kind) {
    case 'List': {
      const tasks = listedTasks(parseTasks(data.data)).map((task) => ({
        label: task.label.trim(),
        closed: !!(task.done || task.dropped),
      }));
      return {
        title,
        tasks: tasks.slice(0, MAX_TASKS),
        closed: tasks.filter((task) => task.closed).length,
        total: tasks.length,
      };
    }
    case 'Sheet': {
      const sheet = parseSheet(data.data);
      // A formula's result takes the spreadsheet to work out: its place is marked.
      const cell = (value: string) => (value.trim().startsWith('=') ? 'ƒ' : value.trim());
      return {
        title,
        ...grid(
          sheet.columns.map((column) => cellText(column.label)),
          sheet.data.map((row) => row.map(cell)),
        ),
      };
    }
    case 'Table': {
      const table = parseTable(data.data);
      return {
        title,
        ...grid(
          table.columns.map((column) => column.label),
          table.rows.map((row) => table.columns.map((column) => cellText(row[column.id]).trim())),
        ),
      };
    }
    case 'Flow':
      return {
        title,
        boxes: parseFlow(data.data)
          .nodes.map((node) => node.label.trim())
          .filter(Boolean)
          .slice(0, MAX_BOXES),
      };
    default: {
      // The title, when there is one, is the first line.
      const lines = getText(data.data, data.dataType, data.properties).split('\n').map(plainLine).filter(Boolean);
      return { title: lines[0] ?? '', text: lines.slice(1, MAX_LINES + 1).join('\n') };
    }
  }
}

/** The top left of a grid, without its empty rows. */
function grid(labels: string[], cells: string[][]): Pick<HomePreview, 'header' | 'rows' | 'columns'> {
  const columns = Math.min(MAX_COLUMNS, Math.max(labels.length, 1));
  const cut = (row: string[]) => Array.from({ length: columns }, (_, index) => row[index] ?? '');
  const header = cut(labels);
  const rows: string[][] = [];
  for (const row of cells) {
    if (rows.length === MAX_ROWS) break;
    const shown = cut(row);
    if (shown.some(Boolean)) rows.push(shown);
  }
  return { header: header.some((label) => label.trim()) ? header : [], rows, columns };
}
