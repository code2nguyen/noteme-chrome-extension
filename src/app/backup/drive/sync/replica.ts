/**
 * What syncing with other computers changes, worked out without changing anything. Framework-free and pure.
 *
 * Each computer publishes everything it has, with what it knows of how it came about, in a file only it writes; each
 * one merges the files of the others into what it has. Whatever the order they do it in, and however often, they end up
 * with the same.
 *
 * Everything that syncs is an entry: a note's words, its card, a plan, a workspace. Beside its value, an entry has a
 * clock: the last change made to it by each computer, as far as this one knows. It tells what dates alone cannot:
 *  - a version whose clock covers the other's was written by someone who had seen it: it takes its place;
 *  - when neither covers the other, both were written without knowing of the other. Of a note's words, the newer ones
 *    stay and the others go to the Archive. Of anything else, the newer version stays.
 *
 * What is missing is never taken for deleted. A deletion is an entry too, without a value: a version written by someone
 * who had not seen it brings the note back.
 */
import type { PlanItem } from '../../../plan/plan';
import { nothingWritten } from '../../../services/utils';
import type { ArtBoardItem, ItemData } from '../../../store/models';
import type { Workspace } from '../../../workspace/workspace';
import { withoutDeviceFields } from '../../backup-format';

/** The last change by each computer: its date in ms, or one more than the one before when the computer's clock went back. */
export type Clock = Readonly<Record<string, number>>;

/** What is known of an entry without its value. */
export interface Mark {
  clock: Clock;
  /** When this version was written, in ms: what tells the newer of two, when neither knew of the other. */
  at: number;
  /** The value's hash, or null once it is deleted. */
  hash: string | null;
  /** Of a deleted one: the hash it had. The same coming back, from Chrome's sync, is not a change. */
  was?: string;
}

/** The kinds of entry: `text` and `card` make a note, under its id. A note is there as long as its text is. */
export const KINDS = ['text', 'card', 'plan', 'workspace'] as const;
export type Kind = (typeof KINDS)[number];
interface Values {
  text: ItemData;
  card: ArtBoardItem;
  plan: PlanItem;
  workspace: Workspace;
}
export type EntryKey = `${Kind} ${string}`;
export const entryKey = (kind: Kind, id: string): EntryKey => `${kind} ${id}`;
export const kindOf = (key: EntryKey) => key.slice(0, key.indexOf(' ')) as Kind;
export const idOf = (key: EntryKey) => key.slice(key.indexOf(' ') + 1);

export type Value = Values[Kind];
/** An entry whole: without a value when it is deleted. */
export interface Entry extends Mark {
  value?: Value;
}

/** What this computer remembers of its entries between two syncs. */
export type Ledger = Map<EntryKey, Mark>;
export type Replica = Map<EntryKey, Entry>;

/** What this computer has now. A note nothing was ever written in is not there. */
export type Holdings = Map<EntryKey, Value>;

// ---------------------------------------------------------------------------------------------------------------------
// Values
// ---------------------------------------------------------------------------------------------------------------------

/** Written the same way whatever the order of the fields, and without the undefined ones. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_, field: unknown) =>
    field && typeof field === 'object' && !Array.isArray(field)
      ? Object.fromEntries(Object.entries(field).sort(([a], [b]) => (a < b ? -1 : 1)))
      : field,
  );
}

/** 128 bits, as 32 hexadecimal digits. Not a secret: it tells whether something changed (MurmurHash3, x86 128). */
export function hashOf(text: string): string {
  const mix = (k: number, a: number, r: number, b: number) => {
    const product = Math.imul(k, a);
    return Math.imul((product << r) | (product >>> (32 - r)), b);
  };
  const end = (h: number) => {
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return h ^ (h >>> 16);
  };
  const rotated = (h: number, r: number) => (h << r) | (h >>> (32 - r));
  const [c1, c2, c3, c4] = [0x239b961b, 0xab0e9789, 0x38b34ae5, 0xa1e38b93];
  let [h1, h2, h3, h4] = [1, 2, 3, 4];
  const bytes = new TextEncoder().encode(text);
  const padded = new Uint8Array(Math.ceil(bytes.length / 16) * 16);
  padded.set(bytes);
  const words = new DataView(padded.buffer);
  for (let i = 0; i < padded.length; i += 16) {
    h1 = Math.imul(rotated(h1 ^ mix(words.getInt32(i, true), c1, 15, c2), 19) + h2, 5) + 0x561ccd1b;
    h2 = Math.imul(rotated(h2 ^ mix(words.getInt32(i + 4, true), c2, 16, c3), 17) + h3, 5) + 0x0bcaa747;
    h3 = Math.imul(rotated(h3 ^ mix(words.getInt32(i + 8, true), c3, 17, c4), 15) + h4, 5) + 0x96cd1c35;
    h4 = Math.imul(rotated(h4 ^ mix(words.getInt32(i + 12, true), c4, 18, c1), 13) + h1, 5) + 0x32ac3b17;
  }
  const spread = () => {
    h1 += h2 + h3 + h4;
    h2 += h1;
    h3 += h1;
    h4 += h1;
  };
  h1 ^= bytes.length;
  h2 ^= bytes.length;
  h3 ^= bytes.length;
  h4 ^= bytes.length;
  spread();
  [h1, h2, h3, h4] = [end(h1), end(h2), end(h3), end(h4)];
  spread();
  return [h1, h2, h3, h4].map((h) => (h >>> 0).toString(16).padStart(8, '0')).join('');
}

