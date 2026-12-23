import { describe, expect, it } from 'vitest';
import { parseSwitchedOn, RUNNING_TIME, shownStatus } from './drive-sync-view';
import type { DriveSyncStatus } from './sync/sync-state';

const at = (minutes: number) => new Date(Date.UTC(2026, 0, 5, 12, minutes)).toISOString();
const time = (minutes: number) => Date.parse(at(minutes));
const record = (status: DriveSyncStatus) => JSON.stringify(status);

describe('shownStatus', () => {
  const since = { at: at(0) };

  it('says when it last went through, and what is wrong', () => {
    expect(shownStatus(record({ at: at(3), problem: 'many', many: 40 }), since, time(4))).toEqual({
      at: at(3),
      problem: 'many',
      many: 40,
    });
    expect(shownStatus(undefined, null, time(4))).toEqual({});
  });

  it('does not take a sync that began long ago for one that runs', () => {
    const status = record({ running: at(3) });
    expect(shownStatus(status, since, time(4)).running).toBe(at(3));
    expect(shownStatus(status, since, time(3) + RUNNING_TIME).running).toBeUndefined();
    // The clock was set back since.
    expect(shownStatus(status, null, time(-60)).running).toBeUndefined();
  });

  it('says nothing of what an earlier connection left', () => {
    const left = record({ at: at(-60), problem: 'refused' });
    const again = { at: at(0), status: left };
    expect(shownStatus(left, again, time(1))).toEqual({});
    // Written since, with the time of the account connected before.
    expect(shownStatus(record({ at: at(-60), running: at(1) }), again, time(1))).toEqual({ running: at(1) });
    // As it was again, while nobody looked.
    expect(shownStatus(left, again, time(10))).toEqual({ problem: 'refused' });
  });
});

describe('parseSwitchedOn', () => {
  it('reads what was stored, and nothing else', () => {
    expect(parseSwitchedOn(JSON.stringify({ at: at(0), status: '{}' }))).toEqual({ at: at(0), status: '{}' });
    for (const raw of [null, '{not json', 'null', '{"at":"soon"}', '{"at":5}']) {
      expect(parseSwitchedOn(raw)).toBeNull();
    }
  });
});
