/**
 * Words are saved a moment after they are typed, and saved whole: whatever another context wrote in the note meanwhile
 * is written over. So a tab holds this Web Lock, shared with the other tabs, for as long as it has words it has not
 * saved, and the background worker (the sync with Google Drive) only writes in the notes when it has the lock alone.
 * Every page and the worker of the extension share it (one origin). Framework-free: the worker imports it.
 */
export const WRITING_LOCK = 'noteme:writing';

/** Words that could not be saved do not hold the sync for ever: this long after the last key, in ms. */
const LONGEST_HOLD = 10_000;

/** For someone who writes without a pause: the lock is asked for this many times, this far apart, in ms. */
const TRIES = 10;
const BETWEEN_TRIES = 300;

/** How long a tab takes to show what was just written, in ms: what is typed before is typed in the note as it was. */
const TIME_TO_SHOW = 150;

const locksOf = () => (globalThis as { navigator?: Navigator }).navigator?.locks;

/** A tab's hold on the lock: from the first word it has not saved until all are. */
export class WritingHold {
  private end?: () => void;
  private timer?: ReturnType<typeof setTimeout>;

  begin(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.finish(), LONGEST_HOLD);
    if (this.end) {
      return;
    }
    const saved = new Promise<void>((resolve) => (this.end = resolve));
    // Not waited for: words are saved whatever the worker does, which finds that someone asked (`hasBegun`).
    locksOf()
      ?.request(WRITING_LOCK, { mode: 'shared' }, () => saved)
      .catch(() => undefined);
  }

  finish(): void {
    clearTimeout(this.timer);
    this.end?.();
    this.end = undefined;
  }
}

/** What the tabs do while a change runs. */
export interface Tabs {
  /** No tab has words it has not saved, and the change has the lock. */
  isQuiet: boolean;
  /** Someone began to write since. */
  hasBegun(): Promise<boolean>;
}

const wait = (time: number) => new Promise<void>((resolve) => setTimeout(resolve, time));

/**
 * Runs `change` once no tab has words it has not saved, or after a few seconds all the same, and tells it which. It never
 * waits in line for the lock: the tabs that begin to write would wait behind it, and write without it.
 */
export async function whileNobodyWrites<T>(change: (tabs: Tabs) => Promise<T>): Promise<T> {
  const locks = locksOf();
  const hasBegun = async () => {
    await wait(TIME_TO_SHOW);
    return !!(await locks?.query())?.pending?.some(({ name }) => name === WRITING_LOCK);
  };
  for (let attempt = 1; locks && attempt <= TRIES; attempt++) {
    const done = await locks.request(WRITING_LOCK, { ifAvailable: true }, async (lock) =>
      lock ? { result: await change({ isQuiet: true, hasBegun }) } : undefined,
    );
    if (done) {
      return done.result;
    }
    await wait(BETWEEN_TRIES);
  }
  return change({ isQuiet: false, hasBegun });
}
