import { describe, expect, it } from 'vitest';

import { withIdListsLock } from './id-lists-lock';

describe('withIdListsLock', () => {
  it('runs one change to the id lists at a time: a tab and the worker never write over each other', async () => {
    let list: string[] = ['a'];
    const add = (id: string) =>
      withIdListsLock(async () => {
        const read = [...list];
        // Each reads, waits on storage, then writes back what it read with its own id.
        await new Promise((resolve) => setTimeout(resolve, 5));
        list = [...read, id];
        return id;
      });
    expect(await Promise.all([add('tab'), add('worker')])).toEqual(['tab', 'worker']);
    expect(list).toEqual(['a', 'tab', 'worker']);
  });

  it('frees the lock when a change fails', async () => {
    await expect(withIdListsLock(() => Promise.reject(new Error('quota')))).rejects.toThrow('quota');
    expect(await withIdListsLock(async () => 'next')).toBe('next');
  });
});
