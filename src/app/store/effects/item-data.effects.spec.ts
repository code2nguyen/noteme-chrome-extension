// The effects class and NgRx's injectables are partially compiled: JIT finishes them outside an Angular build.
import '@angular/compiler';
import { Injector, runInInjectionContext } from '@angular/core';
import { Actions } from '@ngrx/effects';
import { Store } from '@ngrx/store';
import { of, Subject } from 'rxjs';
import { TestScheduler } from 'rxjs/testing';
import { describe, expect, it } from 'vitest';
import type { Action } from '@ngrx/store';

import { ArtBoardItemActions, ArtBoardItemApiActions, ItemDataActions, ItemDataApiActions } from '../actions';
import { INSTANCE_ID } from '../../services/instance-id';
import { STORAGE_API, StorageApi } from '../../services/storage.api';
import type { ItemData } from '../models';
import { DataType } from '../models/data-type';
import { ItemDataEffects } from './item-data.effects';

/** The effects with a store that knows no item yet and a storage that records its writes. */
function setUp() {
  const actions = new Subject<Action>();
  const writes: string[] = [];
  const values: unknown[] = [];
  const storage = {
    set: (key: string, value: unknown) => (writes.push(key), values.push(value), of(undefined)),
  } as unknown as StorageApi;
  const injector = Injector.create({
    providers: [
      { provide: Actions, useValue: new Actions(actions) },
      { provide: Store, useValue: { select: () => of(undefined) } },
      { provide: STORAGE_API, useValue: storage },
      { provide: INSTANCE_ID, useValue: 'tab' },
    ],
  });
  const effects = runInInjectionContext(injector, () => new ItemDataEffects());
  return { actions, writes, values, effects };
}

