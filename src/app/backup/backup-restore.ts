/**
 * Backing up a device and restoring a backup on it. Framework-free: the device is what `BackupDevice` says, so the same
 * code serves the app (backup.service.ts), the tests and, later, a backup kept elsewhere than in a file.
 */
import { parsePlans, PlanItem } from '../plan/plan';
import {
  artBoardArtBoardItemIdsKey,
  artBoardItemIdsKey,
  ART_BOARD_ITEM_PREFIX,
  ITEM_DATA_PREFIX,
  PLAN_KEY,
  WORKSPACE_PREFIX,
  workspaceKey,
} from '../services/storage-keys';
import { ArtBoardItem, ItemData } from '../store/models';
import { parseWorkspace, Workspace } from '../workspace/workspace';
import { BackupFile, BackupHeader, BackupNote, BackupRecord, noteImages, writeBackup } from './backup-format';
import { DeviceNote, DeviceState, MergeContext, planRestore, RestorePlan } from './backup-merge';

/** The device, as backups see it: its records (services/storage-keys.ts), its pictures and its settings. */
export interface BackupDevice {
  get(key: string): Promise<unknown>;
  getByPrefix(prefix: string): Promise<unknown[]>;
  /** Rejects when the record could not be saved. */
  set(key: string, value: unknown): Promise<void>;
  remove(keys: string[]): Promise<void>;
  /** A note's text as its owner sees it: with what is typed and not saved yet. `id` is the note's. */
  asTyped(id: string, stored: ItemData | undefined): ItemData | undefined;
  /** Runs a change of the lists of ids alone: no other tab changes them meanwhile (services/id-lists-lock.ts). */
  withLists<T>(change: () => Promise<T>): Promise<T>;
  /** Runs a change of the plans alone, which are one record (plan/plans-lock.ts). */
  withPlans<T>(change: () => Promise<T>): Promise<T>;
  /** Runs one restore at a time, whatever the number of tabs. */
  alone<T>(restore: () => Promise<T>): Promise<T>;
  imageIds(): Promise<ReadonlySet<string>>;
  readImage(id: string): Promise<Blob | undefined>;
  addImage(id: string, image: Blob): Promise<void>;
  /** The settings that are not this device's alone. */
  settings(): Record<string, unknown>;
  takesSettings(settings: Record<string, unknown>): boolean;
  setSettings(settings: Record<string, unknown>): void;
  /** Tells the app of a note that was written, for this tab to show it. Without a text, nothing was written in it. */
  written(note: { card: ArtBoardItem; text?: ItemData }, isNew: boolean): void;
}

const isRecord = <T extends { id: string }>(value: unknown): value is T =>
  !!value && typeof (value as { id?: unknown }).id === 'string';

const asIds = (value: unknown): string[] => (Array.isArray(value) ? (value as string[]) : []);

const readWorkspaces = async (device: BackupDevice): Promise<Workspace[]> =>
  (await device.getByPrefix(WORKSPACE_PREFIX))
    .map(parseWorkspace)
    .filter((workspace): workspace is Workspace => !!workspace);

/** A note's text, or undefined when nothing was ever written in it. */
function writtenText(device: BackupDevice, id: string, stored: unknown): ItemData | undefined {
  const text = device.asTyped(id, isRecord<ItemData>(stored) ? stored : undefined);
  return text && !text.empty ? text : undefined;
}

async function readNotes(device: BackupDevice): Promise<{ card: ArtBoardItem; text?: ItemData }[]> {
  const cards = (await device.getByPrefix(ART_BOARD_ITEM_PREFIX)).filter(isRecord<ArtBoardItem>);
  const texts = new Map(
    (await device.getByPrefix(ITEM_DATA_PREFIX)).filter(isRecord<ItemData>).map((text) => [text.id, text]),
  );
  return cards.map((card) => ({ card, text: writtenText(device, card.id, texts.get(card.id)) }));
}

