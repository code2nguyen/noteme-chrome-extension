// The storage class is partially compiled: JIT finishes it outside an Angular build.
import '@angular/compiler';
import { Injector, runInInjectionContext } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ExtensionId } from '../extension-id';
import { newNoteRecords } from '../../worker/omnibox';
import { DataType } from '../store/models/data-type';
import { ChromeStorageApi, SYNC_RETRY_PREFIX } from './chrome-storage.api';
import { INSTANCE_ID } from './instance-id';
import { StoreSyncService } from './store-sync.service';
import { SYNC_ENABLED } from './sync-enabled';

import { parseSyncStatus, SYNC_STATUS_KEY } from './sync-status';

/** A storage area that keeps its records in a map. */
function area(records: Record<string, string> = {}) {
  return {
    records,
    getKeys: vi.fn(async () => Object.keys(records)),
    get: vi.fn(async (keys: string | string[] | null) => {
      const wanted = keys === null ? Object.keys(records) : Array.isArray(keys) ? keys : [keys];
      return Object.fromEntries(wanted.filter((key) => key in records).map((key) => [key, records[key]]));
    }),
    set: vi.fn(async (items: Record<string, string>) => void Object.assign(records, items)),
    remove: vi.fn(async (keys: string | string[]) => {
      for (const key of Array.isArray(keys) ? keys : [keys]) {
        delete records[key];
      }
    }),
  };
}

type ChangeListener = (changes: Record<string, { oldValue?: unknown; newValue?: unknown }>, areaName: string) => void;

function setUp(localRecords: Record<string, string> = {}, { drain = false, syncEnabled = true } = {}) {
  const local = area(localRecords);
  const sync = area();
  const listeners: ChangeListener[] = [];
  vi.stubGlobal('chrome', {
    storage: { local, sync, onChanged: { addListener: (listener: ChangeListener) => listeners.push(listener) } },
  });
  const injector = Injector.create({
    providers: [
      { provide: INSTANCE_ID, useValue: 'tab' },
      { provide: StoreSyncService, useValue: { sync: () => undefined, unsaved: () => false } },
      { provide: SYNC_ENABLED, useValue: syncEnabled },
    ],
  });
  const api = runInInjectionContext(injector, () => new ChromeStorageApi());
  if (!drain) {
    // Leave the queue for the test to read instead of draining it on a timer.
    api.syncToRemote = () => undefined;
  }
  return { api, local, sync, listeners };
}

