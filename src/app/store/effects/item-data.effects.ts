import { inject, Injectable } from '@angular/core';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import { Store } from '@ngrx/store';
import { asyncScheduler, EMPTY, of } from 'rxjs';
import {
  buffer,
  catchError,
  debounceTime,
  filter,
  groupBy,
  map,
  mergeWith,
  mergeMap,
  switchMap,
  take,
  tap,
  withLatestFrom,
} from 'rxjs/operators';

import { ArtBoardItemActions, ArtBoardItemApiActions, ItemDataActions, ItemDataApiActions } from '../actions';
import { artBoardItemIdsKey, itemDataKey, STORAGE_API } from '../../services/storage.api';
import { ItemData } from '../models';
import { createEmptyItemData, getCurrentDate, isNotNullOrUndefined } from '../../services/utils';
import { normalizeItemData } from '../../services/migration';
import { mergeItemDataUpdates } from '../item-data-updates';
import { INSTANCE_ID } from '../../services/instance-id';
import { forgetTodoList } from '../../todo/todo-storage';
import { selectIsAllLoadedItemDatas, selectItemDataById } from '../reducers';

@Injectable()
export class ItemDataEffects {
  private readonly id = inject(INSTANCE_ID);
  private readonly actions$ = inject(Actions);
  private readonly store = inject(Store);
  private readonly storageApi = inject(STORAGE_API);
  /**
   * Items deleted here or elsewhere (another tab, another device): a save still waiting for one of them is dropped. A
   * deletion counts from its request, so an edit typed just before Delete is dropped too. It stops counting if the item
   * could not be deleted, or once it is back (`trackReturns$`).
   */
  private readonly deleted = new Set<string>();
  /** How many times each deleted item came back: an edit typed before it did was made to the item that was deleted. */
  private readonly returns = new Map<string, number>();

  trackDeletions$ = createEffect(
    () =>
      this.actions$.pipe(
        ofType(
          ArtBoardItemActions.deleteArtBoardItem,
          ArtBoardItemApiActions.deleteArtBoardItemSuccess,
          ItemDataActions.deleteItemData,
          ItemDataApiActions.deleteItemDataSuccess,
        ),
        tap((action) => this.deleted.add('artBoardItemId' in action ? action.artBoardItemId : action.itemDataId)),
      ),
    { dispatch: false },
  );

  /** A to-do list deleted here or elsewhere takes with it the filter tab this computer remembered for it. */
  forgetTodoList$ = createEffect(
    () =>
      this.actions$.pipe(
        ofType(ArtBoardItemApiActions.deleteArtBoardItemSuccess),
        tap(({ artBoardItemId }) => forgetTodoList(artBoardItemId)),
      ),
    { dispatch: false },
  );

  // Only the note's own deletion can fail with the note still there: its data is deleted after it (a failure then
  // leaves data that no note shows, which is no reason to save into it again).
  trackFailedDeletions$ = createEffect(
    () =>
      this.actions$.pipe(
        ofType(ArtBoardItemApiActions.deleteArtBoardItemFailure),
        tap(({ artBoardItemId }) => this.deleted.delete(artBoardItemId)),
      ),
    { dispatch: false },
  );

  // This computer never uses a deleted id again, but the sync with Google Drive brings a note back under its own when it
  // was edited on another computer meanwhile. Only a creation from elsewhere is one: this tab's own may be answered
  // after the deletion of what it created (and says no `sourceId`).
  trackReturns$ = createEffect(
    () =>
      this.actions$.pipe(
        ofType(ItemDataApiActions.createItemDataSuccess),
        filter(({ itemData: { id, sourceId } }) => !!sourceId && sourceId !== this.id && this.deleted.has(id)),
        tap(({ itemData: { id } }) => {
          this.deleted.delete(id);
          this.returns.set(id, this.returnsOf(id) + 1);
        }),
      ),
    { dispatch: false },
  );

  getItemData$ = createEffect(() =>
    this.actions$.pipe(
      ofType(ItemDataActions.getItemData),
      mergeMap(({ itemDataId }) =>
        this.storageApi.get<ItemData>(itemDataKey(itemDataId)).pipe(
          map((itemData) =>
            ItemDataApiActions.getItemDataSuccess({
              itemData: itemData ? normalizeItemData(itemData) : createEmptyItemData(itemDataId),
            }),
          ),
          catchError((error) => of(ItemDataApiActions.getItemDataFailure({ error }))),
        ),
      ),
    ),
  );

