/**
 * The address bar (manifest `omnibox`): "nm", a space, then words searches the notes; "nm + words" adds them as a note.
 * Pure functions, run by the worker: the notes as chrome.storage.local holds them, read the way the app reads them,
 * each match as a row, and the records a note added from there is written as.
 */
import Fuse from 'fuse.js';

import { kindOf, shortKindKey } from '../app/board/older-notes';
import { ExtensionId, FULL_SCREEN } from '../app/extension-id';
import { untitledKey } from '../app/i18n/kinds';
import type { Language } from '../app/i18n/language';
import { message } from '../app/i18n/messages';
import { latestNotePaper, noteDefaultProperties } from '../app/note-config';
import { isSupportedNote, normalizeArtBoardItem, normalizeItemData } from '../app/services/migration';
import { noteLabel, SEARCH_OPTIONS, SearchDocument, searchNotes, toSearchDocument } from '../app/services/search-index';
import {
  ART_BOARD_ITEM_PREFIX,
  artBoardArtBoardItemIdsKey,
  artBoardItemIdsKey,
  ITEM_DATA_PREFIX,
  SYNC_RETRY_PREFIX,
  WORKER_SOURCE_ID,
  WORKSPACE_PREFIX,
} from '../app/services/storage-keys';
import { IndexableItemTypes } from '../app/services/utils';
import { type ArtBoardItem, DEFAULT_BOARD_ID, type ItemData } from '../app/store/models';
import { DataType } from '../app/store/models/data-type';
import {
  DEFAULT_WORKSPACE,
  DEFAULT_WORKSPACE_ID,
  parseWorkspace,
  resolveWorkspaceId,
  Workspace,
  workspaceQuery,
} from '../app/workspace/workspace';

/** Chrome shows a handful of rows under the address bar: the notes found, then the one adding the words as a note. */
export const MAX_SUGGESTIONS = 6;

/** What starts the words to add as a note, a space after it: "nm + buy milk". The same in every language. */
export const ADD_PREFIX = '+';

export interface OmniboxNote extends SearchDocument {
  kind: ReturnType<typeof kindOf>;
  /** Its first line; empty when nothing is written on it. */
  label: string;
  archived: boolean;
  workspaceName?: string;
  /** Where it opens, after `index.html`: a page or a flow full screen, a note on the board, lit up. */
  path: string;
}

function parse(value: unknown): unknown {
  try {
    return typeof value === 'string' && value ? JSON.parse(value) : null;
  } catch {
    return null;
  }
}

/** Workspace records share the worker's local snapshot with the notes. */
function storedWorkspaces(stored: Record<string, unknown>): Workspace[] {
  const workspaces = Object.entries(stored)
    .filter(([key]) => key.startsWith(WORKSPACE_PREFIX))
    .map(([, value]) => parseWorkspace(parse(value)))
    .filter((workspace): workspace is Workspace => !!workspace);
  return workspaces.some((workspace) => workspace.id === DEFAULT_WORKSPACE_ID)
    ? workspaces
    : [DEFAULT_WORKSPACE, ...workspaces];
}

/**
 * Where a note opens. An archived note, list or sheet has no place on the board: the Archive opens on it. Each note
 * has an address of its own, or Chrome would show the rows sharing one as a single row.
 */
export function notePath(item: ArtBoardItem): string {
  const route = FULL_SCREEN[item.extensionId];
  const id = encodeURIComponent(item.id);
  if (route) {
    // My notes is named too: a full screen note leads back to the workspace it was opened with.
    const workspace = encodeURIComponent(item.workspaceId || DEFAULT_WORKSPACE_ID);
    return `#${route}/${id}?${item.boardId ? `workspace=${workspace}` : 'from=archive'}`;
  }
  const workspace = workspaceQuery(item.workspaceId);
  const scope = workspace ? `workspace=${encodeURIComponent(workspace)}` : '';
  return item.boardId ? `#/main-board?show=${id}${scope ? '&' + scope : ''}` : `#/main-board?view=archive&note=${id}`;
}

