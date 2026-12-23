/**
 * One sync with Google Drive: read what the other computers have there, merge it with what is here, write what changes,
 * and say in Drive what this computer has now. Framework-free: the storage, the pictures and Drive are given, so that
 * the tests run whole computers without Chrome or Google.
 *
 * It can be stopped at any point (Chrome stops the worker as it likes) and goes on the next time: what is done twice
 * changes nothing.
 */
import { MAX_IMAGE_BYTES } from '../../../services/image-refs';
import { ART_BOARD_ITEM_PREFIX, PLAN_KEY } from '../../../services/storage-keys';
import type { ArtBoardItem, ItemData } from '../../../store/models';
import { noteImages } from '../../backup-format';
import { DriveError, DriveFile, DriveFileKind } from '../drive-client';
import {
  changesFor,
  Changes,
  dropDoubles,
  EntryKey,
  entryKey,
  fingerprint,
  goneNotes,
  Holdings,
  idOf,
  kindOf,
  Ledger,
  ledgerOf,
  Mark,
  merge,
  observe,
  Replica,
  Value,
} from './replica';
import { readSyncFile, SyncFileError, writeSyncFile } from './sync-format';
import { holdingsOf, parseRecord, rawOf, recordsFor, recordsOf, Stored, unlisted } from './sync-records';
import type { DriveSyncCommand, DriveSyncStatus } from './sync-state';

/** What this computer remembers of its syncs, in chrome.storage.local. Only the worker writes it. */
export const DRIVE_LEDGER_KEY = 'DEVICE__DRIVE_LEDGER';

/**
 * A note changed less than this ago is being written in, in ms. It waits for the next sync, whole: half a sentence is not
 * a version of it, to be told to the others or kept in the Archive.
 */
export const WRITING_TIME = 5_000;

/** This many notes gone at once, and more than half of them, is asked about before it is told to the others. */
const MANY = 5;

export interface SyncStorage {
  /** These records, or all of them. */
  get(keys: string[] | null): Promise<Stored>;
  /** Writes in one go. */
  set(records: Record<string, string>): Promise<void>;
  /** Removes the records here, and from Chrome's sync where it is on. */
  remove(keys: string[]): Promise<void>;
  /** Runs a change of the notes' lists and of the plans while no tab changes them. */
  alone<T>(change: () => Promise<T>): Promise<T>;
}

export interface SyncPictures {
  ids(): Promise<ReadonlySet<string>>;
  read(id: string): Promise<Blob | undefined>;
  add(id: string, picture: Blob): Promise<void>;
}

/** Drive, as DriveClient gives it. */
export interface SyncDrive {
  files(kind: DriveFileKind): Promise<DriveFile[]>;
  has(id: string): Promise<boolean>;
  read(id: string): Promise<Blob>;
  put(
    kind: DriveFileKind,
    content: Blob,
    name: string,
    properties: Record<string, string>,
    id?: string,
  ): Promise<string>;
}

export interface SyncContext {
  storage: SyncStorage;
  pictures: SyncPictures;
  drive: SyncDrive;
  now: () => number;
  newId: () => string;
  /** The computer's system, for the file's name: "macOS". */
  system: string;
  /**
   * Whose changes those of a record are (replica.ts): the Chrome profile's when Chrome's sync carries it, or undefined
   * for this computer's.
   */
  profileOf: (record: string, stored: Stored) => string | undefined;
  /** Whether it is still switched on: asked again before anything is written, here or there. */
  isOn: () => Promise<boolean>;
  /** The user's answer about many notes gone. */
  many?: DriveSyncCommand['many'];
}

interface Memory {
  /** Who this computer is to the others. */
  device: string;
  /** Its file in Drive, and which saving of it was the last (`next`: one that was under way). */
  file?: { id: string; run: string; next?: string };
  /** The files of the others, by id, and which saving of them was read. */
  seen: Record<string, string>;
  /** What its file says (replica.ts, fingerprint). */
  said?: string;
  /** The pictures known to be in Drive. */
  pictures: string[];
  ledger: Ledger;
}

