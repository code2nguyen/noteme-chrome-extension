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
 *
 * A computer that joins later has notes no clock knows of (Chrome's sync brought them, or a backup). So an entry also
 * remembers the versions it had before (`past`): one of those, whoever has it, is an old copy and not another version.
 */
import type { PlanItem, PlanRepeat } from '../../../plan/plan';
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
  /** Of a text or a plan: the versions it had before, the first ones and the last ones, by the start of their hash. */
  past?: readonly string[];
}

/**
 * The kinds of entry: `text`, `card` and `place` make a note, under its id. A note is there as long as its text is. Where
 * a card is on the board is apart from the rest of it: moving one card gives every other one a new place.
 */
export const KINDS = ['text', 'card', 'place', 'plan', 'workspace'] as const;
export type Kind = (typeof KINDS)[number];
export type Card = Omit<ArtBoardItem, 'gridPosition'>;
export type Place = Pick<ArtBoardItem, 'modifiedDate'> & Partial<Pick<ArtBoardItem, 'gridPosition'>>;
interface Values {
  text: ItemData;
  card: Card;
  place: Place;
  plan: PlanItem;
  workspace: Workspace;
}
export type EntryKey = `${Kind} ${string}`;
export const entryKey = (kind: Kind, id: string): EntryKey => `${kind} ${id}`;
export const kindOf = (key: EntryKey) => key.slice(0, key.indexOf(' ')) as Kind;
export const idOf = (key: EntryKey) => key.slice(key.indexOf(' ') + 1);

/** What makes a note goes, or stays, together. */
export const isOfNote = (key: EntryKey) => ['text', 'card', 'place'].includes(kindOf(key));
export const entriesOfSame = (key: EntryKey): EntryKey[] =>
  isOfNote(key) ? (['text', 'card', 'place'] as const).map((kind) => entryKey(kind, idOf(key))) : [key];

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
  const {
    modifiedDate: _modified,
    createdDate: _created,
    empty: _empty,
    ...said
  } = withoutDeviceFields(value) as Partial<ItemData>;
  return hashOf(canonical(said));
}

export function splitCard({ gridPosition, ...card }: ArtBoardItem): [Card, Place] {
  return [card, { ...(gridPosition ? { gridPosition } : {}), modifiedDate: card.modifiedDate }];
}

export function wholeCard(card: Card, place: Place | undefined): ArtBoardItem {
  const { gridPosition, modifiedDate = '' } = place ?? {};
  return {
    ...card,
    ...(gridPosition ? { gridPosition } : {}),
    modifiedDate: time(modifiedDate) > time(card.modifiedDate) ? modifiedDate : card.modifiedDate,
  } as ArtBoardItem;
}

/** What someone wrote in a note: not how it was last looked at (a page's width, its outline folded). */
function wordsOf({ data, dataType, properties }: ItemData): string {
  const { title, tags } = properties ?? {};
  return canonical({ data, dataType, title: title || undefined, tags: tags?.length ? tags : undefined });
}
export const sameWords = (a: ItemData, b: ItemData): boolean => wordsOf(a) === wordsOf(b);

const time = (date: string | undefined): number => (date ? Date.parse(date) || 0 : 0);

/** When a value was last written, in ms, or 0. Archiving a note, or bringing it back, leaves its card's other date. */
function writtenAt(value: Value): number {
  const { modifiedDate, archivedDate, restoredDate } = value as Partial<ArtBoardItem>;
  return Math.max(time(modifiedDate), time(archivedDate), time(restoredDate));
}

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
// The versions before
// ---------------------------------------------------------------------------------------------------------------------

/** The first versions are what another computer most likely has a copy of, and the last ones. */
const [FIRST, LAST] = [4, 16];
export const MAX_PAST = FIRST + LAST;

/** Enough of a hash to know a version of the same note by. */
const short = (hash: string) => hash.slice(0, 12);

