/**
 * The keys of the records in chrome.storage, in one framework-free module: the app (storage.api.ts) and the background
 * worker (src/worker) read the same ones.
 */

/** One small, independently synced record for each workspace. */
export const WORKSPACE_PREFIX = 'WORKSPACE__';
export function workspaceKey(id: string): string {
  return WORKSPACE_PREFIX + id;
}

/** A note's card: `ART_BOARD_ITEM__<id>`. */
export const ART_BOARD_ITEM_PREFIX = 'ART_BOARD_ITEM__';
/** A note's text: `ITEM_DATA__<id>`. */
export const ITEM_DATA_PREFIX = 'ITEM_DATA__';
/** The ids of a board's notes, in the order they were added: what the board reads its notes from. */
export function artBoardArtBoardItemIdsKey(boardId: string): string {
  return `_ART_BOARD__ART_BOARD_ITEM_IDS__${boardId}`;
}

/** The ids of every note, on a board or archived. */
export function artBoardItemIdsKey(): string {
  return `_ART_BOARD_ITEM__IDS`;
}

/**
 * Marks a key whose record still has to reach chrome.storage.sync: `SYNC__RETRY__<key>` in chrome.storage.local. Set
 * by a tab whose write chrome.storage.sync refused, and by the background worker, which writes notes but never syncs
 * them itself (ChromeStorageApi.retryRefusedWrites sends them).
 */
export const SYNC_RETRY_PREFIX = 'SYNC__RETRY__';

/**
 * Marks a card not sent to chrome.storage.sync because its note's words are too long for it: `SYNC__HELD__<key>` in
 * chrome.storage.local. The card goes up with the first words that fit (ChromeStorageApi.holdCards).
 */
export const SYNC_HELD_PREFIX = 'SYNC__HELD__';

/** The `sourceId` of the notes the background worker writes (added from the address bar or a web page): no tab's own id. */
export const WORKER_SOURCE_ID = 'worker';

/** The one record holding every plan: small, so it is read and written whole. */
export const PLAN_KEY = 'PLAN__ITEMS';

/** Where the build served outside the extension keeps the records, in localStorage (dev-storage.api.ts). */
export const DEV_STORAGE_PREFIX = 'noteme-dev:';