export type SyncResult = Pick<DriveSyncStatus, 'problem' | 'many'> & {
  /** Something was left for the next sync, which should come soon. */
  again: boolean;
};

export async function syncOnce(context: SyncContext): Promise<SyncResult> {
  return new SyncRun(context).run();
}

class SyncRun {
  private memory!: Memory;
  private problem?: SyncResult['problem'];
  /** Files of the others read in this run. */
  private readonly read: Record<string, string> = {};

  constructor(private readonly context: SyncContext) {}

  async run(): Promise<SyncResult> {
    const { drive, storage } = this.context;
    this.memory = parseMemory((await storage.get([DRIVE_LEDGER_KEY]))[DRIVE_LEDGER_KEY], this.context.newId);
    const files = await drive.files('sync');
    await this.recognise(files);

    const stored = await storage.get(null);
    const { ledger } = this.memory;
    const { here, unread } = holdingsOf(stored, ledger);
    const gone = goneNotes(ledger, here).filter((id) => !unread.includes(id));
    const known = [...ledger].filter(([key, { hash }]) => kindOf(key) === 'text' && hash !== null).length;
    if (gone.length >= MANY && gone.length > known / 2 && this.context.many !== 'delete') {
      if (this.context.many !== 'keep') {
        return { problem: 'many', many: gone.length, again: false };
      }
      unread.push(...gone);
    }
    // Lost here, not deleted: as if this computer never had them, the others give them back, or its own file does.
    for (const id of unread) {
      ledger.delete(entryKey('text', id));
      ledger.delete(entryKey('card', id));
    }
    const isOwnNeeded = unread.length > 0;

    const writing = this.beingWritten(here);
    const observed = without(observe(ledger, here, this.observing(stored)), writing);
    const theirs = (await this.readOthers(files, isOwnNeeded)).map((replica) => without(replica, writing));
    const merged = dropDoubles(theirs.reduce(merge, observed), this.observing(stored));
    if (!(await this.context.isOn())) {
      return { again: false };
    }
    const { replica, left } = await this.write(stored, here, observed, merged, writing);
    if (writing.size === 0) {
      await this.publish(replica, files);
    }
    await this.exchangePictures(replica);
    return { ...(this.problem ? { problem: this.problem } : {}), again: left };
  }

  private beingWritten(here: Holdings): ReadonlySet<string> {
    const now = this.context.now();
    return new Set(
      [...here].flatMap(([key, value]) => {
        const age = kindOf(key) === 'text' ? now - Date.parse((value as ItemData).modifiedDate) : Infinity;
        return age >= 0 && age < WRITING_TIME ? [idOf(key)] : [];
      }),
    );
  }

  private observing(stored: Stored) {
    return {
      now: this.context.now(),
      who: (key: EntryKey, value: Value | undefined) => {
        const record = recordsOf(key)[kindOf(key) === 'card' ? 1 : 0];
        return (value && kindOf(key) !== 'plan' && this.context.profileOf(record, stored)) || this.memory.device;
      },
    };
  }

  /**
   * Whether the file this computer remembers is still its own. Another one that goes by the same name (a profile that
   * was copied) would have saved it since: this computer then takes a new name, and the file is another's to it. A file
   * that is gone was deleted by the user, or is in the Drive of another account: nothing is remembered of it, so that
   * nothing is taken for deleted there.
   */
  private async recognise(files: DriveFile[]): Promise<void> {
    const { file } = this.memory;
    if (!file) {
      return;
    }
    const found = files.find(({ id }) => id === file.id);
    if (found) {
      if (![file.run, file.next].includes(found.properties['run'])) {
        this.memory = { ...this.memory, device: this.context.newId(), file: undefined, said: undefined };
      }
    } else if (!(await this.context.drive.has(file.id))) {
      this.memory = emptyMemory(this.context.newId());
    }
  }

