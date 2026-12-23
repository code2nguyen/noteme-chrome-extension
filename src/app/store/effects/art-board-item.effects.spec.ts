// The effects class and NgRx's injectables are partially compiled: JIT finishes them outside an Angular build.
import '@angular/compiler';
import { Injector, runInInjectionContext } from '@angular/core';
import { Actions } from '@ngrx/effects';
import { Store } from '@ngrx/store';
import { firstValueFrom, from, of, Subject } from 'rxjs';
import { take, toArray } from 'rxjs/operators';
import { describe, expect, it } from 'vitest';
import type { Action } from '@ngrx/store';

import { ArtBoardItemActions, ArtBoardItemApiActions, ItemDataApiActions } from '../actions';
import { INSTANCE_ID } from '../../services/instance-id';
import { SearchService } from '../../services/search.service';
import {
  artBoardArtBoardItemIdsKey,
  artBoardItemIdsKey,
  artBoardItemKey,
  itemDataKey,
  STORAGE_API,
  StorageApi,
} from '../../services/storage.api';
import { ExtensionId } from '../../extension-id';
import { ArtBoardItem, DEFAULT_BOARD_ID, ItemData } from '../models';
import { DataType } from '../models/data-type';
import { ArtBoardItemEffects } from './art-board-item.effects';

const tick = () => new Promise<void>((resolve) => setTimeout(resolve));

const note = (id: string, order: number, boardId?: string): ArtBoardItem => ({
  id,
  boardId,
  extensionId: ExtensionId.TextNote,
  colorIndex: 0,
  properties: {},
  modifiedDate: '2026-01-01T00:00:00.000Z',
  gridPosition: { order, rows: 10, screenColumns: { Large: 3, Medium: 3, Small: 3, XSmall: 1 } },
});

/** A note as a restore stores it and hands it to the store. */
const shownItem = (id: string, order: number): ArtBoardItem => ({
  ...note(id, order, DEFAULT_BOARD_ID),
  silent: false,
  sourceId: 'tab',
});

/** The effects over a storage that answers asynchronously, as chrome.storage does, and can refuse to write a key. */
function setUp(records: Record<string, unknown>, refused?: string) {
  const actions = new Subject<Action>();
  const read = async (key: string | string[]) => {
    await tick();
    return Array.isArray(key) ? key.map((k) => structuredClone(records[k])) : structuredClone(records[key]);
  };
  const writes: string[] = [];
  const storage = {
    get: (key: string | string[]) => from(read(key)),
    set: (key: string, value: unknown) =>
      from(
        tick().then(() => {
          if (refused && key.startsWith(refused)) {
            throw new Error('full');
          }
          writes.push(key);
          records[key] = structuredClone(value);
        }),
      ),
    remove: (keys: string | string[]) => from(tick().then(() => [keys].flat().forEach((key) => delete records[key]))),
  } as unknown as StorageApi;
  const injector = Injector.create({
    providers: [
      { provide: Actions, useValue: new Actions(actions) },
      { provide: Store, useValue: { select: () => of(undefined) } },
      { provide: STORAGE_API, useValue: storage },
      { provide: SearchService, useValue: {} },
      { provide: INSTANCE_ID, useValue: 'tab' },
    ],
  });
  const effects = runInInjectionContext(injector, () => new ArtBoardItemEffects());
  return { actions, effects, records, writes };
}

/** Back on the board: when it came back is recorded, and when it was archived is forgotten. */
const restored = (item: ArtBoardItem): ArtBoardItem => ({ ...item, restoredDate: expect.any(String) });

