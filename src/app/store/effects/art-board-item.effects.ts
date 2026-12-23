import { inject, Injectable } from '@angular/core';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import { Store } from '@ngrx/store';
import { asyncScheduler, defer, EMPTY, forkJoin, from, lastValueFrom, Observable, of } from 'rxjs';
import {
  catchError,
  concatMap,
  debounceTime,
  finalize,
  map,
  mergeMap,
  switchMap,
  take,
  tap,
  toArray,
  withLatestFrom,
} from 'rxjs/operators';

import { ArtBoardItemActions, ArtBoardItemApiActions, ItemDataActions, ItemDataApiActions } from '../actions';
import {
  artBoardArtBoardItemIdsKey,
  artBoardItemIdsKey,
  artBoardItemKey,
  itemDataKey,
  layoutSyncKey,
  STORAGE_API,
} from '../../services/storage.api';
import { ArtBoardItem, ItemData } from '../models';
import { getCurrentDate, isNotNullOrUndefined, without } from '../../services/utils';
import { normalizeArtBoardItem, normalizeItemData } from '../../services/migration';
import { SearchService } from '../../services/search.service';
import { INSTANCE_ID } from '../../services/instance-id';
import { withIdListsLock } from '../../services/id-lists-lock';
import { selectIsAllLoadedArtBoardItems } from '../reducers';

@Injectable()
export class ArtBoardItemEffects {
  private readonly id = inject(INSTANCE_ID);
  private readonly actions$ = inject(Actions);
  private readonly store = inject(Store);
  private readonly storageApi = inject(STORAGE_API);
  private readonly searchService = inject(SearchService);
  /** The end of the id-list change running now: see oneAtATime. */
  private idListChange: Promise<void> = Promise.resolve();

  loadArtBoardItems$ = createEffect(() =>
    this.actions$.pipe(
      ofType(ArtBoardItemActions.loadArtBoardItems),
      switchMap(({ boardId }) =>
        this.storageApi.get<string[]>(artBoardArtBoardItemIdsKey(boardId)).pipe(
          mergeMap((artBoardItemIds) => this.readArtBoardItems(artBoardItemIds)),
          map((artBoardItems) => ArtBoardItemApiActions.loadArtBoardItemsSuccess({ artBoardItems })),
          catchError((error) => of(ArtBoardItemApiActions.loadArtBoardItemsFailure({ error }))),
        ),
      ),
    ),
  );

  createArtBoardItem$ = createEffect(() =>
    this.actions$.pipe(
      ofType(ArtBoardItemActions.createArtBoardItem),
      mergeMap(({ artBoardItem }) => {
        if (!artBoardItem.boardId) {
          return EMPTY;
        }
        const boardId = artBoardItem.boardId;
        return this.oneAtATime(() =>
          forkJoin([
            this.storageApi.get<string[]>(artBoardArtBoardItemIdsKey(boardId)),
            this.storageApi.get<string[]>(artBoardItemIdsKey()),
          ]).pipe(
            mergeMap(([artBoardArtBoardItemIds, artBoardItemIds]) =>
              forkJoin([
                this.storageApi.set(artBoardArtBoardItemIdsKey(boardId), [
                  ...(artBoardArtBoardItemIds ?? []),
                  artBoardItem.id,
                ]),
                this.storageApi.set(artBoardItemIdsKey(), [...(artBoardItemIds ?? []), artBoardItem.id]),
                this.storageApi.set(artBoardItemKey(artBoardItem.id), {
                  ...artBoardItem,
                  silent: false,
                  sourceId: this.id,
                }),
              ]),
            ),
            map(() => ArtBoardItemApiActions.createArtBoardItemSuccess({ artBoardItem })),
            catchError((error) =>
              of(ArtBoardItemApiActions.createArtBoardItemFailure({ artBoardItemId: artBoardItem.id, error })),
            ),
          ),
        );
      }),
    ),
  );

  updateArtBoardItem$ = createEffect(() =>
    this.actions$.pipe(
      ofType(ArtBoardItemActions.updateArtBoardItem),
      mergeMap(({ artBoardItem }) =>
        this.oneAtATime(() =>
          this.storageApi.get<ArtBoardItem>(artBoardItemKey(artBoardItem.id)).pipe(
            mergeMap((stored) => {
              if (!stored) return EMPTY;
              // A card open in another tab may still have the workspace it was in before a move.
              const updated = {
                ...artBoardItem,
                workspaceId: stored.workspaceId,
                boardId: stored.boardId,
                archivedDate: stored.archivedDate,
                restoredDate: stored.restoredDate,
                modifiedDate: getCurrentDate(),
                silent: false,
                sourceId: this.id,
              };
              return this.storageApi
                .set(artBoardItemKey(updated.id), updated)
                .pipe(map(() => ArtBoardItemApiActions.updateArtBoardItemSuccess({ artBoardItem: updated })));
            }),
            catchError((error) => of(ArtBoardItemApiActions.updateArtBoardItemFailure({ error }))),
          ),
        ),
      ),
    ),
  );

