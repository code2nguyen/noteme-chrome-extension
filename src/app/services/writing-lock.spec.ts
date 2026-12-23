import { afterEach, describe, expect, it, vi } from 'vitest';

import { whileNobodyWrites, WritingHold } from './writing-lock';

const wait = (time: number) => new Promise((resolve) => setTimeout(resolve, time));

describe('words that are not saved yet', () => {
  const tab = new WritingHold();
  afterEach(() => tab.finish());

  it('hold what is written under them, until they are saved', async () => {
    tab.begin();
    tab.begin();
    const done: string[] = [];
    const change = whileNobodyWrites(async ({ isQuiet }) => void done.push(`written, quiet: ${isQuiet}`));
    await wait(50);
    done.push('saved');
    tab.finish();
    await change;
    expect(done).toEqual(['saved', 'written, quiet: true']);
  });

  it('do not hold it for ever: it is told that someone writes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    tab.begin();
    const change = whileNobodyWrites(async ({ isQuiet }) => isQuiet);
    // Each try waits for the browser too.
    for (let i = 0; i < 40; i++) {
      await vi.advanceTimersByTimeAsync(100);
      await new Promise<void>((resolve) => queueMicrotask(resolve));
    }
    vi.useRealTimers();
    expect(await change).toBe(false);
  });

  it('are known to have been begun meanwhile, and are not held themselves', async () => {
    const begun = await whileNobodyWrites(async ({ hasBegun }) => {
      const before = await hasBegun();
      tab.begin();
      return [before, await hasBegun()];
    });
    expect(begun).toEqual([false, true]);
  });
});

it('writes where Web Locks are missing, as if someone wrote', async () => {
  vi.stubGlobal('navigator', {});
  new WritingHold().begin();
  expect(await whileNobodyWrites(async ({ isQuiet, hasBegun }) => [isQuiet, await hasBegun()])).toEqual([false, false]);
  vi.unstubAllGlobals();
});
