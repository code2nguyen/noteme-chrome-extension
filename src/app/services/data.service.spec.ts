// NgRx's injectables are partially compiled: JIT finishes them outside an Angular build.
import '@angular/compiler';
import { Injector, runInInjectionContext } from '@angular/core';
import { Actions } from '@ngrx/effects';
import type { Action } from '@ngrx/store';
import { Store } from '@ngrx/store';
import { of, Subject } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { ExtensionId } from '../extension-id';
import { ArtBoardItemActions, ArtBoardItemApiActions, ItemDataApiActions } from '../store/actions';
import { ArtBoardItem, DEFAULT_BOARD_ID, ItemData } from '../store/models';
import { DataType } from '../store/models/data-type';
import { DataService } from './data.service';
import { INSTANCE_ID } from './instance-id';
import { createEmptyItemData } from './utils';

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

const saved: ItemData = {
  id: 'gone',
  data: 'Bus at 22:00',
  dataType: DataType.PAGE,
  properties: { title: 'Trip' },
  empty: false,
  createdDate: '2026-01-01T00:00:00.000Z',
  modifiedDate: '2026-01-02T00:00:00.000Z',
};

/** The service over a store that holds `stored` for every note, and records what it is asked. */
function setUp(stored: ItemData | undefined) {
  const actions = new Subject<Action>();
  const dispatched: Action[] = [];
  const injector = Injector.create({
    providers: [
      { provide: Actions, useValue: new Actions(actions) },
      { provide: Store, useValue: { select: () => of(stored), dispatch: (action: Action) => dispatched.push(action) } },
      { provide: INSTANCE_ID, useValue: 'tab' },
    ],
  });
  const service = runInInjectionContext(injector, () => new DataService());
  return { service, actions, dispatched };
}

const deleted = ArtBoardItemApiActions.deleteArtBoardItemSuccess({ artBoardItemId: 'gone' });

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
});

describe('DataService.undeleteNote', () => {
  it('writes the note again as it was, under an id of its own, saying which one it had', () => {
    const { service, dispatched } = setUp(undefined);
    const back = service.undeleteNote({ artBoardItem: item, itemData: saved });
    expect(back.id).not.toBe('gone');
    expect(back).toEqual({ ...item, id: back.id, replaces: ['gone'] });
    const again = service.undeleteNote({ artBoardItem: back, itemData: saved });
    expect(again.replaces).toEqual(['gone', back.id]);
    expect(dispatched.slice(0, 1)).toEqual([
      ArtBoardItemActions.undeleteArtBoardItem({ artBoardItem: back, itemData: { ...saved, id: back.id } }),
    ]);
  });
});
