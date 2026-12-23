import { BehaviorSubject, from, interval, Observable, Subscription } from 'rxjs';
import { map, takeWhile } from 'rxjs/operators';
import { inject, Injectable } from '@angular/core';
import { StorageApi } from './storage.api';
import { StoreSyncService } from './store-sync.service';
import { withIdListsLock } from './id-lists-lock';
import { INSTANCE_ID } from './instance-id';
import { SYNC_ENABLED } from './sync-enabled';
import { fitsChromeSyncItem, syncsWithChromeProfile } from './sync-policy';
import {
  ART_BOARD_ITEM_PREFIX,
  ITEM_DATA_PREFIX,
  SYNC_HELD_PREFIX,
  SYNC_RETRY_PREFIX,
  WORKER_SOURCE_ID,
  WORKSPACE_PREFIX,
} from './storage-keys';
import { parseSyncStatus, SYNC_STATUS_KEY, syncError, SyncStatus } from './sync-status';
import { getTime } from './utils';

type StoredRecord = Record<string, unknown> & { sourceId?: string; trust?: string; modifiedDate?: string };

/**
 * Marks a key still to send (storage-keys.ts): one marker per key, set or removed whole, so tabs open at once never
 * overwrite each other's (a shared list read and written back by two tabs would lose one). Only the key: a retry sends
 * the record as it is then, so a note deleted or replaced meanwhile is never sent stale.
 */
export { SYNC_RETRY_PREFIX };

/** A note's card or its text: what "last synced" counts, not the settings or the board's lists. */
const isNote = (key: string) => key.startsWith(ITEM_DATA_PREFIX) || key.startsWith(ART_BOARD_ITEM_PREFIX);

/** The key of a note's text, from its card's. */
const textKeyOf = (cardKey: string) => ITEM_DATA_PREFIX + cardKey.slice(ART_BOARD_ITEM_PREFIX.length);

@Injectable()
export class ChromeStorageApi implements StorageApi {
  private readonly id = inject(INSTANCE_ID);
  private readonly storeSync = inject(StoreSyncService);
  readonly localStorageApi: chrome.storage.StorageArea = chrome.storage.local;
  readonly chromeSyncApi: chrome.storage.StorageArea = chrome.storage.sync;
  remoteDataQueue: Array<{ key: string | string[]; value?: string; action: 'remove' | 'set' }> = [];
  writingToRemoteSubscription: Subscription | null = null;
  remoteSync$ = new BehaviorSubject(false);
  /** A removal was refused: unlike a refused write, nothing marks it for a retry. */
  private removeFailed = false;
  /** A note went to chrome.storage.sync, or was removed from it, since the queue last emptied. */
  private sentNotes = false;
  /** The writes handed to chrome.storage.sync that have not answered yet: the queue is sent once they all have. */
  private writes: Promise<unknown>[] = [];
  /** Records queued again from their SYNC_RETRY_PREFIX marker: the marker goes once the record is sent. */
  private readonly retrying = new Set<string>();
  /** One report of the sync status at a time, so two never read the same record and overwrite each other. */
  private reporting: Promise<void> = Promise.resolve();
  /** One pass taking in the profile's notes at a time: two at once would both add the same note to the board. */
  private pulling: Promise<void> = Promise.resolve();
  /** Set while a retry waits for chrome.storage.sync to take writes again. */
  private retryTimer?: ReturnType<typeof setTimeout>;
  /** Off: chrome.storage.sync is neither written nor read, and its changes are ignored. */
  private syncEnabled = inject(SYNC_ENABLED);

