/**
 * What the page and the background worker tell each other of the sync with Google Drive. The worker does the work
 * (src/worker/drive-sync.ts); Settings switches it on and shows how it goes. Each record has one writer, so none is
 * overwritten. Both are this device's: no `DEVICE__` key syncs. Framework-free.
 */
import type { DriveFailure } from '../drive-client';

/** Written by the page, as a JSON string: `{ "on": true }`. */
export const DRIVE_SYNC_KEY = 'DEVICE__DRIVE_SYNC';
/** Written by the worker, as a JSON string: a DriveSyncStatus. */
export const DRIVE_SYNC_STATUS_KEY = 'DEVICE__DRIVE_SYNC_STATUS';

/**
 * Why the last sync did not go through: what Google Drive answers (`refused`: the user has to connect again, with a
 * click), a computer with a newer Noteme whose notes cannot be read here (`newer`; the others' still are), or so many
 * notes gone from this computer at once that the user is asked whether they deleted them (`many`).
 */
export type DriveSyncProblem = DriveFailure | 'newer' | 'many';

const PROBLEMS: ReadonlySet<unknown> = new Set<DriveSyncProblem>([
  ...(['refused', 'offline', 'full', 'gone', 'unsupported', 'other'] as const),
  ...(['newer', 'many'] as const),
]);

export interface DriveSyncStatus {
  /** When this computer last had everything from Google Drive, and Drive everything from it (ISO date). */
  at?: string;
  /** When the sync under way began (ISO date). Chrome may stop the worker: one that began long ago is not running. */
  running?: string;
  problem?: DriveSyncProblem;
  /** With `many`: how many notes are gone. */
  many?: number;
}

/**
 * Asks the worker to sync now (chrome.runtime.sendMessage). `many` answers the question of the same name: delete the
 * notes on the other computers too, or bring them back here.
 */
export interface DriveSyncCommand {
  noteme: 'drive-sync';
  many?: 'delete' | 'keep';
}

export function parseDriveSync(raw: unknown): { on: boolean } {
  return { on: parse(raw)['on'] === true };
}

export function parseDriveSyncStatus(raw: unknown): DriveSyncStatus {
  const { at, running, problem, many } = parse(raw);
  return {
    ...(isDate(at) ? { at } : {}),
    ...(isDate(running) ? { running } : {}),
    ...(PROBLEMS.has(problem) ? { problem: problem as DriveSyncProblem } : {}),
    ...(typeof many === 'number' && many > 0 ? { many } : {}),
  };
}

const isDate = (value: unknown): value is string => typeof value === 'string' && !Number.isNaN(Date.parse(value));

function parse(raw: unknown): Record<string, unknown> {
  try {
    const value: unknown = typeof raw === 'string' ? JSON.parse(raw) : null;
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
