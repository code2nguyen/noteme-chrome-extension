import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Message, Toasts } from './toasts';

describe('Toasts', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const done = (message: string): Message => ({ kind: 'done', message });
  const listed = (toasts: Toasts) => toasts.recent().map(({ message }) => message);

  it('has one message on screen at a time, for a moment, and a failure for longer', () => {
    const toasts = new Toasts();
    expect(toasts.current()).toBeNull();
    toasts.show(done('First'));
    vi.advanceTimersByTime(3_000);
    toasts.show(done('Second'));
    expect(toasts.current()?.message).toBe('Second');
    // Its own time, not what was left of the first one's.
    vi.advanceTimersByTime(3_900);
    expect(toasts.current()?.message).toBe('Second');
    vi.advanceTimersByTime(100);
    expect(toasts.current()).toBeNull();

    toasts.show({ kind: 'failed', message: 'Not saved' });
    vi.advanceTimersByTime(5_000);
    expect(toasts.current()?.message).toBe('Not saved');
    vi.advanceTimersByTime(1_000);
    expect(toasts.current()).toBeNull();
  });

  it('lists the messages of the last minute, the newest first', () => {
    const toasts = new Toasts();
    toasts.show(done('First'));
    vi.advanceTimersByTime(40_000);
    toasts.show(done('Second'));
    expect(listed(toasts)).toEqual(['Second', 'First']);
    vi.advanceTimersByTime(20_100);
    expect(listed(toasts)).toEqual(['Second']);
    vi.advanceTimersByTime(40_000);
    expect(listed(toasts)).toEqual([]);
  });

  it('takes nothing off the list while it is open: the rows would move under the pointer', () => {
    const toasts = new Toasts();
    toasts.show(done('First'));
    toasts.listToggled(true);
    vi.advanceTimersByTime(90_000);
    expect(listed(toasts)).toEqual(['First']);
    toasts.listToggled(false);
    expect(listed(toasts)).toEqual([]);
  });

  it('keeps every message under a sheet that covers the bell, and gives it what it had left of its minute after', () => {
    const toasts = new Toasts();
    toasts.show(done('Before'));
    vi.advanceTimersByTime(40_000);
    toasts.bellCovered(true);
    toasts.show(done('In the sheet'));
    vi.advanceTimersByTime(90_000);
    expect(listed(toasts)).toEqual(['In the sheet', 'Before']);
    expect(toasts.unseen()).toBe(true);

    toasts.bellCovered(false);
    vi.advanceTimersByTime(19_900);
    expect(listed(toasts)).toEqual(['In the sheet', 'Before']);
    vi.advanceTimersByTime(200);
    expect(listed(toasts)).toEqual(['In the sheet']);
    vi.advanceTimersByTime(39_800);
    expect(listed(toasts)).toEqual(['In the sheet']);
    vi.advanceTimersByTime(200);
    expect(listed(toasts)).toEqual([]);
  });

  it('does not take a message seen before the sheet opened for a new one after', () => {
    const toasts = new Toasts();
    toasts.show(done('Seen'));
    toasts.listToggled(true);
    vi.advanceTimersByTime(10);
    toasts.listToggled(false);
    toasts.bellCovered(true);
    vi.advanceTimersByTime(30_000);
    toasts.bellCovered(false);
    expect(listed(toasts)).toEqual(['Seen']);
    expect(toasts.unseen()).toBe(false);
  });

  it('leaves a message on screen for as long as the tab is hidden, and its whole time after', () => {
    const page = Object.assign(new EventTarget(), { hidden: false });
    vi.stubGlobal('document', page);
    const hide = (hidden: boolean) => {
      page.hidden = hidden;
      page.dispatchEvent(new Event('visibilitychange'));
    };
    const toasts = new Toasts();
    toasts.show({ kind: 'failed', message: 'Not saved' });
    vi.advanceTimersByTime(1_000);
    hide(true);
    vi.advanceTimersByTime(30_000);
    expect(toasts.current()?.message).toBe('Not saved');
    hide(false);
    vi.advanceTimersByTime(5_900);
    expect(toasts.current()?.message).toBe('Not saved');
    vi.advanceTimersByTime(100);
    expect(toasts.current()).toBeNull();

    // One that comes while it is hidden, too.
    hide(true);
    toasts.show(done('Copied'));
    vi.advanceTimersByTime(30_000);
    expect(toasts.current()?.message).toBe('Copied');
    vi.unstubAllGlobals();
  });

  it('does not show on coming back to the tab a deletion that can no longer be undone', () => {
    const page = Object.assign(new EventTarget(), { hidden: true });
    vi.stubGlobal('document', page);
    const toasts = new Toasts();
    toasts.show({ kind: 'deleted', message: 'Deleted' }, () => done('Back'));
    vi.advanceTimersByTime(61_000);
    page.hidden = false;
    page.dispatchEvent(new Event('visibilitychange'));
    expect(toasts.current()).toBeNull();
    vi.unstubAllGlobals();
  });

  it('says every message aloud, the same words again too', () => {
    const toasts = new Toasts();
    const said: string[] = [];
    toasts.said.subscribe((text) => said.push(text));
    toasts.show(done('Copied'));
    toasts.show(done('Copied'));
    toasts.show({ kind: 'deleted', message: 'Deleted' }, () => done('Back'));
    toasts.undo(toasts.recent()[0]);
    expect(said).toEqual(['Copied', 'Copied', 'Deleted', 'Back']);
  });

  it('does not show on screen what the open list said, unless it closes at once with nothing left to undo', () => {
    const toasts = new Toasts();
    toasts.show({ kind: 'deleted', message: 'First deleted' }, () => done('The first is back'));
    toasts.show({ kind: 'deleted', message: 'Second deleted' }, () => done('The second is back'));
    toasts.listToggled(true);
    toasts.undo(toasts.recent()[0]);
    toasts.listToggled(false);
    expect(toasts.current()).toBeNull();

    toasts.listToggled(true);
    toasts.undo(toasts.recent()[1]);
    toasts.listToggled(false);
    expect(toasts.current()?.message).toBe('The first is back');
  });

  it('undoes a message once, and says so in its place', () => {
    const toasts = new Toasts();
    const undo = vi.fn(() => done('The first is back'));
    toasts.show({ kind: 'deleted', message: 'First deleted' }, undo);
    toasts.show(done('Second'));
    const [, first] = toasts.recent();
    toasts.undo(first);
    // A second click, on the row as it was before.
    toasts.undo(first);
    expect(undo).toHaveBeenCalledOnce();
    expect(listed(toasts)).toEqual(['Second', 'The first is back']);
    expect(toasts.recent()[1].undo).toBeUndefined();
    expect(toasts.current()?.message).toBe('The first is back');
  });

  it('says a note is back once it is, and gives the Undo back when it could not be', async () => {
    const toasts = new Toasts();
    let answer!: (message: Message) => void;
    const undo = vi.fn(() => new Promise<Message>((resolve) => (answer = resolve)));
    toasts.show({ kind: 'deleted', message: 'Deleted' }, undo);
    vi.advanceTimersByTime(59_000);
    toasts.undo(toasts.recent()[0]);
    // Still being written: nothing is said yet, and it cannot be asked twice, nor forgotten.
    expect(listed(toasts)).toEqual(['Deleted']);
    expect(toasts.recent()[0].undo).toBeUndefined();
    toasts.undo(toasts.recent()[0]);
    vi.advanceTimersByTime(10_000);
    answer({ kind: 'failed', message: 'Not brought back' });
    await vi.advanceTimersByTimeAsync(0);
    expect(listed(toasts)).toEqual(['Not brought back']);
    expect(toasts.current()?.message).toBe('Not brought back');
    expect(toasts.unseen()).toBe(true);

    toasts.undo(toasts.recent()[0]);
    answer(done('Back'));
    await vi.advanceTimersByTimeAsync(0);
    expect(undo).toHaveBeenCalledTimes(2);
    expect(listed(toasts)).toEqual(['Back']);
    expect(toasts.recent()[0].undo).toBeUndefined();
    expect(toasts.unseen()).toBe(false);
  });

  it('says a note is back in its row, though a sheet over the bell was closed while it was being written', async () => {
    const toasts = new Toasts();
    let answer!: (message: Message) => void;
    toasts.show({ kind: 'deleted', message: 'Deleted' }, () => new Promise((resolve) => (answer = resolve)));
    toasts.undo(toasts.recent()[0]);
    toasts.bellCovered(true);
    vi.advanceTimersByTime(1_000);
    toasts.bellCovered(false);
    answer(done('Back'));
    await vi.advanceTimersByTimeAsync(0);
    expect(listed(toasts)).toEqual(['Back']);
  });

  it('shows on screen that the last Undo failed, as the list is closing', async () => {
    const toasts = new Toasts();
    toasts.show({ kind: 'deleted', message: 'Deleted' }, () =>
      Promise.resolve({ kind: 'failed', message: 'Not brought back' }),
    );
    toasts.listToggled(true);
    toasts.undo(toasts.recent()[0]);
    await vi.advanceTimersByTimeAsync(0);
    toasts.listToggled(false);
    expect(toasts.current()?.message).toBe('Not brought back');
    expect(toasts.recent()[0].undo).toBeDefined();
  });

  it('lists only the last of several messages about the same note', () => {
    const toasts = new Toasts();
    const unpin = vi.fn(() => done('No longer pinned'));
    toasts.show({ kind: 'pinned', id: 'note', message: 'Pinned' }, unpin);
    const [pinned] = toasts.recent();
    toasts.show(done('Something else'));
    toasts.show({ kind: 'deleted', id: 'note', message: 'Deleted' });
    expect(listed(toasts)).toEqual(['Deleted', 'Something else']);
    toasts.undo(pinned);
    expect(unpin).not.toHaveBeenCalled();
  });

  it('confirms a key on screen only, and in the list when that is what is open', () => {
    const toasts = new Toasts();
    const said: string[] = [];
    toasts.said.subscribe((text) => said.push(text));
    toasts.confirm({ kind: 'done', id: 'saved', message: 'Saved' });
    expect(toasts.current()?.message).toBe('Saved');
    expect(listed(toasts)).toEqual([]);
    expect(toasts.unseen()).toBe(false);
    toasts.listToggled(true);
    toasts.confirm({ kind: 'done', id: 'saved', message: 'Saved' });
    toasts.confirm({ kind: 'done', id: 'saved', message: 'Saved' });
    expect(listed(toasts)).toEqual(['Saved']);
    expect(said).toEqual(['Saved', 'Saved', 'Saved']);
  });

  it('knows of a message not seen yet: one that came since the list was last open', () => {
    const toasts = new Toasts();
    expect(toasts.unseen()).toBe(false);
    toasts.show({ kind: 'deleted', message: 'Deleted' }, () => done('Back'));
    expect(toasts.unseen()).toBe(true);
    vi.advanceTimersByTime(10);

    // Open, the list has it: it is not on screen a second time.
    toasts.listToggled(true);
    expect(toasts.unseen()).toBe(false);
    expect(toasts.current()).toBeNull();
    vi.advanceTimersByTime(10);
    toasts.undo(toasts.recent()[0]);
    vi.advanceTimersByTime(10);
    toasts.listToggled(false);
    expect(toasts.unseen()).toBe(false);

    vi.advanceTimersByTime(10);
    toasts.show(done('Another'));
    expect(toasts.unseen()).toBe(true);
    vi.advanceTimersByTime(61_000);
    expect(toasts.unseen()).toBe(false);
  });
});
