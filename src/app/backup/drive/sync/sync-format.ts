/**
 * The file a computer keeps in Google Drive for the others: everything it has, and what it knows of how it came about
 * (replica.ts). It is described in the README ("Syncing with Google Drive"): change both together. Like the backup file
 * it is text, one JSON record a line, compressed with gzip, and it is not trusted when it is read.
 *
 * A record left out, or one that cannot be read, changes nothing: only a record that says so deletes something.
 */
import { parsePlans } from '../../../plan/plan';
import { parseWorkspace } from '../../../workspace/workspace';
import {
  isDate,
  isId,
  isObject,
  Json,
  packLines,
  parseLine,
  parseNote,
  readLines,
  unpacked,
} from '../../backup-format';
import { withoutDeviceFields } from '../../backup-format';
import { Clock, Entry, entryKey, EntryKey, idOf, kindOf, Mark, Replica, settled, Value, valueHash } from './replica';

export const SYNC_FORMAT = 'noteme-sync';

/** Goes up with any change an older Noteme would lose something by not knowing: it then leaves the file unread. */
export const SYNC_VERSION = 1;

/** The most text read, in characters: far above any real file, and below what the worker can hold. */
const MAX_SIZE = 256 * 1024 * 1024;

/** Why a file is not read: a newer Noteme made it, or it is damaged, or not whole. */
export class SyncFileError extends Error {
  constructor(readonly reason: 'newer' | 'unreadable') {
    super(`Sync file: ${reason}`);
  }
}

const markOf = ({ clock, at }: Mark) => ({ clock, at });

async function* syncLines(replica: Replica): AsyncGenerator<string> {
  yield JSON.stringify({ format: SYNC_FORMAT, version: SYNC_VERSION });
  let records = 0;
  for (const [key, entry] of settled(replica)) {
    const [kind, id] = [kindOf(key), idOf(key)];
    if (kind === 'card') {
      // With its note's words.
      continue;
    }
    const { value } = entry;
    const card = kind === 'text' && value ? replica.get(entryKey('card', id)) : undefined;
    if (kind === 'text' && value && !card?.value) {
      continue;
    }
    records++;
    yield JSON.stringify(
      !value
        ? { type: 'deleted', kind, id, was: entry.was, ...markOf(entry) }
        : card
          ? {
              type: 'note',
              card: withoutDeviceFields(card.value!),
              text: withoutDeviceFields(value),
              marks: { card: markOf(card), text: markOf(entry) },
            }
          : { type: kind, [kind]: withoutDeviceFields(value), ...markOf(entry) },
    );
  }
  yield JSON.stringify({ type: 'end', records });
}

export const writeSyncFile = (replica: Replica): Promise<Blob> => packLines(syncLines(replica));

/** Read a file. Every value is checked as those of a backup are. */
export async function readSyncFile(file: Blob, maxSize = MAX_SIZE): Promise<Replica> {
  const source = readLines(await unpacked(file), maxSize);
  const replica: Replica = new Map();
  let isWhole = false;
  try {
    const { value: first } = await source.next();
    const header = first ? parseLine(first) : undefined;
    const version = header?.['version'];
    if (header?.['format'] !== SYNC_FORMAT || !Number.isInteger(version)) {
      throw new SyncFileError('unreadable');
    }
    if ((version as number) > SYNC_VERSION) {
      throw new SyncFileError('newer');
    }
    let records = 0;
    for await (const line of source) {
      const record = line === undefined ? undefined : parseLine(line);
      if (record?.['type'] === 'end') {
        isWhole = record['records'] === records;
        break;
      }
      records++;
      for (const [key, entry] of record ? entriesOf(record) : []) {
        replica.set(key, entry);
      }
    }
  } finally {
    void source.return(undefined);
  }
  if (!isWhole) {
    throw new SyncFileError('unreadable');
  }
  return replica;
}

function entriesOf(record: Json): [EntryKey, Entry][] {
  const { type } = record;
  if (type === 'note') {
    const marks = isObject(record['marks']) ? record['marks'] : {};
    const [card, text] = [parseMark(marks['card']), parseMark(marks['text'])];
    const note = card && text && parseNote(record, new Date(Math.min(text.at, Date.now())).toISOString());
    return note
      ? [
          [entryKey('text', note.card.id), { ...text, ...valued(note.text) }],
          [entryKey('card', note.card.id), { ...card, ...valued(note.card) }],
        ]
      : [];
  }
  const mark = parseMark(record);
  if (!mark) {
    return [];
  }
  switch (type) {
    case 'plan': {
      const [plan] = parsePlans({ items: [record['plan']] });
      return plan && isId(plan.id) ? [[entryKey('plan', plan.id), { ...mark, ...valued(plan) }]] : [];
    }
    case 'workspace': {
      const workspace = parseWorkspace(record['workspace']);
      return workspace && isId(workspace.id) && isDate(workspace.modifiedDate)
        ? [[entryKey('workspace', workspace.id), { ...mark, ...valued(workspace) }]]
        : [];
    }
    case 'deleted': {
      const { kind, id, was } = record;
      return (kind === 'text' || kind === 'plan') && isId(id)
        ? [[entryKey(kind, id), { ...mark, hash: null, ...(typeof was === 'string' ? { was } : {}) }]]
        : [];
    }
    default:
      return [];
  }
}

const valued = (value: Value) => ({ value, hash: valueHash(value) });

const isTime = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 8.64e15;

/** A clock names computers by ids of Noteme's: nothing else is one. */
function parseMark(value: unknown): Pick<Mark, 'clock' | 'at'> | undefined {
  if (!isObject(value) || !isTime(value['at']) || !isObject(value['clock'])) {
    return undefined;
  }
  const clock = Object.entries(value['clock']);
  return clock.length > 0 &&
    clock.length <= 1000 &&
    clock.every(([who, at]) => /^[a-z0-9-]{1,64}$/i.test(who) && isTime(at))
    ? { at: value['at'], clock: Object.fromEntries(clock) as Clock }
    : undefined;
}
