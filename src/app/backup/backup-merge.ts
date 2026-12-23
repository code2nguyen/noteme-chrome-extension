/**
 * What restoring a backup would change on a device, worked out without changing anything: Settings shows it before the
 * user confirms, and `restore` (backup-restore.ts) carries it out. Framework-free and pure.
 *
 * It adds, and never removes. A note is recognised by its id, or by the ids it had before (`replaces`). One that is
 * not here comes back under a new id: it may have been deleted, and a note is not written again
 * under an id that was deleted here (DataService.undeleteNote). Of two versions of a note the newer one is the note, and the other is kept in the Archive
 * whenever it may hold words the newer one does not.
 */
import type { PlanItem } from '../plan/plan';
import { ArtBoardItem, ItemData } from '../store/models';
import { nothingWritten } from '../services/utils';
import { DEFAULT_WORKSPACE_ID, Workspace } from '../workspace/workspace';
import { BackupFile, BackupNote, noteImages } from './backup-format';

/** What a device holds, as far as a merge needs to know. */
export interface DeviceState {
  notes: DeviceNote[];
  /** With the records of the deleted ones. */
  workspaces: Workspace[];
  plans: PlanItem[];
  /** The ids of the pictures it has. */
  images: ReadonlySet<string>;
  /** Whether it takes the settings of a backup: only when none were chosen here, and those are not the same. */
  takesSettings: (settings: Record<string, unknown>) => boolean;
}

export interface DeviceNote {
  card: ArtBoardItem;
  /** Undefined when nothing was ever written in it. */
  text?: ItemData;
  /** On the lists of ids the app reads its notes from. One left off them is shown nowhere. */
  listed: boolean;
}

/** A note to write under an id that is new. */
export interface NewNote extends BackupNote {
  /** The note of the backup it is, for the counts. */
  kind: 'missing' | 'other version';
}

/** A note here that takes the backup's words. */
export interface NoteUpdate extends BackupNote {
  /** The date of the words it takes the place of: they may have changed by the time it is written. */
  was: string;
  /** Those words, for the Archive, when they may not be in the backup's. */
  kept?: BackupNote;
  /** The backup's words as a note of their own, for the Archive: written instead if the note has changed meanwhile. */
  otherwise: BackupNote;
}

export interface RestorePlan {
  add: NewNote[];
  update: NoteUpdate[];
  /** Notes that are here already but on no list, by id: a restore that was interrupted leaves them so. */
  relist: Omit<DeviceNote, 'listed'>[];
  /** How many notes stay as they are because what is here is newer. */
  newer: number;
  /** How many are here already, the same. */
  same: number;
  workspaces: Workspace[];
  /** How many of them are here, and take the backup's name, icon and colour. */
  workspacesChanged: number;
  plans: PlanItem[];
  /** The ids of the pictures to add. */
  images: string[];
  settings: boolean;
}

export interface MergeContext {
  /** ISO date. */
  now: string;
  newId: () => string;
  /** Put the backup's version of the notes that are newer here in the Archive too: words lost since are in it. */
  keepOlder?: boolean;
}

/** Whether a plan would change nothing. */
export function changesNothing(plan: RestorePlan): boolean {
  return (
    [plan.add, plan.update, plan.relist, plan.workspaces, plan.plans, plan.images].every((list) => list.length === 0) &&
    !plan.settings
  );
}

const time = (date: string | undefined) => (date ? Date.parse(date) || 0 : 0);

/** A value written the same way whatever the order of its fields, and without the undefined ones. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_, field: unknown) =>
    field && typeof field === 'object' && !Array.isArray(field)
      ? Object.fromEntries(Object.entries(field).sort(([a], [b]) => (a < b ? -1 : 1)))
      : field,
  );
}

/** Whether two versions of a note say the same: its words, title and tags. */
function sameWords(a: ItemData, b: ItemData): boolean {
  const words = ({ data, dataType, properties }: ItemData) =>
    canonical({ data, dataType, properties: properties ?? {} });
  return words(a) === words(b);
}

/** Every id a note has or had. */
const idsOf = ({ id, replaces }: ArtBoardItem): string[] => [id, ...(replaces ?? [])];

/**
 * The date of the last version both sides are known to have had, if any: one was restored from the other then. What is
 * dated after it was written since, on that side alone.
 */