  /**
   * The files of the other computers that were saved since they were last read, or all of them, with this one's. One
   * whose content is not what its computer saved was changed by another program: it could delete every note.
   */
  private async readOthers(files: DriveFile[], all: boolean): Promise<Replica[]> {
    const { file: own, seen } = this.memory;
    const replicas: Replica[] = [];
    for (const { id, properties } of files) {
      const run = properties['run'] ?? '';
      if (!all && (id === own?.id || (run && seen[id] === run))) {
        continue;
      }
      try {
        const content = await this.context.drive.read(id);
        if ((await sumOf(content)) !== properties['sum']) {
          throw new SyncFileError('unreadable');
        }
        replicas.push(await readSyncFile(content));
        this.read[id] = run;
      } catch (error) {
        if (error instanceof SyncFileError) {
          // The others are still worth reading. This one is tried again each time.
          this.problem = error.reason === 'newer' ? 'newer' : (this.problem ?? 'other');
        } else if (!(error instanceof DriveError && error.reason === 'gone')) {
          throw error;
        }
      }
    }
    return replicas;
  }

  /**
   * Write what was merged. A note being written in, or changed since it was read, is left as it is, and so is what is
   * remembered of it: the next sync compares again.
   */
  private write(
    stored: Stored,
    here: Holdings,
    observed: Replica,
    merged: Replica,
    writing: ReadonlySet<string>,
  ): Promise<{ replica: Replica; left: boolean }> {
    const { storage } = this.context;
    return storage.alone(async () => {
      const wanted = changesFor(here, merged);
      const touched = [...wanted.set.keys(), ...wanted.remove];
      const current = touched.length > 0 ? await storage.get([...new Set(touched.flatMap(recordsOf))]) : {};
      const isChanged = (key: EntryKey) => rawOf(key, stored) !== rawOf(key, current);
      const left = new Set(touched.filter(isChanged).flatMap(entriesOfSame));
      const replica: Replica = new Map(merged);
      for (const key of left) {
        const before = observed.get(key);
        if (before) {
          replica.set(key, before);
        } else {
          replica.delete(key);
        }
      }
      const changes: Changes = {
        set: new Map([...wanted.set].filter(([key]) => !left.has(key))),
        remove: wanted.remove.filter((key) => !left.has(key)),
      };
      const before = [...this.memory.ledger].filter(([key]) => isOfNote(key) && writing.has(idOf(key)));
      this.memory.ledger = new Map([...ledgerOf(replica), ...before]);
      const isLeft = left.size > 0 || writing.size > 0;
      if (!isLeft) {
        Object.assign(this.memory.seen, this.read);
      }
      // The lists of notes and the plans as they are now: a tab may have added one.
      const lists = Object.keys(stored).filter((key) => key.startsWith('_ART_BOARD'));
      const listed = await storage.get([...lists, PLAN_KEY]);
      // A sync that was stopped may have left a note on no list, where nothing shows it. One deleted since stays so.
      const alive = [...replica.keys()].flatMap((key) =>
        kindOf(key) === 'card' && here.has(key) && !left.has(key) ? [here.get(key) as ArtBoardItem] : [],
      );
      const lost = unlisted(alive, listed);
      const still = await storage.get(lost.map(({ id }) => ART_BOARD_ITEM_PREFIX + id));
      const relisted = lost.flatMap(({ id }) => (parseRecord(still[ART_BOARD_ITEM_PREFIX + id]) as ArtBoardItem) ?? []);
      const gone = new Set(changes.remove.map(idOf));
      const { set, remove } = recordsFor(
        changes,
        listed,
        relisted.filter(({ id }) => !gone.has(id) && !changes.set.has(entryKey('card', id))),
      );
      if (remove.length > 0) {
        // Stopped after the first of these, the notes are off the lists and removed the next time; after the second,
        // they are gone, as they are to be.
        await storage.set(set);
        await storage.remove(remove);
        await this.remember();
      } else {
        await storage.set({ ...set, [DRIVE_LEDGER_KEY]: this.remembered() });
      }
      return { replica, left: isLeft };
    });
  }

