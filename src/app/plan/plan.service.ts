import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { INSTANCE_ID } from '../services/instance-id';
import { STORAGE_API } from '../services/storage.api';
import { PLAN_KEY } from '../services/storage-keys';
import { uuid } from '../services/utils';
import { findPlan, parsePlans, PlanItem, PlanOccurrence } from './plan';

export { PLAN_KEY };

/**
 * The plans, as a signal. Each change writes the whole list (a few KB at most); another tab's change arrives through
 * chrome.storage's change event and replaces the list. A change made before the stored list has been read shows at
 * once and is replayed onto that list when it arrives, so the first write never drops what is stored; if that read
 * failed, the next change reads again.
 */
@Injectable({ providedIn: 'root' })
export class PlanService {
  private readonly storage = inject(STORAGE_API);
  private readonly instanceId = inject(INSTANCE_ID);
  private readonly state = signal<PlanItem[]>([]);
  readonly items = this.state.asReadonly();
  readonly loaded = signal(false);
  private pending: ((items: PlanItem[]) => PlanItem[])[] = [];
  private reading = false;

  constructor() {
    this.read();
    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
        const change = changes[PLAN_KEY];
        if (area !== 'local' || !change) {
          return;
        }
        const value = parseRecord(change.newValue);
        if (value?.sourceId !== this.instanceId) {
          this.state.set(parsePlans(value));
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
        ? [...updated, { ...saved, id: uuid() }]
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

  /** Take in what this tab wrote to the storage itself (a backup restored): its own changes are not told to it. */
  reload(): void {
    this.storage.get(PLAN_KEY).subscribe({
      next: (raw) => this.loaded() && this.state.set(parsePlans(raw)),
      error: (error: unknown) => console.error('Could not read the plans', error),
    });
  }

  private change(apply: (items: PlanItem[]) => PlanItem[]): void {
    if (this.loaded()) {
      this.write(apply(this.state()));
    } else {
      this.pending.push(apply);
      this.state.set(apply(this.state()));
      // The first read failed: try again, so the change is not held forever. Writing without the stored list would
      // replace the plans already saved.
      this.read();
    }
  }

  /** Read the stored plans, then replay onto them the changes made meanwhile. */
  private read(): void {
    if (this.reading || this.loaded()) {
      return;
    }
    this.reading = true;
    this.storage.get(PLAN_KEY).subscribe({
      next: (raw) => {
        const changes = this.pending;
        this.pending = [];
        this.loaded.set(true);
        const items = changes.reduce((list, change) => change(list), parsePlans(raw));
        if (changes.length > 0) {
          this.write(items);
        } else {
          this.state.set(items);
        }
      },
      error: (error: unknown) => {
        this.reading = false;
        console.error('Could not read the plans', error);
      },
    });
  }

  private write(items: PlanItem[]): void {
    this.state.set(items);
    this.storage.set(PLAN_KEY, { items }).subscribe();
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