/** Without the version it has now. The last one stays the last: it is what a deletion was made of. */
function pastOf(before: readonly (string | null | undefined)[], hash: string | null): Pick<Mark, 'past'> {
  const all = before.flatMap((one) => (one ? [short(one)] : [])).filter((one) => hash === null || one !== short(hash));
  const last = all.slice(-1);
  const past = [...new Set(all.filter((one) => one !== last[0])), ...last];
  return past.length > 0
    ? { past: past.length > MAX_PAST ? [...past.slice(0, FIRST), ...past.slice(-LAST)] : past }
    : {};
}

const wasOnce = (mark: Mark | undefined, hash: string | null) => !!hash && !!mark?.past?.includes(short(hash));

/**
 * Whether one version is what the other once was, and not the same words written again by someone who had seen those that
 * took their place.
 */
const isOldCopy = (one: Mark, other: Mark) =>
  wasOnce(other, one.hash) && !wasOnce(one, other.hash ?? other.past?.at(-1) ?? null);

const hasPast = (key: EntryKey) => ['text', 'plan'].includes(kindOf(key));

// ---------------------------------------------------------------------------------------------------------------------
// What changed here since the last sync
// ---------------------------------------------------------------------------------------------------------------------

export interface ObserveContext {
  /** In ms. */
  now: number;
  /** This computer's name: a change is noted in it. */
  device: string;
}

const deleted = ({ clock, hash, past }: Mark, { now, device }: ObserveContext): Entry => ({
  hash: null,
  at: now,
  clock: changedBy(clock, device, now),
  ...pastOf([...(past ?? []), hash], null),
});

/** The notes gone from this computer since the last sync. */
export function goneNotes(ledger: Ledger, here: Holdings): string[] {
  return [...ledger].flatMap(([key, { hash }]) =>
    hash !== null && kindOf(key) === 'text' && !here.has(key) ? [idOf(key)] : [],
  );
}