  /** Save what this computer has in its file, when that says something else. */
  private async publish(replica: Replica, files: DriveFile[]): Promise<void> {
    const { drive, newId, system, isOn } = this.context;
    const said = fingerprint(replica);
    const { file, device } = this.memory;
    const saved = files.find(({ id }) => id === file?.id);
    const isSound = !saved?.sum || saved.sum === saved.properties['sum'];
    if ((file && this.memory.said === said && isSound) || !(await isOn())) {
      return;
    }
    const run = newId();
    // Said before: the file may be saved, and this never hear of it.
    if (file) {
      this.memory.file = { ...file, next: run };
      await this.remember();
    }
    const content = await writeSyncFile(replica);
    const name = `Noteme sync${system ? ` (${system})` : ''}.jsonl.gz`;
    const properties = { device, run, sum: await sumOf(content) };
    // One this computer saved without hearing of it.
    const own = file?.id ?? files.find((found) => found.properties['device'] === device)?.id;
    let id: string;
    try {
      id = await drive.put('sync', content, name, properties, own);
    } catch (error) {
      if (!(own && error instanceof DriveError && error.reason === 'gone')) {
        throw error;
      }
      id = await drive.put('sync', content, name, properties);
    }
    this.memory.file = { id, run };
    this.memory.said = said;
    await this.remember();
  }

  /** The pictures the notes show: those Drive does not have go up, those this computer does not have come down. */
  private async exchangePictures(replica: Replica): Promise<void> {
    const { drive, pictures } = this.context;
    const shown = new Set(
      [...replica].flatMap(([key, { value }]) =>
        kindOf(key) === 'text' && value ? noteImages(value as ItemData) : [],
      ),
    );
    const here = await pictures.ids();
    const inDrive = new Set(this.memory.pictures);
    const missing = [...shown].filter((id) => !here.has(id));
    if (missing.length === 0 && [...shown].every((id) => inDrive.has(id))) {
      return;
    }
    const files = new Map((await drive.files('picture')).map((file) => [file.properties['picture'], file]));
    for (const id of shown) {
      const file = files.get(id);
      if (!here.has(id) && file) {
        const picture = await drive.read(file.id);
        const isSound = (await sumOf(picture)) === file.properties['sum'];
        if (isSound && /^image\/[\w.+-]+$/.test(picture.type) && picture.size <= MAX_IMAGE_BYTES) {
          await pictures.add(id, picture);
        }
      } else if (here.has(id) && !file) {
        const picture = await pictures.read(id);
        if (!picture || !(await this.context.isOn())) {
          continue;
        }
        const properties = { picture: id, sum: await sumOf(picture) };
        files.set(id, { id: await drive.put('picture', picture, 'Noteme picture', properties), properties });
      }
    }
    this.memory.pictures = [...shown].filter((id) => files.has(id));
    await this.remember();
  }

  private remember(): Promise<void> {
    return this.context.storage.set({ [DRIVE_LEDGER_KEY]: this.remembered() });
  }

  private remembered(): string {
    const { ledger, ...memory } = this.memory;
    return JSON.stringify({ ...memory, ledger: [...ledger] });
  }
}

/** The SHA-256 of a file's content, as Drive writes it. */
export async function sumOf(content: Blob): Promise<string> {
  const sum = await crypto.subtle.digest('SHA-256', await content.arrayBuffer());
  return [...new Uint8Array(sum)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** A note's words and its card are left, or changed, together. */
const isOfNote = (key: EntryKey) => ['text', 'card'].includes(kindOf(key));
const entriesOfSame = (key: EntryKey): EntryKey[] =>
  isOfNote(key) ? [entryKey('text', idOf(key)), entryKey('card', idOf(key))] : [key];

const without = (replica: Replica, notes: ReadonlySet<string>): Replica =>
  notes.size === 0 ? replica : new Map([...replica].filter(([key]) => !(isOfNote(key) && notes.has(idOf(key)))));

const emptyMemory = (device: string): Memory => ({ device, seen: {}, pictures: [], ledger: new Map() });

/** What cannot be read is as if nothing was remembered: nothing is then taken for deleted. */
function parseMemory(raw: unknown, newId: () => string): Memory {
  const memory = parseRecord(raw) as (Omit<Memory, 'ledger'> & { ledger: [EntryKey, Mark][] }) | null;
  return typeof memory?.device === 'string' && Array.isArray(memory.ledger)
    ? { ...emptyMemory(memory.device), ...memory, ledger: new Map(memory.ledger) }
    : emptyMemory(newId());
}