function commonVersion(here: ArtBoardItem, there: ArtBoardItem): number | undefined {
  const dates: number[] = [];
  if (here.restoredFrom && idsOf(there).includes(here.restoredFrom.id)) {
    dates.push(time(here.restoredFrom.version));
  }
  if (there.restoredFrom && idsOf(here).includes(there.restoredFrom.id)) {
    dates.push(time(there.restoredFrom.version));
  }
  return dates.length > 0 ? Math.max(...dates) : undefined;
}

type Verdict = 'same' | 'newer here' | 'newer there' | 'both changed';

function compare(here: Required<DeviceNote>, there: BackupNote): Verdict {
  if (sameWords(here.text, there.text)) {
    return 'same';
  }
  const hereAt = time(here.text.modifiedDate);
  const thereAt = time(there.text.modifiedDate);
  const common = commonVersion(here.card, there.card);
  if (common !== undefined) {
    const changedHere = hereAt > common;
    const changedThere = thereAt > common;
    if (changedHere !== changedThere) {
      return changedHere ? 'newer here' : 'newer there';
    }
    if (changedHere) {
      return 'both changed';
    }
  }
  // Nothing tells whether the older one is what the newer one was written from. In the backup, it is: a backup is made
  // to be older, and it still has it. Here, it may be the only copy of what was written.
  return hereAt > thereAt ? 'newer here' : 'both changed';
}

const originOf = ({ card, text }: BackupNote) => ({ id: card.id, version: text.modifiedDate });

/** A version of a note, as a note of its own in the Archive. It does not say it `replaces` the note: that is still there. */
function archivedCopy(version: BackupNote, { now, newId }: MergeContext): BackupNote {
  const id = newId();
  const { replaces: _replaces, boardId: _board, starred: _starred, starredDate: _pinned, ...card } = version.card;
  return {
    card: { ...card, id, silent: false, archivedDate: now, modifiedDate: now, restoredFrom: originOf(version) },
    text: { ...version.text, id },
  };
}

/**
 * Which workspaces to add or change, and where the notes of each of the backup's go. The ones here change first: a name
 * one of them gives up, or takes, is known before those that are missing are matched by name.
 */
function mergeWorkspaces(file: BackupFile, state: DeviceState, needed: ReadonlySet<string>, context: MergeContext) {
  const here = new Map(state.workspaces.map((workspace) => [workspace.id, workspace]));
  const changed = newerWorkspaces(file, here);
  const add = [...changed];
  const target = new Map<string, string>();
  const byName = new Map(
    [...new Map([...here, ...changed.map((workspace) => [workspace.id, workspace] as const)]).values()]
      .filter(({ deleted, name }) => !deleted && name)
      .map(({ id, name }) => [name.toLowerCase(), id]),
  );
  for (const workspace of file.workspaces) {
    const current = here.get(workspace.id);
    if ((current && !current.deleted) || workspace.id === DEFAULT_WORKSPACE_ID) {
      continue;
    }
    const sameName = byName.get(workspace.name.toLowerCase());
    if (sameName) {
      target.set(workspace.id, sameName);
      continue;
    }
    // Deleted here, it stays deleted unless a note that comes back was in it, and then has a new id, as a note does.
    if (current && !needed.has(workspace.id)) {
      continue;
    }
    const added = current ? { ...workspace, id: context.newId() } : workspace;
    target.set(workspace.id, added.id);
    byName.set(added.name.toLowerCase(), added.id);
    add.push(added);
  }
  return { add, changed: changed.length, target };
}

/**
 * The workspaces here the backup has newer. One whose newer name another workspace would also have is left as it is:
 * nothing would tell them apart. There always is a default workspace, without a record until it is changed.
 */
function newerWorkspaces(file: BackupFile, here: ReadonlyMap<string, Workspace>): Workspace[] {
  const newer = new Map(
    file.workspaces
      .filter(({ id, modifiedDate }) => {
        const current = here.get(id);
        return current
          ? !current.deleted && time(modifiedDate) > time(current.modifiedDate)
          : id === DEFAULT_WORKSPACE_ID;
      })
      .map((workspace) => [workspace.id, workspace]),
  );
  // One left as it is keeps a name that another may have been about to take: looked at again until none is.
  for (;;) {
    const names = [...new Map([...here, ...newer]).values()].filter(({ deleted, name }) => !deleted && name);
    const clash = [...newer.values()].find(({ id, name }) =>
      names.some((other) => other.id !== id && other.name.toLowerCase() === name.toLowerCase()),
    );
    if (!clash) {
      return [...newer.values()];
    }
    newer.delete(clash.id);
  }
}

