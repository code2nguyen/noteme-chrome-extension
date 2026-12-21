import { describe, expect, it } from 'vitest';
import '../app/i18n/messages/all';
import {
  escapeXml,
  MAX_SUGGESTIONS,
  newNoteRecords,
  noteToAdd,
  omniboxAddRow,
  omniboxIndex,
  omniboxNotes,
  omniboxSuggestions,
  omniboxTarget,
} from './omnibox';

const BASE = 'chrome-extension://abc/index.html';
const dates = { createdDate: '2026-03-01T10:00:00.000Z', modifiedDate: '2026-03-01T10:00:00.000Z' };
const record = (value: unknown) => JSON.stringify(value);
const card = (id: string, extensionId: string, onBoard = true) =>
  record({ id, extensionId, ...(onBoard ? { boardId: 'defaultArtBoard' } : {}), properties: {}, ...dates });

const stored: Record<string, unknown> = {
  ART_BOARD_ITEM__note: card('note', 'ntm-text-note-element'),
  ITEM_DATA__note: record({
    id: 'note',
    dataType: 'markdown',
    empty: false,
    data: '- [ ] oat **milk**\neggs',
    ...dates,
  }),
  ART_BOARD_ITEM__page: card('page', 'ntm-page', false),
  ITEM_DATA__page: record({
    id: 'page',
    dataType: 'page',
    empty: false,
    data: '# Itinerary\nLisbon <then> Porto',
    properties: { title: 'Trip & plans' },
    ...dates,
  }),
  ART_BOARD_ITEM__list: card('list', 'ntm-todo-list', false),
  ITEM_DATA__list: record({
    id: 'list',
    dataType: 'todo',
    empty: false,
    data: '[]',
    properties: { title: 'Chores' },
    ...dates,
  }),
  // 2.x: a Quill note, and a code note Noteme no longer has.
  ART_BOARD_ITEM__quill: card('quill', 'ntm-text-note-element'),
  ITEM_DATA__quill: {
    id: 'quill',
    dataType: 'delta',
    empty: false,
    data: { ops: [{ insert: 'Old milk note\n' }] },
    ...dates,
  },
  ART_BOARD_ITEM__code: card('code', 'ntm-code-note-element'),
  ITEM_DATA__code: record({ id: 'code', dataType: 'text', empty: false, data: 'milk()', ...dates }),
  // Nothing written, no card, and a record that is not JSON.
  ART_BOARD_ITEM__empty: card('empty', 'ntm-text-note-element'),
  ITEM_DATA__empty: record({ id: 'empty', dataType: 'NA', empty: true, data: null, ...dates }),
  ITEM_DATA__orphan: record({ id: 'orphan', dataType: 'markdown', empty: false, data: 'milk', ...dates }),
  ART_BOARD_ITEM__broken: card('broken', 'ntm-text-note-element'),
  ITEM_DATA__broken: '{not json',
  PLAN__ITEMS: record({ items: [] }),
};

describe('omniboxNotes', () => {
  const notes = omniboxNotes(stored);
  const byId = Object.fromEntries(notes.map((note) => [note.id, note]));

  it('reads the notes with words in them, and leaves the rest out', () => {
    expect(Object.keys(byId).sort()).toEqual(['list', 'note', 'page']);
  });

  it('labels a note by its first line, as text', () => {
    expect(byId['note']).toMatchObject({ kind: 'Note', label: 'oat milk', archived: false });
    expect(byId['page']).toMatchObject({ kind: 'Page', label: 'Trip & plans', archived: true });
  });

  it('opens a page full screen, a note on the board and an archived list in the Archive', () => {
    expect(byId['note'].path).toBe('#/main-board?show=note');
    expect(byId['page'].path).toBe('#/page/page?from=archive');
    expect(byId['list'].path).toBe('#/main-board?view=archive&note=list');
  });

  it('reads a 2.x Quill note stored as an object, as the app does', () => {
    const legacy = { ...stored, ITEM_DATA__quill: record(stored['ITEM_DATA__quill']) };
    expect(omniboxNotes(legacy).find((note) => note.id === 'quill')).toMatchObject({ label: 'Old milk note' });
  });
});

