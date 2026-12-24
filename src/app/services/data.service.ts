import { inject, Injectable } from '@angular/core';
import { Actions, ofType } from '@ngrx/effects';
import { Store } from '@ngrx/store';
import { firstValueFrom, merge, Observable, Subject, timer } from 'rxjs';
import { filter, map, take, tap } from 'rxjs/operators';
import { ArtBoardItemActions, ArtBoardItemApiActions, ItemDataActions, ItemDataApiActions } from '../store/actions';
import { holdsUpdate, mergeItemDataUpdates } from '../store/item-data-updates';
import { ArtBoardItem, DEFAULT_BOARD_ID, ItemData } from '../store/models';
import { ArtBoardItemPosition } from '../store/models/art-board-item-position';
import { GridPosition } from '../store/models/grid-position';
import {
  selectArchivedArtBoardItems,
  selectArtBoardItemById,
  selectArtBoardItemsByBoardId,
  selectArtBoardItemSearchLoading,
  selectArtBoardItemSearchResults,
  selectIsAllLoadedArtBoardItems,
  selectItemDataById,
} from '../store/reducers';
import { ImageStore, referencedImages } from './image-store';
import { INSTANCE_ID } from './instance-id';
import { normalizeItemData } from './migration';
import { StoreSyncService } from './store-sync.service';
import { WritingHold } from './writing-lock';
import { createEmptyItemData, getCurrentDate, isNotNullOrUndefined, nothingWritten, uuid } from './utils';

/** The longest a save asked for is waited for, in ms: after that it counts as failed. */
const SAVE_LIMIT = 10_000;

/** A note just deleted, as it was stored (a 2.x one in its own form): what `undeleteNote` writes again. */
export interface DeletedNote {
  artBoardItem: ArtBoardItem;
  itemData: ItemData;
}

@Injectable({ providedIn: 'root' })
export class DataService {
  private readonly store = inject(Store);
  private readonly actions = inject(Actions);
  private readonly instanceId = inject(INSTANCE_ID);
  private readonly images = inject(ImageStore);
  /**
   * The edits not saved yet, by note: they reach the store after a pause (item-data.effects.ts), and until then a new
   * note still reads as empty there. Once they are saved, the store has the note as written.
   */
  private readonly unsaved = new Map<string, Partial<ItemData>>();
  /** The notes a write of this tab failed for: their edits wait for nothing but `saveNow`. */
  private readonly failed = new Set<string>();
  /** Everything typed was saved at once, on request. */
  readonly savedNow = new Subject<void>();
  /** Keeps the sync with Google Drive from writing in a note under them. */
  private readonly writing = new WritingHold();

  constructor() {
    inject(StoreSyncService).unsaved = (itemDataId) => this.isUnsaved(itemDataId);
    this.actions.pipe(ofType(ItemDataApiActions.updateItemDataSuccess)).subscribe(({ itemData }) => {
      // An edit made while the one before it was being written still waits for its own save.
      const edit = this.unsaved.get(itemData.id);
      if (edit && holdsUpdate(itemData, edit)) {
        this.forget(itemData.id);
      } else if (this.failed.has(itemData.id) && itemData.sourceId !== this.instanceId) {
        // Written since by another tab or computer, and shown so here: the words that could not be saved are not to be
        // put over it later. Others may be on their way, so the sync is still held for its time.
        this.failed.delete(itemData.id);
        this.unsaved.delete(itemData.id);
      }
    });
    this.actions
      .pipe(ofType(ItemDataApiActions.updateItemDataFailure))
      .subscribe(({ itemDataId }) => this.failed.add(itemDataId));
    // Its edits are dropped with it (item-data.effects.ts), and are not to be laid over the note if it comes back.
    this.actions
      .pipe(ofType(ItemDataApiActions.deleteItemDataSuccess))
      .subscribe(({ itemDataId }) => this.forget(itemDataId));
    // Those its editor sends as it goes too. As long as the note is there, it may not be deleted after all: they are
    // still to be saved then.
    this.actions.pipe(ofType(ItemDataApiActions.updateItemDataDropped)).subscribe(({ itemDataId }) => {
      if (!this.inStore(itemDataId)) {
        this.forget(itemDataId);
      } else if (this.unsaved.size === 1) {
        this.writing.finish();
      }
    });
  }

