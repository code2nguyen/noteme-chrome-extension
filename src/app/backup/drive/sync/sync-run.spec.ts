import { describe, expect, it } from 'vitest';

import { ExtensionId } from '../../../extension-id';
import type { PlanItem } from '../../../plan/plan';
import { artBoardArtBoardItemIdsKey, artBoardItemIdsKey, PLAN_KEY, workspaceKey } from '../../../services/storage-keys';
import { ArtBoardItem, DEFAULT_BOARD_ID, ItemData } from '../../../store/models';
import { DataType } from '../../../store/models/data-type';
import { DriveError, DriveFile, DriveFileKind } from '../drive-client';
import { packLines, unpacked } from '../../backup-format';
import { DRIVE_LEDGER_KEY, SyncDrive, syncOnce, SyncResult, sumOf, WRITING_TIME } from './sync-run';
import type { DriveSyncCommand } from './sync-state';

const PICTURE = '0b6f7f5e-2f8e-4a4f-9d55-6f1c1a4e2b10';
const START = Date.parse('2026-12-01T12:00:00.000Z');
const BOARD = artBoardArtBoardItemIdsKey(DEFAULT_BOARD_ID);
const ALL = artBoardItemIdsKey();
const iso = (at: number) => new Date(at).toISOString();

class Stopped extends Error {}

class FakeDrive implements SyncDrive {
  readonly saved = new Map<
    string,
    { kind: DriveFileKind; content: Blob; properties: Record<string, string>; sum?: string }
  >();
  requests: string[] = [];
  /** Called before each request, and once it is done: throws to stop there. */
  onRequest: (request: string, isDone: boolean) => void = () => undefined;
  /** Whether a list shows the files as they were at the one before, as Google's may. */
  isLate: () => boolean = () => false;
  private before: DriveFile[] = [];

  private async ask<T>(request: string, answer: () => T): Promise<T> {
    this.requests.push(request);
    this.onRequest(request, false);
    const result = answer();
    this.onRequest(request, true);
    return result;
  }
  private get(id: string) {
    const file = this.saved.get(id);
    if (!file) throw new DriveError('gone');
    return file;
  }
  private describe = (id: string): DriveFile => {
    const { properties, sum } = this.get(id);
    return { id, properties, ...(sum ? { sum } : {}) };
  };
  files = (kind: DriveFileKind): Promise<DriveFile[]> =>
    this.ask(`list ${kind}`, () => {
      const files = [...this.saved.keys()].filter((id) => this.get(id).kind === kind).map(this.describe);
      if (kind !== 'sync') return files;
      const answer = this.isLate() ? this.before : files;
      this.before = files;
      return answer;
    });
  look = (id: string) => this.ask('look', () => (this.saved.has(id) ? this.describe(id) : undefined));
  read = (id: string) => this.ask('read', () => this.get(id).content);
  put = (kind: DriveFileKind, content: Blob, _name: string, properties: Record<string, string>, id?: string) =>
    this.ask(`put ${kind}`, () => {
      if (id) this.get(id);
      const saved = id ?? `file-${this.saved.size}-${kind}`;
      this.saved.set(saved, { kind, content, properties });
      return saved;
    });
}

let ids = 0;

/** A computer with Noteme: its storage as Chrome holds it, its pictures, and what is done on its board. */
class Computer {
  readonly records = new Map<string, string>();
  readonly pictures = new Map<string, Blob>();
  now = START;
  isOn = true;
  /** Called at each read and write of the storage. */
  onStorage: (what: 'get' | 'set' | 'remove') => void = () => undefined;
  /** Words typed in a tab and not saved yet, by note. */
  readonly typed = new Map<string, string>();
  /** The worker has the lock for writing alone: a tab may begin to type, and saves what it typed after that. */
  isAlone = false;
  /** The tabs show what the worker wrote. */
  isShown = true;

  constructor(readonly drive: FakeDrive) {}

