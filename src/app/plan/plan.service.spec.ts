// The service is partially compiled: JIT finishes it outside an Angular build.
import '@angular/compiler';
import { Injector, runInInjectionContext } from '@angular/core';
import { defer } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { I18n } from '../i18n/i18n.service';
import { INSTANCE_ID } from '../services/instance-id';
import { STORAGE_API, StorageApi } from '../services/storage.api';
import { Toasts } from '../services/toasts';
import type { PlanItem } from './plan';
import { PLAN_KEY, PlanService } from './plan.service';
import { withPlansLock } from './plans-lock';

type Listener = (changes: Record<string, { newValue?: string }>, area: string) => void;

const dentist: PlanItem = { id: 'kept', title: 'Dentist', date: '2026-10-06' };
const pause = () => new Promise((resolve) => setTimeout(resolve, 5));
const titles = (items: PlanItem[]) => items.map(({ title }) => title);

/** One storage, as every tab of the extension has it: it takes a moment, then tells of what was written. */
class Shared {
  private readonly listeners = new Set<Listener>();
  /** Refuse by throwing. */
  onGet: () => void = () => undefined;
  onSet: () => void = () => undefined;
  readonly toasts: unknown[] = [];
  writes = 0;

  constructor(public items: PlanItem[] = []) {
    vi.stubGlobal('chrome', {
      storage: { onChanged: { addListener: (listener: Listener) => this.listeners.add(listener) } },
    });
  }

  write(items: PlanItem[], sourceId: string): void {
    this.items = items;
    this.listeners.forEach((tell) => tell({ [PLAN_KEY]: { newValue: JSON.stringify({ items, sourceId }) } }, 'local'));
  }

  tab(id: string): PlanService {
    const storage = {
      get: () =>
        defer(async () => {
          const { items } = this;
          await pause();
          this.onGet();
          return { items };
        }),
      set: (_key: string, { items }: { items: PlanItem[] }) =>
        defer(async () => {
          await pause();
          this.onSet();
          this.writes++;
          this.write(items, id);
        }),
    } as unknown as StorageApi;
    const injector = Injector.create({
      providers: [
        { provide: STORAGE_API, useValue: storage },
        { provide: INSTANCE_ID, useValue: id },
        { provide: Toasts, useValue: { show: (message: unknown) => this.toasts.push(message) } },
        { provide: I18n, useValue: { t: (key: string) => key } },
      ],
    });
    return runInInjectionContext(injector, () => new PlanService());
  }
}

describe('PlanService', () => {
  beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => undefined));
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('shows a change at once, and makes it to the plans stored once they are read', async () => {
    const shared = new Shared([dentist]);
    const plans = shared.tab('tab');
    plans.add({ title: 'Gym', date: '2026-10-07' });
    expect(titles(plans.items())).toEqual(['Gym']);
    await vi.waitFor(() => expect(titles(shared.items)).toEqual(['Dentist', 'Gym']));
    await vi.waitFor(() => expect(plans.items()).toEqual(shared.items));
    expect(plans.loaded()).toBe(true);
  });

  it('loses no change when two tabs and the worker make theirs at once', async () => {
    const shared = new Shared([dentist]);
    const [one, two] = [shared.tab('one'), shared.tab('two')];
    await vi.waitFor(() => expect(one.loaded() && two.loaded()).toBe(true));
    one.add({ title: 'Gym', date: '2026-10-07' });
    two.add({ title: 'Lunch', date: '2026-10-08' });
    one.add({ title: 'Train', date: '2026-10-09' });
    two.remove('kept');
    await vi.waitFor(() => expect(titles(shared.items).sort()).toEqual(['Gym', 'Lunch', 'Train']));
    await vi.waitFor(() => {
      expect(one.items()).toEqual(shared.items);
      expect(two.items()).toEqual(shared.items);
    });
    // A plan this tab was not told of yet is not dropped by its next change.
    await withPlansLock(async () => {
      shared.items = [...shared.items, { ...dentist, id: 'theirs', title: 'From the worker' }];
    });
    one.add({ title: 'Call', date: '2026-10-10' });
    await vi.waitFor(() => expect(titles(shared.items)).toContain('Call'));
    expect(titles(shared.items)).toContain('From the worker');
  });

  it('writes nothing after a read that failed, and saves the change with the next one', async () => {
    const shared = new Shared([dentist]);
    shared.onGet = () => {
      throw new Error('storage unavailable');
    };
    const plans = shared.tab('tab');
    plans.add({ title: 'Gym', date: '2026-10-07' });
    await vi.waitFor(() => expect(console.error).toHaveBeenCalledTimes(2));
    expect(shared.writes).toBe(0);
    expect(titles(plans.items())).toEqual(['Gym']);

    shared.onGet = () => undefined;
    plans.add({ title: 'Lunch', date: '2026-10-08' });
    await vi.waitFor(() => expect(titles(shared.items)).toEqual(['Dentist', 'Gym', 'Lunch']));
    await vi.waitFor(() => expect(plans.items()).toEqual(shared.items));
    expect(shared.writes).toBe(1);
  });

  it('takes back a change that could not be written, and says it', async () => {
    const shared = new Shared([dentist]);
    const plans = shared.tab('tab');
    await vi.waitFor(() => expect(plans.loaded()).toBe(true));
    shared.onSet = () => {
      throw new Error('no space');
    };
    plans.remove('kept');
    expect(plans.items()).toEqual([]);
    await vi.waitFor(() => expect(plans.items()).toEqual([dentist]));
    expect(shared.toasts).toEqual([{ kind: 'failed', id: 'plan-failed', message: 'plan.saveFailed' }]);
  });

  it('keeps a change of its own over what comes from another tab before it is saved', async () => {
    const shared = new Shared([dentist]);
    const plans = shared.tab('tab');
    await vi.waitFor(() => expect(plans.loaded()).toBe(true));
    void withPlansLock(async () => {
      await pause();
      shared.write([{ ...dentist, title: 'Dentist, moved' }], 'other');
    });
    plans.add({ title: 'Gym', date: '2026-10-07' });
    expect(titles(plans.items())).toEqual(['Dentist', 'Gym']);
    await vi.waitFor(() => expect(titles(plans.items())).toEqual(['Dentist, moved', 'Gym']));
    expect(titles(shared.items)).toEqual(['Dentist, moved', 'Gym']);
  });

  it('removes one occurrence without deleting the series, then deletes the entire series with its edits', async () => {
    const shared = new Shared([{ id: 'class', title: 'Class', date: '2026-10-12', repeat: { frequency: 'weekly' } }]);
    const plans = shared.tab('tab');
    await vi.waitFor(() => expect(plans.loaded()).toBe(true));
    const first = plans.find('class@2026-10-12')!;
    plans.removeOccurrence(first);
    expect(plans.find('class@2026-10-12')).toBeUndefined();
    expect(plans.find('class@2026-10-19')).toBeDefined();

    const next = plans.find('class@2026-10-19')!;
    plans.replaceOccurrence(next, { title: 'Moved class', date: '2026-10-20' });
    expect(plans.find('class@2026-10-19')).toBeUndefined();
    const moved = plans.items().find(({ title }) => title === 'Moved class')!;
    expect(moved).toMatchObject({ date: '2026-10-20', seriesId: 'class', occurrenceDate: '2026-10-19' });
    // The one shown is the one stored.
    await vi.waitFor(() => expect(shared.items.map(({ id }) => id)).toContain(moved.id));

    plans.removeSeries('class');
    expect(plans.items()).toEqual([]);
    await vi.waitFor(() => expect(shared.items).toEqual([]));
  });
});