  moveArtBoardItem$ = createEffect(() =>
    this.actions$.pipe(
      ofType(ArtBoardItemActions.moveArtBoardItem),
      mergeMap(({ artBoardItemId, workspaceId }) =>
        this.oneAtATime(() =>
          this.storageApi.get<ArtBoardItem>(artBoardItemKey(artBoardItemId)).pipe(
            mergeMap((stored) => {
              if (!stored || stored.workspaceId === workspaceId) return EMPTY;
              const artBoardItem = {
                ...normalizeArtBoardItem(stored),
                workspaceId,
                modifiedDate: getCurrentDate(),
                silent: false,
                sourceId: this.id,
              };
              return this.storageApi
                .set(artBoardItemKey(artBoardItemId), artBoardItem)
                .pipe(map(() => ArtBoardItemApiActions.updateArtBoardItemSuccess({ artBoardItem })));
            }),
            catchError((error) => of(ArtBoardItemApiActions.updateArtBoardItemFailure({ error }))),
          ),
        ),
      ),
    ),
  );

  updateAllArtBoardItemLayout$ = createEffect(() =>
    this.actions$.pipe(
      ofType(ArtBoardItemActions.updateAllArtBoardItemLayout),
      mergeMap(({ itemLayouts }) =>
        this.oneAtATime(() =>
          forkJoin(
            itemLayouts.map((item) =>
              this.storageApi.get<ArtBoardItem>(artBoardItemKey(item.artBoardItemId)).pipe(
                take(1),
                mergeMap((artBoardItem) => {
                  if (!artBoardItem) {
                    return of(null);
                  }
                  const updatedArtBoardItem: ArtBoardItem = {
                    ...artBoardItem,
                    gridPosition: item.gridPosition,
                    modifiedDate: getCurrentDate(),
                    silent: true,
                    sourceId: this.id,
                  };
                  return this.storageApi
                    .set(artBoardItemKey(artBoardItem.id), updatedArtBoardItem)
                    .pipe(map(() => updatedArtBoardItem));
                }),
              ),
            ),
          ).pipe(
            // Notify the other tabs that the layout changed.
            tap(() => this.storageApi.set(layoutSyncKey(), { time: new Date().getTime() }).subscribe()),
            map((artBoardItems) =>
              ArtBoardItemApiActions.updateAllArtBoardItemLayoutSuccess({
                artBoardItems: artBoardItems.filter(isNotNullOrUndefined),
              }),
            ),
            catchError((error) => of(ArtBoardItemApiActions.updateAllArtBoardItemLayoutFailure({ error }))),
          ),
        ),
      ),
    ),
  );

  deleteArtBoardItem$ = createEffect(() =>
    this.actions$.pipe(
      ofType(ArtBoardItemActions.deleteArtBoardItem),
      mergeMap(({ boardId, artBoardItemId }) =>
        this.oneAtATime(() =>
          forkJoin([
            boardId ? this.storageApi.get<string[]>(artBoardArtBoardItemIdsKey(boardId)) : of([]),
            this.storageApi.get<string[]>(artBoardItemIdsKey()),
            // Before it goes, for the Undo: the store may not have read it, and holds a 2.x note as markdown.
            this.storageApi.get<ItemData>(itemDataKey(artBoardItemId)),
          ]).pipe(
            mergeMap(([artBoardArtBoardItemIds, artBoardItemIds, itemData]) =>
              forkJoin([
                // An archived note is on no board.
                boardId
                  ? this.storageApi.set(
                      artBoardArtBoardItemIdsKey(boardId),
                      without(artBoardArtBoardItemIds ?? [], artBoardItemId),
                    )
                  : of(null),
                this.storageApi.set(artBoardItemIdsKey(), without(artBoardItemIds ?? [], artBoardItemId)),
                this.storageApi.remove(artBoardItemKey(artBoardItemId)),
              ]).pipe(map(() => itemData ?? null)),
            ),
            mergeMap((itemData) =>
              of(
                ArtBoardItemApiActions.deleteArtBoardItemSuccess({ artBoardItemId, itemData }),
                ItemDataActions.deleteItemData({ itemDataId: artBoardItemId }),
              ),
            ),
            catchError((error) => of(ArtBoardItemApiActions.deleteArtBoardItemFailure({ artBoardItemId, error }))),
          ),
        ),
      ),
    ),
  );

