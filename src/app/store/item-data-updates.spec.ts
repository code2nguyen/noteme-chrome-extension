import { describe, expect, it } from 'vitest';
import { DataType } from './models/data-type';
import type { ItemData } from './models';
import { holdsUpdate, mergeItemDataUpdates } from './item-data-updates';

describe('mergeItemDataUpdates', () => {
  it('keeps the text typed before a title change made within the debounce window', () => {
    expect(
      mergeItemDataUpdates([
        { id: 'a', data: 'Bus at 22:00', dataType: DataType.PAGE },
        { id: 'a', dataType: DataType.PAGE, properties: { title: 'Trip' } },
      ]),
    ).toEqual({ id: 'a', data: 'Bus at 22:00', dataType: DataType.PAGE, properties: { title: 'Trip' } });
  });

  it('lets the latest value win', () => {
    expect(
      mergeItemDataUpdates([
        { id: 'a', data: 'one' },
        { id: 'a', data: 'two' },
      ]).data,
    ).toBe('two');
  });
});

describe('holdsUpdate', () => {
  const saved: ItemData = {
    id: 'a',
    data: 'Bus at 22:00',
    dataType: DataType.PAGE,
    properties: { title: 'Trip' },
    empty: false,
    createdDate: '2026-01-01T00:00:00.000Z',
    modifiedDate: '2026-01-01T00:00:00.000Z',
  };

  it('is true once everything the edit set is saved', () => {
    expect(holdsUpdate(saved, { id: 'a', data: 'Bus at 22:00', properties: { title: 'Trip' } })).toBe(true);
  });

  it('is false while an edit made since waits for its own save', () => {
    expect(holdsUpdate(saved, { id: 'a', data: 'Bus at 23:00' })).toBe(false);
    expect(holdsUpdate(saved, { id: 'a', data: 'Bus at 22:00', properties: { title: 'Trip to Hue' } })).toBe(false);
  });
});
