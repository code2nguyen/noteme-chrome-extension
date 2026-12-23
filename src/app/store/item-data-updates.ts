import { ItemData } from './models';

/** Fold the partial updates of one note into one, later fields winning; `properties` merge key by key. */
export function mergeItemDataUpdates(updates: Partial<ItemData>[]): Partial<ItemData> {
  return updates.reduce<Partial<ItemData>>(
    (merged, update) => ({ ...merged, ...update, properties: { ...merged.properties, ...update.properties } }),
    {},
  );
}

/** Whether a note, as saved, holds everything an edit set. */
export function holdsUpdate(saved: ItemData, { properties = {}, ...fields }: Partial<ItemData>): boolean {
  const holds = (record: object, changes: object) =>
    Object.entries(changes).every(([key, value]) => (record as Record<string, unknown>)[key] === value);
  return holds(saved, fields) && holds(saved.properties ?? {}, properties);
}
