/**
 * The records of chrome.storage.local (services/storage-keys.ts) as the entries that sync (replica.ts), and back.
 * Framework-free and pure.
 */
import { parsePlans, PlanItem } from '../../../plan/plan';
import {
  artBoardArtBoardItemIdsKey,
  artBoardItemIdsKey,
  ART_BOARD_ITEM_PREFIX,
  ITEM_DATA_PREFIX,
  PLAN_KEY,
  SYNC_HELD_PREFIX,
  SYNC_RETRY_PREFIX,
  WORKER_SOURCE_ID,
  WORKSPACE_PREFIX,
  workspaceKey,
} from '../../../services/storage-keys';
import type { ArtBoardItem, ItemData } from '../../../store/models';
import { parseWorkspace } from '../../../workspace/workspace';
import { isId } from '../../backup-format';
import {
  Card,
  Changes,
  EntryKey,
  entryKey,
  Holdings,
  idOf,
  isOfNote,
  kindOf,
  Ledger,
  Place,
  splitCard,
  Value,
  wholeCard,
} from './replica';

export type Stored = Record<string, unknown>;

export function parseRecord(raw: unknown): unknown {
  try {
    return typeof raw === 'string' ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

const recordKeyOf = (key: EntryKey): string => {
  const id = idOf(key);
  switch (kindOf(key)) {
    case 'text':
      return ITEM_DATA_PREFIX + id;
    case 'card':
    case 'place':
      return ART_BOARD_ITEM_PREFIX + id;
    case 'workspace':
      return workspaceKey(id);
    case 'plan':
      return PLAN_KEY;
  }
};

/** The records the entries of a note are in: they are changed together, or not at all. */
export const recordsOf = (key: EntryKey): string[] =>
  isOfNote(key) ? [ITEM_DATA_PREFIX + idOf(key), ART_BOARD_ITEM_PREFIX + idOf(key)] : [recordKeyOf(key)];

/**
 * What the records hold. `unread` are what this computer had and cannot read any more: the notes whose card is there
 * without its words, the plans when their record is damaged. They were lost, not deleted, and another computer may have
 * them.
 */
export function holdingsOf(stored: Stored, ledger: Ledger): { here: Holdings; unread: EntryKey[] } {
  const here: Holdings = new Map();
  const unread: EntryKey[] = [];
  for (const [key, raw] of Object.entries(stored)) {
    if (key.startsWith(ART_BOARD_ITEM_PREFIX)) {
      const id = key.slice(ART_BOARD_ITEM_PREFIX.length);
      const card = parseRecord(raw) as ArtBoardItem | null;
      const text = parseRecord(stored[ITEM_DATA_PREFIX + id]) as ItemData | null;
      const known = ledger.get(entryKey('text', id));
      if (!isId(id) || card?.id !== id) {
        if (known?.hash) {
          unread.push(entryKey('text', id));
        }
      } else if (text?.id === id && (!text.empty || known)) {
        const [rest, place] = splitCard(card);
        here.set(entryKey('card', id), rest);
        here.set(entryKey('place', id), place);
        here.set(entryKey('text', id), text);
      } else if (known?.hash) {
        unread.push(entryKey('text', id));
      }
    } else if (key.startsWith(WORKSPACE_PREFIX)) {
      const workspace = parseWorkspace(parseRecord(raw));
      if (workspace && key === workspaceKey(workspace.id)) {
        here.set(entryKey('workspace', workspace.id), workspace);
      }
    }
  }
  const plans = parseRecord(stored[PLAN_KEY]) as { items?: unknown } | null;
  for (const plan of parsePlans(plans)) {
    here.set(entryKey('plan', plan.id), plan);
  }
  // Those there are, read or not. Without a list, none was taken off it.
  const listed = Array.isArray(plans?.items)
    ? new Set(plans.items.map((plan: PlanItem | null) => entryKey('plan', String(plan?.id))))
    : null;
  for (const [key, { hash }] of ledger) {
    if (kindOf(key) === 'plan' && hash !== null && !here.has(key) && (!listed || listed.has(key))) {
      unread.push(key);
    }
  }
  return { here, unread };
}

/** The notes that are on the board, or in the Archive, by their card, and on no list the app reads them from. */
export function unlisted(cards: Iterable<Card>, stored: Stored): Card[] {
  const idsOf = (key: string) => new Set((parseRecord(stored[key]) as string[] | null) ?? []);
  const all = idsOf(artBoardItemIdsKey());
  const boards = new Map<string, Set<string>>();
  return [...cards].filter(({ id, boardId }) => {
    if (boardId && !boards.has(boardId)) {
      boards.set(boardId, idsOf(artBoardArtBoardItemIdsKey(boardId)));
    }
    return !all.has(id) || (!!boardId && !boards.get(boardId)!.has(id));
  });
}

/**
 * The records to write and to remove to make the changes, given the lists of notes and the plans there are. `relisted`
 * are cards that stay as they are, to be put on the lists.
 */
export function recordsFor(
  changes: Changes,
  stored: Stored,
  relisted: Card[] = [],
): { set: Record<string, string>; remove: string[] } {
  const source = { sourceId: WORKER_SOURCE_ID, trust: 'local' };
  const set: Record<string, string> = {};
  const remove: string[] = [];
  const lists = new Map<string, string[]>();
  const listOf = (key: string): string[] => {
    const ids = lists.get(key) ?? parseRecord(stored[key]);
    return Array.isArray(ids) ? (ids as string[]) : [];
  };
  const list = (key: string, id: string, isOn: boolean) => {
    const ids = listOf(key);
    if (ids.includes(id) !== isOn) {
      lists.set(key, isOn ? [...ids, id] : ids.filter((other) => other !== id));
    }
  };
  const boards = Object.keys(stored).filter((key) => key.startsWith(artBoardArtBoardItemIdsKey('')));
  const plans = new Map<string, PlanItem | null>();

  for (const [key, value] of changes.set) {
    const [kind, id] = [kindOf(key), idOf(key)];
    if (kind === 'plan') {
      plans.set(id, value as PlanItem);
      continue;
    }
    if (kind === 'place') {
      // With its card.
      continue;
    }
    const whole =
      kind === 'card'
        ? { ...wholeCard(value as Card, changes.set.get(entryKey('place', id)) as Place | undefined), silent: false }
        : value;
    set[recordKeyOf(key)] = JSON.stringify({ ...whole, ...source });
  }
  const cards = [...changes.set].flatMap(([key, value]) => (kindOf(key) === 'card' ? [value as Card] : []));
  for (const { id, boardId } of [...cards, ...relisted]) {
    const board = boardId ? artBoardArtBoardItemIdsKey(boardId) : undefined;
    list(artBoardItemIdsKey(), id, true);
    new Set([...boards, ...(board ? [board] : [])]).forEach((other) => list(other, id, other === board));
  }
  for (const key of changes.remove) {
    const id = idOf(key);
    if (kindOf(key) === 'plan') {
      plans.set(id, null);
      continue;
    }
    const record = recordKeyOf(key);
    // With the marks Chrome's sync may have left on it (storage-keys.ts).
    remove.push(record, SYNC_RETRY_PREFIX + record, SYNC_HELD_PREFIX + record);
    [artBoardItemIdsKey(), ...boards].forEach((other) => list(other, id, false));
  }
  if (plans.size > 0) {
    set[PLAN_KEY] = JSON.stringify({ ...withPlans(stored, plans), ...source });
  }
  for (const [key, ids] of lists) {
    set[key] = JSON.stringify(ids);
  }
  return { set, remove };
}

/** The list of plans with these changed. One this Noteme cannot read is left as it is. */
function withPlans(stored: Stored, plans: ReadonlyMap<string, PlanItem | null>): object {
  const record = parseRecord(stored[PLAN_KEY]) as { items?: unknown } | null;
  const items = Array.isArray(record?.items) ? (record.items as (PlanItem | null)[]) : [];
  const ids = new Set(items.map((item) => item?.id));
  return {
    ...record,
    items: [
      ...items.flatMap((item) => {
        const changed = plans.get(item?.id ?? '');
        return changed === undefined ? [item] : changed === null ? [] : [changed];
      }),
      ...[...plans].flatMap(([id, plan]) => (plan && !ids.has(id) ? [plan] : [])),
    ],
  };
}

/** The value of a plan or a record, as text: whether it is still what it was when the changes were worked out. */
export function rawOf(key: EntryKey, stored: Stored): string {
  if (kindOf(key) !== 'plan') {
    return recordsOf(key)
      .map((record) => String(stored[record] ?? ''))
      .join('\n');
  }
  const plan: Value | undefined = parsePlans(parseRecord(stored[PLAN_KEY])).find(({ id }) => id === idOf(key));
  return JSON.stringify(plan ?? null);
}
