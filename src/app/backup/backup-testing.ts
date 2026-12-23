/** A device in memory, and notes to put on it: what the backup's specs share. */
import type { PlanItem } from '../plan/plan';
import { artBoardArtBoardItemIdsKey, artBoardItemIdsKey } from '../services/storage-keys';
import { ExtensionId } from '../extension-id';
import { ArtBoardItem, DEFAULT_BOARD_ID, ItemData } from '../store/models';
import { DataType } from '../store/models/data-type';
import type { Workspace } from '../workspace/workspace';
import { BackupFile, readBackup } from './backup-format';
import type { MergeContext } from './backup-merge';
import { BackupDevice, backUp, restore } from './backup-restore';

export const PICTURE = '0b6f7f5e-2f8e-4a4f-9d55-6f1c1a4e2b10';

/** Noon of a day of January 2026. */
export const day = (date: number) => `2026-01-${String(date).padStart(2, '0')}T12:00:00.000Z`;

export class FakeDevice implements BackupDevice {
  /** As chrome.storage holds them: JSON strings. */
  readonly records = new Map<string, string>();
  readonly images = new Map<string, Blob>();
  readonly typed = new Map<string, Partial<ItemData>>();
  chosen: Record<string, unknown> = {};
  /** Refuses a write by throwing. */
  onSet: (key: string) => void = () => undefined;
  onImage: () => void = () => undefined;

  async get(key: string): Promise<unknown> {
    const text = this.records.get(key);
    return text === undefined ? null : JSON.parse(text);
  }
  async getByPrefix(prefix: string): Promise<unknown[]> {
    return [...this.records].filter(([key]) => key.startsWith(prefix)).map(([, text]) => JSON.parse(text));
  }
  async set(key: string, value: unknown): Promise<void> {
    this.onSet(key);
    this.records.set(
      key,
      JSON.stringify(Array.isArray(value) ? value : { ...(value as object), sourceId: 'tab', trust: 'local' }),
    );
  }
  async remove(keys: string[]): Promise<void> {
    keys.forEach((key) => this.records.delete(key));
  }
  asTyped(id: string, stored: ItemData | undefined): ItemData | undefined {
    const edit = this.typed.get(id);
    return edit ? ({ ...stored, id, ...edit, empty: false } as ItemData) : stored;
  }
  withLists = <T>(change: () => Promise<T>) => change();
  withPlans = <T>(change: () => Promise<T>) => change();
  alone = <T>(change: () => Promise<T>) => change();
  imageIds = async () => new Set(this.images.keys());
  readImage = async (id: string) => this.images.get(id);
  async addImage(id: string, image: Blob): Promise<void> {
    this.onImage();
    this.images.set(id, image);
  }
  settings = () => this.chosen;
  takesSettings = (settings: Record<string, unknown>) =>
    Object.keys(this.chosen).length === 0 && Object.keys(settings).length > 0;
  setSettings = (settings: Record<string, unknown>) => void (this.chosen = settings);
  /** The ids of the notes the tab was told of. */
  readonly told: string[] = [];
  written = ({ card }: { card: ArtBoardItem }) => void this.told.push(card.id);

  // What the tests put on it and look at.

  async put(...notes: { card: ArtBoardItem; text?: ItemData }[]): Promise<this> {
    for (const { card, text } of notes) {
      await this.set(`ART_BOARD_ITEM__${card.id}`, card);
      if (text) {
        await this.set(`ITEM_DATA__${card.id}`, text);
      }
      const lists = [artBoardItemIdsKey(), ...(card.boardId ? [artBoardArtBoardItemIdsKey(card.boardId)] : [])];
      for (const key of lists) {
        await this.set(key, [...(((await this.get(key)) as string[] | null) ?? []), card.id]);
      }
    }
    return this;
  }
  async delete(id: string): Promise<void> {
    await this.remove([`ART_BOARD_ITEM__${id}`, `ITEM_DATA__${id}`]);
    for (const key of [artBoardItemIdsKey(), artBoardArtBoardItemIdsKey(DEFAULT_BOARD_ID)]) {
      await this.set(
        key,
        ((await this.get(key)) as string[]).filter((other) => other !== id),
      );
    }
  }
  write(id: string, data: string, modifiedDate: string): void {
    const key = `ITEM_DATA__${id}`;
    this.records.set(key, JSON.stringify({ ...JSON.parse(this.records.get(key)!), data, modifiedDate }));
  }
  async putPlans(...items: PlanItem[]): Promise<void> {
    await this.set('PLAN__ITEMS', { items });
  }
  async putWorkspace(workspace: Workspace): Promise<void> {
    await this.set(`WORKSPACE__${workspace.id}`, workspace);
  }
  cards(): ArtBoardItem[] {
    return [...this.records]
      .filter(([key]) => key.startsWith('ART_BOARD_ITEM__'))
      .map(([, text]) => JSON.parse(text) as ArtBoardItem);
  }
  text(id: string): ItemData {
    return JSON.parse(this.records.get(`ITEM_DATA__${id}`)!) as ItemData;
  }
  /** The words on the board, and in the Archive: what the user sees, from the lists the app reads. */
  async shown(): Promise<{ board: string[]; archive: string[] }> {
    const all = ((await this.get(artBoardItemIdsKey())) as string[] | null) ?? [];
    const board = ((await this.get(artBoardArtBoardItemIdsKey(DEFAULT_BOARD_ID))) as string[] | null) ?? [];
    const words = (ids: string[]) => ids.map((id) => String(this.text(id).data)).sort();
    return { board: words(board), archive: words(all.filter((id) => !board.includes(id))) };
  }
  /** Everything on it, for a restore that should change nothing. */
  snapshot(): string {
    return JSON.stringify([[...this.records].sort(), [...this.images.keys()].sort(), this.chosen]);
  }
}

export function note(id: string, data = `Words of ${id}`, modified = day(5), card: Partial<ArtBoardItem> = {}) {
  return {
    card: {
      id,
      boardId: DEFAULT_BOARD_ID,
      extensionId: ExtensionId.TextNote,
      colorIndex: 3,
      properties: { pad: 'memo' },
      gridPosition: { order: 4, rows: 10, screenColumns: { Large: 3, Medium: 3, Small: 3, XSmall: 1 } },
      modifiedDate: modified,
      ...card,
    } as ArtBoardItem,
    text: {
      id,
      data,
      dataType: DataType.MARKDOWN,
      empty: false,
      createdDate: day(1),
      modifiedDate: modified,
    } as ItemData,
  };
}

export const workspace = (id: string, name: string, change: Partial<Workspace> = {}): Workspace => ({
  id,
  name,
  icon: 'work',
  color: 'blue',
  createdDate: day(1),
  modifiedDate: day(1),
  ...change,
});

let ids = 0;
export const context = (now = day(20)): MergeContext => ({ now, newId: () => `new-${++ids}` });

export const backupOf = async (device: FakeDevice): Promise<BackupFile> =>
  readBackup((await backUp(device, { created: day(10) })).file);

export const restoreOn = (device: FakeDevice, file: BackupFile, now?: string) => restore(device, file, context(now));

/** Lines as a file: a header, unless the first line is one. */
export const fileOf = (...records: unknown[]): Blob =>
  new Blob([records.map((record) => (typeof record === 'string' ? record : JSON.stringify(record))).join('\n')]);