describe('ArtBoardItemEffects', () => {
  it('moves a legacy note without changing its layout or board/Archive status, even with a stale card edit', async () => {
    const original = note('moving', 5, DEFAULT_BOARD_ID);
    const { actions, effects, records } = setUp({ [artBoardItemKey(original.id)]: original });
    const moved = firstValueFrom(effects.moveArtBoardItem$);
    const updated = firstValueFrom(effects.updateArtBoardItem$);
    actions.next(ArtBoardItemActions.moveArtBoardItem({ artBoardItemId: original.id, workspaceId: 'work' }));
    actions.next(ArtBoardItemActions.updateArtBoardItem({ artBoardItem: { ...original, colorIndex: 2 } }));
    await Promise.all([moved, updated]);
    expect(records[artBoardItemKey(original.id)]).toMatchObject({
      workspaceId: 'work',
      boardId: DEFAULT_BOARD_ID,
      gridPosition: original.gridPosition,
      colorIndex: 2,
    });
  });

  it('retains the workspace when a note is archived and restored', async () => {
    const original = { ...note('owned', 5, DEFAULT_BOARD_ID), workspaceId: 'work' };
    const { actions, effects, records } = setUp({
      [artBoardArtBoardItemIdsKey(DEFAULT_BOARD_ID)]: [original.id],
      [artBoardItemKey(original.id)]: original,
    });
    const hidden = firstValueFrom(effects.hideArtBoardItem$);
    actions.next(ArtBoardItemActions.hideArtBoardItem({ boardId: DEFAULT_BOARD_ID, artBoardItemId: original.id }));
    await hidden;
    expect(records[artBoardItemKey(original.id)]).toMatchObject({ workspaceId: 'work', boardId: undefined });
    const restored = firstValueFrom(effects.showArtBoardItem$);
    actions.next(ArtBoardItemActions.showArtBoardItem({ boardId: DEFAULT_BOARD_ID, artBoardItemId: original.id }));
    await restored;
    expect(records[artBoardItemKey(original.id)]).toMatchObject({ workspaceId: 'work', boardId: DEFAULT_BOARD_ID });
  });

  it('records when a note is archived, and forgets it when the note comes back', async () => {
    const { actions, effects, records } = setUp({
      [artBoardArtBoardItemIdsKey(DEFAULT_BOARD_ID)]: ['back'],
      [artBoardItemKey('back')]: note('back', 5, DEFAULT_BOARD_ID),
    });
    const hidden = firstValueFrom(effects.hideArtBoardItem$);
    actions.next(ArtBoardItemActions.hideArtBoardItem({ boardId: DEFAULT_BOARD_ID, artBoardItemId: 'back' }));
    await hidden;
    // Saved, not only handed to the store.
    const archived = records[artBoardItemKey('back')] as ArtBoardItem;
    expect(archived.boardId).toBeUndefined();
    expect(Date.parse(archived.archivedDate ?? '')).not.toBeNaN();

    const shown = firstValueFrom(effects.showArtBoardItem$);
    actions.next(ArtBoardItemActions.showArtBoardItem({ boardId: DEFAULT_BOARD_ID, artBoardItemId: 'back' }));
    await shown;
    const stored = records[artBoardItemKey('back')] as ArtBoardItem;
    expect(stored.archivedDate).toBeUndefined();
    expect(stored.restoredDate).toEqual(expect.any(String));
  });

  it('restores two notes at once: both stay on the board, first, in the order they were restored', async () => {
    const { actions, effects, records } = setUp({
      [artBoardArtBoardItemIdsKey(DEFAULT_BOARD_ID)]: ['kept'],
      [artBoardItemIdsKey()]: ['kept', 'a', 'b'],
      [artBoardItemKey('kept')]: note('kept', 4, DEFAULT_BOARD_ID),
      [artBoardItemKey('a')]: note('a', 9),
      [artBoardItemKey('b')]: note('b', 9),
    });
    const shown = firstValueFrom(effects.showArtBoardItem$.pipe(take(2), toArray()));
    actions.next(ArtBoardItemActions.showArtBoardItem({ boardId: DEFAULT_BOARD_ID, artBoardItemId: 'a' }));
    actions.next(ArtBoardItemActions.showArtBoardItem({ boardId: DEFAULT_BOARD_ID, artBoardItemId: 'b' }));

    // What the store is given: each on the board, first, the second before the first.
    expect(await shown).toEqual([
      ArtBoardItemApiActions.showArtBoardItemSuccess({ artBoardItem: restored(shownItem('a', 3)) }),
      ArtBoardItemApiActions.showArtBoardItemSuccess({ artBoardItem: restored(shownItem('b', 2)) }),
    ]);

    expect(records[artBoardArtBoardItemIdsKey(DEFAULT_BOARD_ID)]).toEqual(['kept', 'a', 'b']);
    // Taken from the stored board, not from a store that may not have read it: before the card already there.
    expect((records[artBoardItemKey('a')] as ArtBoardItem).gridPosition.order).toBe(3);
    expect((records[artBoardItemKey('b')] as ArtBoardItem).gridPosition.order).toBe(2);
  });

  it('archives one note while another is restored without losing either change', async () => {
    const { actions, effects, records } = setUp({
      [artBoardArtBoardItemIdsKey(DEFAULT_BOARD_ID)]: ['kept', 'gone'],
      [artBoardItemKey('kept')]: note('kept', 0, DEFAULT_BOARD_ID),
      [artBoardItemKey('gone')]: note('gone', 1, DEFAULT_BOARD_ID),
      [artBoardItemKey('back')]: note('back', 5),
    });
    const hidden = firstValueFrom(effects.hideArtBoardItem$);
    const shown = firstValueFrom(effects.showArtBoardItem$);
    actions.next(ArtBoardItemActions.hideArtBoardItem({ boardId: DEFAULT_BOARD_ID, artBoardItemId: 'gone' }));
    actions.next(ArtBoardItemActions.showArtBoardItem({ boardId: DEFAULT_BOARD_ID, artBoardItemId: 'back' }));

    expect(await hidden).toEqual(
      ArtBoardItemApiActions.hideArtBoardItemSuccess({
        artBoardItem: {
          ...note('gone', 1),
          boardId: undefined,
          archivedDate: expect.any(String),
          silent: false,
          sourceId: 'tab',
        },
      }),
    );
    // Before the card left on the board.
    expect(await shown).toEqual(
      ArtBoardItemApiActions.showArtBoardItemSuccess({ artBoardItem: restored(shownItem('back', -1)) }),
    );

    expect(records[artBoardArtBoardItemIdsKey(DEFAULT_BOARD_ID)]).toEqual(['kept', 'back']);
  });

  it('hands over a deleted note’s data as it was stored, and writes no id list for one on no board', async () => {
    const itemData = { id: 'gone', dataType: DataType.DELTA, data: { ops: [{ insert: 'Hi\n' }] } };
    const { actions, effects, records, writes } = setUp({
      [artBoardItemIdsKey()]: ['gone', 'kept'],
      [artBoardItemKey('gone')]: note('gone', 1),
      [itemDataKey('gone')]: itemData,
    });
    const gone = firstValueFrom(effects.deleteArtBoardItem$);
    actions.next(ArtBoardItemActions.deleteArtBoardItem({ artBoardItemId: 'gone' }));
    expect(await gone).toMatchObject({ artBoardItemId: 'gone', itemData });
    expect(writes).toEqual([artBoardItemIdsKey()]);
    expect(records[artBoardItemIdsKey()]).toEqual(['kept']);
  });

  describe('a deleted note brought back', () => {
    const itemData: ItemData = {
      id: 'again',
      data: 'Bread, milk',
      dataType: DataType.MARKDOWN,
      empty: false,
      createdDate: '2025-12-01T00:00:00.000Z',
      modifiedDate: '2025-12-02T00:00:00.000Z',
    };

    it('is written as it was, its words before its card, and listed on its board', async () => {
      const { actions, effects, records, writes } = setUp({
        [artBoardArtBoardItemIdsKey(DEFAULT_BOARD_ID)]: ['kept'],
        [artBoardItemIdsKey()]: ['kept', 'archived'],
      });
      const artBoardItem = { ...note('again', 7, DEFAULT_BOARD_ID), starred: true, workspaceId: 'work' };
      const back = firstValueFrom(effects.undeleteArtBoardItem$.pipe(take(2), toArray()));
      actions.next(ArtBoardItemActions.undeleteArtBoardItem({ artBoardItem, itemData }));

      expect(await back).toEqual([
        ItemDataApiActions.createItemDataSuccess({ itemData }),
        ArtBoardItemApiActions.createArtBoardItemSuccess({ artBoardItem }),
      ]);
      // Its place, its pin, its workspace and its dates.
      expect(records[artBoardItemKey('again')]).toMatchObject(artBoardItem);
      expect(records[itemDataKey('again')]).toEqual(itemData);
      expect(records[artBoardArtBoardItemIdsKey(DEFAULT_BOARD_ID)]).toEqual(['kept', 'again']);
      expect(records[artBoardItemIdsKey()]).toEqual(['kept', 'archived', 'again']);
      expect(writes.indexOf(itemDataKey('again'))).toBeLessThan(writes.indexOf(artBoardItemKey('again')));
    });

    it('goes back to the Archive when that is where it was', async () => {
      const { actions, effects, records } = setUp({
        [artBoardArtBoardItemIdsKey(DEFAULT_BOARD_ID)]: ['kept'],
        [artBoardItemIdsKey()]: ['kept'],
      });
      const back = firstValueFrom(effects.undeleteArtBoardItem$.pipe(take(2), toArray()));
      actions.next(ArtBoardItemActions.undeleteArtBoardItem({ artBoardItem: note('again', 7), itemData }));
      await back;
      expect(records[artBoardArtBoardItemIdsKey(DEFAULT_BOARD_ID)]).toEqual(['kept']);
      expect(records[artBoardItemIdsKey()]).toEqual(['kept', 'again']);
    });

    it('is stored in its 2.x form when it had one, and only read as markdown', async () => {
      const { actions, effects, records } = setUp({});
      const delta = {
        ...itemData,
        dataType: DataType.DELTA,
        data: { ops: [{ insert: 'red', attributes: { color: '#f00' } }, { insert: '\n' }] },
      } as unknown as ItemData;
      const back = firstValueFrom(effects.undeleteArtBoardItem$);
      actions.next(ArtBoardItemActions.undeleteArtBoardItem({ artBoardItem: note('again', 7), itemData: delta }));
      expect(await back).toMatchObject({ itemData: { dataType: DataType.MARKDOWN, data: 'red' } });
      expect(records[itemDataKey('again')]).toEqual(delta);
    });

    it('is taken off the board again when only the other list could not be written', async () => {
      const { actions, effects, records } = setUp(
        { [artBoardArtBoardItemIdsKey(DEFAULT_BOARD_ID)]: ['kept'], [artBoardItemIdsKey()]: ['kept'] },
        artBoardItemIdsKey(),
      );
      const back = firstValueFrom(effects.undeleteArtBoardItem$);
      const artBoardItem = note('again', 7, DEFAULT_BOARD_ID);
      actions.next(ArtBoardItemActions.undeleteArtBoardItem({ artBoardItem, itemData }));
      expect(await back).toMatchObject({ artBoardItemId: 'again' });
      expect(records).toEqual({
        [artBoardArtBoardItemIdsKey(DEFAULT_BOARD_ID)]: ['kept'],
        [artBoardItemIdsKey()]: ['kept'],
      });
    });

    it('says which note could not be written, and leaves nothing of it', async () => {
      const { actions, effects, records } = setUp({}, 'ART_BOARD_ITEM__');
      const back = firstValueFrom(effects.undeleteArtBoardItem$);
      actions.next(ArtBoardItemActions.undeleteArtBoardItem({ artBoardItem: note('again', 7), itemData }));
      expect(await back).toEqual(
        ArtBoardItemApiActions.createArtBoardItemFailure({ artBoardItemId: 'again', error: new Error('full') }),
      );
      expect(records).toEqual({});
    });
  });
});