  constructor() {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === 'sync' && !this.syncEnabled) {
        return;
      }
      // Room freed in chrome.storage.sync, by another device too: send what it refused again.
      if (areaName === 'sync' && Object.values(changes).some((change) => change.newValue === undefined)) {
        void this.retryRefusedWrites();
      }
      // A note added from the address bar: the worker never syncs, it marks what to send (newNoteRecords).
      if (
        areaName === 'local' &&
        Object.entries(changes).some(
          ([key, change]) => isNote(key) && this.jsonParse(change.newValue)?.sourceId === WORKER_SOURCE_ID,
        )
      ) {
        void this.retryRefusedWrites();
      }
      let received = false;
      const removed: string[] = [];
      for (const key of Object.keys(changes)) {
        const change = changes[key];
        const newValue = this.jsonParse(change.newValue);
        if (areaName === 'sync' && key.startsWith(WORKSPACE_PREFIX)) {
          void this.takeInWorkspace(key, newValue).catch(console.error);
          continue;
        }
        const oldValue = this.jsonParse(change.oldValue);
        if (!newValue || newValue.sourceId !== this.id) {
          this.storeSync.sync(key, newValue, oldValue);
        }
        if (areaName === 'sync' && isNote(key)) {
          // A note written elsewhere (another computer, another tab) arriving through the profile.
          received ||= !!newValue && newValue.sourceId !== this.id;
          if (change.newValue === undefined) {
            removed.push(key);
          }
        }
      }
      if (received) {
        void this.report({ at: Date.now() });
      } else if (removed.length > 0) {
        void this.reportRemovedElsewhere(removed);
      }
    });
    // The queue goes with the tab: what still waits in it is sent now.
    globalThis.addEventListener?.('pagehide', () => this.sendQueue());
    // What was refused before a restart.
    if (this.syncEnabled) {
      void this.retryRefusedWrites();
    }
  }

  setSyncEnabled(enabled: boolean): void {
    if (enabled === this.syncEnabled) {
      return;
    }
    this.syncEnabled = enabled;
    if (enabled) {
      void this.retryRefusedWrites();
    } else {
      // What is queued stays on the device; the remote keeps what it has.
      this.remoteDataQueue = [];
    }
  }

  /**
   * Queue every record that syncs, as chrome.storage.local holds it: run when sync is switched on, after the remote has
   * been pulled in, so what was written while sync was off reaches the profile. A record that came from the remote is
   * there already.
   */
  async pushLocalToRemote(): Promise<void> {
    if (!this.syncEnabled) {
      return;
    }
    const held = await this.holdCards(await this.localStorageApi.getKeys());
    const stored = (await this.localStorageApi.get(null)) as Record<string, unknown>;
    // Switched off while that was read.
    if (!this.syncEnabled) {
      return;
    }
    const before = this.remoteDataQueue.length;
    for (const [key, valueStr] of Object.entries(stored)) {
      const value = key.startsWith(SYNC_RETRY_PREFIX) || held.has(key) ? null : this.toSend(key, valueStr);
      if (value !== null) {
        this.remoteDataQueue.push({ key, value, action: 'set' });
      }
    }
    if (this.remoteDataQueue.length > before) {
      this.syncToRemote();
    }
  }

  getRemoteSyncStatus(): Observable<boolean> {
    return this.remoteSync$.asObservable();
  }

  isSending(): boolean {
    return this.writingToRemoteSubscription !== null;
  }

  syncToRemote(): void {
    if (this.writingToRemoteSubscription) {
      return;
    }
    this.remoteSync$.next(false);
    // chrome.storage.sync allows 120 writes a minute; one every 700ms stays under it.
    this.writingToRemoteSubscription = interval(700)
      .pipe(
        takeWhile(() => this.remoteDataQueue.length > 0),
        map(() => this.remoteDataQueue.shift()),
      )
      .subscribe({
        next: (item) => {
          if (!item) {
            return;
          }
          const write =
            item.action === 'remove'
              ? this.chromeSyncApi.remove(item.key)
              : this.chromeSyncApi.set({ [item.key as string]: item.value });
          // A refused write is retried once chrome.storage.sync takes a write again (room freed, a passing error over).
          this.writes.push(
            write.then(
              async () => {
                this.sentNotes ||= (Array.isArray(item.key) ? item.key : [item.key]).some(isNote);
                // Its marker goes once the record is in chrome.storage.sync: a tab closed before then leaves it for
                // the next one to send.
                if (item.action === 'set' && typeof item.key === 'string' && this.retrying.delete(item.key)) {
                  await this.localStorageApi.remove(SYNC_RETRY_PREFIX + item.key).catch(() => undefined);
                }
                void this.retryRefusedWrites();
              },
              (error: unknown) => {
                console.error(error);
                const failure = syncError(error);
                void this.report({ error: failure });
                this.removeFailed ||= item.action === 'remove';
                if (failure.kind === 'busy') {
                  this.retryLater();
                }
                // Awaited before the queue is said to be sent: the marker is how that knows something still waits.
                return item.action === 'set'
                  ? this.localStorageApi.set({ [SYNC_RETRY_PREFIX + item.key]: '1' }).catch(() => undefined)
                  : undefined;
              },
            ),
          );
        },
        complete: () => {
          this.writingToRemoteSubscription = null;
          this.remoteSync$.next(true);
          // The last write may still be on its way (the queue empties when it is handed over, not when it answers).
          const writes = this.writes;
          this.writes = [];
          void Promise.allSettled(writes).then(() => this.reportSent());
        },
      });
  }

  /**
   * The whole queue at once, for a tab being left: in one removal and one write, handed over before the page goes. An
   * Undo needs both, or the note is in the profile twice, or not at all. The records are marked before, as the page may
   * not be there to hear that they were refused: the next tab sends again those whose marker is left.
   */
  private sendQueue(): void {
    const removed = new Set<string>();
    const records = new Map<string, string>();
    for (const { key, value, action } of this.remoteDataQueue) {
      for (const itemKey of Array.isArray(key) ? key : [key]) {
        if (action === 'remove') {
          records.delete(itemKey);
          removed.add(itemKey);
        } else {
          removed.delete(itemKey);
          records.set(itemKey, value as string);
        }
      }
    }
    this.remoteDataQueue = [];
    const markers = [...records.keys()].map((key) => SYNC_RETRY_PREFIX + key);
    if (markers.length > 0) {
      this.localStorageApi.set(Object.fromEntries(markers.map((marker) => [marker, '1']))).catch(console.error);
    }
    if (removed.size > 0) {
      this.chromeSyncApi.remove([...removed]).catch(console.error);
    }
    if (records.size > 0) {
      this.chromeSyncApi
        .set(Object.fromEntries(records))
        .then(() => this.localStorageApi.remove(markers))
        .catch(console.error);
    }
  }

  set(key: string, value: unknown): Observable<void> {
    return from(this.setPromise(key, value));
  }

  async setPromise(key: string, value: unknown, trust = 'local', sourceId?: string): Promise<void> {
    if (!Array.isArray(value)) {
      value = { ...(value as object), sourceId: sourceId || this.id, trust };
    }
    const valueStr = JSON.stringify(value);
    await this.localStorageApi.set({ [key]: valueStr });
    if (
      this.syncEnabled &&
      trust === 'local' &&
      syncsWithChromeProfile(key, value) &&
      fitsChromeSyncItem(key, valueStr)
    ) {
      // The record is saved here: sync failing, or switched off while the profile was read, takes nothing from that.
      if ((await this.heldBack(key)) || !this.syncEnabled) {
        return;
      }
      const oldActionIndex = this.remoteDataQueue.findIndex((item) => item.key === key);
      if (oldActionIndex > -1) {
        this.remoteDataQueue.splice(oldActionIndex, 1);
      }
      this.remoteDataQueue.push({ key, value: valueStr, action: 'set' });
      this.syncToRemote();
      // Queued again: no retry needed (and its refusal, if it comes, marks it again).
      void this.localStorageApi.remove(SYNC_RETRY_PREFIX + key);
      if (key.startsWith(ITEM_DATA_PREFIX)) {
        void this.releaseCard(ART_BOARD_ITEM_PREFIX + key.slice(ITEM_DATA_PREFIX.length)).catch(console.error);
      }
    }
  }

  /**
   * Of these keys, the cards that stay on this device: the note's words are too long for chrome.storage.sync, which has
   * nothing of the note yet (one brought back by Undo is under a new id). Sent alone, the card would be a blank note on
   * the other devices, and a word typed in it there would replace all of the words here. Marked, to go up once they fit.
   */
  private async holdCards(keys: string[]): Promise<Set<string>> {
    const cards = keys.filter((key) => key.startsWith(ART_BOARD_ITEM_PREFIX));
    if (cards.length === 0) {
      return new Set();
    }
    const texts: Record<string, unknown> = await this.localStorageApi.get(cards.map(textKeyOf));
    const tooLong = cards.filter((key) => {
      const text = texts[textKeyOf(key)];
      return (
        typeof text === 'string' &&
        !fitsChromeSyncItem(textKeyOf(key), text) &&
        syncsWithChromeProfile(textKeyOf(key), this.jsonParse(text))
      );
    });
    if (tooLong.length === 0) {
      return new Set();
    }
    const remoteKeys = await this.chromeSyncApi.getKeys();
    const held = tooLong.filter((key) =>
      [key, textKeyOf(key)].every((noteKey) => !remoteKeys.includes(noteKey) && !this.queued(noteKey)),
    );
    if (held.length > 0) {
      await this.localStorageApi.set(Object.fromEntries(held.map((key) => [SYNC_HELD_PREFIX + key, '1'])));
    }
    return new Set(held);
  }

  /** Whether a record just saved stays here for now. When the profile could not tell, it is marked to be tried again. */
  private async heldBack(key: string): Promise<boolean> {
    try {
      return (await this.holdCards([key])).has(key);
    } catch (error) {
      console.error(error);
      await this.localStorageApi.set({ [SYNC_RETRY_PREFIX + key]: '1' }).catch(() => undefined);
      return true;
    }
  }

  /** The note's words fit now: its card, if it was held back, goes up as a refused write does. */
  private async releaseCard(key: string): Promise<void> {
    const marker = SYNC_HELD_PREFIX + key;
    if ((await this.localStorageApi.get(marker))[marker]) {
      await this.localStorageApi.set({ [SYNC_RETRY_PREFIX + key]: '1' });
      await this.localStorageApi.remove(marker);
      await this.retryRefusedWrites();
    }
  }

  get<T = unknown>(key: string): Observable<T | undefined>;
  get<T = unknown>(key: string[]): Observable<T[]>;
  get(key: string | string[]): Observable<unknown> {
    return from(this.getPromise(key));
  }

  getByPrefix<T = unknown>(prefix: string): Observable<T[]> {
    const read = async () => {
      const area = this.localStorageApi;
      return typeof area.getKeys === 'function'
        ? area.get((await area.getKeys()).filter((key) => key.startsWith(prefix)))
        : area.get(null);
    };
    return from(read()).pipe(
      map((records) =>
        Object.entries(records)
          .filter(([key]) => key.startsWith(prefix))
          .map(([, value]) => this.jsonParse(value) as T),
      ),
    );
  }

  getPromise(key: string | string[] | null): Promise<unknown> {
    return this.read(this.localStorageApi, key);
  }

  getRemote(key: string | string[] | null): Promise<unknown> {
    return this.read(this.chromeSyncApi, key);
  }

  remove(key: string | string[]): Observable<void> {
    return from(this.removePromise(key));
  }

  async removePromise(key: string | string[]): Promise<void> {
    // Only what the policy syncs can be in chrome.storage.sync, whatever its size (an older copy that fitted may be
    // there). Read the records before the local copies are gone.
    const keys = Array.isArray(key) ? key : [key];
    const records = (await this.read(this.localStorageApi, keys)) as unknown[];
    const remoteKeys = keys.filter((itemKey, index) => syncsWithChromeProfile(itemKey, records[index]));
    await this.localStorageApi.remove([
      ...keys,
      ...keys.filter((itemKey) => itemKey.startsWith(ART_BOARD_ITEM_PREFIX)).map((card) => SYNC_HELD_PREFIX + card),
    ]);
    if (this.syncEnabled && remoteKeys.length > 0) {
      this.remoteDataQueue.push({ key: remoteKeys, action: 'remove' });
      this.syncToRemote();
    }
  }

  /**
   * "Sync now" (Settings › Sync): take in what the profile has, then send again what it refused. A failure is said in
   * the sync status, not thrown.
   */
  async syncNow(): Promise<void> {
    if (!this.syncEnabled) {
      return;
    }
    try {
      await this.syncRemoteToLocal();
      await this.retryRefusedWrites();
      // Nothing to send: said here, since no queue will empty to say it (a refusal that no longer stands is cleared).
      if (!this.isSending()) {
        await this.reportSent();
      }
    } catch (error) {
      console.error(error);
      await this.report({ error: syncError(error) });
    }
  }

  /**
   * The queue is empty. "Last synced" moves when a note was sent: it is the last time notes were exchanged, not the
   * last time Noteme looked. What was refused before no longer stands when nothing waits to be sent again: a refused
   * write leaves its marker (SYNC_RETRY_PREFIX) until it goes through or its note is deleted.
   */
  private async reportSent(): Promise<void> {
    const removeFailed = this.removeFailed;
    const sentNotes = this.sentNotes;
    this.removeFailed = false;
    this.sentNotes = false;
    if (!this.syncEnabled) {
      return;
    }
    try {
      const waiting =
        removeFailed || (await this.localStorageApi.getKeys()).some((key) => key.startsWith(SYNC_RETRY_PREFIX));
      const change: Partial<SyncStatus> = {
        ...(sentNotes ? { at: Date.now() } : {}),
        ...(waiting ? {} : { error: undefined }),
      };
      if (Object.keys(change).length > 0) {
        await this.report(change);
      }
    } catch (error) {
      console.error(error);
    }
  }

  /**
   * Note how the sync is going (sync-status.ts), for Settings and every other tab. Read and written whole, one report
   * after the other in this tab; two tabs writing at the same moment keep the later one's word.
   */
  private report(change: Partial<SyncStatus>): Promise<void> {
    this.reporting = this.reporting.then(async () => {
      try {
        const stored: Record<string, unknown> = await this.localStorageApi.get(SYNC_STATUS_KEY);
        const status: SyncStatus = { ...parseSyncStatus(stored[SYNC_STATUS_KEY]), ...change };
        await this.localStorageApi.set({ [SYNC_STATUS_KEY]: JSON.stringify(status) });
      } catch (error) {
        console.error(error);
      }
    });
    return this.reporting;
  }

  /**
   * Notes removed from chrome.storage.sync. By this device, its own copy went first (removePromise); one it still
   * holds was deleted on another computer, which counts as notes exchanged.
   */
  private async reportRemovedElsewhere(keys: string[]): Promise<void> {
    try {
      const held: Record<string, unknown> = await this.localStorageApi.get(keys);
      if (Object.keys(held).length > 0) {
        await this.report({ at: Date.now() });
      }
    } catch (error) {
      console.error(error);
    }
  }

  /**
   * chrome.storage.sync takes no more writes for now (120 a minute, 1,800 an hour): what it refused is sent again in a
   * minute, without waiting for the next edit.
   */
  private retryLater(): void {
    this.retryTimer ??= setTimeout(() => {
      this.retryTimer = undefined;
      void this.retryRefusedWrites();
    }, 60_000);
  }

  /**
   * Send again the records chrome.storage.sync refused (SYNC_RETRY_PREFIX), as they are now in chrome.storage.local:
   * one deleted since is dropped, and so is one last written from the remote (its copy there is the newer one). Runs at
   * start, after every write chrome.storage.sync takes, and when something is removed from it. Two tabs retrying at
   * once may both send a record, which writes the same value twice.
   */
  async retryRefusedWrites(): Promise<void> {
    if (!this.syncEnabled) {
      return;
    }
    // Keys only, never the values: getKeys is Chrome 130+, and the build targets the last two versions (.browserslistrc).
    const markers = (await this.localStorageApi.getKeys()).filter((key) => key.startsWith(SYNC_RETRY_PREFIX));
    if (markers.length === 0) {
      return;
    }
    const keys = markers.map((marker) => marker.slice(SYNC_RETRY_PREFIX.length));
    // Before the records are read: from then on nothing is awaited until they are queued, so none is sent once deleted.
    let held: Set<string>;
    try {
      held = await this.holdCards(keys);
    } catch (error) {
      // The markers stay, for the next time.
      console.error(error);
      return;
    }
    const stored: Record<string, unknown> = await this.localStorageApi.get(keys);
    // Switched off while that was read.
    if (!this.syncEnabled) {
      return;
    }
    const before = this.remoteDataQueue.length;
    // A marker stays until its record is sent (removed then, in syncToRemote); one with nothing left to send goes now.
    const dropped: string[] = [];
    for (const key of keys) {
      if (this.queued(key)) {
        continue;
      }
      const value = held.has(key) ? null : this.toSend(key, stored[key]);
      if (value === null) {
        dropped.push(SYNC_RETRY_PREFIX + key);
      } else {
        this.retrying.add(key);
        this.remoteDataQueue.push({ key, value, action: 'set' });
      }
    }
    if (dropped.length > 0) {
      await this.localStorageApi.remove(dropped);
    }
    if (this.remoteDataQueue.length > before) {
      this.syncToRemote();
    }
  }

  /**
   * A record the worker wrote (a note added from the address bar) goes to chrome.storage.sync as this tab's: its echo
   * coming back is then this tab's own write, not an edit from elsewhere putting back the words it was added with over
   * what was typed in it since.
   */
  private sentAsThisTab(valueStr: string): string {
    const record = this.jsonParse(valueStr) as StoredRecord | unknown[] | null;
    return record && !Array.isArray(record) && record.sourceId === WORKER_SOURCE_ID
      ? JSON.stringify({ ...record, sourceId: this.id })
      : valueStr;
  }

  /**
   * A record as it is sent, if this device wrote it, it syncs, is not queued already and fits one item as sent (the
   * worker's `sourceId` swapped for this tab's is a little longer); null otherwise.
   */
  private toSend(key: string, valueStr: unknown): string | null {
    const record = this.jsonParse(valueStr) as StoredRecord | unknown[] | null;
    if (
      typeof valueStr !== 'string' ||
      !record ||
      // Id lists carry no trust: only this device writes them.
      !(Array.isArray(record) || record.trust === 'local') ||
      !syncsWithChromeProfile(key, record) ||
      this.queued(key)
    ) {
      return null;
    }
    const sent = this.sentAsThisTab(valueStr);
    return fitsChromeSyncItem(key, sent) ? sent : null;
  }

  private queued(key: string): boolean {
    return this.remoteDataQueue.some((item) => item.key === key);
  }

  private async read(area: chrome.storage.StorageArea, key: string | string[] | null): Promise<unknown> {
    const value: Record<string, unknown> = await area.get(key);
    if (Array.isArray(key)) {
      return key.map((itemKey) => this.jsonParse(value[itemKey]));
    }
    return key ? this.jsonParse(value[key]) : value;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private jsonParse(value: unknown): any {
    if (typeof value === 'string' && value) {
      try {
        return JSON.parse(value);
      } catch {
        return null;
      }
    }
    return null;
  }

  /**
   * Sync algorithm
   * Remote => Local
   *  - Found =>
   *        remote modifiedDate > local modifieddate =>  update local, set trust = remote
   *  - Not found => add to local, set trust = remote
   * Local => Remote
   *  - Not found => if trust = remote, or brought back under another id (replacedIds) => remove from local
   */
  syncRemoteToLocal(): Promise<void> {
    // After the pass under way, if any: it then finds the notes that one took in, and adds nothing twice.
    const pass = this.pulling.catch(() => undefined).then(() => this.takeInRemote());
    this.pulling = pass;
    return pass;
  }

  /** Workspaces sync as individual records, including deletions, independently of the notes they contain. */
  private async takeInWorkspace(key: string, value: unknown): Promise<void> {
    const remote = value as StoredRecord | null;
    const modifiedDate = remote?.modifiedDate;
    if (!remote || !modifiedDate || key !== WORKSPACE_PREFIX + remote['id']) return;
    await withIdListsLock(async () => {
      const local = (await this.getPromise(key)) as StoredRecord | null;
      if (
        !local?.modifiedDate ||
        modifiedDate > local.modifiedDate ||
        (modifiedDate === local.modifiedDate && remote['deleted'] && !local['deleted'])
      ) {
        await this.setPromise(key, remote, 'remote');
      }
    });
  }

  /**
   * The ids of the notes held here that another device deleted, then brought back under a new id (the card's
   * `replaces`): the same note, unless its words were written in here since, or have not come under the new id yet.
   */
  private replacedIds(remoteItems: Record<string, unknown>, localItems: Record<string, unknown>): Set<string> {
    const replaced = new Set<string>();
    for (const [key, value] of Object.entries(remoteItems)) {
      const ids = key.startsWith(ART_BOARD_ITEM_PREFIX) ? this.jsonParse(value)?.replaces : null;
      if (!Array.isArray(ids)) {
        continue;
      }
      const back: StoredRecord | null = this.jsonParse(remoteItems[textKeyOf(key)]);
      for (const id of ids) {
        const ownKey = ITEM_DATA_PREFIX + id;
        const own: StoredRecord | null = this.jsonParse(localItems[ownKey]);
        // Its words may be gone already, from a pass that ran between the two removals.
        const older = !(ownKey in localItems) || getTime(own?.modifiedDate ?? '') <= getTime(back?.modifiedDate ?? '');
        if (back && older) {
          replaced.add(id);
        }
      }
    }
    return replaced;
  }

  private async takeInRemote(): Promise<void> {
    if (!this.syncEnabled) {
      return;
    }
    const remoteItems = ((await this.getRemote(null)) as Record<string, unknown>) || {};
    const localItems = ((await this.getPromise(null)) as Record<string, unknown>) || {};
    const remoteKeys = Object.keys(remoteItems);
    const localKeys = Object.keys(localItems);
    // Notes taken in from the profile: updated, added or removed here.
    let received = 0;
    for (const remoteKey of remoteKeys) {
      if (remoteKey.startsWith(WORKSPACE_PREFIX)) {
        await this.takeInWorkspace(remoteKey, this.jsonParse(remoteItems[remoteKey]));
        continue;
      }
      if (!remoteKey.startsWith('ITEM_DATA__') && !remoteKey.startsWith('ART_BOARD_ITEM__')) {
        continue;
      }
      const remoteData: StoredRecord | null = this.jsonParse(remoteItems[remoteKey]);
      if (!remoteData) {
        continue;
      }
      if (localKeys.includes(remoteKey)) {
        // update
        const localData: StoredRecord | null = this.jsonParse(localItems[remoteKey]);
        if (
          remoteData.modifiedDate &&
          localData?.modifiedDate &&
          getTime(remoteData.modifiedDate) > getTime(localData.modifiedDate)
        ) {
          remoteData['silent'] = false;
          await this.setPromise(remoteKey, remoteData, 'remote', remoteData.sourceId);
          this.storeSync.sync(remoteKey, remoteData, localData);
          received++;
        }
      } else {
        // add
        if (remoteKey.startsWith('ART_BOARD_ITEM__')) {
          // Read and written back whole, under the lock the other tabs and the worker take for them: a note the worker
          // adds meanwhile is never dropped from the lists.
          await withIdListsLock(async () => {
            const boardId = remoteData['boardId'] as string | undefined;
            if (boardId) {
              const boardKey = `_ART_BOARD__ART_BOARD_ITEM_IDS__${boardId}`;
              const boardItemIds = ((await this.getPromise(boardKey)) as string[] | null) || [];
              await this.setPromise(boardKey, [...boardItemIds, remoteData['id']]);
            }
            const artBoardItemIds = ((await this.getPromise('_ART_BOARD_ITEM__IDS')) as string[] | null) || [];
            await this.setPromise('_ART_BOARD_ITEM__IDS', [...artBoardItemIds, remoteData['id']]);
          });
        }
        remoteData['silent'] = false;
        await this.setPromise(remoteKey, remoteData, 'remote', remoteData.sourceId);
        this.storeSync.sync(remoteKey, remoteData, null);
        received++;
      }
    }

    // Settled here: taken off, or kept because it was written in since.
    const settled = new Set<string>();
    for (const id of this.replacedIds(remoteItems, localItems)) {
      const textKey = ITEM_DATA_PREFIX + id;
      const keys = [ART_BOARD_ITEM_PREFIX + id, textKey].filter(
        (key) => key in localItems && !remoteKeys.includes(key),
      );
      if (keys.length === 0) {
        continue;
      }
      keys.forEach((key) => settled.add(key));
      // As it is now: this pass began a while ago, and the note may be the one being written in.
      const now: Record<string, unknown> = await this.localStorageApi.get(textKey);
      if (this.storeSync.unsaved(id) || !this.replacedIds(remoteItems, now).has(id)) {
        continue;
      }
      await this.removePromise(keys);
      keys.forEach((key) => this.storeSync.sync(key, null, this.jsonParse(localItems[key])));
      received++;
    }
    for (const localKey of localKeys) {
      if (!remoteKeys.includes(localKey) && !settled.has(localKey)) {
        if (localKey.startsWith('ITEM_DATA__') || localKey.startsWith('ART_BOARD_ITEM__')) {
          const localData: StoredRecord | null = this.jsonParse(localItems[localKey]);
          if (localData?.trust === 'remote') {
            await this.removePromise(localKey);
            this.storeSync.sync(localKey, null, localData);
            received++;
          }
        }
      }
    }
    // "Last synced" moves when notes came in; a refusal of what this device sent stands until that goes through.
    if (received > 0) {
      await this.report({ at: Date.now() });
    }
  }
}
