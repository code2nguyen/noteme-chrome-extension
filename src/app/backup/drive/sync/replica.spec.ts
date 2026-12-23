import { describe, expect, it } from 'vitest';

import { DataType } from '../../../store/models/data-type';
import { ExtensionId } from '../../../extension-id';
import type { ArtBoardItem, ItemData } from '../../../store/models';
import {
  changesFor,
  dropDoubles,
  EntryKey,
  entryKey,
  fingerprint,
  goneNotes,
  hashOf,
  Holdings,
  idOf,
  kindOf,
  Ledger,
  ledgerOf,
  merge,
  observe,
  Replica,
  settled,
  valueHash,
} from './replica';

const iso = (at: number) => new Date(at).toISOString();
const START = Date.parse('2026-12-01T12:00:00.000Z');

/** A computer: what it has, what it remembers, and the file it keeps in Drive. */
class Computer {
  readonly here: Holdings = new Map();
  ledger: Ledger = new Map();
  file: Replica = new Map();
  now = START;

  constructor(readonly name: string) {}

  words(id: string): string | null | undefined {
    return (this.here.get(entryKey('text', id)) as ItemData | undefined)?.data;
  }
  card(id: string): ArtBoardItem | undefined {
    return this.here.get(entryKey('card', id)) as ArtBoardItem | undefined;
  }
  notes(): string[] {
    return [...this.here.keys()].filter((key) => kindOf(key) === 'text').map(idOf);
  }
  write(id: string, words: string, card: Partial<ArtBoardItem> = {}, at = ++this.now): void {
    const text = { id, data: words, dataType: DataType.MARKDOWN, empty: false, createdDate: '', modifiedDate: iso(at) };
    this.here.set(entryKey('text', id), text);
    this.change(id, card);
  }
  change(id: string, card: Partial<ArtBoardItem>): void {
    const before = this.card(id) ?? {
      ...{ id, extensionId: ExtensionId.TextNote, boardId: 'board', colorIndex: 0, properties: {} },
      ...{ gridPosition: {} as ArtBoardItem['gridPosition'], modifiedDate: '' },
    };
    this.here.set(entryKey('card', id), { ...before, ...card, modifiedDate: iso(++this.now) });
  }
  remove(id: string): void {
    this.here.delete(entryKey('text', id));
    this.here.delete(entryKey('card', id));
  }
  /** One sync: takes in the files of the others, and saves its own. */
  sync(...others: Computer[]): number {
    const context = { now: ++this.now, who: () => this.name };
    const mine = observe(this.ledger, this.here, context);
    const merged = dropDoubles(
      others.reduce((replica, { file }) => merge(replica, file), mine),
      context,
    );
    const { set, remove } = changesFor(this.here, merged);
    set.forEach((value, key) => this.here.set(key, value));
    remove.forEach((key) => this.here.delete(key));
    this.ledger = ledgerOf(merged);
    this.file = settled(merged);
    return set.size + remove.length;
  }
}

const said = (computer: Computer) =>
  computer
    .notes()
    .map((id) => `${computer.words(id)}${computer.card(id)?.boardId ? '' : ' (archived)'}`)
    .sort();

/** Two computers that both have the note "n", saying "first". */
function pair(): [Computer, Computer] {
  const [a, b] = [new Computer('a'), new Computer('b')];
  a.write('n', 'first');
  a.sync();
  b.sync(a);
  a.sync(b);
  return [a, b];
}

/** Until nobody has anything left to take in. */
function settle(computers: Computer[]): void {
  for (let round = 0; round < 10; round++) {
    const changes = computers.map((computer) => computer.sync(...computers.filter((other) => other !== computer)));
    if (round > 0 && changes.every((count) => count === 0)) {
      return;
    }
  }
  throw new Error('They never agree');
}