  sync(many?: DriveSyncCommand['many']): Promise<SyncResult> {
    this.now += WRITING_TIME;
    const { records, pictures } = this;
    return syncOnce({
      storage: {
        get: async (keys) => {
          this.onStorage('get');
          return Object.fromEntries([...records].filter(([key]) => !keys || keys.includes(key)));
        },
        set: async (changes) => {
          this.onStorage('set');
          Object.entries(changes).forEach(([key, value]) => records.set(key, value));
        },
        remove: async (keys) => {
          this.onStorage('remove');
          keys.forEach((key) => records.delete(key));
        },
        alone: async (change) => {
          const isQuiet = this.typed.size === 0;
          this.isAlone = isQuiet;
          this.isShown = false;
          const hasBegun = async () => {
            this.isShown = true;
            return this.typed.size > 0;
          };
          try {
            return await change({ isQuiet, hasBegun });
          } finally {
            this.isAlone = false;
            this.isShown = true;
          }
        },
      },
      pictures: {
        ids: async () => new Set(pictures.keys()),
        read: async (id) => pictures.get(id),
        add: async (id, picture) => void pictures.set(id, picture),
      },
      drive: this.drive,
      now: () => this.now,
      newId: () => `id-${++ids}`,
      system: 'macOS',
      isOn: async () => this.isOn,
      many,
    });
  }

  read<T>(key: string): T | null {
    return JSON.parse(this.records.get(key) ?? 'null');
  }
  private store(key: string, value: object): void {
    this.records.set(key, JSON.stringify(Array.isArray(value) ? value : { ...value, sourceId: 'tab', trust: 'local' }));
  }
  private list(key: string, id: string, isOn: boolean): void {
    const others = (this.read<string[]>(key) ?? []).filter((other) => other !== id);
    this.store(key, isOn ? [...others, id] : others);
  }

  text = (id: string) => this.read<ItemData>(`ITEM_DATA__${id}`);
  card = (id: string) => this.read<ArtBoardItem>(`ART_BOARD_ITEM__${id}`);
  notes = () => (this.read<string[]>(ALL) ?? []).slice().sort();
  board = () => (this.read<string[]>(BOARD) ?? []).slice().sort();
  words = () => this.notes().map((id) => String(this.text(id)?.data));

  write(id: string, words: string): void {
    const date = iso(++this.now);
    this.store(`ITEM_DATA__${id}`, {
      ...{ id, data: words, dataType: DataType.MARKDOWN, empty: false },
      ...{ createdDate: this.text(id)?.createdDate ?? date, modifiedDate: date },
    });
    if (!this.card(id)) {
      this.change(id, { boardId: DEFAULT_BOARD_ID });
      this.list(ALL, id, true);
      this.list(BOARD, id, true);
    }
  }
  change(id: string, card: Partial<ArtBoardItem>): void {
    this.store(`ART_BOARD_ITEM__${id}`, {
      ...{ id, extensionId: ExtensionId.TextNote, colorIndex: 0, properties: {}, gridPosition: { order: 1 } },
      ...this.card(id),
      ...card,
      modifiedDate: iso(++this.now),
      silent: true,
    });
  }
  archive(id: string): void {
    this.change(id, { boardId: undefined, archivedDate: iso(this.now) });
    this.list(BOARD, id, false);
  }
  /** What a tab does with the words typed. Those of a note deleted meanwhile are dropped. */
  save(): string[] {
    const saved = [...this.typed].filter(([id]) => this.card(id));
    this.typed.clear();
    saved.forEach(([id, words]) => this.write(id, words));
    return saved.map(([, words]) => words);
  }
  remove(id: string): void {
    this.typed.delete(id);
    this.records.delete(`ART_BOARD_ITEM__${id}`);
    this.records.delete(`ITEM_DATA__${id}`);
    this.list(ALL, id, false);
    this.list(BOARD, id, false);
  }
  plan(plans: PlanItem[]): void {
    this.store(PLAN_KEY, { items: plans });
  }
  plans = () => (this.read<{ items: PlanItem[] }>(PLAN_KEY)?.items ?? []).map(({ title }) => title).sort();
}

function computers(count = 2): { drive: FakeDrive; all: Computer[] } {
  const drive = new FakeDrive();
  return { drive, all: Array.from({ length: count }, () => new Computer(drive)) };
}

async function settle(all: Computer[]): Promise<void> {
  for (let round = 0; round < 6; round++) {
    for (const computer of all) {
      await computer.sync();
    }
  }
}

