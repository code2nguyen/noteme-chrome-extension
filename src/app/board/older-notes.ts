import { Dictionary } from '@ngrx/entity';

import { ExtensionId } from '../extension-id';
import type { I18n } from '../i18n/i18n.service';
import { kindKey, untitledKey } from '../i18n/kinds';
import type { MessageKey } from '../i18n/messages';
import { getText, plainLine } from '../services/utils';
import { ArtBoardItem, ItemData } from '../store/models';

/** The board keeps this many unpinned notes on it, the most recently edited; the rest wait in the Older notes sheet. */
export const RECENT_COUNT = 10;

export type NoteKind = 'Note' | 'Page' | 'Flow' | 'List' | 'Sheet' | 'Table';

export const NOTE_KINDS: readonly NoteKind[] = ['Note', 'Page', 'Flow', 'List', 'Sheet', 'Table'];

export function isNoteKind(value: unknown): value is NoteKind {
  return NOTE_KINDS.includes(value as NoteKind);
}

/** How many notes there are of each kind, for the filters. */
export function countKinds(notes: readonly { kind: NoteKind }[]): Record<NoteKind, number> {
  const counts: Record<NoteKind, number> = { Note: 0, Page: 0, Flow: 0, List: 0, Sheet: 0, Table: 0 };
  for (const note of notes) {
    counts[note.kind]++;
  }
  return counts;
}

const FILTER_KEYS = {
  all: 'archive.filter.all',
  Note: 'archive.filter.note',
  Page: 'archive.filter.page',
  Flow: 'archive.filter.flow',
  List: 'archive.filter.list',
  Sheet: 'archive.filter.sheet',
  Table: 'archive.filter.table',
} as const;

/**
 * The choices of a list's kind filter (the Archive, Older notes): all, then each kind it holds, with its count. A kind
 * with no note is left out, unless it is the one picked, which stays until another is.
 */
export function kindOptions(
  counts: Record<NoteKind, number>,
  picked: 'all' | NoteKind,
  t: I18n['t'],
): { value: 'all' | NoteKind; label: string }[] {
  const total = NOTE_KINDS.reduce((sum, kind) => sum + counts[kind], 0);
  return [
    { value: 'all' as const, label: t(FILTER_KEYS.all, total) },
    ...NOTE_KINDS.filter((kind) => counts[kind] > 0 || kind === picked).map((kind) => ({
      value: kind,
      label: t(FILTER_KEYS[kind], counts[kind]),
    })),
  ];
}

/** What the Older notes sheet (and the search) says about a note: its kind, first line and the rest of its text. */
export interface NoteSummary {
  id: string;
  kind: NoteKind;
  label: string;
  /** The text after the first line, on one line. */
  excerpt: string;
  /** When it was last edited (ISO date). */
  edited: string;
}

export interface BoardSplit {
  /** On the board: the pinned notes, then the recent ones, each in the board's order. */
  shown: ArtBoardItem[];
  /** In the sheet: everything else, most recently edited first. */
  older: ArtBoardItem[];
}

const KINDS: Record<ExtensionId, NoteKind> = {
  [ExtensionId.TextNote]: 'Note',
  [ExtensionId.Page]: 'Page',
  [ExtensionId.Flow]: 'Flow',
  [ExtensionId.TodoList]: 'List',
  [ExtensionId.Sheet]: 'Sheet',
  [ExtensionId.Table]: 'Table',
};

export function kindOf(item: ArtBoardItem): NoteKind {
  return KINDS[item.extensionId] ?? 'Note';
}

/** The text of the app's language: `I18n.t`. */
export type Translate = I18n['t'];

/** A kind as shown before a date ("List · 3 days ago"): as `kindKey`, with a to-do list in short. */
export function shortKindKey(kind: NoteKind): MessageKey {
  return kind === 'List' ? 'board.kind.list' : kindKey(kind);
}

/**
 * When a note was last written in: its stored text's date, else (never written) when the note itself changed. Coming
 * back from the Archive counts too, so a restored note is a recent one.
 */
export function lastEdited(item: ArtBoardItem, data: Dictionary<ItemData>): string {
  const itemData = data[item.id];
  const written =
    (itemData && !itemData.empty ? itemData.modifiedDate : undefined) ?? item.dataModifiedDate ?? item.modifiedDate;
  return item.restoredDate && item.restoredDate > written ? item.restoredDate : written;
}

/** When a note was archived; one archived before that was recorded, by its last edit. */
export function archivedOn(item: ArtBoardItem, data: Dictionary<ItemData>): string {
  return item.archivedDate ?? lastEdited(item, data);
}

/**
 * Which notes the board shows: every pinned note, the `count` most recently edited of the others, and any note shown
 * on purpose this session (`revealed`: picked in the search, just unpinned). They keep the board's order (`items`):
 * a pinned card stays where it was, so pinning or unpinning one moves no other card.
 */
export function splitBoard(
  items: ArtBoardItem[],
  data: Dictionary<ItemData>,
  revealed: ReadonlySet<string> = new Set(),
  count = RECENT_COUNT,
): BoardSplit {
  const newestFirst = (a: ArtBoardItem, b: ArtBoardItem) => lastEdited(b, data).localeCompare(lastEdited(a, data));
  const unpinned = items.filter((item) => !item.starred);
  const recent = new Set(
    [...unpinned]
      .sort(newestFirst)
      .slice(0, count)
      .map((item) => item.id),
  );
  const onBoard = (item: ArtBoardItem) => recent.has(item.id) || revealed.has(item.id);
  return {
    shown: items.filter((item) => item.starred || onBoard(item)),
    older: unpinned.filter((item) => !onBoard(item)).sort(newestFirst),
  };
}

/** A note's summary; one with nothing written in it is named in the app's language (`t`). */
export function summarize(item: ArtBoardItem, data: Dictionary<ItemData>, t: Translate): NoteSummary {
  const itemData = data[item.id];
  const kind = kindOf(item);
  const lines = (itemData ? getText(itemData.data, itemData.dataType, itemData.properties) : '')
    .split('\n')
    .map(plainLine)
    .filter(Boolean);
  return {
    id: item.id,
    kind,
    label: lines[0] || t(untitledKey(kind)),
    excerpt: lines.slice(1).join(' · '),
    edited: lastEdited(item, data),
  };
}

export { plainLine };

export interface MonthGroup<T> {
  /** "October" this year, "October 2025" before. */
  label: string;
  items: T[];
}

/**
 * Notes newest first, grouped by the month of a date of theirs (by default, when they were last edited), the months
 * named in `locale` (`I18n.locale()`).
 */
export function groupByMonth<T extends { edited: string }>(
  notes: T[],
  locale: string,
  now = new Date(),
  dateOf: (note: T) => string = (note) => note.edited,
): MonthGroup<T>[] {
  const groups: MonthGroup<T>[] = [];
  for (const note of notes) {
    const date = new Date(dateOf(note));
    const label = date.toLocaleDateString(locale, {
      month: 'long',
      ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
    });
    const last = groups.at(-1);
    if (last?.label === label) {
      last.items.push(note);
    } else {
      groups.push({ label, items: [note] });
    }
  }
  return groups;
}

/**
 * The board's order once its shown cards were rearranged (`arranged`, as the masonry reports them): the cards take
 * the order values they already held between them, so the notes that are not shown keep their place in the order.
 */
export function rearrange(arranged: ArtBoardItem[]): { item: ArtBoardItem; order: number }[] {
  const slots = arranged.map((item) => item.gridPosition.order ?? 0).sort((a, b) => a - b);
  return arranged.map((item, index) => ({ item, order: slots[index] }));
}
