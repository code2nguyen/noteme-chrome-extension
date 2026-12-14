// The service is partially compiled: JIT finishes it outside an Angular build.
import '@angular/compiler';
import { Injector, runInInjectionContext } from '@angular/core';
import { of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { INSTANCE_ID } from '../services/instance-id';
import { STORAGE_API, StorageApi } from '../services/storage.api';
import { PLAN_KEY, PlanService } from './plan.service';

describe('PlanService', () => {
  afterEach(() => vi.restoreAllMocks());

  it('reads the stored plans again when the first read failed, and keeps both', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const stored = { items: [{ id: 'kept', title: 'Dentist', date: '2026-10-06' }] };
    const writes: unknown[] = [];
    let reads = 0;
    const storage = {
      get: () => (reads++ === 0 ? throwError(() => new Error('storage unavailable')) : of(stored)),
      set: (key: string, value: unknown) => (writes.push([key, value]), of(undefined)),
    } as unknown as StorageApi;
    const injector = Injector.create({
      providers: [
        { provide: STORAGE_API, useValue: storage },
        { provide: INSTANCE_ID, useValue: 'tab' },
      ],
    });
    const plans = runInInjectionContext(injector, () => new PlanService());
    expect(plans.loaded()).toBe(false);

    plans.add({ title: 'Gym', date: '2026-10-07' });

    expect(plans.loaded()).toBe(true);
    expect(plans.items().map((item) => item.title)).toEqual(['Dentist', 'Gym']);
    expect(writes).toHaveLength(1);
    expect(writes[0]).toEqual([PLAN_KEY, { items: plans.items() }]);
  });

  it('removes one occurrence without deleting the series, then deletes the entire series with its edits', () => {
    const storage = {
      get: () => of({ items: [{ id: 'class', title: 'Class', date: '2026-10-12', repeat: { frequency: 'weekly' } }] }),
      set: () => of(undefined),
    } as unknown as StorageApi;
    const injector = Injector.create({
      providers: [
        { provide: STORAGE_API, useValue: storage },
        { provide: INSTANCE_ID, useValue: 'tab' },
      ],
    });
    const plans = runInInjectionContext(injector, () => new PlanService());
    const first = plans.find('class@2026-10-12')!;
    plans.removeOccurrence(first);
    expect(plans.find('class@2026-10-12')).toBeUndefined();
    expect(plans.find('class@2026-10-19')).toBeDefined();

    const next = plans.find('class@2026-10-19')!;
    plans.replaceOccurrence(next, { title: 'Moved class', date: '2026-10-20' });
    expect(plans.find('class@2026-10-19')).toBeUndefined();
    expect(plans.items()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          title: 'Moved class',
          date: '2026-10-20',
          seriesId: 'class',
          occurrenceDate: '2026-10-19',
        }),
      ]),
    );

    plans.removeSeries('class');
    expect(plans.items()).toEqual([]);
  });
});