/** Its dates and who wrote it last are not what a value says: written again as it was, it has not changed. */
export function valueHash(value: Value): string {
  const { modifiedDate: _modified, ...said } = withoutDeviceFields(value) as Value & { modifiedDate?: string };
  return hashOf(canonical(said));
}

/** What someone wrote in a note: not how it was last looked at (a page's width, its outline folded). */
function wordsOf({ data, dataType, properties }: ItemData): string {
  const { title, tags } = properties ?? {};
  return canonical({ data, dataType, title: title || undefined, tags: tags?.length ? tags : undefined });
}
export const sameWords = (a: ItemData, b: ItemData): boolean => wordsOf(a) === wordsOf(b);

const time = (date: string | undefined): number => (date ? Date.parse(date) || 0 : 0);

// ---------------------------------------------------------------------------------------------------------------------
// Clocks
// ---------------------------------------------------------------------------------------------------------------------

/** Its own entries only: a computer's name is read from a file, and may be that of something every object has. */
const lastBy = (clock: Clock, who: string) => (Object.hasOwn(clock, who) ? clock[who] : 0);

const covers = (a: Clock, b: Clock) => Object.entries(b).every(([who, at]) => lastBy(a, who) >= at);

function together(a: Clock, b: Clock): Clock {
  const clock: Record<string, number> = { ...a };
  for (const [who, at] of Object.entries(b)) {
    clock[who] = Math.max(lastBy(clock, who), at);
  }
  return clock;
}

const changedBy = (clock: Clock, who: string, at: number): Clock => ({
  ...clock,
  [who]: Math.max(at, lastBy(clock, who) + 1),
});

// ---------------------------------------------------------------------------------------------------------------------
// What changed here since the last sync
// ---------------------------------------------------------------------------------------------------------------------

export interface ObserveContext {
  /** In ms. */
  now: number;
  /**
   * In whose name a change is noted: this computer's, or, for what Chrome's sync carries, that of the Chrome profile. Its
   * computers have those versions from one another, by date, and none of them is written without knowing of the others.
   */
  who: (key: EntryKey, value: Value | undefined) => string;
}

/** The notes gone from this computer since the last sync. */
export function goneNotes(ledger: Ledger, here: Holdings): string[] {
  return [...ledger].flatMap(([key, { hash }]) =>
    hash !== null && kindOf(key) === 'text' && !here.has(key) ? [idOf(key)] : [],
  );
}

/** What this computer has, with its changes since the last sync noted. */
export function observe(ledger: Ledger, here: Holdings, { now, who }: ObserveContext): Replica {
  const replica: Replica = new Map();
  for (const [key, value] of here) {
    const known = ledger.get(key);
    const hash = valueHash(value);
    if (known?.hash === hash) {
      replica.set(key, { ...known, value });
    } else if (known?.hash === null && known.was === hash) {
      // It came back as it was when it was deleted: from Chrome's sync, which had not heard of it.
      replica.set(key, known);
    } else {
      const at = time((value as { modifiedDate?: string }).modifiedDate) || now;
      replica.set(key, { value, hash, at, clock: changedBy(known?.clock ?? {}, who(key, value), at) });
    }
  }
  for (const [key, known] of ledger) {
    if (replica.has(key)) {
      continue;
    }
    const kind = kindOf(key);
    if (known.hash === null) {
      replica.set(key, known);
    } else if (kind === 'text' || kind === 'plan') {
      replica.set(key, {
        hash: null,
        was: known.hash,
        at: now,
        clock: changedBy(known.clock, who(key, undefined), now),
      });
    }
    // A card goes with its text. A workspace deleted keeps its record: one without is not known here any more.
  }
  return replica;
}