/**
 * Every note with words in it, from the records of chrome.storage.local (each a JSON string): 2.x notes are read as
 * the app reads them, and a malformed record or a kind Noteme no longer has is left out.
 */
export function omniboxNotes(stored: Record<string, unknown>): OmniboxNote[] {
  const notes: OmniboxNote[] = [];
  const workspaces = storedWorkspaces(stored);
  for (const [key, value] of Object.entries(stored)) {
    if (!key.startsWith(ITEM_DATA_PREFIX)) {
      continue;
    }
    const data = parse(value) as ItemData | null;
    const item = parse(stored[ART_BOARD_ITEM_PREFIX + key.slice(ITEM_DATA_PREFIX.length)]) as ArtBoardItem | null;
    if (!data || typeof data.id !== 'string' || !item || typeof item.id !== 'string') {
      continue;
    }
    const note = normalizeArtBoardItem(item);
    const itemData = normalizeItemData(data);
    if (!isSupportedNote(note) || !IndexableItemTypes.includes(itemData.dataType)) {
      continue;
    }
    const { text, tags } = toSearchDocument(itemData);
    if (!text.trim()) {
      continue;
    }
    const workspaceId = resolveWorkspaceId(note.workspaceId, workspaces);
    const workspaceName = workspaces.find((workspace) => workspace.id === workspaceId)?.name;
    notes.push({
      id: note.id,
      text,
      tags,
      kind: kindOf(note),
      label: noteLabel(text),
      archived: !note.boardId,
      workspaceName: workspaceName || undefined,
      path: notePath({ ...note, workspaceId }),
    });
  }
  return notes;
}

export function omniboxIndex(notes: OmniboxNote[]): Fuse<OmniboxNote> {
  return new Fuse(notes, SEARCH_OPTIONS as ConstructorParameters<typeof Fuse<OmniboxNote>>[1]);
}

/**
 * A row's description is XML to Chrome (`<dim>`, `<match>`): a note's own text must not read as markup, nor hold what
 * XML cannot (a control character, half of a character cut by the label's length), or Chrome refuses every row.
 */
