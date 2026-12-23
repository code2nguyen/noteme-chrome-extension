import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { SettingsService } from '../../settings/settings.service';
import { askDriveSync } from './ask-drive-sync';
import { parseSwitchedOn, shownStatus } from './drive-sync-view';
import { DRIVE_SYNC_KEY, DRIVE_SYNC_STATUS_KEY, DriveSyncCommand, parseDriveSync } from './sync/sync-state';

/** When the sync was last switched on, in localStorage (drive-sync-view.ts): only the pages need it. */
const SINCE_KEY = 'noteme-drive-sync';
/** How long the worker has to say that it began, once asked, in ms. */
const ANSWER_TIME = 10_000;

/**
 * The automatic sync with Google Drive, as Settings sees it. The background worker does the work: this switches it on
 * and off, asks for a sync, and follows the status the worker writes (sync/sync-state.ts).
 */
@Injectable({ providedIn: 'root' })
export class DriveSyncService {
  private readonly raw = signal<unknown>(undefined);
  private readonly since = signal(parseSwitchedOn(localStorage.getItem(SINCE_KEY)));
  private readonly now = signal(Date.now());
  /** The user asked for a sync: the worker was told, then began it. */
  private readonly asked = signal<'told' | 'begun' | null>(null);
  private answerTimer?: ReturnType<typeof setTimeout>;
  private readonly settings = inject(SettingsService);
  private readonly switched = signal<boolean | null>(null);

  /** Null until it is read. It does not run next to Chrome's sync (worker/drive-sync.ts). */
  readonly on = computed(() => this.switched() && !this.settings.settings().sync);
  private readonly status = computed(() => shownStatus(this.raw(), this.since(), this.now()));
  readonly syncing = computed(() => this.asked() === 'told' || !!this.status().running);
  readonly syncedAt = computed(() => this.status().at);
  /** Left out once the user acted on it, until that sync ends. */
  readonly problem = computed(() => (this.asked() && this.syncing() ? undefined : this.status().problem));
  readonly many = computed(() => this.status().many ?? 0);

  constructor() {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) {
      return;
    }
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'local') {
        return;
      }
      if (changes[DRIVE_SYNC_KEY]) {
        this.switched.set(parseDriveSync(changes[DRIVE_SYNC_KEY].newValue).on);
        this.refresh();
      }
      if (changes[DRIVE_SYNC_STATUS_KEY]) {
        this.raw.set(changes[DRIVE_SYNC_STATUS_KEY].newValue);
        this.refresh();
        if (this.asked()) {
          this.asked.set(this.status().running ? 'begun' : null);
        }
      }
    };
    chrome.storage.onChanged.addListener(listener);
    inject(DestroyRef).onDestroy(() => chrome.storage.onChanged.removeListener(listener));
    chrome.storage.local.get([DRIVE_SYNC_KEY, DRIVE_SYNC_STATUS_KEY]).then(
      (stored) => {
        this.raw.set(stored[DRIVE_SYNC_STATUS_KEY]);
        this.switched.set(parseDriveSync(stored[DRIVE_SYNC_KEY]).on);
      },
      (error: unknown) => console.error('Could not read the sync with Google Drive', error),
    );
  }

  /** What time it is now, and what another tab may have changed. */
  refresh(): void {
    this.now.set(Date.now());
    this.since.set(parseSwitchedOn(localStorage.getItem(SINCE_KEY)));
  }

  /** Takes the place of Chrome's sync. Rejects when it could not be saved: it is then as it was. */
  async turn(on: boolean): Promise<void> {
    if (on) {
      const status = (await chrome.storage.local.get(DRIVE_SYNC_STATUS_KEY))[DRIVE_SYNC_STATUS_KEY];
      localStorage.setItem(SINCE_KEY, JSON.stringify({ at: new Date().toISOString(), status }));
      this.refresh();
    }
    await chrome.storage.local.set({ [DRIVE_SYNC_KEY]: JSON.stringify({ on }) });
    this.switched.set(on);
    if (on) {
      this.settings.update({ sync: false });
      this.ask();
    } else {
      this.asked.set(null);
    }
  }

  ask(answer?: DriveSyncCommand['many']): void {
    this.asked.set('told');
    clearTimeout(this.answerTimer);
    this.answerTimer = setTimeout(() => this.asked.update((asked) => (asked === 'told' ? null : asked)), ANSWER_TIME);
    void askDriveSync(answer);
  }
}
