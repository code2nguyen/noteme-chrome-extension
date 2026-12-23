import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { ART_BOARD_ITEM_PREFIX, WORKER_SOURCE_ID } from '../services/storage-keys';
import { NEWS, type NewsEntry, type NewsId, newsToShow, parseSeen, unseenNews } from './news';

/** The features this device has shown, as a JSON list of ids. In localStorage: every tab reads it at once. */
const SEEN_KEY = 'noteme-news-seen';

type News = (typeof NEWS)[number] & NewsEntry;

/**
 * What is new since this device last looked: a sign on Home says there is something, and opens the panel
 * (whats-new-panel.ts), which Settings opens too. Nothing opens by itself. The record is this device's and never
 * syncs; without localStorage there is no way to remember, and so no sign.
 */
@Injectable({ providedIn: 'root' })
export class WhatsNew {
  /** The ids this device has shown; `null` until that is known. */
  private readonly seen = signal<readonly string[] | null>(null);
  private readonly listed = signal<readonly News[]>([]);
  private readonly open = signal(false);

  /** Whether there is something this device has not shown yet. */
  readonly unseen = computed(() => {
    const seen = this.seen();
    return seen !== null && unseenNews(NEWS, seen).length > 0;
  });
  readonly panelOpen = this.open.asReadonly();
  /** What the panel lists, as it was when it opened. */
  readonly news = this.listed.asReadonly();

  constructor() {
    // Another tab showed them.
    const onStorage = (event: StorageEvent) => {
      if (event.key === SEEN_KEY && event.newValue !== null) {
        this.seen.set(parseSeen(event.newValue));
      }
    };
    globalThis.addEventListener?.('storage', onStorage);
    inject(DestroyRef).onDestroy(() => globalThis.removeEventListener?.('storage', onStorage));
    void this.read();
  }

  openPanel(): void {
    this.listed.set(newsToShow<News>(NEWS, this.seen() ?? []));
    this.open.set(true);
  }

  closePanel(): void {
    this.open.set(false);
  }

  /** Every feature there is counts as shown, those too old for the panel's list included. */
  markSeen(): void {
    const ids: NewsId[] = NEWS.map(({ id }) => id);
    this.seen.set(ids);
    try {
      localStorage.setItem(SEEN_KEY, JSON.stringify(ids));
    } catch {
      // Storage full or disabled: seen in this tab.
    }
  }

  /**
   * Nothing recorded is either a new install, to which nothing is news, or a Noteme from before this record. Asked as
   * the app starts, before it writes anything of its own.
   */
  private async read(): Promise<void> {
    try {
      const stored = localStorage.getItem(SEEN_KEY);
      if (stored !== null || (await usedBefore())) {
        this.seen.set(parseSeen(stored));
      } else {
        this.markSeen();
      }
    } catch (error) {
      console.error('Could not read what is new', error);
    }
  }
}

/**
 * Whether this device already holds something a tab of Noteme left: a setting, the photo last shown, a note. One added
 * from the address bar is not: the background worker writes it, maybe before the first tab.
 */
async function usedBefore(): Promise<boolean> {
  if (Object.keys(localStorage).some((key) => key.startsWith('noteme'))) {
    return true;
  }
  const local = typeof chrome === 'undefined' ? undefined : chrome.storage?.local;
  const stored: Record<string, unknown> = local ? await local.get(null) : {};
  return Object.entries(stored).some(([key, value]) => key.startsWith(ART_BOARD_ITEM_PREFIX) && !isWorkers(value));
}

function isWorkers(card: unknown): boolean {
  try {
    return (JSON.parse(String(card)) as { sourceId?: unknown } | null)?.sourceId === WORKER_SOURCE_ID;
  } catch {
    return false;
  }
}