  isUnsaved(itemDataId: string): boolean {
    return this.unsaved.has(itemDataId);
  }

  hasUnsaved(): boolean {
    return this.unsaved.size > 0;
  }

  /**
   * Saves every edit not saved yet, without waiting for a pause in the typing, and those a failed write left behind.
   * True once all are written, false when one could not be.
   */
  saveNow(): Promise<boolean> {
    const waiting = new Map(this.unsaved);
    if (waiting.size === 0) {
      return Promise.resolve(true);
    }
    const saved = this.actions.pipe(
      ofType(
        ItemDataApiActions.updateItemDataSuccess,
        // Its note is being deleted, or is gone: nothing to save any more.
        ItemDataApiActions.updateItemDataDropped,
        ItemDataApiActions.deleteItemDataSuccess,
      ),
      tap((action) => {
        if (!('itemData' in action)) {
          waiting.delete(action.itemDataId);
          return;
        }
        // What is typed from here on has its own save.
        const edit = waiting.get(action.itemData.id);
        if (edit && holdsUpdate(action.itemData, edit)) {
          waiting.delete(action.itemData.id);
        }
      }),
      filter(() => waiting.size === 0),
      map(() => true),
      tap(() => this.savedNow.next()),
    );
    const failed = merge(this.actions.pipe(ofType(ItemDataApiActions.updateItemDataFailure)), timer(SAVE_LIMIT)).pipe(
      map(() => false),
    );
    const answer = firstValueFrom(merge(saved, failed));
    // Those still waiting are merged with the same edit; one whose write failed waits nowhere else.
    for (const [id, edit] of waiting) {
      this.updateDataItem({ ...edit, id });
    }
    this.store.dispatch(ItemDataActions.saveWaitingItemData());
    return answer;
  }

  private forget(itemDataId: string): void {
    this.unsaved.delete(itemDataId);
    this.failed.delete(itemDataId);
    if (this.unsaved.size === 0) {
      this.writing.finish();
    }
  }

  /** A write of this tab's edits to a note went through: a failed write never says so, nor an edit of another tab. */
  written(itemDataId: string): Observable<unknown> {
    return this.actions.pipe(
      ofType(ItemDataApiActions.updateItemDataSuccess),
      filter(({ itemData }) => itemData.id === itemDataId && itemData.sourceId === this.instanceId),
    );
  }

  getItemData(itemDataId: string): Observable<ItemData> {
    this.store.dispatch(ItemDataActions.getItemData({ itemDataId }));
    return this.store.select(selectItemDataById(itemDataId)).pipe(filter(isNotNullOrUndefined));
  }

  updateDataItem(itemData: Partial<ItemData>): void {
    if (itemData.id) {
      this.writing.begin();
      this.unsaved.set(itemData.id, mergeItemDataUpdates([this.unsaved.get(itemData.id) ?? {}, itemData]));
    }
    this.store.dispatch(ItemDataActions.updateItemData({ itemData }));
  }

  getSearchResults(): Observable<ArtBoardItem[]> {
    return this.store.select(selectArtBoardItemSearchResults);
  }

  selectArtBoardItemSearchLoading(): Observable<boolean> {
    return this.store.select(selectArtBoardItemSearchLoading);
  }

  getArtBoardItems(boardId: string, force = true): Observable<ArtBoardItem[]> {
    if (force) {
      this.store.dispatch(ArtBoardItemActions.loadArtBoardItems({ boardId }));
    }
    return this.store.select(selectArtBoardItemsByBoardId(boardId));
  }

  /** Read every note, on the board or not (a page opened by its link, or from the search). */
  loadAllArtBoardItems(): void {
    this.store.dispatch(ArtBoardItemActions.getAllArtBoardItems());
  }

  isAllArtBoardItemsLoaded(): Observable<boolean> {
    return this.store.select(selectIsAllLoadedArtBoardItems);
  }

  getArchivedArtBoardItems(): Observable<ArtBoardItem[]> {
    this.store.dispatch(ArtBoardItemActions.getAllArtBoardItems());
    return this.store.select(selectArchivedArtBoardItems);
  }

  getArtBoardItemById(artBoardItemId: string): Observable<ArtBoardItem | undefined> {
    return this.store.select(selectArtBoardItemById(artBoardItemId));
  }