describe('syncing two computers', () => {
  it('gives each one the notes of the other', () => {
    const [a, b] = [new Computer('a'), new Computer('b')];
    a.write('1', 'from a');
    b.write('2', 'from b', { colorIndex: 3 });
    settle([a, b]);
    expect(said(a)).toEqual(['from a', 'from b']);
    expect(said(b)).toEqual(said(a));
    expect(a.card('2')?.colorIndex).toBe(3);
  });

  it('takes an edit in, and leaves nothing in the Archive', () => {
    const [a, b] = pair();
    b.write('n', 'second');
    b.sync(a);
    a.sync(b);
    expect(said(a)).toEqual(['second']);
    // Even one written by a computer whose clock is late.
    a.write('n', 'third', {}, START - 100_000);
    a.sync(b);
    b.sync(a);
    expect(said(b)).toEqual(['third']);
  });

  it('keeps both of two edits made without knowing of each other, the older in the Archive, once', () => {
    const [a, b] = pair();
    a.write('n', 'by a', {}, START + 1000);
    b.write('n', 'by b', {}, START + 2000);
    // Both publish before either has read the other: each has to find it out by itself.
    a.sync();
    b.sync();
    settle([a, b]);
    expect(said(a)).toEqual(['by a (archived)', 'by b']);
    expect(said(b)).toEqual(said(a));
    expect(a.words('n')).toBe('by b');
    expect(b.notes().sort()).toEqual(a.notes().sort());
  });

  it('makes no copy of the same words written twice, nor of an outline folded', () => {
    const [a, b] = pair();
    a.write('n', 'the same', {}, START + 1000);
    b.write('n', 'the same', {}, START + 2000);
    settle([a, b]);
    expect(said(a)).toEqual(['the same']);
    const page = b.here.get(entryKey('text', 'n')) as ItemData;
    a.write('n', 'the same', {}, START + 3000);
    b.here.set(entryKey('text', 'n'), { ...page, properties: { tocCollapsed: true }, modifiedDate: iso(START + 4000) });
    settle([a, b]);
    expect(said(b)).toEqual(['the same']);
  });

  it('deletes everywhere what was deleted, and does not bring it back', () => {
    const [a, b] = pair();
    a.remove('n');
    a.sync(b);
    b.sync(a);
    a.sync(b);
    expect([a.notes(), b.notes()]).toEqual([[], []]);
    expect(b.here.size).toBe(0);
  });

  it('keeps a note that was written in elsewhere before its deletion was known', () => {
    const [a, b] = pair();
    a.remove('n');
    b.write('n', 'still needed', { colorIndex: 5 });
    settle([a, b]);
    expect([a.words('n'), b.words('n')]).toEqual(['still needed', 'still needed']);
    expect(a.card('n')?.colorIndex).toBe(5);
  });

  it('lets a deletion win over a card that only moved', () => {
    const [a, b] = pair();
    a.remove('n');
    b.change('n', { colorIndex: 5 });
    settle([a, b]);
    expect([a.here.size, b.here.size]).toEqual([0, 0]);
  });

  it('deletes again a note that comes back as it was, by another way', () => {
    const [a, b] = pair();
    const before = new Map(a.here);
    a.remove('n');
    a.sync(b);
    before.forEach((value, key) => a.here.set(key, value));
    settle([a, b]);
    expect([a.notes(), b.notes()]).toEqual([[], []]);
    // With other words, it is a note again.
    b.write('n', 'written since');
    settle([a, b]);
    expect(said(a)).toEqual(['written since']);
  });

  it('deletes nothing because a computer has nothing, or lost what it remembers', () => {
    const [a, b] = pair();
    b.here.clear();
    b.ledger = new Map();
    settle([a, b]);
    expect([said(a), said(b)]).toEqual([['first'], ['first']]);
    expect(goneNotes(a.ledger, a.here)).toEqual([]);
    a.here.clear();
    expect(goneNotes(a.ledger, a.here)).toEqual(['n']);
  });

  it('forgets nothing when it was stopped between writing the notes and remembering them', () => {
    const [a, b] = pair();
    b.write('n', 'second');
    b.sync(a);
    const { ledger } = a;
    a.sync(b);
    a.ledger = ledger;
    settle([a, b]);
    expect([said(a), said(b)]).toEqual([['second'], ['second']]);
  });

  it('takes the later of two colours', () => {
    const [a, b] = pair();
    a.change('n', { colorIndex: 1 });
    b.change('n', { colorIndex: 2 });
    b.now += 10;
    b.change('n', { colorIndex: 2, starred: true });
    settle([a, b]);
    expect([a.card('n')?.colorIndex, b.card('n')?.colorIndex]).toEqual([2, 2]);
  });
});

it('takes a computer named like something every object has for a computer', () => {
  const [a, b] = [new Computer('constructor'), new Computer('b')];
  a.write('n', 'first');
  settle([a, b]);
  b.write('n', 'second');
  settle([a, b]);
  a.write('n', 'third');
  settle([a, b]);
  expect([said(a), said(b)]).toEqual([['third'], ['third']]);
});

