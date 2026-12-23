/**
 * The plans (`PLAN__ITEMS`) are one record, read, changed and written back whole: by the tabs, by a backup being
 * restored and by the background worker (the sync with Google Drive). Two changes at once would each write their own
 * copy and drop the other's, and a plan that is dropped would read as deleted on every computer that syncs. So each
 * reads and writes under one Web Lock, which every page and the worker of the extension share (one origin).
 * Framework-free: the worker imports it.
 */
export const PLANS_LOCK = 'noteme:plans';

/** Where Web Locks are missing, the changes of this context still run one at a time, in their order. */
let unlocked: Promise<unknown> = Promise.resolve();

/** Runs `change` once no other tab, nor the worker, is changing the plans. It must read them inside. */
export function withPlansLock<T>(change: () => Promise<T>): Promise<T> {
  const locks = (globalThis as { navigator?: Navigator }).navigator?.locks;
  if (locks) {
    return locks.request(PLANS_LOCK, change);
  }
  const run = unlocked.then(change);
  unlocked = run.catch(() => undefined);
  return run;
}
