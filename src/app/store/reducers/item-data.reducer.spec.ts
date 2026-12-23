// The actions import NgRx, partially compiled: JIT finishes it outside an Angular build.
import '@angular/compiler';
import { describe, expect, it } from 'vitest';

import { createEmptyItemData } from '../../services/utils';
import { ItemDataApiActions } from '../actions';
import { DataType } from '../models/data-type';
import { initialState, reducer } from './item-data.reducer';

describe('reading a note', () => {
  const itemData = { ...createEmptyItemData('a'), dataType: DataType.MARKDOWN, data: 'From my laptop', empty: false };

  it('keeps the words that came from another device when this one has none stored yet', () => {
    const received = reducer(initialState, ItemDataApiActions.createItemDataSuccess({ itemData }));
    const read = ItemDataApiActions.getItemDataSuccess({ itemData: createEmptyItemData('a') });
    expect(reducer(received, read).entities['a']).toEqual(itemData);
  });

  it('takes what is stored, and a blank note when nothing is known of it', () => {
    const blank = createEmptyItemData('a');
    const state = reducer(initialState, ItemDataApiActions.getItemDataSuccess({ itemData: blank }));
    expect(state.entities['a']).toEqual(blank);
    expect(reducer(state, ItemDataApiActions.getItemDataSuccess({ itemData })).entities['a']).toEqual(itemData);
  });
});
