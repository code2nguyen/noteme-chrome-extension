/**
 * The sync with Google Drive (src/app/backup/drive/sync), run by the background worker: also with no Noteme tab open, and
 * without a tab being closed in the middle of it. Settings switches it on, with DRIVE_SYNC_KEY. From then on it runs
 * soon after a change, every few minutes, and when a tab asks for it.
 *
 * Chrome stops the worker when it is idle: when to run next is in chrome.alarms, and the rest in chrome.storage.
 */
import { ChromeDriveAuth } from '../app/backup/drive/drive-auth';
import { DriveClient, DriveError } from '../app/backup/drive/drive-client';
import { Stored } from '../app/backup/drive/sync/sync-records';
import { syncOnce } from '../app/backup/drive/sync/sync-run';
import {
  DRIVE_SYNC_KEY,
  DRIVE_SYNC_STATUS_KEY,
  DriveSyncCommand,
  DriveSyncStatus,
  parseDriveSync,
  parseDriveSyncStatus,
} from '../app/backup/drive/sync/sync-state';
import { withPlansLock } from '../app/plan/plans-lock';
import { DEVICE_SETTINGS_KEY, parseDeviceSettings } from '../app/services/device-settings';
import { withIdListsLock } from '../app/services/id-lists-lock';
import { ImageDb } from '../app/services/image-db';
import {
  ART_BOARD_ITEM_PREFIX,
  ITEM_DATA_PREFIX,
  PLAN_KEY,
  SYNC_HELD_PREFIX,
  SYNC_RETRY_PREFIX,
  WORKSPACE_PREFIX,
} from '../app/services/storage-keys';
import { fitsChromeSyncItem, syncsWithChromeProfile } from '../app/services/sync-policy';

/** The alarms: soon after a change, and every few minutes for what the other computers changed. */
const SOON = 'drive-sync:soon';
const EVERY = 'drive-sync:every';
/** In minutes; the shortest delay chrome.alarms takes. More changes made meanwhile go with the first. */
const SOON_MINUTES = 0.5;
const EVERY_MINUTES = 5;

/** A tab that asks again this soon after a sync that went through gets nothing new, in ms. */
const FRESH_TIME = 15_000;

/** Chrome stops a worker that calls nothing of its own for 30 s: a long upload would be cut, in ms. */
const AWAKE_TIME = 20_000;

/**
 * In chrome.storage.sync: an id for the Chrome profile, the same on all its computers. A note Chrome syncs is changed in
 * the profile's name (replica.ts, `who`).
 */
const PROFILE_KEY = 'DRIVE__PROFILE';

const SYNCED = [ART_BOARD_ITEM_PREFIX, ITEM_DATA_PREFIX, WORKSPACE_PREFIX, PLAN_KEY];

const local = chrome.storage.local;
const client = new DriveClient(new ChromeDriveAuth());
const images = new ImageDb();

async function isOn(): Promise<boolean> {
  return parseDriveSync((await local.get(DRIVE_SYNC_KEY))[DRIVE_SYNC_KEY]).on;
}

async function status(): Promise<DriveSyncStatus> {
  return parseDriveSyncStatus((await local.get(DRIVE_SYNC_STATUS_KEY))[DRIVE_SYNC_STATUS_KEY]);
}

const report = (now: DriveSyncStatus) => local.set({ [DRIVE_SYNC_STATUS_KEY]: JSON.stringify(now) });

async function soon(): Promise<void> {
  // One that is set stays: someone who writes without a pause is synced all the same.
  if ((await isOn()) && !(await chrome.alarms.get(SOON))) {
    await chrome.alarms.create(SOON, { delayInMinutes: SOON_MINUTES });
  }
}

/** Sets or clears the alarms, as Settings has it. Chrome may lose them when it is updated or started again. */
async function arm(): Promise<void> {
  if (!(await isOn())) {
    await Promise.all([chrome.alarms.clear(SOON), chrome.alarms.clear(EVERY), local.remove(DRIVE_SYNC_STATUS_KEY)]);
  } else if (!(await chrome.alarms.get(EVERY))) {
    await chrome.alarms.create(EVERY, { periodInMinutes: EVERY_MINUTES });
  }
}

/** The Chrome profile's id, when this computer syncs with it. */
async function chromeProfile(): Promise<string | undefined> {
  const settings = parseDeviceSettings((await local.get(DEVICE_SETTINGS_KEY))[DEVICE_SETTINGS_KEY]);
  if (!settings.sync) {
    return undefined;
  }
  try {
    const stored: unknown = (await chrome.storage.sync.get(PROFILE_KEY))[PROFILE_KEY];
    if (typeof stored === 'string' && /^[0-9a-f-]{36}$/.test(stored)) {
      return stored;
    }
    const id = crypto.randomUUID();
    await chrome.storage.sync.set({ [PROFILE_KEY]: id });
    return id;
  } catch (error) {
    console.error('Noteme could not read Chrome’s sync', error);
    return undefined;
  }
}