export function planRestore(file: BackupFile, state: DeviceState, context: MergeContext): RestorePlan {
  const here = new Map(state.notes.map((note) => [note.card.id, note]));
  const broughtBackAs = new Map(state.notes.flatMap(({ card }) => (card.replaces ?? []).map((id) => [id, card.id])));
  const find = ({ card }: BackupNote): DeviceNote | undefined => {
    for (const id of idsOf(card)) {
      const note = here.get(id) ?? here.get(broughtBackAs.get(id) ?? '');
      if (note) {
        return note;
      }
    }
    return undefined;
  };
  // The versions restored earlier whose words are still those: they are not added a second time.
  const versionsHere = new Set(
    state.notes.flatMap(({ card: { restoredFrom }, text }) =>
      restoredFrom && text?.modifiedDate === restoredFrom.version ? [`${restoredFrom.id} ${restoredFrom.version}`] : [],
    ),
  );

  // Each note here is one note of the file at most: the one with its very id first.
  const matches = new Map<BackupNote, DeviceNote>();
  const matched = new Set<DeviceNote>();
  for (const candidates of [(note: BackupNote) => here.get(note.card.id), find]) {
    for (const note of file.notes) {
      const found = matches.has(note) ? undefined : candidates(note);
      if (found && !matched.has(found)) {
        matches.set(note, found);
        matched.add(found);
      }
    }
  }

  const missing = file.notes.filter((note) => !matches.has(note));
  const inUse = new Set(missing.flatMap(({ card }) => card.workspaceId ?? []));
  const { add: workspaces, changed: workspacesChanged, target } = mergeWorkspaces(file, state, inUse, context);
  const plan: RestorePlan = {
    add: missing.map((note) => {
      const id = context.newId();
      const { workspaceId } = note.card;
      return {
        kind: 'missing',
        card: {
          ...note.card,
          id,
          ...(workspaceId ? { workspaceId: target.get(workspaceId) ?? workspaceId } : {}),
          // Never a note that is here: another device drops the ones named.
          replaces: idsOf(note.card).filter((old) => !here.has(old)),
          restoredFrom: originOf(note),
        },
        text: { ...note.text, id },
      };
    }),
    update: [],
    relist: [],
    newer: 0,
    same: 0,
    workspaces,
    workspacesChanged,
    plans: [],
    images: [],
    settings: !!file.settings && state.takesSettings(file.settings),
  };

  // The texts whose pictures have to be here once it is done.
  const texts: ItemData[] = plan.add.map(({ text }) => text);
  for (const [note, found] of matches) {
    const { card } = found;
    if (!found.listed) {
      plan.relist.push({ card, text: found.text });
    }
    const text = found.text;
    // Nothing written in it here: there is nothing to lose, and nothing to compare.
    const verdict = text ? compare({ ...found, text }, note) : 'newer there';
    /** The backup's version, for the Archive: in the workspace the note is in here. */
    const version = { text: note.text, card: { ...note.card, workspaceId: card.workspaceId } };
    const isRestored = versionsHere.has(`${note.card.id} ${note.text.modifiedDate}`);
    if (verdict === 'same') {
      plan.same += found.listed ? 1 : 0;
    } else if (verdict === 'newer here' && !context.keepOlder) {
      plan.newer++;
    } else if (text && time(text.modifiedDate) >= time(note.text.modifiedDate)) {
      if (isRestored || nothingWritten(note.text)) {
        plan.newer++;
      } else {
        const copy = archivedCopy(version, context);
        plan.add.push({ kind: 'other version', ...copy });
        texts.push(copy.text);
      }
    } else {
      plan.update.push({
        // Its place, colour, pin, workspace and whether it is archived stay as they are here.
        card: { ...card, modifiedDate: context.now, restoredFrom: originOf(note) },
        text: { ...note.text, id: card.id },
        was: text?.modifiedDate ?? '',
        // Kept already by a restore that failed after that.
        ...(text &&
        verdict === 'both changed' &&
        !nothingWritten(text) &&
        !versionsHere.has(`${card.id} ${text.modifiedDate}`)
          ? { kept: archivedCopy({ card, text }, context) }
          : {}),
        otherwise: archivedCopy(version, context),
      });
      texts.push(note.text);
    }
    if (text) {
      texts.push(text);
    }
  }

  const planIds = new Set(state.plans.map(({ id }) => id));
  plan.plans = file.plans.filter(({ id }) => !planIds.has(id));
  plan.images = [...new Set(texts.flatMap(noteImages))].filter((id) => file.images.has(id) && !state.images.has(id));
  return plan;
}
