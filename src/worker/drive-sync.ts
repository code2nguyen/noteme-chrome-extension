/**
 * The sync with Google Drive (src/app/backup/drive/sync), run by the background worker: also with no Noteme tab open, and
 * without a tab being closed in the middle of it. Settings switches it on, with DRIVE_SYNC_KEY. From then on it runs
 * soon after a change, every few minutes, and when a tab asks for it.
 *
 * It never runs next to Chrome's sync, which keeps the newer of two notes by their dates alone: each would take what the
 * other brought for something written here. Settings switches one off when it switches the other on.
 *
 * Chrome stops the worker when it is idle: when to run next is in chrome.alarms, and the rest in chrome.storage.
 */
import { ChromeDriveAuth } from '../app/backup/drive/drive-auth';
import { DriveClient, DriveError } from '../app/backup/drive/drive-client';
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
import { ART_BOARD_ITEM_PREFIX, ITEM_DATA_PREFIX, PLAN_KEY, WORKSPACE_PREFIX } from '../app/services/storage-keys';
import { whileNobodyWrites } from '../app/services/writing-lock';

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

/** The longest a request to Drive may take, in ms: one Google never answers would hold every sync after it. */
const REQUEST_TIME = 2 * 60_000;
const UPLOAD_TIME = 10 * 60_000;

const SYNCED = [ART_BOARD_ITEM_PREFIX, ITEM_DATA_PREFIX, WORKSPACE_PREFIX, PLAN_KEY];

const local = chrome.storage.local;
const client = new DriveClient(new ChromeDriveAuth(), (url, init) =>
  fetch(url, { ...init, signal: AbortSignal.timeout(init?.method === 'PUT' ? UPLOAD_TIME : REQUEST_TIME) }),
);
const images = new ImageDb();

async function isOn(): Promise<boolean> {
  const stored = await local.get([DRIVE_SYNC_KEY, DEVICE_SETTINGS_KEY]);
  return parseDriveSync(stored[DRIVE_SYNC_KEY]).on && !parseDeviceSettings(stored[DEVICE_SETTINGS_KEY]).sync;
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

async function sync(many: DriveSyncCommand['many']): Promise<void> {
  const before = await status();
  const last = before.at ? { at: before.at } : {};
  await report({ ...last, running: new Date().toISOString() });
  const awake = setInterval(() => void chrome.runtime.getPlatformInfo(), AWAKE_TIME);
  let after: DriveSyncStatus = { ...last, problem: 'other' };
  let again = false;
  try {
    const { again: isLeft, ...result } = await syncOnce({
      storage: {
        get: (keys) => local.get(keys),
        set: (records) => local.set(records),
        remove: (keys) => local.remove(keys),
        alone: (change) => whileNobodyWrites((tabs) => withIdListsLock(() => withPlansLock(() => change(tabs)))),
      },
      pictures: images,
      drive: client,
      now: () => Date.now(),
      newId: () => crypto.randomUUID(),
      system: (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? '',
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
  if (again || isMissed) {
    isMissed = false;
    await soon();
  }
}

/** The sync under way, and the ones after it: one at a time. */
let syncing: Promise<void> | undefined;
/** Something changed while it was under way, which it may not have seen. */
let isMissed = false;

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
      isMissed ||= name === SOON && !!syncing;
      void run();
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') {
      return;
    }
    const keys = Object.keys(changes);
    const isInChrome = (raw: unknown) => parseDeviceSettings(raw).sync;
    const device = changes[DEVICE_SETTINGS_KEY];
    if (keys.includes(DRIVE_SYNC_KEY) || (device && isInChrome(device.oldValue) !== isInChrome(device.newValue))) {
      // Switched on, it is asked to sync by the tab, or here when Chrome's sync is off only after that.
      void arm()
        .then(() => (device ? run() : undefined))
        .catch(failed);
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
