// NgRx's injectables are partially compiled: JIT finishes them outside an Angular build.
import '@angular/compiler';
import { Injector, runInInjectionContext } from '@angular/core';
import { Actions } from '@ngrx/effects';
import type { Action } from '@ngrx/store';
import { Store } from '@ngrx/store';
import { of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { ExtensionId } from '../extension-id';
import { ArtBoardItemActions, ArtBoardItemApiActions, ItemDataActions, ItemDataApiActions } from '../store/actions';
import { ArtBoardItem, DEFAULT_BOARD_ID, ItemData } from '../store/models';
import { DataType } from '../store/models/data-type';
import { DataService } from './data.service';
import { ImageStore } from './image-store';
import { INSTANCE_ID } from './instance-id';
import { StoreSyncService } from './store-sync.service';
import { createEmptyItemData } from './utils';
import { WRITING_LOCK } from './writing-lock';

const item: ArtBoardItem = {
  id: 'gone',
  boardId: DEFAULT_BOARD_ID,
  workspaceId: 'work',
  extensionId: ExtensionId.Page,
  colorIndex: 2,
  starred: true,
  properties: {},
  modifiedDate: '2026-01-01T00:00:00.000Z',
  gridPosition: { order: 4, rows: 10, screenColumns: { Large: 3, Medium: 3, Small: 3, XSmall: 1 } },
};

const IMAGE = '0b6f7f5e-2f8e-4a4f-9d55-6f1c1a4e2b10';

const saved: ItemData = {
  id: 'gone',
  data: 'Bus at 22:00',
  dataType: DataType.PAGE,
  properties: { title: 'Trip' },
  empty: false,
  createdDate: '2026-01-01T00:00:00.000Z',
  modifiedDate: '2026-01-02T00:00:00.000Z',
};

describe('asTyped', () => {
  it('has the words still to be saved, over what is stored', () => {
    const { service } = setUp(undefined);
    expect(service.asTyped('gone', saved)).toBe(saved);
    expect(service.asTyped('gone', undefined)).toBeUndefined();
    service.updateDataItem({ id: 'gone', data: 'Bus at 23:00', properties: { tags: ['trip'] } });
    expect(service.asTyped('gone', saved)).toMatchObject({
      data: 'Bus at 23:00',
      dataType: DataType.PAGE,
      properties: { title: 'Trip', tags: ['trip'] },
      createdDate: saved.createdDate,
    });
  });

  it('has the first words of a note that was never saved', () => {
    const { service } = setUp(undefined);
    service.updateDataItem({ id: 'new', data: 'First', dataType: DataType.MARKDOWN });
    expect(service.asTyped('new', undefined)).toMatchObject({ id: 'new', data: 'First', empty: false });
    expect(service.asTyped('new', createEmptyItemData('new'))).toMatchObject({ data: 'First', empty: false });
  });

  it('forgets the words a deletion dropped: the note may come back with others', () => {
    const { service, actions } = setUp(undefined);
    service.updateDataItem({ id: 'gone', data: 'Bus at 23:00', dataType: DataType.PAGE });
    actions.next(ItemDataApiActions.deleteItemDataSuccess({ itemDataId: 'gone' }));
    expect(service.asTyped('gone', saved)).toBe(saved);
  });

  it('holds the sync for as long as words are not saved, but not for those of a note that is gone', async () => {
    const { service, actions } = setUp(undefined);
    const holds = async () => (await navigator.locks.query()).held?.filter(({ name }) => name === WRITING_LOCK).length;
    // The other tests here save nothing.
    const before = (await holds()) ?? 0;
    const isHeld = async () => (await holds()) === before + 1;
    service.updateDataItem({ id: 'gone', data: 'Bus at 23:00', dataType: DataType.PAGE });
    await expect.poll(isHeld).toBe(true);
    actions.next(ItemDataApiActions.updateItemDataSuccess({ itemData: { ...saved, data: 'Bus at 23:00' } }));
    await expect.poll(isHeld).toBe(false);
    // Its editor sends what it had as it goes.
    actions.next(ItemDataApiActions.deleteItemDataSuccess({ itemDataId: 'gone' }));
    service.updateDataItem({ id: 'gone', data: '', dataType: DataType.PAGE });
    await expect.poll(isHeld).toBe(true);
    actions.next(ItemDataApiActions.updateItemDataDropped({ itemDataId: 'gone' }));
    await expect.poll(isHeld).toBe(false);
    expect(service.asTyped('gone', saved)).toBe(saved);
  });

  it('keeps words dropped for a deletion that may fail', () => {
    const { service, actions } = setUp(saved);
    service.updateDataItem({ id: 'gone', data: 'Bus at 23:00', dataType: DataType.PAGE });
    actions.next(ItemDataApiActions.updateItemDataDropped({ itemDataId: 'gone' }));
    expect(service.isUnsaved('gone')).toBe(true);
    actions.next(ItemDataApiActions.deleteItemDataSuccess({ itemDataId: 'gone' }));
    expect(service.isUnsaved('gone')).toBe(false);
  });

  it('reads a 2.x note as markdown once it is written in', () => {
    const { service } = setUp(undefined);
    const old = { ...saved, dataType: DataType.DELTA, data: { ops: [{ insert: 'eggs\n' }] } as unknown as string };
    service.updateDataItem({ id: 'gone', properties: { title: 'Shopping' } });
    expect(service.asTyped('gone', old)).toMatchObject({ dataType: DataType.MARKDOWN, data: 'eggs' });
  });
});

describe('DataService.saveNow', () => {
  const written = (id: string, data: string) =>
    ItemDataApiActions.updateItemDataSuccess({ itemData: { ...saved, id, data, sourceId: 'tab' } });

  it('has nothing to do when all is saved', async () => {
    const { service, dispatched } = setUp(saved);
    expect(await service.saveNow()).toBe(true);
    expect(dispatched).toEqual([]);
  });

  it('answers once every note is written, whatever is typed meanwhile', async () => {
    const { service, actions, dispatched } = setUp(saved);
    const answer = vi.fn();
    service.updateDataItem({ id: 'a', data: 'Bus' });
    service.updateDataItem({ id: 'b', data: 'Train' });
    const done = service.saveNow().then(answer);
    expect(dispatched.at(-1)).toEqual(ItemDataActions.saveWaitingItemData());
    service.updateDataItem({ id: 'a', data: 'Bus at 23:00' });
    actions.next(written('a', 'Bus'));
    await Promise.resolve();
    expect(answer).not.toHaveBeenCalled();
    actions.next(written('b', 'Train'));
    await done;
    expect(answer).toHaveBeenCalledWith(true);
    expect(service.isUnsaved('a')).toBe(true);
  });

  it('says a write failed, and writes the same words again the next time', async () => {
    const { service, actions, dispatched } = setUp(saved);
    service.updateDataItem({ id: 'a', data: 'Bus' });
    const first = service.saveNow();
    actions.next(ItemDataApiActions.updateItemDataFailure({ itemDataId: 'a', error: 'full' }));
    expect(await first).toBe(false);
    dispatched.length = 0;
    const second = service.saveNow();
    expect(dispatched).toEqual([
      ItemDataActions.updateItemData({ itemData: { id: 'a', data: 'Bus', properties: {} } }),
      ItemDataActions.saveWaitingItemData(),
    ]);
    actions.next(written('a', 'Bus'));
    expect(await second).toBe(true);
  });

  it('never writes words that could not be saved over what another tab wrote since', async () => {
    const { service, actions, dispatched } = setUp(saved);
    service.updateDataItem({ id: 'a', data: 'Bus' });
    actions.next(ItemDataApiActions.updateItemDataFailure({ itemDataId: 'a', error: 'full' }));
    actions.next(
      ItemDataApiActions.updateItemDataSuccess({
        itemData: { ...saved, id: 'a', data: 'Bus at 23:00', sourceId: 'other' },
      }),
    );
    dispatched.length = 0;
    expect(await service.saveNow()).toBe(true);
    expect(dispatched).toEqual([]);
  });

  it('keeps the words still on their way when another tab writes in the note', () => {
    const { service, actions } = setUp(saved);
    service.updateDataItem({ id: 'a', data: 'Bus' });
    actions.next(
      ItemDataApiActions.updateItemDataSuccess({ itemData: { ...saved, id: 'a', data: 'Tram', sourceId: 'other' } }),
    );
    expect(service.isUnsaved('a')).toBe(true);
  });

  it('holds the sync again while it writes what was left behind', async () => {
    const { service, actions } = setUp(saved);
    const begin = vi.spyOn((service as unknown as { writing: { begin(): void } }).writing, 'begin');
    service.updateDataItem({ id: 'a', data: 'Bus' });
    actions.next(ItemDataApiActions.updateItemDataFailure({ itemDataId: 'a', error: 'full' }));
    begin.mockClear();
    const done = service.saveNow();
    expect(begin).toHaveBeenCalled();
    actions.next(written('a', 'Bus'));
    await done;
  });

  it('does not wait for a note that is gone, nor for ever', async () => {
    const { service, actions } = setUp(saved);
    service.updateDataItem({ id: 'gone', data: 'Bus' });
    const first = service.saveNow();
    actions.next(ItemDataApiActions.updateItemDataDropped({ itemDataId: 'gone' }));
    expect(await first).toBe(true);
    vi.useFakeTimers();
    try {
      const second = service.saveNow();
      vi.advanceTimersByTime(10_000);
      expect(await second).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

/** The service over a store that holds `stored` for every note, and records what it is asked. */
function setUp(stored: ItemData | undefined) {
  const actions = new Subject<Action>();
  const dispatched: Action[] = [];
  const keep = vi.fn(async (_ids: ReadonlySet<string>) => undefined);
  const injector = Injector.create({
    providers: [
      { provide: Actions, useValue: new Actions(actions) },
      { provide: Store, useValue: { select: () => of(stored), dispatch: (action: Action) => dispatched.push(action) } },
      { provide: INSTANCE_ID, useValue: 'tab' },
      { provide: ImageStore, useValue: { keep } },
      { provide: StoreSyncService, useValue: {} },
    ],
  });
  const service = runInInjectionContext(injector, () => new DataService());
  return { service, actions, dispatched, keep };
}

/** The note is deleted, and storage held `itemData` for it. */
const deletedWith = (itemData: ItemData | null) =>
  ArtBoardItemApiActions.deleteArtBoardItemSuccess({ artBoardItemId: 'gone', itemData });
const deleted = deletedWith(null);

describe('DataService.deleteNote', () => {
  it('deletes the note at once, and hands it back as it was once it is gone', async () => {
    const { service, actions, dispatched } = setUp(saved);
    const note = service.deleteNote(item);
    expect(dispatched).toEqual([
      ArtBoardItemActions.deleteArtBoardItem({ boardId: DEFAULT_BOARD_ID, artBoardItemId: 'gone' }),
    ]);
    // Another note's deletion says nothing of this one.
    actions.next(ArtBoardItemApiActions.deleteArtBoardItemFailure({ artBoardItemId: 'other', error: 'full' }));
    actions.next(deleted);
    expect(await note).toEqual({ artBoardItem: item, itemData: saved });
  });

  it('keeps what was typed just before, which the deletion drops before it is saved', async () => {
    const { service, actions } = setUp(saved);
    service.updateDataItem({ id: 'gone', data: 'Bus at 23:00', dataType: DataType.PAGE });
    // Written while the next edit was made: that one still waits.
    service.updateDataItem({ id: 'gone', dataType: DataType.PAGE, properties: { title: 'Trip to Hue' } });
    actions.next(ItemDataApiActions.updateItemDataSuccess({ itemData: { ...saved, data: 'Bus at 23:00' } }));
    const note = service.deleteNote(item);
    actions.next(deleted);
    expect((await note)?.itemData).toMatchObject({
      data: 'Bus at 23:00',
      properties: { title: 'Trip to Hue' },
      createdDate: saved.createdDate,
      empty: false,
    });
  });

  it('keeps the first words of a note that was never saved', async () => {
    const { service, actions } = setUp(createEmptyItemData('gone'));
    service.updateDataItem({ id: 'gone', data: 'Hi', dataType: DataType.MARKDOWN });
    const note = service.deleteNote(item);
    actions.next(deleted);
    expect((await note)?.itemData).toMatchObject({ data: 'Hi', dataType: DataType.MARKDOWN, empty: false });
  });

  it('hands nothing back for a note with nothing written in it, nor for one that could not be deleted', async () => {
    const blank = setUp(createEmptyItemData('gone'));
    const nothing = blank.service.deleteNote(item);
    blank.actions.next(deleted);
    expect(await nothing).toBeNull();

    const refused = setUp(saved);
    const kept = refused.service.deleteNote(item);
    refused.actions.next(ArtBoardItemApiActions.deleteArtBoardItemFailure({ artBoardItemId: 'gone', error: 'full' }));
    expect(await kept).toBeNull();
  });

  it('hands back what storage held when the store does not have it: never read, or read too early', async () => {
    for (const inStore of [undefined, createEmptyItemData('gone')]) {
      const { service, actions } = setUp(inStore);
      const note = service.deleteNote(item);
      actions.next(deletedWith(saved));
      expect((await note)?.itemData).toEqual(saved);
    }
  });

  it('waits for this tab’s own deletion: chrome.storage tells of it first, without what was stored', async () => {
    const { service, actions } = setUp(undefined);
    const note = service.deleteNote(item);
    actions.next(ArtBoardItemApiActions.deleteArtBoardItemSuccess({ artBoardItemId: 'gone' }));
    actions.next(deletedWith(saved));
    expect((await note)?.itemData).toEqual(saved);
  });

  it('hands back a 2.x note as it is stored, not as the store reads it, unless it was just edited', async () => {
    const delta = {
      ...saved,
      dataType: DataType.DELTA,
      data: { ops: [{ insert: 'red', attributes: { color: '#f00' } }, { insert: '\n' }] },
    } as unknown as ItemData;
    const migrated: ItemData = { ...saved, dataType: DataType.MARKDOWN, data: 'red' };
    const untouched = setUp(migrated);
    const note = untouched.service.deleteNote(item);
    untouched.actions.next(deletedWith(delta));
    expect((await note)?.itemData).toEqual(delta);

    const edited = setUp(migrated);
    edited.service.updateDataItem({ id: 'gone', properties: { title: 'Colours' } });
    const other = edited.service.deleteNote(item);
    edited.actions.next(deletedWith(delta));
    expect((await other)?.itemData).toMatchObject({ dataType: DataType.MARKDOWN, data: 'red' });
  });

  it('hands nothing back once all that was written is erased, but keeps a title, a tag or an image', async () => {
    const after = async (dataType: DataType, data: string, properties: ItemData['properties'] = {}) => {
      const { service, actions } = setUp(saved);
      const note = service.deleteNote(item);
      actions.next(deletedWith({ ...saved, dataType, data, properties }));
      return note;
    };
    expect(await after(DataType.MARKDOWN, ' \n')).toBeNull();
    expect(await after(DataType.PAGE, '<br>\n\n<br>', { title: ' ', tags: [], pageWidth: 'wide' })).toBeNull();
    expect(await after(DataType.PAGE, '', { title: 'Trip' })).not.toBeNull();
    expect(await after(DataType.PAGE, '', { tags: ['trip'] })).not.toBeNull();
    expect(await after(DataType.PAGE, `![](noteme-image:${IMAGE})`)).not.toBeNull();
  });

  it('keeps its images from the cleanup before the note goes, and those only storage knew of after', async () => {
    const withImage = { ...saved, data: `![](noteme-image:${IMAGE})` };
    const { service, dispatched, keep } = setUp(withImage);
    keep.mockImplementation(async () => void expect(dispatched).toEqual([]));
    void service.deleteNote(item);
    expect(keep).toHaveBeenCalledExactlyOnceWith(new Set([IMAGE]));

    const unread = setUp(undefined);
    const note = unread.service.deleteNote(item);
    unread.actions.next(deletedWith(withImage));
    await note;
    expect(unread.keep).toHaveBeenLastCalledWith(new Set([IMAGE]));
  });
});

describe('DataService.undeleteNote', () => {
  it('writes the note again as it was, under an id of its own that says which one it had, and hands it over once written', async () => {
    const { service, actions, dispatched } = setUp(undefined);
    const undone = service.undeleteNote({ artBoardItem: item, itemData: saved });
    const { artBoardItem } = dispatched[0] as ReturnType<typeof ArtBoardItemActions.undeleteArtBoardItem>;
    expect(artBoardItem.id).not.toBe('gone');
    expect(artBoardItem).toEqual({ ...item, id: artBoardItem.id, replaces: ['gone'] });
    expect(dispatched).toEqual([
      ArtBoardItemActions.undeleteArtBoardItem({ artBoardItem, itemData: { ...saved, id: artBoardItem.id } }),
    ]);
    // Another note's failure says nothing of this one.
    actions.next(ArtBoardItemApiActions.createArtBoardItemFailure({ artBoardItemId: 'other', error: 'full' }));
    actions.next(ArtBoardItemApiActions.createArtBoardItemSuccess({ artBoardItem }));
    expect(await undone).toEqual(artBoardItem);
  });

  it('keeps every id a note had, when it is deleted and brought back again', () => {
    const { service, dispatched } = setUp(undefined);
    void service.undeleteNote({ artBoardItem: { ...item, id: 'second', replaces: ['gone'] }, itemData: saved });
    const { artBoardItem } = dispatched[0] as ReturnType<typeof ArtBoardItemActions.undeleteArtBoardItem>;
    expect(artBoardItem.replaces).toEqual(['gone', 'second']);
  });

  it('hands nothing over when it could not be written', async () => {
    const { service, actions, dispatched } = setUp(undefined);
    const undone = service.undeleteNote({ artBoardItem: item, itemData: saved });
    const { artBoardItem } = dispatched[0] as ReturnType<typeof ArtBoardItemActions.undeleteArtBoardItem>;
    actions.next(ArtBoardItemApiActions.createArtBoardItemFailure({ artBoardItemId: artBoardItem.id, error: 'full' }));
    expect(await undone).toBeNull();
  });
});