describe('omniboxSuggestions', () => {
  const index = omniboxIndex(omniboxNotes(stored));

  it('finds a word anywhere in a note and holds the address it opens', () => {
    expect(omniboxSuggestions(index, 'porto', BASE, 'en')).toEqual([
      { content: `${BASE}#/page/page?from=archive`, description: 'Trip &amp; plans <dim>Paper · Archive</dim>' },
    ]);
  });

  it('says the kind in the language', () => {
    expect(omniboxSuggestions(index, 'milk', BASE, 'fr')[0].description).toBe('oat milk <dim>Note</dim>');
  });

  it('shows a named workspace and opens its board, with a safe fallback after deletion', () => {
    const work = { id: 'work', name: 'Work', icon: 'work', color: 'blue', modifiedDate: dates.modifiedDate };
    const records = {
      ...stored,
      WORKSPACE__work: record(work),
      ART_BOARD_ITEM__note: record({ ...JSON.parse(stored.ART_BOARD_ITEM__note as string), workspaceId: 'work' }),
    };
    const index = omniboxIndex(omniboxNotes(records));
    expect(omniboxSuggestions(index, 'milk', BASE, 'en')[0]).toMatchObject({
      content: `${BASE}#/main-board?show=note&workspace=work`,
      description: 'oat milk <dim>Note · Work</dim>',
    });
    const deleted = omniboxIndex(omniboxNotes({ ...records, WORKSPACE__work: record({ ...work, deleted: true }) }));
    expect(omniboxSuggestions(deleted, 'milk', BASE, 'en')[0].content).toBe(`${BASE}#/main-board?show=note`);
  });

  it('has nothing for no words, or words no note holds', () => {
    expect(omniboxSuggestions(index, '  ', BASE, 'en')).toEqual([]);
    expect(omniboxSuggestions(index, 'zeppelin', BASE, 'en')).toEqual([]);
  });
});

describe('escapeXml', () => {
  it('leaves out what XML cannot hold: control characters, and half a character cut by the label', () => {
    expect(escapeXml('a\u0000b\u0008c\u001Fd')).toBe('abcd');
    expect(escapeXml('tab\there')).toBe('tab\there');
    expect(escapeXml('cut \uD83D')).toBe('cut ');
    expect(escapeXml('whole \uD83D\uDE00')).toBe('whole \uD83D\uDE00');
  });

  it('keeps a note from writing markup in its row', () => {
    expect(escapeXml(`<match>a</match> & "b" 'c'`)).toBe(
      '&lt;match&gt;a&lt;/match&gt; &amp; &quot;b&quot; &apos;c&apos;',
    );
  });
});

describe('omniboxTarget', () => {
  it('opens the address of a row picked', () => {
    expect(omniboxTarget(`${BASE}#/page/p1`, BASE)).toBe(`${BASE}#/page/p1`);
  });

  it('searches the board for words entered as they are', () => {
    expect(omniboxTarget(' oat milk & eggs ', BASE)).toBe(`${BASE}#/main-board?search=1&q=oat%20milk%20%26%20eggs`);
    expect(omniboxTarget('  ', BASE)).toBe(`${BASE}#/main-board?search=1`);
  });

  it('never opens another address, typed or pasted', () => {
    expect(omniboxTarget('https://example.com/#/', BASE)).toBe(
      `${BASE}#/main-board?search=1&q=https%3A%2F%2Fexample.com%2F%23%2F`,
    );
    expect(omniboxTarget('javascript:alert(1)', BASE)).toContain(`${BASE}#/main-board?search=1&q=`);
  });
});

describe('noteToAdd', () => {
  it('reads the words after "+" as a note to add', () => {
    expect(noteToAdd('+ buy milk ')).toBe('buy milk');
    expect(noteToAdd('  +\tcall Ana')).toBe('call Ana');
    expect(noteToAdd('+')).toBe('');
    expect(noteToAdd(' + ')).toBe('');
  });

  it('leaves words to search for: a "+" inside them, or one a word starts with', () => {
    expect(noteToAdd('buy milk')).toBeUndefined();
    expect(noteToAdd('c++')).toBeUndefined();
    expect(noteToAdd('+33 6 12 34 56')).toBeUndefined();
    expect(noteToAdd('+call')).toBeUndefined();
  });
});