describe('a sync with Google Drive', () => {
  it('brings the notes with their place, archive, plans and workspaces', async () => {
    const { all } = computers();
    const [a, b] = all;
    a.write('1', 'on the board');
    a.write('2', 'archived');
    a.archive('2');
    a.plan([{ id: 'p', title: 'Dentist', date: '2026-12-24' }]);
    const workspace = {
      id: 'w',
      name: 'Work',
      icon: 'work',
      color: 'blue',
      createdDate: iso(START),
      modifiedDate: iso(START),
    };
    a.records.set(workspaceKey('w'), JSON.stringify(workspace));
    b.write('3', 'from b');
    await settle(all);
    expect(b.notes()).toEqual(['1', '2', '3']);
    expect([a.board(), b.board()]).toEqual([
      ['1', '3'],
      ['1', '3'],
    ]);
    expect(b.card('2')).toMatchObject({ sourceId: 'worker', trust: 'local', silent: false });
    expect(b.card('1')?.gridPosition).toEqual({ order: 1 });
    expect(b.plans()).toEqual(['Dentist']);
    expect(b.read(workspaceKey('w'))).toMatchObject({ name: 'Work', color: 'blue' });
    // Changed there, and archived.
    b.archive('1');
    b.plan([]);
    await settle(all);
    expect([a.board(), a.notes(), a.plans()]).toEqual([['3'], ['1', '2', '3'], []]);
  });

  it('sends nothing when nothing changed, and reads nothing twice', async () => {
    const { all, drive } = computers();
    all[0].write('1', 'words');
    await settle(all);
    drive.requests = [];
    await settle(all);
    expect(new Set(drive.requests)).toEqual(new Set(['list sync']));
  });

  it('leaves a note being written in alone, and keeps both versions afterwards', async () => {
    const { all } = computers();
    const [a, b] = all;
    a.write('1', 'first');
    await settle(all);
    b.now += 60_000;
    b.write('1', 'by b');
    await b.sync();
    a.write('1', 'by a, half');
    // Written while the sync began.
    a.now -= WRITING_TIME;
    expect((await a.sync()).again).toBe(true);
    expect(a.words()).toEqual(['by a, half']);
    a.write('1', 'by a, done');
    await settle(all);
    expect(a.words().sort()).toEqual(['by a, done', 'by b']);
    expect(b.words().sort()).toEqual(a.words().sort());
  });

  it('does not write over what a tab saves while it runs', async () => {
    const { all, drive } = computers();
    const [a, b] = all;
    a.write('1', 'first');
    await settle(all);
    b.write('1', 'by b');
    b.write('2', 'new');
    await b.sync();
    drive.onRequest = (request, isDone) => {
      if (request === 'read' && isDone) {
        drive.onRequest = () => undefined;
        a.write('1', 'typed meanwhile');
        a.write('3', 'made meanwhile');
        a.now += WRITING_TIME;
      }
    };
    await a.sync();
    expect(a.words()).toEqual(['typed meanwhile', 'new', 'made meanwhile']);
    await settle(all);
    expect(b.words().sort()).toEqual(['by b', 'made meanwhile', 'new', 'typed meanwhile']);
    expect(a.notes()).toEqual(b.notes());
  });

  it('asks before telling the others that most notes are gone', async () => {
    const { all } = computers();
    const [a, b] = all;
    ['1', '2', '3', '4', '5', '6'].forEach((id) => a.write(id, `words ${id}`));
    await settle(all);
    ['1', '2', '3', '4', '5'].forEach((id) => a.remove(id));
    expect(await a.sync()).toMatchObject({ problem: 'many', many: 5 });
    await b.sync();
    expect(b.notes()).toHaveLength(6);
    expect(await a.sync('keep')).toEqual({ again: false });
    expect([a.notes().length, a.board().length]).toEqual([6, 6]);
    ['1', '2', '3', '4', '5'].forEach((id) => a.remove(id));
    expect(await a.sync('delete')).toEqual({ again: false });
    await settle(all);
    expect(b.words()).toEqual(['words 6']);
  });

  it('gives back words that were lost here, from its own file when no other computer has them', async () => {
    const { all } = computers(1);
    const [a] = all;
    a.write('1', 'only here');
    await a.sync();
    a.records.set('ITEM_DATA__1', '{"id":"1","da');
    await a.sync();
    expect(a.words()).toEqual(['only here']);
  });

  it('starts again without deleting anything when the storage was emptied', async () => {
    const { all } = computers();
    const [a, b] = all;
    a.write('1', 'words');
    await settle(all);
    a.records.clear();
    await settle(all);
    expect([a.words(), b.words()]).toEqual([['words'], ['words']]);
  });

  it('deletes nothing in the Drive of another account, nor when its file was deleted', async () => {
    const { all, drive } = computers();
    const [a, b] = all;
    a.write('1', 'words');
    a.write('2', 'more words');
    await settle(all);
    drive.saved.clear();
    a.remove('1');
    await settle(all);
    expect([a.notes(), b.notes()]).toEqual([
      ['1', '2'],
      ['1', '2'],
    ]);
  });

  it('knows a copied profile for another computer', async () => {
    const { all, drive } = computers();
    const [a] = all;
    a.write('1', 'first');
    await settle(all);
    const copy = new Computer(drive);
    a.records.forEach((value, key) => copy.records.set(key, value));
    copy.now = a.now;
    a.write('1', 'by the first');
    copy.now += 50;
    copy.write('1', 'by its copy');
    await a.sync();
    await copy.sync();
    await settle([a, copy, ...all]);
    expect(copy.words().sort()).toEqual(['by its copy', 'by the first']);
    expect(a.words().sort()).toEqual(copy.words().sort());
    const device = (computer: Computer) => computer.read<{ device: string }>(DRIVE_LEDGER_KEY)!.device;
    expect(device(copy)).not.toBe(device(a));
  });

  it('exchanges the pictures of the notes, once', async () => {
    const { all, drive } = computers();
    const [a, b] = all;
    a.pictures.set(PICTURE, new Blob(['pixels'], { type: 'image/png' }));
    a.pictures.set('not shown', new Blob(['other'], { type: 'image/png' }));
    a.write('1', `![](noteme-image:${PICTURE})`);
    await settle(all);
    expect([...b.pictures.keys()]).toEqual([PICTURE]);
    expect(drive.requests.filter((request) => request === 'put picture')).toHaveLength(1);
  });

  it('does not read a file another program changed, whose computer saves it again', async () => {
    const { all, drive } = computers();
    const [a, b] = all;
    a.write('1', 'words');
    await settle(all);
    a.write('2', 'more words');
    await a.sync();
    // Every note deleted, by someone who claims to have seen the last version of each.
    const [id, file] = [...drive.saved][0];
    const lines = (await new Response(await unpacked(file.content)).text())
      .split('\n')
      .map((line) => (line ? JSON.parse(line) : undefined))
      .map((record) => {
        const { clock, at } = record?.marks?.text ?? {};
        return record?.type === 'note'
          ? { type: 'deleted', kind: 'text', id: record.card.id, clock: { ...clock, evil: 1 }, at }
          : record;
      });
    const content = new Blob([lines.map((record) => (record ? JSON.stringify(record) : '')).join('\n')]);
    drive.saved.set(id, { ...file, content, sum: 'of the changed content' });
    expect((await b.sync()).problem).toBe('other');
    expect(b.words()).toEqual(['words']);
    await settle(all);
    expect([a.words(), b.words()]).toEqual([
      ['words', 'more words'],
      ['words', 'more words'],
    ]);
  });

  it('leaves the file of a newer Noteme, and syncs with the others', async () => {
    const { all, drive } = computers();
    async function* lines() {
      yield JSON.stringify({ format: 'noteme-sync', version: 99 });
    }
    const content = await packLines(lines());
    const sum = await sumOf(content);
    drive.saved.set('newer', { kind: 'sync', content, properties: { device: 'x', run: '1', sum } });
    all[0].write('1', 'words');
    await settle(all);
    expect(all[1].words()).toEqual(['words']);
    expect((await all[1].sync()).problem).toBe('newer');
  });

  it('writes nothing once it is switched off', async () => {
    const { all, drive } = computers();
    all[0].write('1', 'words');
    await all[0].sync();
    all[1].isOn = false;
    all[1].write('2', 'stays here');
    await all[1].sync();
    expect([all[1].notes(), drive.saved.size]).toEqual([['2'], 1]);
  });

  it('writes in no note while a tab has words it has not saved, and keeps both afterwards', async () => {
    const { all } = computers();
    const [a, b] = all;
    a.write('1', 'first');
    a.write('2', 'other');
    await settle(all);
    b.write('1', 'by b');
    b.remove('2');
    b.plan([{ id: 'p', title: 'Dentist', date: '2026-12-24' }]);
    await b.sync();
    a.typed.set('1', 'first, typed by a');
    expect((await a.sync()).again).toBe(true);
    expect(a.words()).toEqual(['first', 'other']);
    // What no tab types in comes all the same.
    expect(a.plans()).toEqual(['Dentist']);
    a.save();
    await settle(all);
    for (const { words } of all) {
      expect(words().sort()).toEqual(['by b', 'first, typed by a']);
    }
  });

  it('keeps both versions when someone begins to type as a note is written', async () => {
    let begun = 0;
    for (let at = 0; at < 8; at++) {
      const { all } = computers();
      const [a, b] = all;
      a.write('1', 'first');
      await settle(all);
      b.write('1', 'by b');
      await b.sync();
      let call = 0;
      a.onStorage = () => {
        if (call++ === at && !a.isShown) a.typed.set('1', 'first, typed by a');
      };
      await a.sync();
      a.onStorage = () => undefined;
      if (a.typed.size === 0) continue;
      begun++;
      a.save();
      await settle(all);
      expect(a.words().sort(), `at ${at}`).toEqual(['by b', 'first, typed by a']);
      expect(b.words().sort(), `at ${at}`).toEqual(a.words().sort());
    }
    expect(begun).toBeGreaterThan(1);
  });

  it('takes what it wrote itself before it was stopped for no version of its own', async () => {
    const { all } = computers();
    const [a, b] = all;
    a.write('1', 'v1');
    await settle(all);
    b.write('1', 'v2');
    await b.sync();
    let sets = 0;
    a.onStorage = (what) => {
      if (what === 'set' && sets++ === 1) throw new Stopped();
    };
    await expect(a.sync()).rejects.toThrow(Stopped);
    a.onStorage = () => undefined;
    expect(a.words()).toEqual(['v2']);
    b.write('1', 'v3');
    await b.sync();
    await settle(all);
    expect(a.words()).toEqual(['v3']);
  });

  it('leaves a note made during the first sync on the board', async () => {
    const { all, drive } = computers();
    const [a, b] = all;
    a.write('1', 'one');
    await a.sync();
    drive.onRequest = (request, isDone) => {
      if (request === 'read' && isDone) {
        drive.onRequest = () => undefined;
        b.write('2', 'made meanwhile');
      }
    };
    await b.sync();
    expect([b.notes(), b.board()]).toEqual([
      ['1', '2'],
      ['1', '2'],
    ]);
  });

  it.each([
    ['cannot be read', '{"items":[{"id":"1","ti'],
    ['is gone', undefined],
    ['has one that cannot be read', '{"items":[{"id":"1","title":"1","date":"soon"}]}'],
  ])('gives the plans back when their record %s', async (_, record) => {
    const { all } = computers();
    const [a, b] = all;
    a.plan(['1', '2'].map((id) => ({ id, title: id, date: '2026-12-24' })));
    await settle(all);
    if (record) {
      a.records.set(PLAN_KEY, record);
    } else {
      a.records.delete(PLAN_KEY);
    }
    await settle(all);
    // The second one is not on the last of these lists: someone took it off.
    const plans = record?.endsWith('}') ? ['1'] : ['1', '2'];
    expect([a.plans(), b.plans()]).toEqual([plans, plans]);
  });

  it('keeps its file when answers are lost, one after the other, and when the list of files is late', async () => {
    const { all, drive } = computers(1);
    const [a] = all;
    const device = () => a.read<{ device: string }>(DRIVE_LEDGER_KEY)!.device;
    a.write('1', 'words');
    await a.sync();
    const name = device();
    // As it was before the file was made.
    drive.isLate = () => true;
    a.write('1', 'more words');
    await a.sync();
    drive.isLate = () => false;
    for (let turn = 0; turn < 6; turn++) {
      a.write('1', `words ${turn}`);
      let isSent = false;
      drive.onRequest = (request, isDone) => {
        // Saved and never heard of, or never sent.
        if (request === 'put sync' && isDone === (turn % 2 === 0) && !isSent) {
          isSent = true;
          throw new DriveError('offline');
        }
      };
      await expect(a.sync()).rejects.toThrow(DriveError);
      drive.onRequest = () => undefined;
    }
    drive.isLate = () => true;
    for (let turn = 0; turn < 6; turn++) {
      a.write('1', `more words ${turn}`);
      await a.sync();
    }
    expect([drive.saved.size, device()]).toEqual([1, name]);
  });

  it('reads a file saved again between the list and the reading', async () => {
    const { all, drive } = computers();
    const [a, b] = all;
    a.write('1', 'one');
    await settle(all);
    a.write('1', 'two');
    await a.sync();
    a.write('1', 'three');
    const { read } = drive;
    drive.read = async (id) => {
      drive.read = read;
      await a.sync();
      return read(id);
    };
    expect(await b.sync()).toEqual({ again: false });
    expect(b.words()).toEqual(['three']);
  });

  it.each([1, 2])(
    'brings the notes back once nobody types any more, and asks only once (%i computers)',
    async (count) => {
      const { all } = computers(count);
      const [a] = all;
      const ids = ['1', '2', '3', '4', '5', '6'];
      ids.forEach((id) => a.write(id, `words ${id}`));
      await settle(all);
      ids.slice(0, 5).forEach((id) => a.remove(id));
      a.typed.set('6', 'typing');
      expect((await a.sync('keep')).again).toBe(true);
      a.save();
      expect(await a.sync()).toEqual({ again: false });
      expect(a.words()).toEqual(['words 1', 'words 2', 'words 3', 'words 4', 'words 5', 'typing']);
      // Another time is another question.
      ids.slice(0, 5).forEach((id) => a.remove(id));
      expect(await a.sync()).toMatchObject({ problem: 'many' });
      a.typed.set('6', 'typing again');
      await a.sync('delete');
      a.save();
      expect(await a.sync()).toEqual({ again: false });
      await settle(all);
      all.forEach((one) => expect(one.words()).toEqual(['typing again']));
    },
  );

  it('gives back words that were lost here while someone types', async () => {
    const { all } = computers(1);
    const [a] = all;
    a.write('1', 'only here');
    a.write('2', 'other');
    await a.sync();
    a.records.set('ITEM_DATA__1', '{"id":"1","da');
    a.typed.set('2', 'typing');
    await a.sync();
    a.save();
    await a.sync();
    expect(a.words()).toEqual(['only here', 'typing']);
  });

  it('keeps a plan a backup brought back after it was deleted', async () => {
    const { all } = computers();
    const [a, b] = all;
    const plan = { id: 'p', title: 'Dentist', date: '2026-12-24' };
    a.plan([plan]);
    await settle(all);
    a.plan([]);
    await settle(all);
    expect(b.plans()).toEqual([]);
    a.plan([plan]);
    await settle(all);
    expect([a.plans(), b.plans()]).toEqual([['Dentist'], ['Dentist']]);
    // On a computer that joins.
    a.plan([]);
    await settle(all);
    const c = new Computer(a.drive);
    c.plan([plan]);
    await settle([...all, c]);
    expect([a.plans(), b.plans(), c.plans()]).toEqual([['Dentist'], ['Dentist'], ['Dentist']]);
  });

  it('loses no words of a copied profile that could not tell them', async () => {
    const { all, drive } = computers(1);
    const [a] = all;
    a.write('1', 'first');
    await a.sync();
    const copy = new Computer(drive);
    a.records.forEach((value, key) => copy.records.set(key, value));
    copy.now = a.now;
    copy.write('1', 'by its copy');
    drive.onRequest = (request) => {
      if (request === 'put sync') throw new DriveError('offline');
    };
    await expect(copy.sync()).rejects.toThrow(DriveError);
    drive.onRequest = () => undefined;
    a.now = copy.now + 60_000;
    a.write('1', 'by the first');
    await a.sync();
    await settle([copy, a]);
    expect(a.words().sort()).toEqual(['by its copy', 'by the first']);
    expect(copy.words().sort()).toEqual(a.words().sort());
  });

  it('keeps its file however long Drive was full', async () => {
    const { all, drive } = computers(1);
    const [a] = all;
    a.write('1', 'words');
    await a.sync();
    drive.onRequest = (request) => {
      if (request === 'put sync') throw new DriveError('full');
    };
    for (let turn = 0; turn < 15; turn++) {
      a.write('1', `words ${turn}`);
      await expect(a.sync()).rejects.toThrow(DriveError);
    }
    drive.onRequest = () => undefined;
    await a.sync();
    expect(drive.saved.size).toBe(1);
  });

  it('takes no picture another program put in the place of one, and sends that again', async () => {
    const { all, drive } = computers();
    const [a, b] = all;
    const picture = new Blob(['pixels'], { type: 'image/png' });
    a.pictures.set(PICTURE, picture);
    a.write('1', `![](noteme-image:${PICTURE})`);
    await a.sync();
    const [id, file] = [...drive.saved].find(([, { kind }]) => kind === 'picture')!;
    drive.saved.set(id, { ...file, content: new Blob(['other'], { type: 'image/png' }), sum: 'of the other' });
    await b.sync();
    expect(b.pictures.size).toBe(0);
    await a.sync();
    // They are looked at once a day.
    expect(await drive.saved.get(id)!.content.text()).toBe('other');
    a.now += 25 * 60 * 60 * 1000;
    await a.sync();
    await b.sync();
    expect(await b.pictures.get(PICTURE)?.text()).toBe('pixels');
  });
});