// ---------------------------------------------------------------------------------------------------------------------
// Backing up
// ---------------------------------------------------------------------------------------------------------------------

export interface MadeBackup {
  file: Blob;
  notes: ArtBoardItem[];
  plans: number;
  images: number;
  /** Pictures its notes refer to that this device does not have: a synced note's are on the computer they were put on. */
  missingImages: number;
}

/** Everything the user made on this device, in one file. A note nothing was written in is left out. */
export async function backUp(device: BackupDevice, header: BackupHeader): Promise<MadeBackup> {
  const notes = (await readNotes(device)).filter((note): note is BackupNote => !!note.text);
  const workspaces = (await readWorkspaces(device)).filter(({ deleted }) => !deleted);
  const plans = parsePlans(await device.get(PLAN_KEY));
  const referred = new Set(notes.flatMap(({ text }) => noteImages(text)));
  const made = { notes: notes.map(({ card }) => card), plans: plans.length, images: 0, missingImages: 0 };

  async function* records(): AsyncGenerator<BackupRecord> {
    yield { type: 'settings', settings: device.settings() };
    for (const workspace of workspaces) {
      yield { type: 'workspace', workspace };
    }
    for (const plan of plans) {
      yield { type: 'plan', plan };
    }
    for (const { card, text } of notes) {
      yield { type: 'note', card, text };
    }
    // Last: a file that is cut short has the words, then as many pictures as came before the cut.
    for (const id of referred) {
      // One that cannot be read does not cost the rest.
      const image = await device.readImage(id).catch(() => undefined);
      if (image) {
        made.images++;
        yield { type: 'image', id, image };
      } else {
        made.missingImages++;
      }
    }
  }

  const file = await writeBackup(header, records());
  return { file, ...made };
}

// ---------------------------------------------------------------------------------------------------------------------
// Restoring
// ---------------------------------------------------------------------------------------------------------------------

/** What was restored, and what could not be. Nothing is left half written: what failed can be restored again. */
export interface RestoreResult {
  added: ArtBoardItem[];
  updated: ArtBoardItem[];
  /** The versions kept in the Archive, next to the newer one. */
  archived: number;
  plans: number;
  images: number;
  /** Notes that could not be saved. */
  failedNotes: number;
  failedImages: number;
  /** Plans, workspaces: what is neither a note nor a picture. */
  failedOthers: number;
  /** Something could not be saved for lack of room. */
  full: boolean;
}

/** How many notes are written before the lists of ids are: a tab closed meanwhile leaves no more than these off them. */
const BATCH = 25;

export async function readDevice(device: BackupDevice): Promise<DeviceState> {
  const notes = await readNotes(device);
  const all = new Set(asIds(await device.get(artBoardItemIdsKey())));
  const boards = new Map<string, Set<string>>();
  for (const boardId of new Set(notes.flatMap(({ card }) => card.boardId || []))) {
    boards.set(boardId, new Set(asIds(await device.get(artBoardArtBoardItemIdsKey(boardId)))));
  }
  return {
    notes: notes.map((note): DeviceNote => ({
      ...note,
      listed: all.has(note.card.id) && (!note.card.boardId || !!boards.get(note.card.boardId)?.has(note.card.id)),
    })),
    workspaces: await readWorkspaces(device),
    plans: parsePlans(await device.get(PLAN_KEY)),
    images: await device.imageIds(),
    takesSettings: (settings) => device.takesSettings(settings),
  };
}

export async function previewRestore(
  device: BackupDevice,
  file: BackupFile,
  context: MergeContext,
): Promise<RestorePlan> {
  return planRestore(file, await readDevice(device), context);
}

/** Restores a backup: planned again, as the device may have changed since the plan the user was shown. */
export function restore(device: BackupDevice, file: BackupFile, context: MergeContext): Promise<RestoreResult> {
  return device.alone(async () => {
    const plan = await previewRestore(device, file, context);
    return new Restore(device, file).run(plan);
  });
}