describe('ChromeStorageApi', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('queues a note for chrome.storage.sync, not a page or a note over the item quota', async () => {
    const { api } = setUp();
    await api.setPromise('ITEM_DATA__a', { id: 'a', dataType: DataType.MARKDOWN, data: 'Hi', empty: false });
    await api.setPromise('ITEM_DATA__p', { id: 'p', dataType: DataType.PAGE, data: 'Long', empty: false });
    await api.setPromise('ITEM_DATA__b', {
      id: 'b',
      dataType: DataType.MARKDOWN,
      data: 'x'.repeat(9000),
      empty: false,
    });
    expect(api.remoteDataQueue.map(({ key }) => key)).toEqual(['ITEM_DATA__a']);
  });

  describe('with sync switched off', () => {
    const note = { id: 'a', dataType: DataType.MARKDOWN, data: 'Hi', empty: false };

    it('keeps notes on the device and ignores chrome.storage.sync', async () => {
      const { api, local, sync, listeners } = setUp({}, { syncEnabled: false });
      const storeSync = vi.fn();
      (api as unknown as { storeSync: { sync: unknown } }).storeSync.sync = storeSync;
      await api.setPromise('ITEM_DATA__a', note);
      await api.removePromise('ITEM_DATA__a');
      await api.syncRemoteToLocal();
      listeners.forEach((listener) => listener({ ITEM_DATA__b: { newValue: '{"id":"b"}' } }, 'sync'));
      expect(api.remoteDataQueue).toEqual([]);
      expect(sync.get).not.toHaveBeenCalled();
      expect(local.getKeys).not.toHaveBeenCalled();
      expect(storeSync).not.toHaveBeenCalled();
    });

    it('sends what was written meanwhile once switched on', async () => {
      const { api } = setUp({}, { syncEnabled: false });
      await api.setPromise('ITEM_DATA__a', note);
      await api.setPromise('ITEM_DATA__p', { id: 'p', dataType: DataType.PAGE, data: 'Long', empty: false });
      await api.setPromise('ITEM_DATA__r', { ...note, id: 'r' }, 'remote', 'other-device');
      await api.pushLocalToRemote();
      expect(api.remoteDataQueue).toEqual([]);
      api.setSyncEnabled(true);
      await api.pushLocalToRemote();
      await api.pushLocalToRemote();
      expect(api.remoteDataQueue.map(({ key }) => key)).toEqual(['ITEM_DATA__a']);
    });

    it('drops what was queued when switched off', async () => {
      const { api } = setUp();
      await api.setPromise('ITEM_DATA__a', note);
      api.setSyncEnabled(false);
      expect(api.remoteDataQueue).toEqual([]);
    });
  });

  it('removes from chrome.storage.sync only what the policy syncs', async () => {
    const { api, local } = setUp({
      ART_BOARD_ITEM__a: JSON.stringify({ id: 'a', extensionId: ExtensionId.TextNote }),
      ART_BOARD_ITEM__p: JSON.stringify({ id: 'p', extensionId: ExtensionId.Page }),
      ART_BOARD_ITEM__f: JSON.stringify({ id: 'f', extensionId: ExtensionId.Flow }),
      ITEM_DATA__p: JSON.stringify({ id: 'p', dataType: DataType.PAGE, empty: false }),
    });
    await api.removePromise('ART_BOARD_ITEM__p');
    await api.removePromise('ITEM_DATA__p');
    await api.removePromise(['ART_BOARD_ITEM__a', 'ART_BOARD_ITEM__f']);
    expect(local.records).toEqual({});
    expect(api.remoteDataQueue).toEqual([{ key: ['ART_BOARD_ITEM__a'], action: 'remove' }]);
  });

  it('says notes were synced when one is sent, not when only a list is, nor when a look finds nothing new', async () => {
    vi.useFakeTimers();
    const { api, local } = setUp({}, { drain: true });
    const status = () => parseSyncStatus(local.records[SYNC_STATUS_KEY]);
    await api.setPromise('_ART_BOARD_ITEM__IDS', ['a']);
    await vi.advanceTimersByTimeAsync(700 * 3);
    expect(status().at).toBeUndefined();

    await api.setPromise('ITEM_DATA__a', { id: 'a', dataType: DataType.MARKDOWN, data: 'Hi', empty: false });
    await vi.advanceTimersByTimeAsync(700 * 3);
    const sent = status().at;
    expect(sent).toBeTypeOf('number');

    // The profile holds nothing this device does not: the time stays the one of the last exchange.
    await vi.advanceTimersByTimeAsync(60_000);
    await api.syncRemoteToLocal();
    expect(status().at).toBe(sent);
  });

  it('pulls workspace records and deletion markers without losing different workspaces or notes', async () => {
    const { api, local, sync } = setUp({
      WORKSPACE__personal: JSON.stringify({
        id: 'personal',
        name: 'Personal',
        color: 'pink',
        icon: 'heart',
        modifiedDate: '2026-01-02T00:00:00.000Z',
      }),
    });
    const remote = { id: 'work', name: 'Work', color: 'blue', icon: 'work', modifiedDate: '2026-01-02T00:00:00.000Z' };
    sync.records.WORKSPACE__work = JSON.stringify(remote);
    await api.syncRemoteToLocal();
    expect(JSON.parse(local.records.WORKSPACE__work)).toMatchObject(remote);
    expect(JSON.parse(local.records.WORKSPACE__personal)).toMatchObject({ name: 'Personal' });

    const archived = { ...remote, deleted: true, modifiedDate: '2026-01-03T00:00:00.000Z' };
    sync.records.WORKSPACE__work = JSON.stringify(archived);
    await api.syncRemoteToLocal();
    expect(JSON.parse(local.records.WORKSPACE__work)).toMatchObject({ deleted: true });
    sync.records.WORKSPACE__work = JSON.stringify(remote);
    await api.syncRemoteToLocal();
    expect(JSON.parse(local.records.WORKSPACE__work)).toMatchObject({ deleted: true });
  });

  it('takes a note of the profile in once, when two passes are asked for at the same moment', async () => {
    const { api, local, sync } = setUp();
    sync.records['ART_BOARD_ITEM__r'] = JSON.stringify({
      id: 'r',
      boardId: 'defaultArtBoard',
      extensionId: ExtensionId.TextNote,
      modifiedDate: '2026-03-01T10:00:00.000Z',
    });
    // The board's pass and the first exchange, both at start-up.
    await Promise.all([api.syncRemoteToLocal(), api.syncRemoteToLocal()]);
    expect(JSON.parse(local.records['_ART_BOARD_ITEM__IDS'])).toEqual(['r']);
    expect(JSON.parse(local.records['_ART_BOARD__ART_BOARD_ITEM_IDS__defaultArtBoard'])).toEqual(['r']);
  });

  describe('a note brought back by Undo on another computer, under a new id', () => {
    const card = (id: string, more = {}) =>
      JSON.stringify({
        id,
        boardId: 'defaultArtBoard',
        extensionId: ExtensionId.TextNote,
        modifiedDate: at(1),
        ...more,
      });
    const text = (id: string, data: string, day: number, more = {}) =>
      JSON.stringify({ id, dataType: DataType.MARKDOWN, data, empty: false, modifiedDate: at(day), ...more });
    const at = (day: number) => `2026-03-0${day}T10:00:00.000Z`;
    /** This computer wrote the card last, so its copy of the deleted note is its own: it is not dropped for being gone. */
    const held = (data: string, day: number) =>
      setUp({
        ART_BOARD_ITEM__old: card('old', { trust: 'local' }),
        ITEM_DATA__old: text('old', data, day, { trust: 'local' }),
      });

    it('takes the place of the copy held here', async () => {
      const { api, local, sync } = held('Bring me back', 2);
      sync.records['ART_BOARD_ITEM__new'] = card('new', { replaces: ['older', 'old'] });
      sync.records['ITEM_DATA__new'] = text('new', 'Bring me back', 2);
      await api.syncRemoteToLocal();
      expect(Object.keys(local.records).filter((key) => key.endsWith('__old'))).toEqual([]);
      expect(JSON.parse(local.records['ITEM_DATA__new'])).toMatchObject({ data: 'Bring me back' });
    });

    it('takes its place too when the removals of its words and of its card come one after the other', async () => {
      const { api, local, sync } = held('Bring me back', 2);
      sync.records['ART_BOARD_ITEM__new'] = card('new', { replaces: ['old'] });
      sync.records['ITEM_DATA__new'] = text('new', 'Bring me back', 2);
      sync.records['ART_BOARD_ITEM__old'] = card('old');
      await api.syncRemoteToLocal();
      expect(local.records['ITEM_DATA__old']).toBeUndefined();
      delete sync.records['ART_BOARD_ITEM__old'];
      await api.syncRemoteToLocal();
      expect(local.records['ART_BOARD_ITEM__old']).toBeUndefined();
    });

    it('leaves a copy written in since, and one whose words have not come under the new id yet', async () => {
      const edited = held('Bring me back, and more', 3);
      edited.sync.records['ART_BOARD_ITEM__new'] = card('new', { replaces: ['old'] });
      edited.sync.records['ITEM_DATA__new'] = text('new', 'Bring me back', 2);
      await edited.api.syncRemoteToLocal();
      expect(JSON.parse(edited.local.records['ITEM_DATA__old'])).toMatchObject({ data: 'Bring me back, and more' });

      const early = held('Bring me back', 2);
      early.sync.records['ART_BOARD_ITEM__new'] = card('new', { replaces: ['old'] });
      await early.api.syncRemoteToLocal();
      expect(early.local.records['ITEM_DATA__old']).toBeDefined();
      expect(early.local.records['ART_BOARD_ITEM__old']).toBeDefined();
      early.sync.records['ITEM_DATA__new'] = text('new', 'Bring me back', 2);
      await early.api.syncRemoteToLocal();
      expect(early.local.records['ITEM_DATA__old']).toBeUndefined();
    });
  });

  it('keeps the old copy of a note brought back elsewhere when it is being written in here', async () => {
    const at = (day: number) => `2026-03-0${day}T10:00:00.000Z`;
    const text = (id: string, data: string, day: number) =>
      JSON.stringify({ id, dataType: DataType.MARKDOWN, data, empty: false, modifiedDate: at(day), trust: 'local' });
    const start = () => {
      const setup = setUp({
        ART_BOARD_ITEM__old: JSON.stringify({ id: 'old', extensionId: ExtensionId.TextNote, trust: 'local' }),
        ITEM_DATA__old: text('old', 'Words', 1),
      });
      setup.sync.records['ART_BOARD_ITEM__new'] = JSON.stringify({ id: 'new', replaces: ['old'], modifiedDate: at(1) });
      setup.sync.records['ITEM_DATA__new'] = text('new', 'Words', 1);
      return setup;
    };
    // Saved after the pass had read what is here.
    const saved = start();
    const read = saved.local.get.getMockImplementation()!;
    saved.local.get.mockImplementation(async (keys) => {
      const result = await read(keys);
      if (keys === null) {
        saved.local.records['ITEM_DATA__old'] = text('old', 'Words, and more', 2);
      }
      return result;
    });
    await saved.api.syncRemoteToLocal();
    expect(JSON.parse(saved.local.records['ITEM_DATA__old'])).toMatchObject({ data: 'Words, and more' });
    expect(saved.local.records['ART_BOARD_ITEM__old']).toBeDefined();

    // Typed a moment ago, and not saved yet.
    const typing = start();
    (typing.api as unknown as { storeSync: StoreSyncService }).storeSync.unsaved = (id) => id === 'old';
    await typing.api.syncRemoteToLocal();
    expect(typing.local.records['ITEM_DATA__old']).toBeDefined();
    expect(typing.local.records['ART_BOARD_ITEM__old']).toBeDefined();
  });

  describe('the card of a note too long for chrome.storage.sync', () => {
    const card = { id: 'a', boardId: 'defaultArtBoard', extensionId: ExtensionId.TextNote };
    const note = (data: string) => ({ id: 'a', dataType: DataType.MARKDOWN, data, empty: false });
    const queued = (api: ChromeStorageApi) => api.remoteDataQueue.map(({ key }) => key);

    it('waits here while the profile has nothing of the note, and goes up once the words fit', async () => {
      vi.useFakeTimers();
      const { api, local, sync } = setUp({}, { drain: true });
      await api.setPromise('ITEM_DATA__a', note('x'.repeat(9000)));
      await api.setPromise('ART_BOARD_ITEM__a', card);
      // Pinned, recoloured: still nothing to show there.
      await api.setPromise('ART_BOARD_ITEM__a', { ...card, starred: true });
      await vi.advanceTimersByTimeAsync(700 * 4);
      expect(sync.records).toEqual({});
      // Not a refusal: the sync status has nothing to say.
      expect(Object.keys(local.records).filter((key) => key.startsWith(SYNC_RETRY_PREFIX))).toEqual([]);

      // Another tab, later.
      const later = setUp(local.records, { drain: true });
      await later.api.setPromise('ITEM_DATA__a', note('Shorter'));
      await vi.advanceTimersByTimeAsync(700 * 4);
      expect(JSON.parse(later.sync.records['ITEM_DATA__a'])).toMatchObject({ data: 'Shorter' });
      expect(JSON.parse(later.sync.records['ART_BOARD_ITEM__a'])).toMatchObject({ starred: true });
      expect(Object.keys(local.records).filter((key) => key.startsWith('SYNC__'))).toEqual([]);
    });

    it('waits too when sync is switched on after', async () => {
      const { api } = setUp({}, { syncEnabled: false });
      await api.setPromise('ITEM_DATA__a', note('x'.repeat(9000)));
      await api.setPromise('ART_BOARD_ITEM__a', card);
      api.setSyncEnabled(true);
      await api.pushLocalToRemote();
      expect(queued(api)).toEqual([]);
    });

    it('goes up as before when the profile has an older copy that fitted', async () => {
      const { api, sync } = setUp();
      sync.records['ITEM_DATA__a'] = JSON.stringify(note('Shorter'));
      sync.records['ART_BOARD_ITEM__a'] = JSON.stringify(card);
      await api.setPromise('ITEM_DATA__a', note('x'.repeat(9000)));
      await api.setPromise('ART_BOARD_ITEM__a', { ...card, starred: true });
      expect(queued(api)).toEqual(['ART_BOARD_ITEM__a']);
    });

    it('is saved here all the same when the profile cannot be read, and is tried again', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const { api, local, sync } = setUp();
      await api.setPromise('ITEM_DATA__a', note('x'.repeat(9000)));
      sync.getKeys.mockRejectedValueOnce(new Error('Unavailable'));
      await api.setPromise('ART_BOARD_ITEM__a', card);
      expect(local.records['ART_BOARD_ITEM__a']).toBeDefined();
      expect(local.records[SYNC_RETRY_PREFIX + 'ART_BOARD_ITEM__a']).toBe('1');
      expect(queued(api)).toEqual([]);
    });

    it('is not sent when sync is switched off while its words are read', async () => {
      const { api, local } = setUp();
      const read = local.get.getMockImplementation()!;
      local.get.mockImplementation(async (keys) => {
        api.setSyncEnabled(false);
        return read(keys);
      });
      await api.setPromise('ART_BOARD_ITEM__a', card);
      expect(queued(api)).toEqual([]);
    });

    it('leaves nothing behind once the note is deleted', async () => {
      const { api, local } = setUp();
      await api.setPromise('ITEM_DATA__a', note('x'.repeat(9000)));
      await api.setPromise('ART_BOARD_ITEM__a', card);
      await api.removePromise('ART_BOARD_ITEM__a');
      await api.removePromise('ITEM_DATA__a');
      expect(local.records).toEqual({});
    });
  });

  describe('when the tab is left', () => {
    const note = (id: string) => ({ id, dataType: DataType.MARKDOWN, data: 'Hi', empty: false });

    function leavable(localRecords: Record<string, string> = {}) {
      const leave: (() => void)[] = [];
      vi.stubGlobal(
        'addEventListener',
        (type: string, listener: () => void) => type === 'pagehide' && leave.push(listener),
      );
      return { ...setUp(localRecords), leave: () => leave.forEach((listener) => listener()) };
    }

    it('sends all that still waits at once: the removals, then the records', async () => {
      const { api, sync, leave } = leavable({ ITEM_DATA__old: JSON.stringify(note('old')) });
      sync.records['ITEM_DATA__old'] = JSON.stringify(note('old'));
      await api.setPromise('ITEM_DATA__gone', note('gone'));
      await api.removePromise('ITEM_DATA__gone');
      await api.removePromise('ITEM_DATA__old');
      await api.setPromise('ITEM_DATA__new', note('new'));
      await api.setPromise('_ART_BOARD_ITEM__IDS', ['new']);
      leave();
      // Handed over before the page goes: nothing is awaited in between.
      expect(sync.remove).toHaveBeenCalledTimes(1);
      expect(sync.set).toHaveBeenCalledTimes(1);
      expect(api.remoteDataQueue).toEqual([]);
      await vi.waitFor(() =>
        expect(Object.keys(sync.records).sort()).toEqual(['ITEM_DATA__new', '_ART_BOARD_ITEM__IDS']),
      );
    });

    it('marks the records before they go, as the page may not hear that they were refused', async () => {
      const { api, local, sync, leave } = leavable();
      let answer!: () => void;
      sync.set.mockImplementationOnce(() => new Promise((resolve) => (answer = () => resolve(undefined))));
      await api.setPromise('ITEM_DATA__a', note('a'));
      leave();
      await vi.waitFor(() => expect(local.records[SYNC_RETRY_PREFIX + 'ITEM_DATA__a']).toBe('1'));
      answer();
      await vi.waitFor(() => expect(local.records[SYNC_RETRY_PREFIX + 'ITEM_DATA__a']).toBeUndefined());
    });

    it('marks what was refused, and sends nothing with sync off', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const { api, local, sync, leave } = leavable();
      sync.set.mockRejectedValueOnce(new Error('QUOTA_BYTES quota exceeded'));
      await api.setPromise('ITEM_DATA__a', note('a'));
      leave();
      await vi.waitFor(() => expect(local.records[SYNC_RETRY_PREFIX + 'ITEM_DATA__a']).toBe('1'));

      const off = leavable();
      await off.api.setPromise('ITEM_DATA__a', note('a'));
      off.api.setSyncEnabled(false);
      off.leave();
      expect(off.sync.set).not.toHaveBeenCalled();
    });
  });

  describe('a note added from the address bar (written by the background worker)', () => {
    /** What the worker writes in one go, and the change every open tab hears of. */
    async function added(setup: ReturnType<typeof setUp>) {
      const records = newNoteRecords(setup.local.records, 'buy milk', 'new', '2026-12-09T08:00:00.000Z');
      await setup.local.set(records);
      const changes = Object.fromEntries(Object.entries(records).map(([key, newValue]) => [key, { newValue }]));
      setup.listeners.forEach((listener) => listener(changes, 'local'));
    }

    it('is sent to chrome.storage.sync by a tab open then, with the board lists', async () => {
      const setup = setUp();
      await added(setup);
      await vi.waitFor(() =>
        expect(setup.api.remoteDataQueue.map(({ key }) => key).sort()).toEqual([
          'ART_BOARD_ITEM__new',
          'ITEM_DATA__new',
          '_ART_BOARD_ITEM__IDS',
          '_ART_BOARD__ART_BOARD_ITEM_IDS__defaultArtBoard',
        ]),
      );
      // Queued, not sent yet: a tab closed now leaves the markers for the next tab to send.
      expect(Object.keys(setup.local.records).filter((key) => key.startsWith(SYNC_RETRY_PREFIX))).toHaveLength(4);
    });

    it('keeps its markers until chrome.storage.sync took each record', async () => {
      vi.useFakeTimers();
      const setup = setUp({}, { drain: true });
      await added(setup);
      const markers = () => Object.keys(setup.local.records).filter((key) => key.startsWith(SYNC_RETRY_PREFIX));
      await vi.waitFor(() => expect(setup.api.remoteDataQueue.length + markers().length).toBeGreaterThan(0));
      await vi.advanceTimersByTimeAsync(700 * 6);
      expect(JSON.parse(setup.sync.records['ITEM_DATA__new'])).toMatchObject({ data: 'buy milk' });
      expect(markers()).toEqual([]);
    });

    it("goes to chrome.storage.sync as the tab's own: its echo is not taken for an edit made elsewhere", async () => {
      const setup = setUp();
      const storeSync = vi.fn();
      (setup.api as unknown as { storeSync: { sync: unknown } }).storeSync.sync = storeSync;
      await added(setup);
      await vi.waitFor(() => expect(setup.api.remoteDataQueue.length).toBe(4));
      const sent = setup.api.remoteDataQueue.find(({ key }) => key === 'ITEM_DATA__new')?.value as string;
      expect(JSON.parse(sent)).toMatchObject({ sourceId: 'tab', data: 'buy milk' });
      // The device keeps the worker's copy.
      expect(JSON.parse(setup.local.records['ITEM_DATA__new'])).toMatchObject({ sourceId: 'worker' });
      storeSync.mockClear();
      setup.listeners.forEach((listener) => listener({ ITEM_DATA__new: { newValue: sent } }, 'sync'));
      expect(storeSync).not.toHaveBeenCalled();
    });

    it('stays marked while sync is off', async () => {
      const setup = setUp({}, { syncEnabled: false });
      const records = newNoteRecords({}, 'buy milk', 'new', '2026-12-09T08:00:00.000Z');
      await setup.local.set(records);
      setup.listeners.forEach((listener) =>
        listener({ ITEM_DATA__new: { newValue: records['ITEM_DATA__new'] } }, 'local'),
      );
      expect(setup.api.remoteDataQueue).toEqual([]);
      expect(setup.local.records[SYNC_RETRY_PREFIX + 'ITEM_DATA__new']).toBe('1');
    });

    it('is not sent again for a note a tab writes', async () => {
      const setup = setUp();
      // The retry every tab runs once at start.
      await vi.waitFor(() => expect(setup.local.getKeys).toHaveBeenCalled());
      setup.local.getKeys.mockClear();
      setup.listeners.forEach((listener) =>
        listener({ ITEM_DATA__a: { newValue: JSON.stringify({ id: 'a', sourceId: 'other-tab' }) } }, 'local'),
      );
      expect(setup.local.getKeys).not.toHaveBeenCalled();
    });
  });

  describe('a note chrome.storage.sync refused (the area full)', () => {
    const note = (data: string) => ({ id: 'a', dataType: DataType.MARKDOWN, data, empty: false });
    const other = { ART_BOARD_ITEM__old: JSON.stringify({ id: 'old', extensionId: ExtensionId.TextNote }) };

    /** Write the note and let chrome.storage.sync refuse it. */
    async function refused(localRecords: Record<string, string> = {}) {
      vi.useFakeTimers();
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const setup = setUp(localRecords, { drain: true });
      setup.sync.set.mockRejectedValueOnce(new Error('QUOTA_BYTES quota exceeded'));
      await setup.api.setPromise('ITEM_DATA__a', note('Hi'));
      await vi.advanceTimersByTimeAsync(700);
      expect(setup.sync.records).toEqual({});
      expect(setup.local.records[SYNC_RETRY_PREFIX + 'ITEM_DATA__a']).toBe('1');
      return setup;
    }

    it('is sent again once a removal frees room', async () => {
      const { api, sync, local } = await refused(other);
      await api.removePromise('ART_BOARD_ITEM__old');
      await vi.advanceTimersByTimeAsync(700 * 3);
      expect(sync.remove).toHaveBeenCalledWith(['ART_BOARD_ITEM__old']);
      expect(JSON.parse(sync.records['ITEM_DATA__a'])).toMatchObject({ data: 'Hi' });
      expect(local.records[SYNC_RETRY_PREFIX + 'ITEM_DATA__a']).toBeUndefined();
      // Retries list keys only; they never read every stored record.
      expect(local.getKeys).toHaveBeenCalled();
      expect(local.get).not.toHaveBeenCalledWith(null);
    });

    it('is sent again when another device removes something from chrome.storage.sync', async () => {
      const { sync, listeners } = await refused();
      listeners.forEach((listener) => listener({ ITEM_DATA__gone: { oldValue: '{"id":"gone"}' } }, 'sync'));
      await vi.advanceTimersByTimeAsync(700 * 2);
      expect(JSON.parse(sync.records['ITEM_DATA__a'])).toMatchObject({ data: 'Hi' });
    });

    it('is sent again after a restart', async () => {
      const { local } = await refused();
      const restarted = setUp(local.records, { drain: true });
      await vi.advanceTimersByTimeAsync(700 * 2);
      expect(JSON.parse(restarted.sync.records['ITEM_DATA__a'])).toMatchObject({ data: 'Hi' });
    });

    it('is not sent again once deleted, even when the refusal comes after the deletion', async () => {
      vi.useFakeTimers();
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const { api, sync, local } = setUp({}, { drain: true });
      sync.set.mockRejectedValueOnce(new Error('QUOTA_BYTES quota exceeded'));
      await api.setPromise('ITEM_DATA__a', note('Hi'));
      // Deleted while its write is still queued: the refusal and the removal come after.
      await api.removePromise('ITEM_DATA__a');
      await vi.advanceTimersByTimeAsync(700 * 4);
      expect(sync.remove).toHaveBeenCalledWith(['ITEM_DATA__a']);
      expect(sync.set).toHaveBeenCalledTimes(1);
      expect(sync.records).toEqual({});
      // Nothing of the note is left: only the word that a write was refused.
      expect(Object.keys(local.records)).toEqual([SYNC_STATUS_KEY]);
    });

    it('says so in the sync status, until what was refused goes through', async () => {
      const { api, local } = await refused(other);
      const status = () => parseSyncStatus(local.records[SYNC_STATUS_KEY]);
      expect(status().error).toMatchObject({ kind: 'full', detail: 'QUOTA_BYTES quota exceeded' });
      // Room freed: the note is sent again, and with the queue empty and nothing refused, it is synced.
      await api.removePromise('ART_BOARD_ITEM__old');
      await vi.advanceTimersByTimeAsync(700 * 4);
      expect(status().error).toBeUndefined();
      expect(status().at).toBeTypeOf('number');
    });

    it('is not sent over a newer copy that came from the remote', async () => {
      const { api, sync } = await refused(other);
      // What syncRemoteToLocal writes when the remote copy is newer.
      await api.setPromise('ITEM_DATA__a', note('Newer, from another device'), 'remote', 'other-device');
      await api.removePromise('ART_BOARD_ITEM__old');
      await vi.advanceTimersByTimeAsync(700 * 3);
      expect(sync.set).toHaveBeenCalledTimes(1);
      expect(sync.records['ITEM_DATA__a']).toBeUndefined();
    });

    it('is marked by each tab on its own, so two tabs refused at once both retry', async () => {
      vi.useFakeTimers();
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const first = setUp({}, { drain: true });
      // A second tab over the same chrome.storage areas.
      const second = runInInjectionContext(
        Injector.create({
          providers: [
            { provide: INSTANCE_ID, useValue: 'other-tab' },
            { provide: StoreSyncService, useValue: { sync: () => undefined, unsaved: () => false } },
            { provide: SYNC_ENABLED, useValue: true },
          ],
        }),
        () => new ChromeStorageApi(),
      );
      first.sync.set.mockRejectedValueOnce(new Error('QUOTA_BYTES quota exceeded'));
      first.sync.set.mockRejectedValueOnce(new Error('QUOTA_BYTES quota exceeded'));
      // Reads take a moment, as they do across processes: the two tabs' refusals overlap.
      const read = first.local.get.getMockImplementation()!;
      first.local.get.mockImplementation(async (keys) => {
        await new Promise((resolve) => setTimeout(resolve, 10));
        return read(keys);
      });
      await Promise.all([
        first.api.setPromise('ITEM_DATA__a', note('From the first tab')),
        second.setPromise('ITEM_DATA__b', { ...note('From the second tab'), id: 'b' }),
      ]);
      await vi.advanceTimersByTimeAsync(700);
      expect(first.local.records[SYNC_RETRY_PREFIX + 'ITEM_DATA__a']).toBe('1');
      expect(first.local.records[SYNC_RETRY_PREFIX + 'ITEM_DATA__b']).toBe('1');
      // Both come back after a restart.
      const restarted = setUp(first.local.records, { drain: true });
      await vi.advanceTimersByTimeAsync(700 * 3);
      expect(Object.keys(restarted.sync.records).sort()).toEqual(['ITEM_DATA__a', 'ITEM_DATA__b']);
    });

    it('is replaced by a newer write of the note', async () => {
      const { api, sync } = await refused();
      await api.setPromise('ITEM_DATA__a', note('Hi again'));
      await vi.advanceTimersByTimeAsync(700 * 3);
      expect(JSON.parse(sync.records['ITEM_DATA__a'])).toMatchObject({ data: 'Hi again' });
      expect(sync.set).toHaveBeenCalledTimes(2);
    });
  });
});
