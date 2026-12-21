import { ExtensionId } from './extension-id';
import { ArtBoardItem } from './store/models';

/** Keep the original six indices stable for notes saved before the expanded memo palette. */
export const PAPER_COLORS = [
  'default',
  'yellow',
  'green',
  'blue',
  'pink',
  'night',
  'orange',
  'violet',
  'red',
  'teal',
  'mint',
  'lavender',
] as const;
export type PaperColor = (typeof PAPER_COLORS)[number];
export const NBR_COLORS = 6;
const NEW_COLOR_INDEX_BASE = 100;
export const DEFAULT_EXTENSION_ID = ExtensionId.TextNote;

/** 2.x notes stored an index into a 13 colour palette; keep their original six-colour mapping. */
export function paperColorFor(colorIndex: number | undefined, savedColor?: unknown): PaperColor {
  if (typeof savedColor === 'string' && PAPER_COLORS.includes(savedColor as PaperColor)) {
    return savedColor as PaperColor;
  }
  const index = Number.isInteger(colorIndex) ? Math.abs(colorIndex as number) : 0;
  if (index >= NEW_COLOR_INDEX_BASE && index < NEW_COLOR_INDEX_BASE + PAPER_COLORS.length - NBR_COLORS) {
    return PAPER_COLORS[NBR_COLORS + index - NEW_COLOR_INDEX_BASE];
  }
  return PAPER_COLORS[index % NBR_COLORS];
}

/** Keep `colorIndex` in the legacy six-colour range for builds that do not know the extended palette. */
export function colorIndexFor(color: string): number {
  const index = PAPER_COLORS.indexOf(color as PaperColor);
  return index >= 0 && index < NBR_COLORS ? index : 0;
}

/** One source for a note's stored paper settings and the defaults used in each preview. */
export function notePaperFor(item: Pick<ArtBoardItem, 'colorIndex' | 'properties'>) {
  const { properties } = item;
  const pad = (properties['pad'] as string | undefined) ?? 'notebook';
  return {
    pad,
    paper: (properties['paper'] as string | undefined) ?? (pad === 'memo' ? 'blank' : 'lined'),
    paperIcon: (properties['paperIcon'] as string | undefined) ?? '📄',
    paperColor: paperColorFor(item.colorIndex, properties['paperColor']),
  };
}

type DefaultNoteProperties = Pick<ArtBoardItem, 'extensionId' | 'colorIndex' | 'gridPosition' | 'properties'>;

export const noteDefaultProperties: Record<ExtensionId, DefaultNoteProperties> = {
  [ExtensionId.TextNote]: {
    extensionId: ExtensionId.TextNote,
    gridPosition: {
      order: -1,
      rows: 10,
      screenColumns: { Large: 3, Medium: 3, Small: 3, XSmall: 1 },
    },
    colorIndex: 0,
    // New notes use the memo pad. Notes stored without a pad keep the notebook they were shown as.
    properties: { pad: 'memo', paper: 'blank' },
  },
  [ExtensionId.Flow]: {
    extensionId: ExtensionId.Flow,
    gridPosition: {
      order: -1,
      // Room for the flow itself, drawn small under its title.
      rows: 8,
      screenColumns: { Large: 3, Medium: 3, Small: 3, XSmall: 1 },
    },
    colorIndex: 0,
    properties: {},
  },
  // A page shows as a small card on the board (title and first lines) and opens full screen.
  [ExtensionId.Page]: {
    extensionId: ExtensionId.Page,
    gridPosition: {
      order: -1,
      // As tall as its excerpt until it is resized (board/card-rows.ts): a span no resize gives.
      rows: 0,
      screenColumns: { Large: 3, Medium: 3, Small: 3, XSmall: 1 },
    },
    colorIndex: 0,
    properties: {},
  },
  // A to-do list is worked through right on its card, like a note: its tasks scroll inside the card.
  [ExtensionId.TodoList]: {
    extensionId: ExtensionId.TodoList,
    gridPosition: {
      order: -1,
      rows: 10,
      screenColumns: { Large: 3, Medium: 3, Small: 3, XSmall: 1 },
    },
    colorIndex: 0,
    properties: {},
  },
  // A sheet is worked on right on its card too, twice a note's width for its columns; it is as tall as its rows
  // (board/card-rows.ts) until it is resized.
  [ExtensionId.Table]: {
    extensionId: ExtensionId.Table,
    gridPosition: { order: -1, rows: 0, screenColumns: { Large: 6, Medium: 6, Small: 6, XSmall: 1 } },
    colorIndex: 0,
    properties: {},
  },
  [ExtensionId.Sheet]: {
    extensionId: ExtensionId.Sheet,
    gridPosition: {
      order: -1,
      rows: 0,
      screenColumns: { Large: 6, Medium: 6, Small: 6, XSmall: 1 },
    },
    colorIndex: 0,
    properties: {},
  },
};

/** What a note's paper is made of: its colour, and the pad and ruling picked in the paper picker. */
export type NotePaper = Pick<ArtBoardItem, 'colorIndex'> & {
  properties: { pad?: unknown; paper?: unknown; paperIcon?: unknown; paperColor?: unknown };
};

/**
 * The paper of the note whose paper was changed last (pad, ruling or colour, in the paper picker), for a new note to
 * start on. Writing in a note does not count, and neither does a note's own date, which every layout change moves.
 * Undefined until a text note has had its paper changed.
 */
export function latestNotePaper(notes: readonly ArtBoardItem[]): NotePaper | undefined {
  let latest: { date: string; note: ArtBoardItem } | undefined;
  for (const note of notes) {
    const date = note.properties['paperModifiedDate'];
    if (note.extensionId === ExtensionId.TextNote && typeof date === 'string' && (!latest || date > latest.date)) {
      latest = { date, note };
    }
  }
  if (!latest) {
    return undefined;
  }
  const { colorIndex, properties } = latest.note;
  return {
    colorIndex,
    properties: {
      pad: properties['pad'],
      paper: properties['paper'],
      paperIcon: properties['paperIcon'],
      ...(properties['paperColor'] !== undefined ? { paperColor: properties['paperColor'] } : {}),
    },
  };
}