class Restore {
  private readonly result: RestoreResult = {
    added: [],
    updated: [],
    archived: 0,
    plans: 0,
    images: 0,
    failedNotes: 0,
    failedImages: 0,
    failedOthers: 0,
    full: false,
  };

  constructor(
    private readonly device: BackupDevice,
    private readonly file: BackupFile,
  ) {}

  async run(plan: RestorePlan): Promise<RestoreResult> {
    const { result } = this;
    // What the notes need comes before them. A picture that cannot be saved does not keep the words from coming back:
    // its place stays in the note, and restoring again puts it there.
    for (const id of plan.images) {
      const saved = await this.attempt(() => this.device.addImage(id, this.file.images.get(id)!));
      if (saved) {
        result.images++;
      } else {
        result.failedImages++;
      }
    }
    for (const workspace of plan.workspaces) {
      const saved = await this.device.withLists(() =>
        this.attempt(() => this.device.set(workspaceKey(workspace.id), workspace)),
      );
      if (!saved) {
        result.failedOthers++;
      }
    }
    if (plan.relist.length > 0) {
      await this.device.withLists(async () => {
        const still = await this.stillHere(plan.relist.map(({ card }) => card));
        if (!(await this.attempt(() => this.list(still)))) {
          result.failedNotes += still.length;
          return;
        }
        const texts = new Map(plan.relist.map(({ card, text }) => [card.id, text]));
        for (const card of still) {
          result.added.push(card);
          this.device.written({ card, text: texts.get(card.id) }, true);
        }
      });
    }
    for (let start = 0; start < plan.add.length; start += BATCH) {
      const batch = plan.add.slice(start, start + BATCH);
      const saved = await this.device.withLists(() => this.addNotes(batch));
      for (const { kind, card } of batch) {
        if (!saved.has(card.id)) {
          result.failedNotes++;
        } else if (kind === 'missing') {
          result.added.push(card);
        } else {
          result.archived++;
        }
      }
    }
    for (const update of plan.update) {
      await this.device.withLists(() => this.updateNote(update));
    }
    await this.addPlans(plan.plans);
    if (plan.settings) {
      this.device.setSettings(this.file.settings!);
    }
    return result;
  }

  /** Whether it went through. The error is only looked at: it is told by what the user reads. */
  private async attempt(change: () => Promise<unknown>): Promise<boolean> {
    try {
      await change();
      return true;
    } catch (error) {
      this.result.full ||= isFull(error);
      return false;
    }
  }

  private async stillHere(cards: ArtBoardItem[]): Promise<ArtBoardItem[]> {
    const found = await Promise.all(cards.map(({ id }) => this.device.get(ART_BOARD_ITEM_PREFIX + id)));
    return found.filter(isRecord<ArtBoardItem>);
  }

  /** Put notes on the lists the app reads them from: the board's, unless it is archived, and that of all of them. */
  private async list(cards: ArtBoardItem[]): Promise<void> {
    const lists = new Map<string, string[]>([[artBoardItemIdsKey(), cards.map(({ id }) => id)]]);
    for (const { id, boardId } of cards) {
      if (boardId) {
        const key = artBoardArtBoardItemIdsKey(boardId);
        lists.set(key, [...(lists.get(key) ?? []), id]);
      }
    }
    for (const [key, ids] of lists) {
      const stored = asIds(await this.device.get(key));
      const added = ids.filter((id) => !stored.includes(id));
      if (added.length > 0) {
        await this.device.set(key, [...stored, ...added]);
      }
    }
  }

  private async unlist(ids: ReadonlySet<string>, cards: ArtBoardItem[]): Promise<void> {
    const boards = cards.flatMap(({ boardId }) => (boardId ? [artBoardArtBoardItemIdsKey(boardId)] : []));
    for (const key of new Set([artBoardItemIdsKey(), ...boards])) {
      const stored = asIds(await this.device.get(key));
      if (stored.some((id) => ids.has(id))) {
        await this.device.set(
          key,
          stored.filter((id) => !ids.has(id)),
        );
      }
    }
  }

