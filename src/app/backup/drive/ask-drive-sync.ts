import { DRIVE_SYNC_KEY, DriveSyncCommand, parseDriveSync } from './sync/sync-state';

/** Asks the background worker to sync with Google Drive. How it goes is in the status it writes, not in an answer. */
export async function askDriveSync(answer?: DriveSyncCommand['many']): Promise<void> {
  const command: DriveSyncCommand = { noteme: 'drive-sync', ...(answer ? { many: answer } : {}) };
  // Nobody there to answer, or an answer that does not come: it syncs by itself later.
  await chrome.runtime.sendMessage(command).catch(() => undefined);
}

/**
 * Asks for a sync whenever this tab is looked at, starting now, if the user switched it on: the worker decides whether
 * it is due. Every new tab runs it once the page is drawn (main.ts), so it depends on next to nothing.
 */
export function askWhenLookedAt(): void {
  const ask = async () => {
    if (document.visibilityState === 'visible') {
      const stored = await chrome.storage.local.get(DRIVE_SYNC_KEY);
      if (parseDriveSync(stored[DRIVE_SYNC_KEY]).on) {
        await askDriveSync();
      }
    }
  };
  // Not read, or an extension updated under this tab: there is a next time.
  const look = () => void ask().catch(() => undefined);
  document.addEventListener('visibilitychange', look);
  look();
}
