import { describe, expect, it, vi } from 'vitest';

import { withPlansLock } from './plans-lock';

describe('withPlansLock', () => {
  it('runs one change to the plans at a time: a tab and the worker never write over each other', async () => {
    let list: string[] = ['a'];
    const add = (id: string) =>
      withPlansLock(async () => {
        const read = [...list];
        // Each reads, waits on storage, then writes back what it read with its own id.
        await new Promise((resolve) => setTimeout(resolve, 5));
        list = [...read, id];
        return id;
      });
    expect(await Promise.all([add('tab'), add('worker')])).toEqual(['tab', 'worker']);
    expect(list).toEqual(['a', 'tab', 'worker']);
  });

  it('runs them one at a time where Web Locks are missing too', async () => {
    vi.stubGlobal('navigator', {});
    let list: string[] = ['a'];
    const add = (id: string) =>
      withPlansLock(async () => {
        const read = [...list];
        await new Promise((resolve) => setTimeout(resolve, 5));
        list = [...read, id];
      });
    await Promise.all([add('tab'), add('worker'), add('sync')]);
    expect(list).toEqual(['a', 'tab', 'worker', 'sync']);
    vi.unstubAllGlobals();
  });

  it('frees the lock when a change fails', async () => {
    await expect(withPlansLock(() => Promise.reject(new Error('quota')))).rejects.toThrow('quota');
    expect(await withPlansLock(async () => 'next')).toBe('next');
  });
});