  addArtBoardItem(artBoardItem: ArtBoardItem): void {
    this.store.dispatch(ArtBoardItemActions.createArtBoardItem({ artBoardItem }));
  }

  toggleArtBoardItemStarState(artBoardItem: ArtBoardItem): void {
    const starred = !artBoardItem.starred;
    this.updateArtBoardItem({ ...artBoardItem, starred, starredDate: starred ? new Date().toISOString() : undefined });
  }

  changeArtBoardItemPosition(artBoardItemId: string, position: GridPosition): void {
    this.updateArtBoardItemById(artBoardItemId, { gridPosition: position });
  }

  changeArtBoardItemColorIndex(artBoardItemId: string, colorIndex: number): void {
    this.updateArtBoardItemById(artBoardItemId, { colorIndex });
  }

  changeAllArtBoardItemPosition(artBoardItemsPosition: ArtBoardItemPosition[]): void {
    this.store.dispatch(ArtBoardItemActions.updateAllArtBoardItemLayout({ itemLayouts: artBoardItemsPosition }));
  }

  changeArtBoardItemProperties(properties: Record<string, unknown>, artBoardItem: ArtBoardItem): void {
    this.updateArtBoardItem({ ...artBoardItem, properties: { ...artBoardItem.properties, ...properties } });
  }

  updateArtBoardItem(artBoardItem: ArtBoardItem): void {
    this.store.dispatch(ArtBoardItemActions.updateArtBoardItem({ artBoardItem }));
  }

  moveArtBoardItem(artBoardItemId: string, workspaceId: string): void {
    this.store.dispatch(ArtBoardItemActions.moveArtBoardItem({ artBoardItemId, workspaceId }));
  }

  removeArtBoardItem(artBoardItem: ArtBoardItem): void {
    this.store.dispatch(
      ArtBoardItemActions.deleteArtBoardItem({ boardId: artBoardItem.boardId, artBoardItemId: artBoardItem.id }),
    );
  }

  /**
   * Delete a note, at once as `removeArtBoardItem` does, and once it is gone hand it back as it was, for
   * `undeleteNote`: with the words typed just before, which a deletion drops before they are saved. Null when there is
   * nothing to bring back: nothing is written in the note, or it could not be deleted.
   */
  async deleteNote(artBoardItem: ArtBoardItem): Promise<DeletedNote | null> {
    const inStore = this.inStore(artBoardItem.id);
    const edit = this.unsaved.get(artBoardItem.id);
    // Asked first: the board a page's deletion leads to may clean the images up at once (image-cleanup.ts).
    this.keepImages([inStore, edit]);
    const gone = firstValueFrom(
      this.actions.pipe(
        ofType(ArtBoardItemApiActions.deleteArtBoardItemSuccess, ArtBoardItemApiActions.deleteArtBoardItemFailure),
        filter(({ artBoardItemId }) => artBoardItemId === artBoardItem.id),
        // The answer of the deletion itself: the storage's own change says so too, sooner, but not what was stored.
        filter((action) => 'error' in action || action.itemData !== undefined),
      ),
    );
    this.removeArtBoardItem(artBoardItem);
    const answer = await gone;
    if ('error' in answer) {
      return null;
    }
    // What was stored rather than what the store has, which may not have read it (or read it before it was there).
    const stored =
      answer.itemData && !answer.itemData.empty ? answer.itemData : (inStore ?? createEmptyItemData(artBoardItem.id));
    const itemData = edit ? this.withEdit(normalizeItemData(stored), edit) : stored;
    this.keepImages([itemData]);
    return nothingWritten(itemData) ? null : { artBoardItem, itemData };
  }