// ---------------------------------------------------------------------------------------------------------------------
// Merging
// ---------------------------------------------------------------------------------------------------------------------

/** Of two versions that did not know of each other, whether the first one stays. Every computer answers the same. */
function isNewer(a: Entry, b: Entry): boolean {
  if ((a.hash === null) !== (b.hash === null)) {
    return b.hash === null;
  }
  return a.at !== b.at ? a.at > b.at : (a.hash ?? '') >= (b.hash ?? '');
}

/** One version out of two, and the words that would be lost by it. */
function mergeEntry(mine: Entry, theirs: Entry, isText: boolean): { entry: Entry; lost?: Entry } {
  const [isMineLater, isTheirsLater] = [covers(mine.clock, theirs.clock), covers(theirs.clock, mine.clock)];
  if (isMineLater && isTheirsLater) {
    // One version. A copy for the Archive, made on two computers, may have the colour its note had on each.
    return { entry: isNewer(mine, theirs) ? mine : theirs };
  }
  if (isMineLater || isTheirsLater) {
    return { entry: isMineLater ? mine : theirs };
  }
  const [stays, goes] = isNewer(mine, theirs) ? [mine, theirs] : [theirs, mine];
  const entry = { ...stays, clock: together(mine.clock, theirs.clock) };
  const isLost =
    isText &&
    !!stays.value &&
    !!goes.value &&
    !nothingWritten(goes.value as ItemData) &&
    !sameWords(stays.value as ItemData, goes.value as ItemData);
  return isLost ? { entry, lost: goes } : { entry };
}

/** In whose name the copies kept in the Archive are: every computer makes the same one, with the same clock. */
const COPIES = 'copy';

/** An id like any other, the same on every computer that keeps these words of this note. */
function copyId(id: string, hash: string): string {
  const digits = hashOf(`${id} ${hash}`);
  return [digits.slice(0, 8), digits.slice(8, 12), digits.slice(12, 16), digits.slice(16, 20), digits.slice(20)].join(
    '-',
  );
}

/** Words another version took the place of, as a note of their own in the Archive. */
function archivedCopy(id: string, lost: Entry, card: ArtBoardItem): [EntryKey, Entry][] {
  const text = lost.value as ItemData;
  const copy = copyId(id, lost.hash!);
  const {
    boardId: _board,
    starred: _starred,
    starredDate: _pinned,
    replaces: _replaces,
    ...rest
  } = withoutDeviceFields(card);
  const date = new Date(lost.at).toISOString();
  const values: [Kind, Value][] = [
    ['text', { ...withoutDeviceFields(text), id: copy }],
    [
      'card',
      {
        ...rest,
        id: copy,
        archivedDate: date,
        modifiedDate: date,
        restoredFrom: { id, version: text.modifiedDate },
      },
    ],
  ];
  return values.map(([kind, value]) => [
    entryKey(kind, copy),
    { value, hash: valueHash(value), at: lost.at, clock: { [COPIES]: lost.at || 1 } },
  ]);
}

/** Merge another computer's entries into this one's. */
export function merge(mine: Replica, theirs: Replica): Replica {
  const merged: Replica = new Map(mine);
  const lost: [string, Entry][] = [];
  const add = (key: EntryKey, entry: Entry, isText: boolean) => {
    const here = merged.get(key);
    const result: { entry: Entry; lost?: Entry } = here ? mergeEntry(here, entry, isText) : { entry };
    merged.set(key, result.entry);
    if (result.lost) {
      lost.push([idOf(key), result.lost]);
    }
  };
  for (const [key, entry] of theirs) {
    add(key, entry, kindOf(key) === 'text');
  }
  // Once the cards are merged: a copy has the note's.
  for (const [id, entry] of lost) {
    const card = merged.get(entryKey('card', id))?.value as ArtBoardItem | undefined;
    if (card) {
      for (const [key, copy] of archivedCopy(id, entry, card)) {
        // Kept already, or deleted since.
        if (!merged.has(key)) {
          merged.set(key, copy);
        }
      }
    }
  }
  return merged;
}