describe('ItemDataEffects', () => {
  it('saves an edit once the typing pauses', () => {
    new TestScheduler((actual, expected) => expect(actual).toEqual(expected)).run(({ flush }) => {
      const { actions, writes, effects } = setUp();
      effects.updateItemData$.subscribe();
      actions.next(ItemDataActions.updateItemData({ itemData: { id: 'a', data: 'Hi', dataType: DataType.PAGE } }));
      flush();
      expect(writes).toEqual(['ITEM_DATA__a']);
    });
  });

  it('writes the waiting edits of every item at once when asked, once, and answers nothing for the others', () => {
    new TestScheduler((actual, expected) => expect(actual).toEqual(expected)).run(({ flush }) => {
      const { actions, writes, values, effects } = setUp();
      const results: Action[] = [];
      effects.updateItemData$.subscribe((action) => results.push(action));
      actions.next(ItemDataActions.updateItemData({ itemData: { id: 'a', data: 'Hi', dataType: DataType.PAGE } }));
      actions.next(ItemDataActions.updateItemData({ itemData: { id: 'b', data: 'Yo', dataType: DataType.PAGE } }));
      actions.next(ItemDataActions.saveWaitingItemData());
      expect(writes).toEqual(['ITEM_DATA__a', 'ITEM_DATA__b']);
      actions.next(ItemDataActions.updateItemData({ itemData: { id: 'a', data: 'Hi there' } }));
      actions.next(ItemDataActions.saveWaitingItemData());
      expect(writes).toEqual(['ITEM_DATA__a', 'ITEM_DATA__b', 'ITEM_DATA__a']);
      expect(values[2]).toMatchObject({ data: 'Hi there' });
      // The pauses that end after it write nothing, and drop nothing.
      flush();
      expect(writes).toHaveLength(3);
      expect(results.map(({ type }) => type)).toEqual(Array(3).fill(ItemDataApiActions.updateItemDataSuccess.type));
    });
  });

  it('drops an edit still waiting to be saved when its item is deleted', () => {
    new TestScheduler((actual, expected) => expect(actual).toEqual(expected)).run(({ flush }) => {
      const { actions, writes, effects } = setUp();
      effects.trackDeletions$.subscribe();
      const results: Action[] = [];
      effects.updateItemData$.subscribe((action) => results.push(action));
      actions.next(
        ItemDataActions.updateItemData({ itemData: { id: 'a', data: 'Short-lived', dataType: DataType.PAGE } }),
      );
      actions.next(ItemDataActions.updateItemData({ itemData: { id: 'b', data: 'Kept', dataType: DataType.PAGE } }));
      actions.next(ArtBoardItemActions.deleteArtBoardItem({ boardId: 'board', artBoardItemId: 'a' }));
      flush();
      expect(writes).toEqual(['ITEM_DATA__b']);
      expect(results).toContainEqual(ItemDataApiActions.updateItemDataDropped({ itemDataId: 'a' }));
    });
  });

  it('merges the edits made to one item within the window into one write', () => {
    new TestScheduler((actual, expected) => expect(actual).toEqual(expected)).run(({ flush }) => {
      const { actions, writes, values, effects } = setUp();
      effects.updateItemData$.subscribe();
      actions.next(ItemDataActions.updateItemData({ itemData: { id: 'a', data: 'Body', dataType: DataType.PAGE } }));
      actions.next(ItemDataActions.updateItemData({ itemData: { id: 'a', properties: { title: 'Title' } } }));
      flush();
      expect(writes).toEqual(['ITEM_DATA__a']);
      expect(values[0]).toMatchObject({ id: 'a', data: 'Body', properties: { title: 'Title' } });
    });
  });

  it('drops an edit still waiting to be saved when its item is deleted elsewhere', () => {
    new TestScheduler((actual, expected) => expect(actual).toEqual(expected)).run(({ flush }) => {
      const { actions, writes, effects } = setUp();
      effects.trackDeletions$.subscribe();
      effects.updateItemData$.subscribe();
      actions.next(
        ItemDataActions.updateItemData({ itemData: { id: 'a', data: 'Late', dataType: DataType.MARKDOWN } }),
      );
      actions.next(
        ItemDataActions.updateItemData({ itemData: { id: 'b', data: 'Late', dataType: DataType.MARKDOWN } }),
      );
      actions.next(ArtBoardItemApiActions.deleteArtBoardItemSuccess({ artBoardItemId: 'a' }));
      actions.next(ItemDataApiActions.deleteItemDataSuccess({ itemDataId: 'b' }));
      flush();
      expect(writes).toEqual([]);
    });
  });

  it('saves edits again when the item could not be deleted', () => {
    new TestScheduler((actual, expected) => expect(actual).toEqual(expected)).run(({ flush }) => {
      const { actions, writes, effects } = setUp();
      effects.trackDeletions$.subscribe();
      effects.trackFailedDeletions$.subscribe();
      effects.updateItemData$.subscribe();
      actions.next(ArtBoardItemActions.deleteArtBoardItem({ boardId: 'board', artBoardItemId: 'a' }));
      actions.next(ArtBoardItemApiActions.deleteArtBoardItemFailure({ artBoardItemId: 'a', error: new Error('full') }));
      actions.next(ItemDataActions.updateItemData({ itemData: { id: 'a', data: 'Kept', dataType: DataType.PAGE } }));
      flush();
      expect(writes).toEqual(['ITEM_DATA__a']);
    });
  });

  /** Runs `act` with the effects that follow an item's life, and returns the saves they made. */
  function savesAfter(act: (actions: Subject<Action>) => void) {
    const { actions, values, effects } = setUp();
    new TestScheduler((actual, expected) => expect(actual).toEqual(expected)).run(({ flush }) => {
      effects.trackDeletions$.subscribe();
      effects.trackReturns$.subscribe();
      effects.updateItemData$.subscribe();
      act(actions);
      flush();
    });
    return values;
  }
  const typed = (data: string) =>
    ItemDataActions.updateItemData({ itemData: { id: 'a', data, dataType: DataType.MARKDOWN } });
  const createdBy = (sourceId?: string) =>
    ItemDataApiActions.createItemDataSuccess({
      itemData: { id: 'a', data: 'Back', dataType: DataType.MARKDOWN, sourceId } as ItemData,
    });
  const deletion = ArtBoardItemActions.deleteArtBoardItem({ boardId: 'board', artBoardItemId: 'a' });

  it('saves edits again once a deleted item came back from elsewhere', () => {
    const saves = savesAfter((actions) => {
      actions.next(deletion);
      actions.next(ItemDataApiActions.deleteItemDataSuccess({ itemDataId: 'a' }));
      actions.next(createdBy('worker'));
      actions.next(typed('Edited after'));
    });
    expect(saves).toMatchObject([{ id: 'a', data: 'Edited after' }]);
  });

  it('never writes an edit typed before the deletion over the item that came back', () => {
    const before = savesAfter((actions) => {
      actions.next(typed('Typed before'));
      actions.next(deletion);
      actions.next(createdBy('worker'));
    });
    expect(before).toEqual([]);
    // In the same pause as an edit of the item that is back: that one alone is saved.
    const both = savesAfter((actions) => {
      actions.next(
        ItemDataActions.updateItemData({ itemData: { id: 'a', data: 'Typed before', properties: { title: 'Old' } } }),
      );
      actions.next(deletion);
      actions.next(createdBy('worker'));
      actions.next(typed('Typed after'));
    });
    expect(both).toMatchObject([{ data: 'Typed after', properties: {} }]);
    expect((both[0] as ItemData).properties).not.toHaveProperty('title');
  });

  it('does not take the answer to its own creation for a return', () => {
    for (const sourceId of [undefined, 'tab']) {
      const saves = savesAfter((actions) => {
        actions.next(typed('Short-lived'));
        actions.next(deletion);
        actions.next(createdBy(sourceId));
        actions.next(typed('Short-lived too'));
      });
      expect(saves).toEqual([]);
    }
  });
});