function numbers(seed: number) {
  return (below: number) => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % below;
  };
}

it('loses nothing wherever Chrome stops the worker, whatever the tabs do meanwhile', async () => {
  // The last one is a history that once lost words: saved while the sync spoke to Drive.
  for (const seed of [...Array.from({ length: 100 }, (_, i) => i + 1), 6193]) {
    const random = numbers(seed);
    const { all, drive } = computers(2 + random(2));
    all.forEach((computer) => (computer.now += random(600_000)));
    const written = new Set<string>();
    const seen = new Set<string>();
    let step = 0;
    // What the tabs show: a tab that begins to type while the worker writes does it in the note as it was.
    let shown = new Map<string, string>();
    const save = (one: Computer) => one.save().forEach((words) => written.add(words));
    const act = (one: Computer) => {
      const id = one.notes()[random(Math.max(one.notes().length, 1))];
      const action = one.isAlone ? 6 : random(8);
      step++;
      if (action === 7) {
        save(one);
        return;
      }
      if (action === 6) {
        const before = one.isShown ? id && String(one.text(id)?.data) : shown.get(id);
        if (before) {
          seen.add(before);
          one.typed.set(id, `words ${step}`);
        }
        return;
      }
      if (action > 3 && id) {
        one.change(id, { colorIndex: step });
        return;
      }
      if (id && action > 0) {
        seen.add(String(one.text(id)!.data));
      }
      if (id && action === 1 && one.notes().length > 3) {
        one.remove(id);
        return;
      }
      written.add(`words ${step}`);
      const note = id && action > 0 ? id : `note-${step}`;
      one.typed.delete(note);
      one.write(note, `words ${step}`);
    };
    for (let turn = 0; turn < 40; turn++) {
      const one = all[random(all.length)];
      if (random(2) === 0) {
        act(one);
        continue;
      }
      // Somewhere in the sync, or not at all: it stops there, or a tab changes something.
      let countdown = random(24);
      const stops = random(2) === 0;
      const strike = () => {
        if (countdown-- === 0) {
          if (stops) throw new Stopped();
          act(one);
        }
      };
      drive.onRequest = strike;
      drive.isLate = () => random(5) === 0;
      one.onStorage = () => {
        if (one.isShown) shown = new Map(one.notes().map((id) => [id, String(one.text(id)?.data)]));
        // Within the locks nothing changes the lists, but someone can begin to type, or the worker be stopped.
        if (stops || one.isAlone) strike();
      };
      await one.sync('delete').catch((error: unknown) => {
        if (!(error instanceof Stopped)) throw error;
      });
      drive.onRequest = one.onStorage = () => undefined;
      if (random(2) === 0) save(one);
    }
    drive.isLate = () => false;
    all.forEach(save);
    await settle(all);
    const [first, ...others] = all;
    for (const other of others) {
      expect([other.notes(), other.board()], `seed ${seed}`).toEqual([first.notes(), first.board()]);
      expect(other.words(), `seed ${seed}`).toEqual(first.words());
    }
    const left = new Set(first.words());
    expect(
      [...written].filter((words) => !seen.has(words) && !left.has(words)),
      `seed ${seed}`,
    ).toEqual([]);
  }
}, 30_000);
