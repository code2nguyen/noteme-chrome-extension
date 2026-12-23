/**
 * One sync with Google Drive: read what the other computers have there, merge it with what is here, write what changes,
 * and say in Drive what this computer has now. Framework-free: the storage, the pictures and Drive are given, so that
 * the tests run whole computers without Chrome or Google.
 *
 * It can be stopped at any point (Chrome stops the worker as it likes) and goes on the next time: what is done twice
 * changes nothing.
 */
import { MAX_IMAGE_BYTES } from '../../../services/image-refs';
import {
  artBoardArtBoardItemIdsKey,
  artBoardItemIdsKey,
  ART_BOARD_ITEM_PREFIX,
  PLAN_KEY,
} from '../../../services/storage-keys';
import type { ArtBoardItem, ItemData } from '../../../store/models';
import { noteImages } from '../../backup-format';
import { DriveError, DriveFile, DriveFileKind } from '../drive-client';
import {
  Card,
  changesFor,
  Changes,
  dropDoubles,
  entriesOfSame,
  EntryKey,
  entryKey,
  fingerprint,
  goneNotes,
  Holdings,
  idOf,
  isOfNote,
  kindOf,
  Ledger,
  ledgerOf,
  renamed,
  Mark,
  merge,
  observe,
  Replica,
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

/** How many savings of its file a computer knows for its own: Drive may be late to show the last ones. */
const RUNS = 10;

/** The pictures in Drive are looked at again after this long, in ms: one may have been deleted there. */
const PICTURES_TIME = 24 * 60 * 60 * 1000;

/** This many notes gone at once, and more than half of them, is asked about before it is told to the others. */
const MANY = 5;

export interface SyncStorage {
  /** These records, or all of them. */
  get(keys: string[] | null): Promise<Stored>;
  /** Writes in one go. */
  set(records: Record<string, string>): Promise<void>;
  remove(keys: string[]): Promise<void>;
  /** Runs a change of the notes' lists and of the plans while no tab changes them, and tells whether someone writes. */
  alone<T>(change: (tabs: SyncTabs) => Promise<T>): Promise<T>;
}

/** What the open tabs are doing (services/writing-lock.ts). */
export interface SyncTabs {
  /** No tab has words it has not saved: a note can be written over. */
  isQuiet: boolean;
  /** Someone began to write since, in a note as it was before the change. */
  hasBegun(): Promise<boolean>;
}

export interface SyncPictures {
  ids(): Promise<ReadonlySet<string>>;
  read(id: string): Promise<Blob | undefined>;
  add(id: string, picture: Blob): Promise<void>;
}

/** Drive, as DriveClient gives it. */
export interface SyncDrive {
  files(kind: DriveFileKind): Promise<DriveFile[]>;
  /** One file, as it is now, when it is still there. */
  look(id: string): Promise<DriveFile | undefined>;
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
  /** Whether it is still switched on: asked again before anything is written, here or there. */
  isOn: () => Promise<boolean>;
  /** The user's answer about many notes gone. */
  many?: DriveSyncCommand['many'];
}

interface Memory {
  /** Who this computer is to the others. */
  device: string;
  /**
   * Its file in Drive, and the savings of it: the one last seen there, then those tried since, of which any may have
   * been the last to go through.
   */
  file?: { id: string; runs: string[] };
  /** The files of the others, by id, and which saving of them was read. */
  seen: Record<string, string>;
  /** What its file says (replica.ts, fingerprint). */
  said?: string;
  /** The pictures known to be in Drive, and when that was looked at, in ms. */
  pictures: string[];
  looked: number;
  /** What the user answered about the notes gone, until it is done. */
  answer?: { many: 'delete' | 'keep'; notes: string[] };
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
    const ledger: Ledger = new Map(this.memory.ledger);
    const { here, unread } = holdingsOf(stored, ledger);
    const gone = goneNotes(ledger, here).filter((id) => !unread.includes(entryKey('text', id)));
    const known = [...ledger].filter(([key, { hash }]) => kindOf(key) === 'text' && hash !== null).length;
    if (this.context.many) {
      this.memory.answer = { many: this.context.many, notes: gone };
      await this.remember();
    }
    const { answer } = this.memory;
    const asked = gone.filter((id) => !answer?.notes.includes(id));
    if (asked.length >= MANY && asked.length > known / 2) {
      return { problem: 'many', many: asked.length, again: false };
    }
    if (answer?.many === 'keep') {
      unread.push(...gone.filter((id) => answer.notes.includes(id)).map((id) => entryKey('text', id)));
    }
    // Lost here, not deleted: as if this computer never had them, the others give them back, or its own file does. It is
    // remembered that they are missing until they are back.
    for (const key of unread) {
      entriesOfSame(key).forEach((same) => ledger.delete(same));
    }
    const isOwnNeeded = unread.length > 0;

    const writing = this.beingWritten(here);
    const context = { now: this.context.now(), device: this.memory.device };
    const observed = without(observe(ledger, here, context), writing);
    const theirs = (await this.readOthers(files, isOwnNeeded)).map((replica) => without(replica, writing));
    const merged = dropDoubles(theirs.reduce(merge, observed), context);
    if (!(await this.context.isOn())) {
      return { again: false };
    }
    const isAllDone = await this.write(stored, here, observed, merged, writing);
    if (isAllDone) {
      await this.publish(merged, files);
    }
    await this.exchangePictures(merged);
    return { ...(this.problem ? { problem: this.problem } : {}), again: !isAllDone };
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

  /**
   * Whether the file this computer remembers is still its own. Another one that goes by the same name (a profile that
   * was copied) would have saved it since: this computer then takes a new name, and the file is another's to it. A file
   * that is gone was deleted by the user, or is in the Drive of another account: nothing is remembered of it, so that
   * nothing is taken for deleted there. The list of files may be late: the file itself decides.
   */
  private async recognise(files: DriveFile[]): Promise<void> {
    const { file } = this.memory;
    if (!file) {
      return;
    }
    const isOwn = (found?: DriveFile) => {
      const run = found?.properties['run'] ?? '';
      if (!file.runs.includes(run)) {
        return false;
      }
      this.memory.file = { ...file, runs: [run, ...file.runs.filter((other) => other !== run)] };
      return true;
    };
    if (isOwn(files.find(({ id }) => id === file.id))) {
      return;
    }
    const found = await this.context.drive.look(file.id);
    if (!found) {
      this.memory = emptyMemory(this.context.newId());
    } else if (!isOwn(found)) {
      // The changes of both have been noted in one name, and may not have been told: it takes its own with it, or the
      // other's later ones would seem to have been made knowing them.
      const device = this.context.newId();
      const ledger: Ledger = new Map(
        [...this.memory.ledger].map(([key, mark]) => [key, renamed(mark, this.memory.device, device)]),
      );
      this.memory = { ...this.memory, device, ledger, file: undefined, said: undefined };
    }
  }

  /**
   * The files of the other computers that were saved since they were last read, or all of them, with this one's. One
   * whose content is not what its computer saved was changed by another program: it could delete every note.
   */
  private async readOthers(files: DriveFile[], all: boolean): Promise<Replica[]> {
    const { file: own, seen } = this.memory;
    const replicas: Replica[] = [];
    for (const listed of files) {
      const { id } = listed;
      const run = listed.properties['run'] ?? '';
      if (!all && (id === own?.id || (run && seen[id] === run))) {
        continue;
      }
      try {
        const { file, content } = await this.readWhole(listed);
        replicas.push(await readSyncFile(content));
        this.read[id] = file.properties['run'] ?? '';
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

  /** A file with what is in it. Its computer may have saved it since it was listed: it is then read once more. */
  private async readWhole(listed: DriveFile): Promise<{ file: DriveFile; content: Blob }> {
    const { drive } = this.context;
    let file = listed;
    for (let attempt = 0; attempt < 2; attempt++) {
      const content = await drive.read(file.id);
      if ((await sumOf(content)) === file.properties['sum']) {
        return { file, content };
      }
      file = (await drive.look(file.id)) ?? file;
    }
    throw new SyncFileError('unreadable');
  }

  /**
   * Write what was merged, and say whether all of it was. A note being written in, or changed since it was read, is
   * left as it is, and so are all notes while a tab has words it has not saved: it would save them over what is written
   * here. What is remembered of what is left stays as it was too, as if there had been no sync: the next one compares
   * again.
   */
  private write(
    stored: Stored,
    here: Holdings,
    observed: Replica,
    merged: Replica,
    writing: ReadonlySet<string>,
  ): Promise<boolean> {
    const { storage } = this.context;
    return storage.alone(async (tabs) => {
      const wanted = changesFor(here, merged);
      // To be written, or remembered as it was read.
      const isNew = ([key, { hash }]: [EntryKey, Mark]) => this.memory.ledger.get(key)?.hash !== hash;
      const touched = [...wanted.set.keys(), ...wanted.remove, ...[...observed].filter(isNew).map(([key]) => key)];
      const cards = [...here, ...wanted.set].flatMap(([key, value]) => (kindOf(key) === 'card' ? [value as Card] : []));
      const lists = new Set([
        artBoardItemIdsKey(),
        ...Object.keys(stored).filter((key) => key.startsWith(artBoardArtBoardItemIdsKey(''))),
        ...cards.flatMap(({ boardId }) => (boardId ? [artBoardArtBoardItemIdsKey(boardId)] : [])),
      ]);
      // As they are now, with the lists of notes and the plans: a tab may have changed one, or added one.
      const current = await storage.get([...new Set([...touched.flatMap(recordsOf), ...lists, PLAN_KEY])]);
      const left = new Set(touched.filter((key) => rawOf(key, stored) !== rawOf(key, current)).flatMap(entriesOfSame));
      const isLeft = (key: EntryKey) => left.has(key) || (isOfNote(key) && (!tabs.isQuiet || writing.has(idOf(key))));
      const changes: Changes = {
        set: new Map([...wanted.set].filter(([key]) => !isLeft(key))),
        remove: wanted.remove.filter((key) => !isLeft(key)),
      };
      // A sync that was stopped may have left a note on no list, where nothing shows it. One deleted since stays so.
      const lost = unlisted(
        [...here].flatMap(([key, value]) =>
          kindOf(key) === 'card' && merged.has(key) && !isLeft(key) ? [value as Card] : [],
        ),
        current,
      );
      const still = await storage.get(lost.map(({ id }) => ART_BOARD_ITEM_PREFIX + id));
      const relisted = lost.flatMap(({ id }) => (parseRecord(still[ART_BOARD_ITEM_PREFIX + id]) as ArtBoardItem) ?? []);
      const gone = new Set(changes.remove.map(idOf));
      const { set, remove } = recordsFor(
        changes,
        current,
        relisted.filter(({ id }) => !gone.has(id) && !changes.set.has(entryKey('card', id))),
      );
      // Remembered last. Stopped before, the next sync finds what it wrote as if it was written here: the same version
      // is not another one (`past` in replica.ts), and a note off the lists is removed then.
      if (Object.keys(set).length > 0) {
        await storage.set(set);
      }
      if (remove.length > 0) {
        await storage.remove(remove);
      }
      const written = [...changes.set.keys(), ...changes.remove].filter(isOfNote);
      if (written.length > 0 && (await tabs.hasBegun())) {
        // Those words were begun in a note as it was before: saved over what was just written, they are another version.
        written.flatMap(entriesOfSame).forEach((key) => left.add(key));
      }
      this.memory.ledger = new Map([
        ...[...ledgerOf(merged)].filter(([key]) => !isLeft(key)),
        ...[...this.memory.ledger].filter(([key]) => isLeft(key)),
      ]);
      const isAllDone = left.size === 0 && writing.size === 0 && tabs.isQuiet;
      if (isAllDone) {
        Object.assign(this.memory.seen, this.read);
        delete this.memory.answer;
      }
      await this.remember();
      return isAllDone;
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
    const [last, ...tried] = file?.runs ?? [];
    const runs = [...(last ? [last] : []), ...tried.slice(2 - RUNS), run];
    // Said before: the file may be saved, and this never hear of it.
    if (file) {
      this.memory.file = { ...file, runs };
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
    this.memory.file = { id, runs };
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
    const now = this.context.now();
    const isFresh = now >= this.memory.looked && now - this.memory.looked < PICTURES_TIME;
    if (isFresh && [...shown].every((id) => here.has(id) && inDrive.has(id))) {
      return;
    }
    const found = await drive.files('picture');
    const files = new Map(found.map((file) => [file.properties['picture'], file]));
    for (const id of shown) {
      const file = files.get(id);
      // Another program put something else in it: a computer that has the picture sends it again.
      const isWhole = !!file && (!file.sum || file.sum === file.properties['sum']);
      if (!here.has(id) && file && isWhole) {
        const picture = await drive.read(file.id);
        const isSound = (await sumOf(picture)) === file.properties['sum'];
        if (isSound && /^image\/[\w.+-]+$/.test(picture.type) && picture.size <= MAX_IMAGE_BYTES) {
          await pictures.add(id, picture);
        }
      } else if (here.has(id) && !isWhole) {
        const picture = await pictures.read(id);
        if (!picture || !(await this.context.isOn())) {
          continue;
        }
        const properties = { picture: id, sum: await sumOf(picture) };
        files.set(id, { id: await drive.put('picture', picture, 'Noteme picture', properties, file?.id), properties });
      }
    }
    this.memory.looked = now;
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

const without = (replica: Replica, notes: ReadonlySet<string>): Replica =>
  notes.size === 0 ? replica : new Map([...replica].filter(([key]) => !(isOfNote(key) && notes.has(idOf(key)))));

const emptyMemory = (device: string): Memory => ({ device, seen: {}, pictures: [], looked: 0, ledger: new Map() });

/** What cannot be read is as if nothing was remembered: nothing is then taken for deleted. */
function parseMemory(raw: unknown, newId: () => string): Memory {
  const memory = parseRecord(raw) as (Omit<Memory, 'ledger'> & { ledger: [EntryKey, Mark][] }) | null;
  return typeof memory?.device === 'string' && Array.isArray(memory.ledger)
    ? { ...emptyMemory(memory.device), ...memory, ledger: new Map(memory.ledger) }
    : emptyMemory(newId());
}
