import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { I18n } from '../i18n/i18n.service';
import { INSTANCE_ID } from '../services/instance-id';
import { STORAGE_API } from '../services/storage.api';
import { PLAN_KEY } from '../services/storage-keys';
import { Toasts } from '../services/toasts';
import { uuid } from '../services/utils';
import { findPlan, parsePlans, PlanItem, PlanOccurrence } from './plan';
import { withPlansLock } from './plans-lock';

export { PLAN_KEY };

type Change = (items: PlanItem[]) => PlanItem[];

/**
 * The plans, as a signal. A change shows at once, then is made to the list as it is stored at that moment, which is
 * read and written back under a lock (plans-lock.ts): another tab, or the background worker, may have changed it
 * since, and a plan of theirs left out of the list would be deleted. Their changes arrive through chrome.storage's
 * change event, and the list is read again. A change made before the stored list has been read is replayed onto it, so
 * the first write never drops what is stored; if a read fails nothing is written, the change goes on being shown, and
 * it is saved with the next one. One that could not be written is taken back, and said.
 */
@Injectable({ providedIn: 'root' })
export class PlanService {
  private readonly storage = inject(STORAGE_API);
  private readonly instanceId = inject(INSTANCE_ID);
  private readonly toasts = inject(Toasts);
  private readonly t = inject(I18n).t;
  private readonly state = signal<PlanItem[]>([]);
  readonly items = this.state.asReadonly();
  readonly loaded = signal(false);
  /** The changes still to be saved: `items` shows them, made to the list as last read. */
  private unsaved: Change[] = [];

  constructor() {
    // Without waiting for the lock: the first draw is after this. A save that comes meanwhile reads for itself.
    this.storage.get(PLAN_KEY).subscribe({
      next: (raw) => !this.loaded() && this.show(parsePlans(raw)),
      error: (error: unknown) => console.error('Could not read the plans', error),
    });
    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
        const change = changes[PLAN_KEY];
        // Read again rather than taken from the event, which may be older than what this tab wrote since.
        if (area === 'local' && change && parseRecord(change.newValue)?.sourceId !== this.instanceId) {
          this.reload();
        }
      };
      chrome.storage.onChanged.addListener(listener);
      inject(DestroyRef).onDestroy(() => chrome.storage.onChanged.removeListener(listener));
    }
  }

  add(plan: Omit<PlanItem, 'id'>): PlanItem {
    const item = { ...plan, id: uuid() };
    this.change((items) => [...items, item]);
    return item;
  }

  update(item: PlanItem): void {
    this.change((items) => items.map((current) => (current.id === item.id ? item : current)));
  }

  remove(id: string): void {
    this.change((items) => items.filter((item) => item.id !== id));
  }

  /** One instance becomes an exception; the rest of the series keeps its schedule. */
  replaceOccurrence(occurrence: PlanOccurrence, changed: Omit<PlanItem, 'id'>): void {
    if (!occurrence.seriesId || !occurrence.occurrenceDate) return;
    const seriesId = occurrence.seriesId;
    const date = occurrence.occurrenceDate;
    // Not in the change, which is made more than once: to what is shown, then to what is stored.
    const newId = uuid();
    this.change((items) => {
      const updated = items.map((item) =>
        item.id === seriesId && item.repeat
          ? {
              ...item,
              repeat: { ...item.repeat, skipped: [...new Set([...(item.repeat.skipped ?? []), date])].sort() },
            }
          : item,
      );
      const {
        id: _id,
        repeat: _repeat,
        seriesId: _seriesId,
        occurrenceDate: _date,
        virtual: _virtual,
        ...fields
      } = changed as PlanOccurrence;
      const saved = { ...fields, seriesId, occurrenceDate: date };
      return occurrence.virtual
        ? [...updated, { ...saved, id: newId }]
        : updated.map((item) => (item.id === occurrence.id ? { ...saved, id: item.id } : item));
    });
  }

  removeOccurrence(occurrence: PlanOccurrence): void {
    if (!occurrence.seriesId || !occurrence.occurrenceDate) {
      this.remove(occurrence.id);
      return;
    }
    if (!occurrence.virtual) {
      this.remove(occurrence.id);
      return;
    }
    const date = occurrence.occurrenceDate;
    this.change((items) =>
      items.map((item) =>
        item.id === occurrence.seriesId && item.repeat
          ? {
              ...item,
              repeat: { ...item.repeat, skipped: [...new Set([...(item.repeat.skipped ?? []), date])].sort() },
            }
          : item,
      ),
    );
  }

  removeSeries(id: string): void {
    this.change((items) => items.filter((item) => item.id !== id && item.seriesId !== id));
  }

  find(id: string | undefined): PlanOccurrence | undefined {
    return findPlan(this.state(), id);
  }

  /** Take in what is stored: another tab wrote it, or this one did (a backup restored), which is not told of it. */
  reload(): void {
    this.save();
  }

  private change(apply: Change): void {
    this.unsaved.push(apply);
    this.state.update(apply);
    this.save();
  }

  /** Read the stored plans, and write them back with the changes made here, if there are any. */
  private save(): void {
    withPlansLock(async () => {
      let stored: PlanItem[];
      try {
        stored = parsePlans(await firstValueFrom(this.storage.get(PLAN_KEY)));
      } catch (error) {
        // Written without them, the changes would replace the plans already saved.
        console.error('Could not read the plans', error);
        return;
      }
      const changes = this.unsaved;
      if (changes.length === 0) {
        this.show(stored);
        return;
      }
      // Those made from here on wait for their own turn.
      const count = changes.length;
      const items = changes.reduce((list, change) => change(list), stored);
      const isSaved = await this.write(items);
      this.unsaved = this.unsaved.slice(count);
      this.show(isSaved ? items : stored);
    }).catch((error: unknown) => console.error('Could not save the plans', error));
  }

  private async write(items: PlanItem[]): Promise<boolean> {
    try {
      await firstValueFrom(this.storage.set(PLAN_KEY, { items }), { defaultValue: undefined });
      return true;
    } catch (error) {
      console.error('Could not save the plans', error);
      this.toasts.show({ kind: 'failed', id: 'plan-failed', message: this.t('plan.saveFailed') });
      return false;
    }
  }

  private show(stored: PlanItem[]): void {
    this.loaded.set(true);
    this.state.set(this.unsaved.reduce((list, change) => change(list), stored));
  }
}

/** A corrupted record reads as no plans, as parsePlans does with anything malformed, instead of throwing. */
function parseRecord(text: unknown): { sourceId?: string } | null {
  try {
    return typeof text === 'string' ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}