describe('Chrome’s sync next to it', () => {
  it('makes no copy of a note one computer goes on writing while the other has it from Chrome', () => {
    const [a, b] = pair();
    const profile = { now: START, who: () => 'profile' };
    const sync = (one: Computer, other: Computer) => {
      const merged = merge(observe(one.ledger, one.here, { ...profile, now: ++one.now }), other.file);
      changesFor(one.here, merged).set.forEach((value, key) => one.here.set(key, value));
      one.ledger = ledgerOf(merged);
      one.file = settled(merged);
    };
    b.write('n', 'half a', {}, START + 1000);
    // It comes to the other computer through Chrome, which syncs with Drive first.
    a.write('n', 'half a', {}, START + 1000);
    sync(a, b);
    b.write('n', 'half a sentence', {}, START + 2000);
    sync(b, a);
    sync(a, b);
    expect([said(a), said(b)]).toEqual([['half a sentence'], ['half a sentence']]);
  });
});

describe('notes a backup gave another id', () => {
  const restored = (computer: Computer, id: string, words: string) => {
    const version = iso(START + 1);
    computer.write(id, words, { replaces: ['n'], restoredFrom: { id: 'n', version } }, START + 1);
  };

  it('are one note with the one they were made from', () => {
    const a = new Computer('a');
    const [b, c] = [new Computer('b'), new Computer('c')];
    a.write('n', 'first', {}, START + 1);
    restored(b, 'x', 'first');
    restored(c, 'y', 'first');
    settle([a, b, c]);
    expect([a, b, c].map((computer) => computer.notes())).toEqual([['n'], ['n'], ['n']]);
  });

  it('are the ones kept when they were written in since', () => {
    const [a, b] = [new Computer('a'), new Computer('b')];
    a.write('n', 'first', {}, START + 1);
    restored(b, 'x', 'first');
    b.write('x', 'second', {}, START + 50);
    settle([a, b]);
    expect([a.notes(), said(a)]).toEqual([['x'], ['second']]);
  });

  it('are both kept when both were', () => {
    const [a, b] = [new Computer('a'), new Computer('b')];
    a.write('n', 'first', {}, START + 1);
    restored(b, 'x', 'first');
    a.write('n', 'by a', {}, START + 40);
    b.write('x', 'by b', {}, START + 50);
    settle([a, b]);
    expect(said(b)).toEqual(['by a', 'by b']);
  });
});

/** Numbers that look random and are the same at each run. */
function numbers(seed: number) {
  return (below: number) => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % below;
  };
}

/** Dates aside: a card changed and changed back may keep the date it had. */
const saidBy = ({ here }: Computer) => [...here].map(([key, value]) => `${key}: ${valueHash(value)}`).sort();

describe('any history', () => {
  it('ends with the same notes everywhere, and no words gone but those someone who saw them replaced or deleted', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const random = numbers(seed);
      const computers = ['a', 'b', 'c', 'd'].slice(0, 2 + random(3)).map((name) => new Computer(name));
      // Their clocks are minutes apart.
      computers.forEach((computer) => (computer.now += random(600_000)));
      const written = new Set<string>();
      const seen = new Set<string>();
      for (let step = 0; step < 60; step++) {
        const one = computers[random(computers.length)];
        const notes = one.notes();
        const id = notes[random(Math.max(notes.length, 1))];
        const action = random(10);
        if (action < 5) {
          one.sync(...computers.filter((other) => other !== one && random(3) > 0));
        } else if (action === 5 || !id) {
          written.add(`words ${step}`);
          one.write(`note ${step}`, `words ${step}`);
        } else if (action < 8) {
          seen.add(one.words(id)!);
          written.add(`words ${step}`);
          one.write(id, `words ${step}`);
        } else if (action === 8) {
          one.change(id, { colorIndex: step });
        } else {
          seen.add(one.words(id)!);
          one.remove(id);
        }
        one.now += random(5000);
      }
      settle(computers);
      const [first, ...others] = computers;
      for (const other of others) {
        expect(fingerprint(other.file), `seed ${seed}`).toBe(fingerprint(first.file));
        expect(saidBy(other), `seed ${seed}`).toEqual(saidBy(first));
      }
      const left = new Set(first.notes().map((id) => first.words(id)));
      expect(
        [...written].filter((words) => !seen.has(words) && !left.has(words)),
        `seed ${seed}`,
      ).toEqual([]);
      const keys = [...first.here.keys()] as EntryKey[];
      expect(keys.filter((key) => kindOf(key) === 'card').length).toBe(first.notes().length);
    }
  });
});

it('hashes as MurmurHash3 does', () => {
  expect(new Set(Array.from({ length: 5000 }, (_, i) => hashOf(`note ${i}`))).size).toBe(5000);
  expect(hashOf('é')).not.toBe(hashOf('e'));
  expect(hashOf('a')).not.toBe(hashOf('a\0'));
  expect(hashOf('')).toMatch(/^[0-9a-f]{32}$/);
});