  /**
   * Write notes under ids that are new, and return the ids of those that are saved whole. The words before the card: a
   * tab that sees the card come finds them. Of one that fails nothing is left.
   */
  private async addNotes(notes: BackupNote[]): Promise<Set<string>> {
    const saved: BackupNote[] = [];
    for (const note of notes) {
      const keys = [ITEM_DATA_PREFIX + note.card.id, ART_BOARD_ITEM_PREFIX + note.card.id];
      const isSaved = await this.attempt(async () => {
        await this.device.set(keys[0], note.text);
        await this.device.set(keys[1], note.card);
      });
      if (isSaved) {
        saved.push(note);
      } else {
        await this.attempt(() => this.device.remove(keys));
      }
    }
    const cards = saved.map(({ card }) => card);
    if (saved.length > 0 && !(await this.attempt(() => this.list(cards)))) {
      const ids = new Set(cards.map(({ id }) => id));
      await this.attempt(() =>
        this.device.remove([...ids].flatMap((id) => [ART_BOARD_ITEM_PREFIX + id, ITEM_DATA_PREFIX + id])),
      );
      await this.attempt(() => this.unlist(ids, cards));
      return new Set();
    }
    saved.forEach((note) => this.device.written(note, true));
    return new Set(cards.map(({ id }) => id));
  }

  /** Give a note here the backup's words, once those they take the place of are safe in the Archive. */
  private async updateNote({ card, text, was, kept, otherwise }: RestorePlan['update'][number]): Promise<void> {
    const { result, device } = this;
    const textKey = ITEM_DATA_PREFIX + card.id;
    const [storedCard, storedText] = [await device.get(ART_BOARD_ITEM_PREFIX + card.id), await device.get(textKey)];
    if (!isRecord<ArtBoardItem>(storedCard)) {
      // Deleted since the plan was made: it stays so, and restoring again would bring it back.
      result.failedNotes++;
      return;
    }
    // Written in since: its words are the newer ones now.
    const isChanged = (writtenText(device, card.id, storedText)?.modifiedDate ?? '') !== was;
    const archived = isChanged ? otherwise : kept;
    if (archived) {
      if (!(await this.addNotes([archived])).size) {
        result.failedNotes++;
        return;
      }
      result.archived++;
    }
    if (isChanged) {
      return;
    }
    if (!(await this.attempt(() => device.set(textKey, text)))) {
      result.failedNotes++;
      return;
    }
    result.updated.push(storedCard);
    // As it is now: it may have been moved, pinned or archived since. Left without the mark, the note is whole.
    const marked = { ...storedCard, silent: false, modifiedDate: card.modifiedDate, restoredFrom: card.restoredFrom };
    await this.attempt(() => device.set(ART_BOARD_ITEM_PREFIX + card.id, marked));
    device.written({ card: marked, text }, false);
  }

  private async addPlans(plans: PlanItem[]): Promise<void> {
    if (plans.length === 0) {
      return;
    }
    const add = async () => {
      const stored = await this.device.get(PLAN_KEY);
      const items = (stored as { items?: unknown } | null | undefined)?.items;
      const here = Array.isArray(items) ? (items as PlanItem[]) : [];
      const ids = new Set(here.map((plan) => plan?.id));
      await this.device.set(PLAN_KEY, { items: [...here, ...plans.filter(({ id }) => !ids.has(id))] });
    };
    const saved = await this.attempt(() => this.device.withPlans(add));
    if (saved) {
      this.result.plans = plans.length;
    } else {
      this.result.failedOthers += plans.length;
    }
  }
}

/** Whether a write was refused for lack of room, on the device or in what the browser lets Noteme use of it. */
function isFull(error: unknown): boolean {
  const { name, message } = (error ?? {}) as { name?: unknown; message?: unknown };
  return name === 'QuotaExceededError' || /quota|no.?space|disk.?full/i.test(String(message));
}
