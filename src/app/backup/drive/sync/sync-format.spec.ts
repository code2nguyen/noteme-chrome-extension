import { describe, expect, it } from 'vitest';

import { ExtensionId } from '../../../extension-id';
import { DEFAULT_BOARD_ID } from '../../../store/models';
import { DataType } from '../../../store/models/data-type';
import { Entry, entryKey, EntryKey, Replica, Value, valueHash } from './replica';
import { readSyncFile, SyncFileError, writeSyncFile } from './sync-format';

const DATE = '2026-12-01T12:00:00.000Z';
const mark = { clock: { a: 5 }, at: 5 };
const entry = (value: object): Entry => ({ value: value as Value, hash: valueHash(value as Value), ...mark });
const text = {
  id: '1',
  data: 'words',
  dataType: DataType.MARKDOWN,
  empty: false,
  createdDate: DATE,
  modifiedDate: DATE,
};
const card = {
  ...{ id: '1', extensionId: ExtensionId.TextNote, boardId: DEFAULT_BOARD_ID, colorIndex: 0 },
  ...{ properties: {}, modifiedDate: DATE },
};

const file = (...records: object[]) =>
  new Blob([
    [{ format: 'noteme-sync', version: 1 }, ...records, { type: 'end', records: records.length }]
      .map((record) => JSON.stringify(record))
      .join('\n'),
  ]);
const note = (change: object = {}) => ({ type: 'note', card, text, marks: { card: mark, text: mark }, ...change });

describe('the file a computer keeps for the others', () => {
  it('is read as it was written, without what belongs to the computer', async () => {
    const replica: Replica = new Map<EntryKey, Entry>([
      [entryKey('text', '1'), entry({ ...text, sourceId: 'tab', trust: 'local' })],
      [entryKey('card', '1'), entry(card)],
      [entryKey('text', '2'), { hash: null, was: 'before', ...mark }],
      [entryKey('card', '2'), entry({ ...card, id: '2' })],
      [entryKey('plan', 'p'), entry({ id: 'p', title: 'Dentist', date: '2026-12-24' })],
    ]);
    const read = await readSyncFile(await writeSyncFile(replica));
    expect(read.get(entryKey('text', '1'))).toEqual(entry(text));
    expect([...read.keys()].sort()).toEqual(['card 1', 'plan p', 'text 1', 'text 2']);
    expect(read.get(entryKey('text', '2'))).toEqual({ hash: null, was: 'before', ...mark });
  });

  it.each([
    ['a clock that is not one', { marks: { card: mark, text: { clock: { a: 'x' }, at: 5 } } }],
    ['a clock without anyone', { marks: { card: mark, text: { clock: {}, at: 5 } } }],
    [
      'a computer’s name that is a trap',
      { marks: { card: mark, text: { clock: JSON.parse('{"__proto__":9}'), at: 5 } } },
    ],
    ['no marks', { marks: undefined }],
    ['words of another note', { text: { ...text, id: '9' } }],
    ['words of no known kind', { text: { ...text, dataType: 'script' } }],
  ])('leaves a note with %s, and takes the others', async (_, change) => {
    const other = note({ card: { ...card, id: '3' }, text: { ...text, id: '3' } });
    expect([...(await readSyncFile(file(note(change), other))).keys()]).toEqual(['text 3', 'card 3']);
  });

  it('is refused when it is newer, cut short, or something else', async () => {
    const reason = (content: Blob) =>
      readSyncFile(content).then(
        () => 'read',
        (error: SyncFileError) => error.reason,
      );
    expect(await reason(new Blob(['{"format":"noteme-sync","version":2}\n']))).toBe('newer');
    expect(await reason(file(note()).slice(0, 400))).toBe('unreadable');
    expect(await reason(new Blob(['{"format":"noteme-backup","version":1}\n']))).toBe('unreadable');
    expect(await reason(new Blob([]))).toBe('unreadable');
    expect(await reason(file(note()))).toBe('read');
  });
});
