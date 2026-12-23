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
