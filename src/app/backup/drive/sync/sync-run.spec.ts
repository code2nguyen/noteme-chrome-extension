import { describe, expect, it } from 'vitest';

import { ExtensionId } from '../../../extension-id';
import type { PlanItem } from '../../../plan/plan';
import {
  artBoardArtBoardItemIdsKey,
  artBoardItemIdsKey,
  PLAN_KEY,
  SYNC_RETRY_PREFIX,
  workspaceKey,
} from '../../../services/storage-keys';
import { ArtBoardItem, DEFAULT_BOARD_ID, ItemData } from '../../../store/models';
import { DataType } from '../../../store/models/data-type';
import { DriveError, DriveFile, DriveFileKind } from '../drive-client';
import { packLines, unpacked } from '../../backup-format';
import { DRIVE_LEDGER_KEY, SyncContext, SyncDrive, syncOnce, SyncResult, sumOf, WRITING_TIME } from './sync-run';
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
  files = (kind: DriveFileKind): Promise<DriveFile[]> =>
    this.ask(`list ${kind}`, () =>
      [...this.saved]
        .filter(([, file]) => file.kind === kind)
        .map(([id, { properties, sum }]) => ({ id, properties, ...(sum ? { sum } : {}) })),
    );
  has = (id: string) => this.ask('has', () => this.saved.has(id));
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

  constructor(
    readonly drive: FakeDrive,
    readonly profileOf: SyncContext['profileOf'] = () => undefined,
  ) {}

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
        alone: (change) => change(),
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
      profileOf: this.profileOf,
      isOn: async () => this.isOn,
      many,
    });
  }

  read<T>(key: string): T | null {
    return JSON.parse(this.records.get(key) ?? 'null');
  }
  private save(key: string, value: object): void {
    this.records.set(key, JSON.stringify(Array.isArray(value) ? value : { ...value, sourceId: 'tab', trust: 'local' }));
  }
  private list(key: string, id: string, isOn: boolean): void {
    const others = (this.read<string[]>(key) ?? []).filter((other) => other !== id);
    this.save(key, isOn ? [...others, id] : others);
  }

  text = (id: string) => this.read<ItemData>(`ITEM_DATA__${id}`);
  card = (id: string) => this.read<ArtBoardItem>(`ART_BOARD_ITEM__${id}`);
  notes = () => (this.read<string[]>(ALL) ?? []).slice().sort();
  board = () => (this.read<string[]>(BOARD) ?? []).slice().sort();
  words = () => this.notes().map((id) => String(this.text(id)?.data));

  write(id: string, words: string): void {
    const date = iso(++this.now);
    this.save(`ITEM_DATA__${id}`, {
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
    this.save(`ART_BOARD_ITEM__${id}`, {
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
  remove(id: string): void {
    this.records.delete(`ART_BOARD_ITEM__${id}`);
    this.records.delete(`ITEM_DATA__${id}`);
    this.list(ALL, id, false);
    this.list(BOARD, id, false);
  }
  plan(plans: PlanItem[]): void {
    this.save(PLAN_KEY, { items: plans });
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
  it('brings the notes with their place, archive, plans and workspaces, and tells Chrome’s sync', async () => {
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
    expect(b.records.get(`${SYNC_RETRY_PREFIX}ITEM_DATA__1`)).toBe('1');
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

  it('names Chrome’s profile for what Chrome syncs', async () => {
    const drive = new FakeDrive();
    const profileOf = (record: string) => (record.startsWith('ITEM_DATA__') ? 'profile' : undefined);
    const [a, b] = [new Computer(drive, profileOf), new Computer(drive, profileOf)];
    a.write('1', 'half');
    await settle([a, b]);
    b.now = a.now + 1000;
    b.write('1', 'half a');
    // It came to the other computer through Chrome, which syncs first.
    a.records.set('ITEM_DATA__1', b.records.get('ITEM_DATA__1')!);
    a.now = b.now;
    await a.sync();
    b.write('1', 'half a sentence');
    await settle([b, a]);
    expect([a.words(), b.words()]).toEqual([['half a sentence'], ['half a sentence']]);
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
  for (let seed = 1; seed <= 100; seed++) {
    const random = numbers(seed);
    const { all, drive } = computers(2 + random(2));
    all.forEach((computer) => (computer.now += random(600_000)));
    const written = new Set<string>();
    const seen = new Set<string>();
    let step = 0;
    const act = (one: Computer) => {
      const id = one.notes()[random(Math.max(one.notes().length, 1))];
      const action = random(6);
      step++;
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
      one.write(id && action > 0 ? id : `note-${step}`, `words ${step}`);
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
      // Within the lock nothing changes the lists, but the worker can be stopped.
      one.onStorage = () => stops && strike();
      await one.sync('delete').catch((error: unknown) => {
        if (!(error instanceof Stopped)) throw error;
      });
      drive.onRequest = one.onStorage = () => undefined;
    }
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