export function escapeXml(text: string): string {
  return text
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
    .replace(
      /[&<>"']/g,
      (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char] ?? char,
    );
}

/** The notes matching the words typed, as rows: each holds the address it opens (`base` is the extension's root). */
export function omniboxSuggestions(
  index: Fuse<OmniboxNote>,
  query: string,
  base: string,
  language: Language,
): { content: string; description: string }[] {
  const text = query.trim();
  if (!text) {
    return [];
  }
  // One row is left for adding the words as a note.
  return searchNotes(index, text, MAX_SUGGESTIONS - 1).map((item) => {
    const label = item.label || message(language, untitledKey(item.kind));
    const kind = message(language, shortKindKey(item.kind));
    const where = [item.workspaceName, item.archived ? message(language, 'common.archive') : undefined]
      .filter(Boolean)
      .map((part) => ` · ${part}`)
      .join('');
    return {
      content: base + item.path,
      description: `${escapeXml(label)} <dim>${escapeXml(kind + where)}</dim>`,
    };
  });
}

/**
 * The address Enter opens: a row picked holds its own (only ever one of this extension's pages); words typed and
 * entered as they are open the board with its search on them.
 */
export function omniboxTarget(text: string, base: string): string {
  if (text.startsWith(base + '#/')) {
    return text;
  }
  const query = text.trim();
  return query ? `${base}#/main-board?search=1&q=${encodeURIComponent(query)}` : `${base}#/main-board?search=1`;
}

/** "+" on its own, then a space or nothing: "+33 6 12" stays words to search for (a phone number). */
const ADD = /^\s*\+(?:\s|$)/;

/**
 * The words to add as a note, when what is typed starts with "+ " (empty for "+" alone: a note to write on the board);
 * undefined when it is words to search for.
 */
export function noteToAdd(text: string): string | undefined {
  return ADD.test(text) ? text.trimStart().slice(ADD_PREFIX.length).trim() : undefined;
}

/** The row adding the words typed as a note: picked, Chrome enters its content, "+ words". */
export function omniboxAddRow(query: string, language: Language): { content: string; description: string } | undefined {
  const text = query.trim();
  if (!text) {
    return undefined;
  }
  return {
    content: `${ADD_PREFIX} ${text}`,
    description: message(language, 'omnibox.add', `<match>${escapeXml(text)}</match>`),
  };
}

function parseIds(value: unknown): string[] {
  const ids = parse(value);
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
}

/**
 * The records of a note added from the address bar or a web page, to write in chrome.storage.local in one go, as the board writes a
 * note it creates (Board.create, ArtBoardItemEffects.createArtBoardItem$): first on the board, on the paper last picked
 * for a note, its text as notepad markdown. Each record is also marked to reach chrome.storage.sync: the worker never
 * syncs, a Noteme tab sends what is marked (ChromeStorageApi.retryRefusedWrites), at once when one is open.
 */
export function newNoteRecords(
  stored: Record<string, unknown>,
  text: string,
  id: string,
  now: string,
): Record<string, string> {
  const cards: ArtBoardItem[] = [];
  for (const [key, value] of Object.entries(stored)) {
    const card = key.startsWith(ART_BOARD_ITEM_PREFIX) ? (parse(value) as ArtBoardItem | null) : null;
    if (card && typeof card.id === 'string') {
      cards.push(normalizeArtBoardItem(card));
    }
  }
  const workspaces = storedWorkspaces(stored);
  const onBoard = cards.filter(
    (card) =>
      card.boardId === DEFAULT_BOARD_ID && resolveWorkspaceId(card.workspaceId, workspaces) === DEFAULT_WORKSPACE_ID,
  );
  const first = onBoard.length > 0 ? Math.min(...onBoard.map((card) => card.gridPosition?.order ?? 0)) : 0;
  const defaults = structuredClone(noteDefaultProperties[ExtensionId.TextNote]);
  // The paper last picked among the notes on the board, as a note made there takes it: never an archived one's.
  const paper = latestNotePaper(onBoard);
  if (paper) {
    defaults.colorIndex = paper.colorIndex;
    for (const key of ['pad', 'paper', 'paperIcon'] as const) {
      if (paper.properties[key] !== undefined) {
        defaults.properties[key] = paper.properties[key];
      }
    }
  }
  const source = { sourceId: WORKER_SOURCE_ID, trust: 'local' };
  const card: ArtBoardItem & typeof source = {
    ...defaults,
    id,
    modifiedDate: now,
    boardId: DEFAULT_BOARD_ID,
    workspaceId: DEFAULT_WORKSPACE_ID,
    gridPosition: { ...defaults.gridPosition, order: first - 1 },
    silent: false,
    ...source,
  };
  const data: ItemData & typeof source = {
    id,
    data: text,
    dataType: DataType.MARKDOWN,
    empty: false,
    createdDate: now,
    modifiedDate: now,
    ...source,
  };
  const boardIdsKey = artBoardArtBoardItemIdsKey(DEFAULT_BOARD_ID);
  const records: Record<string, string> = {
    [ITEM_DATA_PREFIX + id]: JSON.stringify(data),
    [ART_BOARD_ITEM_PREFIX + id]: JSON.stringify(card),
    [boardIdsKey]: JSON.stringify([...parseIds(stored[boardIdsKey]).filter((other) => other !== id), id]),
    [artBoardItemIdsKey()]: JSON.stringify([
      ...parseIds(stored[artBoardItemIdsKey()]).filter((other) => other !== id),
      id,
    ]),
  };
  for (const key of Object.keys(records)) {
    records[SYNC_RETRY_PREFIX + key] = '1';
  }
  return records;
}
