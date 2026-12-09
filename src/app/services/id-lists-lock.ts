/**
 * The board's id lists (`_ART_BOARD__ART_BOARD_ITEM_IDS__<board>`, `_ART_BOARD_ITEM__IDS`) are read, changed and written
 * back whole: by the tabs (create, delete, archive, restore) and by the background worker (a note added from the
 * address bar). Two changes at once would each write their own copy and drop the other's, so each runs under one Web
 * Lock, which every page and the worker of the extension share (one origin). Framework-free: the worker imports it.
 */
export const ID_LISTS_LOCK = 'noteme:id-lists';

/** Runs `change` once no other tab, nor the worker, is changing the id lists; at once where Web Locks are missing. */
export function withIdListsLock<T>(change: () => Promise<T>): Promise<T> {
  const locks = (globalThis as { navigator?: Navigator }).navigator?.locks;
  return locks ? locks.request(ID_LISTS_LOCK, change) : change();
}
