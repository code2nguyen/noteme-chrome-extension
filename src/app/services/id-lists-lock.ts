/**
 * The board's id lists (`_ART_BOARD__ART_BOARD_ITEM_IDS__<board>`, `_ART_BOARD_ITEM__IDS`) are read, changed and written
 * back whole: by the tabs (create, delete, archive, restore) and by the background worker (a note added from the
 * address bar or a web page). Two changes at once would each write their own copy and drop the other's, so each runs under one Web
 * Lock, which every page and the worker of the extension share (one origin). Framework-free: the worker imports it.
 */
export const ID_LISTS_LOCK = 'noteme:id-lists';

/** Where Web Locks are missing, the changes of this context still run one at a time, in their order. */
let unlocked: Promise<unknown> = Promise.resolve();

/**
 * Runs `change` once no other tab, nor the worker, is changing the id lists. Where Web Locks are missing, once no other
 * change of this context is running.
 */
export function withIdListsLock<T>(change: () => Promise<T>): Promise<T> {
  const locks = (globalThis as { navigator?: Navigator }).navigator?.locks;
  if (locks) {
    return locks.request(ID_LISTS_LOCK, change);
  }
  const run = unlocked.then(change);
  unlocked = run.catch(() => undefined);
  return run;
}