/** What this computer has, with its changes since the last sync noted. */
export function observe(ledger: Ledger, here: Holdings, context: ObserveContext): Replica {
  const replica: Replica = new Map();
  for (const [key, value] of here) {
    const known = ledger.get(key);
    const hash = valueHash(value);
    if (known?.hash === hash) {
      replica.set(key, { ...known, value });
    } else if (kindOf(key) === 'text' && known?.hash === null && wasOnce(known, hash)) {
      // Deleted, and back as it once was: from Chrome's sync, which had not heard of it. It goes again. A plan never
      // goes that way: a backup was restored.
      replica.set(key, known);
    } else {
      const at = writtenAt(value) || context.now;
      const past = hasPast(key) && known ? pastOf([...(known.past ?? []), known.hash], hash) : {};
      replica.set(key, { value, hash, at, clock: changedBy(known?.clock ?? {}, context.device, at), ...past });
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
      replica.set(key, deleted(known, context));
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

/** Days of a repeated plan removed on one computer and on another stay removed, whichever version stays. */
function withDaysSkipped(stays: Entry, goes: Entry): Entry {
  const [repeat, other] = [stays, goes].map(({ value }) => (value as PlanItem | undefined)?.repeat);
  const skipped = [...new Set([...(repeat?.skipped ?? []), ...(other?.skipped ?? [])])].sort();
  if (!repeat || skipped.length === (repeat.skipped ?? []).length) {
    return stays;
  }
  const value = { ...(stays.value as PlanItem), repeat: { ...repeat, skipped } satisfies PlanRepeat };
  return { ...stays, value, hash: valueHash(value) };
}

/** One version out of two, and the words that would be lost by it. */
function mergeEntry(key: EntryKey, mine: Entry, theirs: Entry): { entry: Entry; lost?: Entry } {
  const [isMineLater, isTheirsLater] = [covers(mine.clock, theirs.clock), covers(theirs.clock, mine.clock)];
  if (isMineLater !== isTheirsLater) {
    return { entry: isMineLater ? mine : theirs };
  }
  // Neither had seen the other. Or both have seen the same, and chose apart: two computers merge three versions in the
  // order they come. What follows only depends on the two, so that both computers then choose the same.
  const isPlanBack = kindOf(key) === 'plan' && (mine.hash === null || theirs.hash === null);
  const [isMineOld, isTheirsOld] = [!isPlanBack && isOldCopy(mine, theirs), !isPlanBack && isOldCopy(theirs, mine)];
  const isMine = isMineOld === isTheirsOld ? isNewer(mine, theirs) : isTheirsOld;
  const [stays, goes, isOld] = isMine ? [mine, theirs, isTheirsOld] : [theirs, mine, isMineOld];
  const kept = kindOf(key) === 'plan' && !isOld ? withDaysSkipped(stays, goes) : stays;
  const isSeen = isMineLater && isTheirsLater;
  const entry = isSeen
    ? kept
    : {
        ...kept,
        clock: together(mine.clock, theirs.clock),
        ...(hasPast(key) ? pastOf([...(goes.past ?? []), goes.hash, ...(stays.past ?? [])], kept.hash) : {}),
      };
  const isLost =
    kindOf(key) === 'text' &&
    !isOld &&
    !!stays.value &&
    !!goes.value &&
    !nothingWritten(goes.value as ItemData) &&
    !sameWords(stays.value as ItemData, goes.value as ItemData);
  return isLost ? { entry, lost: goes } : { entry };
}

/** In whose name the copies kept in the Archive are: every computer makes the same one, with the same clock. */
const COPIES = 'copy';

/** An id like any other, the same on every computer that keeps these words of this note. */
function copyId(id: string, text: ItemData): string {
  const digits = hashOf(`${id} ${wordsOf(text)}`);
  return [digits.slice(0, 8), digits.slice(8, 12), digits.slice(12, 16), digits.slice(16, 20), digits.slice(20)].join(
    '-',
  );
}

/** Words another version took the place of, as a note of their own in the Archive. */
function archivedCopy(id: string, lost: Entry, card: Card, place: Place | undefined): [EntryKey, Entry][] {
  const text = lost.value as ItemData;
  const copy = copyId(id, text);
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
    ['place', { ...place, modifiedDate: date }],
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
  for (const [key, entry] of theirs) {
    const here = merged.get(key);
    const result: { entry: Entry; lost?: Entry } = here ? mergeEntry(key, here, entry) : { entry };
    merged.set(key, result.entry);
    if (result.lost) {
      lost.push([idOf(key), result.lost]);
    }
  }
  // Once the cards are merged: a copy has the note's.
  for (const [id, entry] of lost) {
    const card = merged.get(entryKey('card', id))?.value as Card | undefined;
    if (card) {
      const place = merged.get(entryKey('place', id))?.value as Place | undefined;
      for (const [key, copy] of archivedCopy(id, entry, card, place)) {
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
  card: Card;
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
export function dropDoubles(replica: Replica, context: ObserveContext): Replica {
  const note = (id: string): FamilyNote[] => {
    const text = replica.get(entryKey('text', id))?.value;
    const card = replica.get(entryKey('card', id))?.value;
    return text && card ? [{ id, text: text as ItemData, card: card as Card }] : [];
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
        result.set(key, deleted(replica.get(key)!, context));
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
    const isCard = kind === 'card' || kind === 'place';
    if (isCard && !merged.get(entryKey('text', idOf(key)))?.value) {
      continue;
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
      // A card and its place are one record.
      for (const same of isCard ? (['card', 'place'] as const).map((one) => entryKey(one, idOf(key))) : [key]) {
        const whole = merged.get(same)?.value;
        if (whole) {
          changes.set.set(same, whole);
        }
      }
    }
  }
  return changes;
}

/** What was noted in one computer's name, in another. */
export function renamed(mark: Mark, from: string, to: string): Mark {
  return {
    ...mark,
    clock: Object.fromEntries(Object.entries(mark.clock).map(([who, at]) => [who === from ? to : who, at])),
  };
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
    [...replica].filter(
      ([key]) => !['card', 'place'].includes(kindOf(key)) || !!replica.get(entryKey('text', idOf(key)))?.value,
    ),
  );
}

/** The same whenever two replicas say the same, whatever the order of their entries, and whatever they were before. */
export function fingerprint(replica: Replica): string {
  return hashOf(
    canonical(
      [...settled(replica)]
        .map(([key, { clock, at, hash }]) => [key, clock, at, hash])
        .sort(([a], [b]) => ((a as string) < (b as string) ? -1 : 1)),
    ),
  );
}