  // Its words before its card: a tab that sees the card come back finds them. An archived note is on no board. A 2.x
  // note is written in its own form (migration.ts), and only read as markdown.
  undeleteArtBoardItem$ = createEffect(() =>
    this.actions$.pipe(
      ofType(ArtBoardItemActions.undeleteArtBoardItem),
      mergeMap(({ artBoardItem, itemData }) => {
        const lists = [
          ...(artBoardItem.boardId ? [artBoardArtBoardItemIdsKey(artBoardItem.boardId)] : []),
          artBoardItemIdsKey(),
        ];
        return this.oneAtATime(() =>
          defer(() => this.storageApi.set(itemDataKey(itemData.id), itemData)).pipe(
            mergeMap(() =>
              this.storageApi.set(artBoardItemKey(artBoardItem.id), {
                ...artBoardItem,
                silent: false,
                sourceId: this.id,
              }),
            ),
            // One after the other: none is still being written when a failure takes the note off them again.
            mergeMap(() =>
              from(lists).pipe(
                concatMap((key) =>
                  this.storageApi
                    .get<string[]>(key)
                    .pipe(mergeMap((ids) => this.storageApi.set(key, [...(ids ?? []), artBoardItem.id]))),
                ),
                toArray(),
              ),
            ),
            mergeMap(() =>
              of(
                ItemDataApiActions.createItemDataSuccess({ itemData: normalizeItemData(itemData) }),
                ArtBoardItemApiActions.createArtBoardItemSuccess({ artBoardItem }),
              ),
            ),
            // Undo can be asked again, and writes another note then: nothing is left of this one.
            catchError((error) =>
              forkJoin(
                [
                  this.storageApi.remove([artBoardItemKey(artBoardItem.id), itemDataKey(itemData.id)]),
                  ...lists.map((key) =>
                    this.storageApi
                      .get<string[]>(key)
                      .pipe(
                        mergeMap((ids) =>
                          ids?.includes(artBoardItem.id)
                            ? this.storageApi.set(key, without(ids, artBoardItem.id))
                            : of(undefined),
                        ),
                      ),
                  ),
                ].map((undone) => undone.pipe(catchError(() => of(undefined)))),
              ).pipe(
                map(() => ArtBoardItemApiActions.createArtBoardItemFailure({ artBoardItemId: artBoardItem.id, error })),
              ),
            ),
          ),
        );
      }),
    ),
  );

  searchArtBoardItems$ = createEffect(({ debounce = 300, scheduler = asyncScheduler } = {}) =>
    this.actions$.pipe(
      ofType(ArtBoardItemActions.searchArtBoardItems),
      debounceTime(debounce, scheduler),
      switchMap(({ query }) => {
        if (query === '') {
          return of(ArtBoardItemApiActions.searchArtBoardItemsSuccess({ artBoardItems: [] }));
        }
        return this.searchService.search(query).pipe(
          mergeMap((artBoardItemIds) =>
            artBoardItemIds.length > 0 ? this.readArtBoardItems(artBoardItemIds) : of([]),
          ),
          map((artBoardItems) => ArtBoardItemApiActions.searchArtBoardItemsSuccess({ artBoardItems })),
          catchError((error) => of(ArtBoardItemApiActions.searchArtBoardItemsFailure({ error }))),
        );
      }),
    ),
  );

  hideArtBoardItem$ = createEffect(() =>
    this.actions$.pipe(
      ofType(ArtBoardItemActions.hideArtBoardItem),
      mergeMap(({ boardId, artBoardItemId }) =>
        this.oneAtATime(() =>
          forkJoin([
            this.storageApi.get<string[]>(artBoardArtBoardItemIdsKey(boardId)),
            this.storageApi.get<ArtBoardItem>(artBoardItemKey(artBoardItemId)),
          ]).pipe(
            mergeMap(([artBoardItemIds, artBoardItem]) => {
              if (!artBoardItem) {
                return EMPTY;
              }
              const hiddenArtBoardItem: ArtBoardItem = {
                ...normalizeArtBoardItem(artBoardItem),
                boardId: undefined,
                archivedDate: new Date().toISOString(),
                silent: false,
                sourceId: this.id,
              };
              return forkJoin([
                this.storageApi.set(
                  artBoardArtBoardItemIdsKey(boardId),
                  without(artBoardItemIds ?? [], artBoardItemId),
                ),
                this.storageApi.set(artBoardItemKey(artBoardItemId), hiddenArtBoardItem),
              ]).pipe(map(() => hiddenArtBoardItem));
            }),
            map((artBoardItem) => ArtBoardItemApiActions.hideArtBoardItemSuccess({ artBoardItem })),
            catchError((error) => of(ArtBoardItemApiActions.hideArtBoardItemFailure({ error }))),
          ),
        ),
      ),
    ),
  );