describe('omniboxAddRow', () => {
  it('adds the words typed, entering them as "+ words"', () => {
    expect(omniboxAddRow(' oat & eggs ', 'en')).toEqual({
      content: '+ oat & eggs',
      description: 'Add a note: <match>oat &amp; eggs</match>',
    });
    expect(omniboxAddRow('lait', 'fr')?.description).toBe('Ajouter une note\u202f: <match>lait</match>');
  });

  it('has no row for no words', () => {
    expect(omniboxAddRow('  ', 'en')).toBeUndefined();
  });

  it('leaves it room under the notes found', () => {
    const many = Object.fromEntries(
      Array.from({ length: 10 }, (_, i) => [
        [`ART_BOARD_ITEM__n${i}`, card(`n${i}`, 'ntm-text-note-element')],
        [`ITEM_DATA__n${i}`, record({ id: `n${i}`, dataType: 'markdown', empty: false, data: `milk ${i}`, ...dates })],
      ]).flat(),
    );
    const found = omniboxSuggestions(omniboxIndex(omniboxNotes(many)), 'milk', BASE, 'en');
    expect(found.length).toBe(MAX_SUGGESTIONS - 1);
  });
});

describe('newNoteRecords', () => {
  const NOW = '2026-12-09T08:00:00.000Z';
  const board = (id: string, order: number, properties: Record<string, unknown> = {}, colorIndex = 0) =>
    record({
      id,
      extensionId: 'ntm-text-note-element',
      boardId: 'defaultArtBoard',
      gridPosition: { order, rows: 10, screenColumns: { Large: 3, Medium: 3, Small: 3, XSmall: 1 } },
      colorIndex,
      properties,
      ...dates,
    });
  const existing: Record<string, unknown> = {
    ART_BOARD_ITEM__a: board('a', -3),
    ART_BOARD_ITEM__b: board('b', 2, { pad: 'notebook', paper: 'grid', paperModifiedDate: '2026-11-01' }, 2),
    ART_BOARD_ITEM__gone: record({ id: 'gone', extensionId: 'ntm-text-note-element', properties: {}, ...dates }),
    _ART_BOARD__ART_BOARD_ITEM_IDS__defaultArtBoard: record(['a', 'b']),
    _ART_BOARD_ITEM__IDS: record(['a', 'b', 'gone']),
  };
  const records = newNoteRecords(existing, 'buy **milk**', 'new', NOW);
  const parsed = (key: string) => JSON.parse(records[key]) as Record<string, unknown>;

  it('puts the note first on the board, on the paper last picked', () => {
    expect(parsed('ART_BOARD_ITEM__new')).toMatchObject({
      id: 'new',
      extensionId: 'ntm-text-note-element',
      boardId: 'defaultArtBoard',
      gridPosition: { order: -4, rows: 10 },
      colorIndex: 2,
      properties: { pad: 'notebook', paper: 'grid' },
      modifiedDate: NOW,
    });
  });

  it('writes the words as notepad markdown', () => {
    expect(parsed('ITEM_DATA__new')).toMatchObject({
      id: 'new',
      data: 'buy **milk**',
      dataType: 'markdown',
      empty: false,
      createdDate: NOW,
      modifiedDate: NOW,
    });
  });

  it('adds it to the board and to every note', () => {
    expect(parsed('_ART_BOARD__ART_BOARD_ITEM_IDS__defaultArtBoard')).toEqual(['a', 'b', 'new']);
    expect(parsed('_ART_BOARD_ITEM__IDS')).toEqual(['a', 'b', 'gone', 'new']);
  });

  it('writes as this device, not as a tab, and marks each record for a tab to sync', () => {
    for (const key of ['ART_BOARD_ITEM__new', 'ITEM_DATA__new']) {
      expect(parsed(key)).toMatchObject({ sourceId: 'worker', trust: 'local' });
    }
    expect(
      Object.keys(records)
        .filter((key) => key.startsWith('SYNC__RETRY__'))
        .sort(),
    ).toEqual([
      'SYNC__RETRY__ART_BOARD_ITEM__new',
      'SYNC__RETRY__ITEM_DATA__new',
      'SYNC__RETRY___ART_BOARD_ITEM__IDS',
      'SYNC__RETRY___ART_BOARD__ART_BOARD_ITEM_IDS__defaultArtBoard',
    ]);
  });

  it('starts a blank memo first in an empty Noteme', () => {
    const fresh = newNoteRecords({}, 'hello', 'one', NOW);
    expect(JSON.parse(fresh['ART_BOARD_ITEM__one'])).toMatchObject({
      gridPosition: { order: -1 },
      colorIndex: 0,
      properties: { pad: 'memo', paper: 'blank' },
    });
    expect(JSON.parse(fresh['_ART_BOARD__ART_BOARD_ITEM_IDS__defaultArtBoard'])).toEqual(['one']);
  });
});
