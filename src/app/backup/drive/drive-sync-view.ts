import { DriveSyncStatus, parseDriveSyncStatus } from './sync/sync-state';

/** Chrome may stop the worker in the middle of a sync: one that began longer ago than this, in ms, is not running. */
export const RUNNING_TIME = 5 * 60_000;

/** When the sync was switched on, and the status record as it was then: another connection may have left it. */
export interface SwitchedOn {
  at: string;
  status?: string;
}

/** What there is to say of the sync at `now`, since it was switched on: `running` is only there while it runs. */
export function shownStatus(raw: unknown, since: SwitchedOn | null, now: number): DriveSyncStatus {
  const start = since ? Date.parse(since.at) : 0;
  // The worker has not written since. After a while it has, even if it was the same again.
  if (since && raw === since.status && now - start < RUNNING_TIME) {
    return {};
  }
  const { at, running, ...status } = parseDriveSyncStatus(raw);
  return {
    ...status,
    ...(at && Date.parse(at) >= start ? { at } : {}),
    ...(running && Math.abs(now - Date.parse(running)) < RUNNING_TIME ? { running } : {}),
  };
}

export function parseSwitchedOn(raw: string | null): SwitchedOn | null {
  try {
    const { at, status } = JSON.parse(raw ?? '{}') as Record<string, unknown>;
    return typeof at === 'string' && !Number.isNaN(Date.parse(at))
      ? { at, ...(typeof status === 'string' ? { status } : {}) }
      : null;
  } catch {
    return null;
  }
}