interface FamilyNote {
  id: string;
  text: ItemData;
  card: ArtBoardItem;
}

/** Whether `one` has nothing `other` does not have: the two are one note, and `other` is the one to keep. */
function isDouble(one: FamilyNote, other: FamilyNote, origin: string): boolean {
  if (sameWords(one.text, other.text)) {
    return other.id === origin || (one.id !== origin && other.id < one.id);
  }
  const written = one.text.modifiedDate;
  return (
    // The other one was restored from these very words, and written in since.
    other.card.restoredFrom?.version === written ||
    // Still as the backup had it, while the note the backup was made of was written in since.
    (other.id === origin && one.card.restoredFrom?.version === written && time(other.text.modifiedDate) > time(written))
  );
}

/**
 * A backup restored on a computer, or on two, gave its notes ids of their own (`replaces`): the note it was made from may
 * be there as well. Of two that are one note, the one nobody wrote in since goes. A copy in the Archive says where its
 * words are from too, but replaces nothing: it stays.
 */
export function dropDoubles(replica: Replica, { now, who }: ObserveContext): Replica {
  const note = (id: string): FamilyNote[] => {
    const text = replica.get(entryKey('text', id))?.value;
    const card = replica.get(entryKey('card', id))?.value;
    return text && card ? [{ id, text: text as ItemData, card: card as ArtBoardItem }] : [];
  };
  const families = new Map<string, FamilyNote[]>();
  for (const key of replica.keys()) {
    for (const restored of kindOf(key) === 'card' ? note(idOf(key)) : []) {
      const { restoredFrom, replaces } = restored.card;
      if (restoredFrom && replaces?.includes(restoredFrom.id)) {
        families.set(restoredFrom.id, [...(families.get(restoredFrom.id) ?? note(restoredFrom.id)), restored]);
      }
    }
  }
  const result: Replica = new Map(replica);
  for (const [origin, family] of families) {
    let kept = family;
    // One at a time, each compared with those that stay: two never go because of each other.
    for (const one of family) {
      const others = kept.filter((other) => other !== one);
      if (others.some((other) => isDouble(one, other, origin))) {
        kept = others;
        const key = entryKey('text', one.id);
        const { clock, hash } = replica.get(key)!;
        result.set(key, { hash: null, was: hash!, at: now, clock: changedBy(clock, who(key, undefined), now) });
      }
    }
  }
  return result;
}

// ---------------------------------------------------------------------------------------------------------------------
// What to write
// ---------------------------------------------------------------------------------------------------------------------

export interface Changes {
  set: Holdings;
  remove: EntryKey[];
}

/** What to change here to have what was merged, where it is not left for later. */
export function changesFor(here: Holdings, merged: Replica): Changes {
  const changes: Changes = { set: new Map(), remove: [] };
  for (const [key, { value, hash }] of merged) {
    const kind = kindOf(key);
    if (kind === 'card') {
      const text = merged.get(entryKey('text', idOf(key)));
      if (!text || text.hash === null) {
        continue;
      }
    }
    const current = here.get(key);
    if (hash === null) {
      if (current) {
        changes.remove.push(key);
        if (kind === 'text' && here.has(entryKey('card', idOf(key)))) {
          changes.remove.push(entryKey('card', idOf(key)));
        }
      }
    } else if (value && (!current || valueHash(current) !== hash)) {
      changes.set.set(key, value);
    }
  }
  return changes;
}

/** What to remember: a card goes with its note. */
export function ledgerOf(replica: Replica): Ledger {
  const ledger: Ledger = new Map();
  for (const [key, { value: _value, ...mark }] of settled(replica)) {
    ledger.set(key, mark);
  }
  return ledger;
}

/** Without the cards of the notes that are deleted. */
export function settled(replica: Replica): Replica {
  return new Map(
    [...replica].filter(([key]) => kindOf(key) !== 'card' || !!replica.get(entryKey('text', idOf(key)))?.value),
  );
}

/** The same whenever two replicas say the same, whatever the order of their entries. */
export function fingerprint(replica: Replica): string {
  return hashOf(
    canonical(
      [...settled(replica)]
        .map(([key, { clock, at, hash, was }]) => [key, clock, at, hash, was])
        .sort(([a], [b]) => ((a as string) < (b as string) ? -1 : 1)),
    ),
  );
}
