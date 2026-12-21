export enum DataType {
  TEXT = 'text',
  HTML = 'html',
  JSON = 'json',
  /** Quill Delta, written by Noteme 2.x. Converted to MARKDOWN when read. */
  DELTA = 'delta',
  /** The c2-notepad markdown dialect, written by Noteme 3.x text notes. */
  MARKDOWN = 'markdown',
  /** GitHub-flavoured markdown written by c2-page-editor; the page title is in `properties.title`. */
  PAGE = 'page',
  /** A flow note: `{ nodes, edges }` as JSON; the title is in `properties.title`. */
  FLOW = 'flow',
  /** A to-do list: its tasks as a JSON array (c2-todo-list's `TodoTask`); the title is in `properties.title`. */
  TODO = 'todo',
  /** A sheet: c2-spreadsheet's columns, inputs and styles as JSON (sheet/sheet-doc.ts); the title is in `properties.title`. */
  SHEET = 'sheet',
  /** A table note: named columns and keyed rows as JSON. */
  TABLE = 'table',
  BLOB = 'blob',
  NA = 'NA',
}
