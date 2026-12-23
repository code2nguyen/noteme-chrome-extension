import { inject, Injectable, InjectionToken, signal } from '@angular/core';
import { uuid } from '../../services/utils';
import { countNotes } from '../backup-counts';
import type { MadeBackup } from '../backup-restore';
import { ChromeDriveAuth } from './drive-auth';
import { DriveBackup, DriveClient, DriveError } from './drive-client';
import { DriveSyncService } from './drive-sync.service';

/** What this device remembers of Google Drive. No account and no token: Chrome has those. */
const STATE_KEY = 'noteme-drive';
/** One save at a time, in every tab: two would each make a file. */
const SAVE_LOCK = 'noteme:drive';

interface DriveState {
  /** Tells this computer's backup from the others'. Kept when disconnected: it is the same one if connected again. */
  device: string;
  connected: boolean;
  /** When the last backup was saved (ISO date). */
  saved?: string;
}

const DRIVE_AUTH = new InjectionToken('Drive access', { factory: () => new ChromeDriveAuth() });

/** The user's Google Drive as a place for backups. It is only ever reached by a click in Settings. */
@Injectable({ providedIn: 'root' })
export class DriveService {
  private readonly auth = inject(DRIVE_AUTH);
  private readonly client = new DriveClient(this.auth);
  private readonly sync = inject(DriveSyncService);
  private readonly stored = signal(readState());

  /** Bumped by Disconnect: an answer that comes after it connects nothing. */
  private run = 0;

  readonly available = ChromeDriveAuth.available();
  readonly state = this.stored.asReadonly();

  /** Another tab may have changed it. */
  refresh(): void {
    this.stored.set(readState());
  }

  /**
   * Must run inside a click. `onAsk` is called when Google has to ask the user, in a window of its own: from then on
   * this only ends once they answer there, or never. It throws when they are not to be asked any more.
   */
  async connect(onAsk: () => void): Promise<void> {
    const run = this.run;
    await this.auth.allow();
    try {
      await this.auth.token();
    } catch (error) {
      if (error instanceof DriveError && ['offline', 'unsupported'].includes(error.reason)) {
        throw error;
      }
      onAsk();
      await this.auth.token(true);
    }
    if (run === this.run && !this.stored().connected) {
      this.change({ connected: true });
      // This account may have a backup of this computer already.
      await this.backups();
    }
  }

  async disconnect(): Promise<void> {
    this.run++;
    // First: the worker is not to go on without access, nor with the next account.
    if (this.sync.on() !== false) {
      await this.sync.turn(false);
    }
    await this.auth.disconnect();
    // Another account may be connected next, with nothing saved in it.
    this.change({ connected: false, saved: undefined });
  }

  save(make: () => Promise<MadeBackup>): Promise<MadeBackup & { keptBefore: boolean }> {
    return this.alone(async () => {
      const made = await make();
      const created = new Date().toISOString();
      const system = systemName();
      const { notes = 0, papers = 0 } = countNotes(made.notes);
      const { keptBefore } = await this.client.save(made.file, `Noteme${system ? ` (${system})` : ''}.jsonl.gz`, {
        device: this.stored().device,
        created,
        system,
        holds: {
          notes,
          papers,
          others: made.notes.length - notes - papers,
          pictures: made.images,
          plans: made.plans,
        },
      });
      this.change({ saved: created });
      return { ...made, keptBefore };
    });
  }

  /** Those in Drive now, which also tell when this computer last saved: one may have been deleted there. */
  async backups(): Promise<DriveBackup[]> {
    const backups = await this.client.list();
    this.change({ saved: backups.find(({ device }) => device === this.stored().device)?.created });
    return backups;
  }

  read(id: string): Promise<Blob> {
    return this.client.read(id);
  }

  private alone<T>(work: () => Promise<T>): Promise<T> {
    return navigator.locks ? navigator.locks.request(SAVE_LOCK, work) : work();
  }

  private change(change: Partial<DriveState>): void {
    const state = { ...readState(this.stored().device), ...change };
    this.stored.set(state);
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify(state));
    } catch (error) {
      console.error('Could not remember Google Drive', error);
    }
  }
}

function readState(device = uuid()): DriveState {
  let stored: Partial<Record<keyof DriveState, unknown>> | null = null;
  try {
    stored = JSON.parse(localStorage.getItem(STATE_KEY) ?? 'null');
  } catch {
    // Not readable: as if never connected.
  }
  const saved = stored?.saved;
  return {
    device: typeof stored?.device === 'string' && stored.device ? stored.device : device,
    connected: stored?.connected === true,
    ...(typeof saved === 'string' && !Number.isNaN(Date.parse(saved)) ? { saved } : {}),
  };
}

/** "macOS", "Windows": enough to know one's computers apart. */
function systemName(): string {
  const { userAgentData } = navigator as Navigator & { userAgentData?: { platform?: string } };
  return userAgentData?.platform ?? '';
}