  createItemData$ = createEffect(() =>
    this.actions$.pipe(
      ofType(ItemDataActions.createItemData),
      mergeMap(({ itemData }) => {
        const currentDate = getCurrentDate();
        return this.storageApi
          .set(itemDataKey(itemData.id), {
            ...itemData,
            createdDate: currentDate,
            modifiedDate: currentDate,
            sourceId: this.id,
          })
          .pipe(
            map(() => ItemDataApiActions.createItemDataSuccess({ itemData })),
            catchError((error) => of(ItemDataApiActions.createItemDataFailure({ error }))),
          );
      }),
    ),
  );

  // Debounced per note, and every partial update made within the window is merged: keeping only the last one would
  // drop the page text typed just before a title change (and, with one debounce for all notes as in 2.x, an edit to
  // one note made within 300ms of an edit to another).
  updateItemData$ = createEffect(({ debounce = 300, scheduler = asyncScheduler } = {}) =>
    this.actions$.pipe(
      ofType(ItemDataActions.updateItemData),
      map(({ itemData }) => ({ itemData, returns: this.returnsOf(itemData.id) })),
      groupBy(({ itemData }) => itemData.id),
      mergeMap((updates$) =>
        updates$.pipe(
          buffer(
            updates$.pipe(
              debounceTime(debounce, scheduler),
              mergeWith(this.actions$.pipe(ofType(ItemDataActions.saveWaitingItemData))),
            ),
          ),
          // Nothing waited: saved at once just before the pause, or another note's save was asked for.
          filter((edits) => edits.length > 0),
          // Typed just before Delete, or sent by the editor as it goes: writing it now would bring the deleted item's data
          // back, or put it over the data the item came back with.
          map((edits) =>
            edits.filter(
              ({ returns }) =>
                !(updates$.key && this.deleted.has(updates$.key)) && returns === this.returnsOf(updates$.key),
            ),
          ),
          mergeMap((edits) => {
            if (edits.length === 0) {
              return of(ItemDataApiActions.updateItemDataDropped({ itemDataId: updates$.key ?? '' }));
            }
            const itemData = mergeItemDataUpdates(edits.map(({ itemData }) => itemData));
            return this.store.select(selectItemDataById(itemData.id!)).pipe(
              take(1),
              mergeMap((oldItemData) => {
                const updatedDataItem = {
                  ...oldItemData,
                  ...itemData,
                  properties: { ...oldItemData?.properties, ...itemData.properties },
                  empty: false,
                  modifiedDate: getCurrentDate(),
                  sourceId: this.id,
                } as ItemData;
                return this.storageApi.set(itemDataKey(updatedDataItem.id), updatedDataItem).pipe(
                  map(() => ItemDataApiActions.updateItemDataSuccess({ itemData: updatedDataItem })),
                  catchError((error) =>
                    of(ItemDataApiActions.updateItemDataFailure({ itemDataId: updatedDataItem.id, error })),
                  ),
                );
              }),
            );
          }),
        ),
      ),
    ),
  );

  deleteItemData$ = createEffect(() =>
    this.actions$.pipe(
      ofType(ItemDataActions.deleteItemData),
      mergeMap(({ itemDataId }) =>
        this.storageApi.remove(itemDataKey(itemDataId)).pipe(
          map(() => ItemDataApiActions.deleteItemDataSuccess({ itemDataId })),
          catchError((error) => of(ItemDataApiActions.deleteItemDataFailure({ error }))),
        ),
      ),
    ),
  );

  getAllItemDatas$ = createEffect(() =>
    this.actions$.pipe(
      ofType(ItemDataActions.getAllItemData),
      withLatestFrom(this.store.select(selectIsAllLoadedItemDatas)),
      switchMap(([, isAllLoaded]) => {
        if (isAllLoaded) {
          return EMPTY;
        }
        return this.storageApi.get<string[]>(artBoardItemIdsKey()).pipe(
          mergeMap((itemDataIds) =>
            itemDataIds && itemDataIds.length > 0
              ? this.storageApi
                  .get<ItemData>(itemDataIds.map((itemDataId) => itemDataKey(itemDataId)))
                  .pipe(map((items) => items.filter(isNotNullOrUndefined).map(normalizeItemData)))
              : of([]),
          ),
          map((itemDatas) => ItemDataApiActions.getAllItemDataSuccess({ itemDatas })),
          catchError((error) => of(ItemDataApiActions.getAllItemDataFailure({ error }))),
        );
      }),
    ),
  );

  private returnsOf(id: string | undefined): number {
    return (id && this.returns.get(id)) || 0;
  }
}