  /**
   * Write a deleted note again, as it was and where it was, under a new id, which it is returned with. It does
   * not take back the one it had: every open tab drops the saves to it (item-data.effects.ts), and its removal may still be on its
   * way to chrome.storage.sync, whose echo would take the note off the board a second time. The card says which ids it
   * had: a device that still holds the note under one of them drops it (ChromeStorageApi.takeInRemote). Null when it
   * could not be written: `note` is then its only copy.
   */
  async undeleteNote(note: DeletedNote): Promise<ArtBoardItem | null> {
    const id = uuid();
    const { artBoardItem: was } = note;
    const artBoardItem = { ...was, id, replaces: [...(was.replaces ?? []), was.id] };
    const written = firstValueFrom(
      this.actions.pipe(
        ofType(ArtBoardItemApiActions.createArtBoardItemSuccess, ArtBoardItemApiActions.createArtBoardItemFailure),
        filter((action) => ('artBoardItem' in action ? action.artBoardItem.id : action.artBoardItemId) === id),
        map((action) => 'artBoardItem' in action),
      ),
    );
    this.store.dispatch(ArtBoardItemActions.undeleteArtBoardItem({ artBoardItem, itemData: { ...note.itemData, id } }));
    return (await written) ? artBoardItem : null;
  }

  /**
   * Archive a note, or remove it when its stored data is empty. `keep` archives it without that check: a page or flow
   * view decides from what it shows, which the store may not have yet (its save is debounced).
   */
  hideArtBoardItem(artBoardItem: ArtBoardItem, { keep = false }: { keep?: boolean } = {}): void {
    const boardId = artBoardItem.boardId;
    if (!boardId) {
      return;
    }
    if (keep) {
      this.store.dispatch(ArtBoardItemActions.hideArtBoardItem({ boardId, artBoardItemId: artBoardItem.id }));
      return;
    }
    this.store
      .select(selectItemDataById(artBoardItem.id))
      .pipe(take(1))
      .subscribe((data) => {
        // An empty note is not worth archiving; one with an edit on its way is not empty, whatever the store says yet.
        if ((!data || data.empty) && !this.unsaved.has(artBoardItem.id)) {
          this.removeArtBoardItem(artBoardItem);
        } else {
          this.store.dispatch(ArtBoardItemActions.hideArtBoardItem({ boardId, artBoardItemId: artBoardItem.id }));
        }
      });
  }

  /**
   * Bring an archived note, page or flow back to the board, first, as a new one would be. The order is taken from the
   * stored board when the restore runs (art-board-item.effects.ts), not from the store, which may not have read the
   * board yet or may not hold another restore still being written.
   */
  restoreArtBoardItem(item: ArtBoardItem): void {
    this.store.dispatch(ArtBoardItemActions.showArtBoardItem({ boardId: DEFAULT_BOARD_ID, artBoardItemId: item.id }));
  }

  searchArtBoardItem(query: string): void {
    this.store.dispatch(ArtBoardItemActions.searchArtBoardItems({ query }));
  }

  /** A note's data as its owner sees it: with an edit still to be saved. */
  private withEdit(itemData: ItemData, edit: Partial<ItemData>): ItemData {
    return {
      ...itemData,
      ...edit,
      properties: { ...itemData.properties, ...edit.properties },
      empty: false,
      modifiedDate: getCurrentDate(),
    };
  }

  /** A note's data, as stored, with the words typed in this tab and not saved yet: what a backup takes. */
  asTyped(itemDataId: string, stored: ItemData | undefined): ItemData | undefined {
    const edit = this.unsaved.get(itemDataId);
    if (!edit) {
      return stored;
    }
    const written = stored && !stored.empty ? stored : this.inStore(itemDataId);
    return this.withEdit(normalizeItemData(written ?? createEmptyItemData(itemDataId)), edit);
  }

  private inStore(itemDataId: string): ItemData | undefined {
    let itemData: ItemData | undefined;
    this.store
      .select(selectItemDataById(itemDataId))
      .pipe(take(1))
      .subscribe((found) => (itemData = found));
    return itemData;
  }

  /** The images of a note being deleted stay for as long as it can come back. Without IndexedDB there are none. */
  private keepImages(itemDatas: (Partial<ItemData> | undefined)[]): void {
    const ids = referencedImages(itemDatas.filter(isNotNullOrUndefined));
    if (ids.size > 0) {
      this.images.keep(ids).catch((error: unknown) => console.error(error));
    }
  }

  private updateArtBoardItemById(artBoardItemId: string, changes: Partial<ArtBoardItem>): void {
    this.getArtBoardItemById(artBoardItemId)
      .pipe(take(1), filter(isNotNullOrUndefined))
      .subscribe((artBoardItem) => this.updateArtBoardItem({ ...artBoardItem, ...changes }));
  }
}