  // First on the board, as a new note would be: before every card stored on it when the restore runs.
  showArtBoardItem$ = createEffect(() =>
    this.actions$.pipe(
      ofType(ArtBoardItemActions.showArtBoardItem),
      mergeMap(({ boardId, artBoardItemId }) =>
        this.oneAtATime(() =>
          forkJoin([
            this.storageApi.get<string[]>(artBoardArtBoardItemIdsKey(boardId)),
            this.storageApi.get<ArtBoardItem>(artBoardItemKey(artBoardItemId)),
          ]).pipe(
            mergeMap(([artBoardItemIds, storedItem]) =>
              this.readArtBoardItems(artBoardItemIds).pipe(
                map((boardItems) => ({ artBoardItemIds, storedItem, boardItems })),
              ),
            ),
            mergeMap(({ artBoardItemIds, storedItem, boardItems }) => {
              if (!storedItem || storedItem.boardId === boardId) {
                return EMPTY;
              }
              const orders = boardItems.map((boardItem) => boardItem.gridPosition.order ?? 0);
              const order = orders.length > 0 ? Math.min(...orders) - 1 : 0;
              const { archivedDate: _archived, ...artBoardItem } = normalizeArtBoardItem(storedItem);
              const shownArtBoardItem: ArtBoardItem = {
                ...artBoardItem,
                boardId,
                restoredDate: new Date().toISOString(),
                gridPosition: { ...artBoardItem.gridPosition, order },
                silent: false,
                sourceId: this.id,
              };
              return forkJoin([
                this.storageApi.set(artBoardArtBoardItemIdsKey(boardId), [...(artBoardItemIds ?? []), artBoardItemId]),
                this.storageApi.set(artBoardItemKey(artBoardItemId), shownArtBoardItem),
              ]).pipe(map(() => shownArtBoardItem));
            }),
            map((artBoardItem) => ArtBoardItemApiActions.showArtBoardItemSuccess({ artBoardItem })),
            catchError((error) => of(ArtBoardItemApiActions.showArtBoardItemFailure({ error }))),
          ),
        ),
      ),
    ),
  );

  getAllArtBoardItems$ = createEffect(() =>
    this.actions$.pipe(
      ofType(ArtBoardItemActions.getAllArtBoardItems),
      withLatestFrom(this.store.select(selectIsAllLoadedArtBoardItems)),
      switchMap(([, isAllLoaded]) => {
        if (isAllLoaded) {
          return EMPTY;
        }
        return this.storageApi.get<string[]>(artBoardItemIdsKey()).pipe(
          mergeMap((artBoardItemIds) => this.readArtBoardItems(artBoardItemIds)),
          map((artBoardItems) => ArtBoardItemApiActions.getAllArtBoardItemsSuccess({ artBoardItems })),
          catchError((error) => of(ArtBoardItemApiActions.getAllArtBoardItemsFailure({ error }))),
        );
      }),
    ),
  );

  /**
   * Create, delete, undelete, archive and restore read an id list, change it and write it back: two at once would each
   * write their own copy and drop the other's change (restoring two notes quickly would leave one off the board). They
   * run one after the other in this tab, and each under the lock other tabs and the worker take too (id-lists-lock.ts).
   */
  private oneAtATime<T>(change: () => Observable<T>): Observable<T> {
    return defer(() => {
      const previous = this.idListChange;
      let done!: () => void;
      this.idListChange = new Promise<void>((resolve) => (done = resolve));
      return from(previous).pipe(
        // Run whole under the lock, its results handed on once it is released.
        switchMap(() => withIdListsLock(() => lastValueFrom(change().pipe(toArray())))),
        mergeMap((results) => from(results)),
        finalize(() => done()),
      );
    });
  }

  private readArtBoardItems(artBoardItemIds: string[] | undefined): Observable<ArtBoardItem[]> {
    if (!artBoardItemIds || artBoardItemIds.length === 0) {
      return of([]);
    }
    return this.storageApi
      .get<ArtBoardItem>(artBoardItemIds.map((artBoardItemId) => artBoardItemKey(artBoardItemId)))
      .pipe(map((items) => items.filter(isNotNullOrUndefined).map((item) => normalizeArtBoardItem(item))));
  }
}
