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
import {
  Card,
  Clock,
  Entry,
  entryKey,
  EntryKey,
  idOf,
  kindOf,
  Mark,
  MAX_PAST,
  Place,
  Replica,
  settled,
  splitCard,
  Value,
  valueHash,
  wholeCard,
} from './replica';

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

const markOf = ({ clock, at, past }: Mark) => ({ clock, at, ...(past ? { past } : {}) });

async function* syncLines(replica: Replica): AsyncGenerator<string> {
  yield JSON.stringify({ format: SYNC_FORMAT, version: SYNC_VERSION });
  let records = 0;
  for (const [key, entry] of settled(replica)) {
    const [kind, id] = [kindOf(key), idOf(key)];
    if (kind === 'card' || kind === 'place') {
      // With its note's words.
      continue;
    }
    const { value } = entry;
    const card = kind === 'text' && value ? replica.get(entryKey('card', id)) : undefined;
    if (kind === 'text' && value && !card?.value) {
      continue;
    }
    const place = card && replica.get(entryKey('place', id));
    records++;
    yield JSON.stringify(
      !value
        ? { type: 'deleted', kind, id, ...markOf(entry) }
        : card
          ? {
              type: 'note',
              card: withoutDeviceFields(wholeCard(card.value as Card, place?.value as Place | undefined)),
              text: withoutDeviceFields(value),
              marks: { card: markOf(card), place: markOf(place ?? card), text: markOf(entry) },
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
    const [card, place, text] = ['card', 'place', 'text'].map((kind) => parseMark(marks[kind]));
    const note = card && place && text && parseNote(record, pastDate(text));
    if (!note) {
      return [];
    }
    const { id } = note.card;
    const [cardValue, placeValue] = splitCard(note.card);
    return [
      [entryKey('text', id), { ...text, ...valued(note.text) }],
      [entryKey('card', id), { ...card, ...valued(cardValue) }],
      [entryKey('place', id), { ...place, ...valued(placeValue) }],
    ];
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
      if (!workspace || !isId(workspace.id)) {
        return [];
      }
      // One made by a computer whose clock is ahead is a workspace all the same.
      const modifiedDate = isDate(workspace.modifiedDate) ? workspace.modifiedDate : pastDate(mark);
      return [[entryKey('workspace', workspace.id), { ...mark, ...valued({ ...workspace, modifiedDate }) }]];
    }
    case 'deleted': {
      const { kind, id } = record;
      return (kind === 'text' || kind === 'plan') && isId(id) ? [[entryKey(kind, id), { ...mark, hash: null }]] : [];
    }
    default:
      return [];
  }
}

const valued = (value: Value) => ({ value, hash: valueHash(value) });

/** The date of a version, or now when that is still to come. */
const pastDate = ({ at }: Pick<Mark, 'at'>) => new Date(Math.min(at, Date.now())).toISOString();

const isTime = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 8.64e15;

/** A clock names computers by ids of Noteme's: nothing else is one. */
function parseMark(value: unknown): Omit<Mark, 'hash'> | undefined {
  if (!isObject(value) || !isTime(value['at']) || !isObject(value['clock'])) {
    return undefined;
  }
  const clock = Object.entries(value['clock']);
  const past = Array.isArray(value['past'])
    ? value['past'].filter((hash) => typeof hash === 'string' && /^[0-9a-f]{12}$/.test(hash)).slice(-MAX_PAST)
    : [];
  return clock.length > 0 &&
    clock.length <= 1000 &&
    clock.every(([who, at]) => /^[a-z0-9-]{1,64}$/i.test(who) && isTime(at))
    ? { at: value['at'], clock: Object.fromEntries(clock) as Clock, ...(past.length > 0 ? { past } : {}) }
    : undefined;
}
