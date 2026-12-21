/** Kind of note shown in a board tile. The string values are persisted, so they never change. */
export enum ExtensionId {
  /** A quick note, written right on its card. */
  TextNote = 'ntm-text-note-element',
  /** A full page (c2-page-editor), opened full screen. */
  Page = 'ntm-page',
  /** Boxes and arrows (c2-flow), opened full screen. */
  Flow = 'ntm-flow',
  /** Tasks to check off (c2-todo-list), worked through right on its card. */
  TodoList = 'ntm-todo-list',
  /** Rows, columns and formulas (c2-spreadsheet), worked on right on its card. */
  Sheet = 'ntm-sheet',
  /** Simple editable rows and named columns (c2-table). */
  Table = 'ntm-table',
}

/** The notes that open full screen, and their route; a quick note, a to-do list and a sheet are shown on the board. */
export const FULL_SCREEN: Partial<Record<ExtensionId, string>> = {
  [ExtensionId.Page]: '/page',
  [ExtensionId.Flow]: '/flow',
};