/** Whether Chrome's sync has this version of a record, or gets it. */
function isInChromeSync(record: string, stored: Stored): boolean {
  const raw = stored[record];
  if (typeof raw !== 'string' || SYNC_RETRY_PREFIX + record in stored || SYNC_HELD_PREFIX + record in stored) {
    return false;
  }
  return syncsWithChromeProfile(record, JSON.parse(raw)) && fitsChromeSyncItem(record, raw);
}

async function sync(many: DriveSyncCommand['many']): Promise<void> {
  const before = await status();
  const last = before.at ? { at: before.at } : {};
  await report({ ...last, running: new Date().toISOString() });
  const awake = setInterval(() => void chrome.runtime.getPlatformInfo(), AWAKE_TIME);
  let after: DriveSyncStatus = { ...last, problem: 'other' };
  let again = false;
  try {
    const profile = await chromeProfile();
    const { again: isLeft, ...result } = await syncOnce({
      storage: {
        get: (keys) => local.get(keys),
        set: (records) => local.set(records),
        remove: async (keys) => {
          await local.remove(keys);
          if (profile) {
            // Or the next tab would take the notes in again from there. When that fails, they are removed again.
            const notes = keys.filter((key) =>
              [ART_BOARD_ITEM_PREFIX, ITEM_DATA_PREFIX].some((p) => key.startsWith(p)),
            );
            await chrome.storage.sync.remove(notes).catch((error: unknown) => console.error(error));
          }
        },
        alone: (change) => withIdListsLock(() => withPlansLock(change)),
      },
      pictures: images,
      drive: client,
      now: () => Date.now(),
      newId: () => crypto.randomUUID(),
      system: (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? '',
      profileOf: (record, stored) => (isInChromeSync(record, stored) ? profile : undefined),
      isOn,
      many,
    });
    again = isLeft;
    // Not everything went while a note is being written in.
    after = result.problem || again ? { ...last, ...result } : { at: new Date().toISOString() };
  } catch (error) {
    const reason = error instanceof DriveError ? error.reason : 'other';
    if (reason === 'other') {
      console.error('Noteme could not sync with Google Drive', error);
    }
    after = { ...last, problem: reason };
  } finally {
    clearInterval(awake);
    // Switched off meanwhile: nothing is said any more (arm).
    if (await isOn()) {
      await report(after);
    }
  }
  if (again) {
    await soon();
  }
}

/** The sync under way, and the ones after it: one at a time. */
let syncing: Promise<void> | undefined;

/** Syncs now, or once the sync under way is over when that one may have missed something. */
function run(many?: DriveSyncCommand['many']): Promise<void> {
  if (syncing && !many) {
    return syncing;
  }
  const next = (syncing ?? Promise.resolve())
    .then(async () => {
      if (await isOn()) {
        await chrome.alarms.clear(SOON);
        await sync(many);
      }
    })
    .catch((error: unknown) => console.error('Noteme could not sync with Google Drive', error))
    .finally(() => {
      if (syncing === next) {
        syncing = undefined;
      }
    });
  syncing = next;
  return next;
}

/** A tab that opens asks for a sync: it is one when there may be something new. */
async function isDue(): Promise<boolean> {
  const { at, problem } = await status();
  return !!problem || !at || Date.now() - Date.parse(at) > FRESH_TIME || !!(await chrome.alarms.get(SOON));
}

const failed = (error: unknown) => console.error('Noteme could not set the sync with Google Drive', error);

/** Registers what starts a sync. Called as the worker starts, before anything is awaited. */
export function listenForDriveSync(): void {
  chrome.runtime.onInstalled.addListener(() => void arm().catch(failed));
  chrome.runtime.onStartup.addListener(() => void arm().then(soon).catch(failed));

  chrome.alarms.onAlarm.addListener(({ name }) => {
    if (name === SOON || name === EVERY) {
      void run();
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') {
      return;
    }
    const keys = Object.keys(changes);
    if (keys.includes(DRIVE_SYNC_KEY)) {
      void arm().catch(failed);
    }
    if (keys.some((key) => SYNCED.some((prefix) => key.startsWith(prefix)))) {
      void soon().catch(failed);
    }
  });

  chrome.runtime.onMessage.addListener((message: Partial<DriveSyncCommand> | undefined, sender) => {
    if (sender.id !== chrome.runtime.id || message?.noteme !== 'drive-sync') {
      return;
    }
    const { many } = message;
    if (many === 'delete' || many === 'keep') {
      void run(many);
    } else {
      void isDue()
        .then((due) => (due ? run() : undefined))
        .catch(failed);
    }
  });
}
