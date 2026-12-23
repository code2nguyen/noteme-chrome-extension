import { describe, expect, it } from 'vitest';

import { artBoardItemIdsKey } from '../services/storage-keys';
import { changesNothing } from './backup-merge';
import { previewRestore, restore } from './backup-restore';
import { backupOf, context, day, FakeDevice, note, PICTURE, restoreOn, workspace } from './backup-testing';

/** Restoring the same file again changes nothing, and says so. */
async function expectSettled(device: FakeDevice, file: Awaited<ReturnType<typeof backupOf>>): Promise<void> {
  const before = device.snapshot();
  expect(changesNothing(await previewRestore(device, file, context(day(25))))).toBe(true);
  await restoreOn(device, file, day(25));
  expect(device.snapshot()).toBe(before);
}

describe('restoring on an empty profile', () => {
  it('brings everything back: notes and their places, archive, pictures, plans, workspaces, settings', async () => {
    const from = new FakeDevice();
    from.chosen = { theme: 'dark' };
    from.images.set(PICTURE, new Blob(['pixels'], { type: 'image/png' }));
    await from.putWorkspace(workspace('work', 'Work'));
    await from.putPlans({ id: 'p', title: 'Dentist', date: '2026-02-01' });
    await from.put(
      note('a', `Lake ![](noteme-image:${PICTURE})`, day(2), { starred: true, workspaceId: 'work', colorIndex: 5 }),
      note('b', 'Old idea', day(3), { boardId: undefined, archivedDate: day(4) }),
    );
    const file = await backupOf(from);
    const to = new FakeDevice();
    const result = await restoreOn(to, file);

    expect(result).toMatchObject({ updated: [], archived: 0, plans: 1, images: 1, failedNotes: 0, failedImages: 0 });
    expect(result.added).toHaveLength(2);
    expect(await to.shown()).toEqual({ board: [from.text('a').data], archive: ['Old idea'] });
    const [lake, idea] = to.cards();
    expect(lake).toMatchObject({ starred: true, workspaceId: 'work', colorIndex: 5, gridPosition: { order: 4 } });
    expect(to.text(lake.id)).toMatchObject({ createdDate: day(1), modifiedDate: day(2) });
    expect(idea).toMatchObject({ archivedDate: day(4) });
    expect(await to.images.get(PICTURE)!.text()).toBe('pixels');
    expect(await to.get('PLAN__ITEMS')).toMatchObject({ items: [{ id: 'p', title: 'Dentist' }] });
    expect(await to.get('WORKSPACE__work')).toMatchObject({ name: 'Work' });
    expect(to.chosen).toEqual({ theme: 'dark' });
    await expectSettled(to, file);
  });

  it('gives a note a new id, and says which it had: a deleted id is never used again', async () => {
    const from = await new FakeDevice().put(note('a', 'Words', day(2), { replaces: ['before'] }));
    const to = new FakeDevice();
    await restoreOn(to, await backupOf(from));
    const [card] = to.cards();
    expect(card.id).toMatch(/^new-/);
    expect(card).toMatchObject({ replaces: ['a', 'before'], restoredFrom: { id: 'a', version: day(2) } });
  });

  it('never says a note takes the place of one that is here: other devices would drop that one', async () => {
    const from = await new FakeDevice().put(note('a'), note('b', 'Other', day(2), { replaces: ['a', 'before'] }));
    const file = await backupOf(from);
    const to = await new FakeDevice().put(note('a'));
    await restoreOn(to, file);
    expect(to.cards().map(({ replaces }) => replaces)).toEqual([undefined, ['b', 'before']]);
    await expectSettled(to, file);
  });

  it('writes a 2.x note in its own form', async () => {
    const data = { ops: [{ insert: 'eggs\n' }] };
    const from = new FakeDevice();
    await from.put({
      card: { id: 'old', boardId: 'defaultArtBoard' } as never,
      text: { id: 'old', dataType: 'delta', data, empty: false, createdDate: day(1), modifiedDate: day(1) } as never,
    });
    const file = await backupOf(from);
    const to = new FakeDevice();
    await restoreOn(to, file);
    expect(to.text(to.cards()[0].id)).toMatchObject({ dataType: 'delta', data });
    await expectSettled(to, file);
  });
});

describe('restoring over notes', () => {
  /** A device with a note, its backup, and what `change` did since. */
  async function since(change: (device: FakeDevice) => unknown) {
    const device = await new FakeDevice().put(note('a', 'As backed up', day(5)));
    const file = await backupOf(device);
    await change(device);
    return { device, file };
  }

  it('changes nothing when they are the same', async () => {
    const { device, file } = await since(() => undefined);
    await expectSettled(device, file);
  });

  it('keeps what was written after the backup', async () => {
    const { device, file } = await since((device) => device.write('a', 'Newer words', day(12)));
    expect(await previewRestore(device, file, context())).toMatchObject({ newer: 1, add: [], update: [] });
    await expectSettled(device, file);
    expect(device.text('a').data).toBe('Newer words');
  });

  it('puts the older versions of the backup in the Archive when asked, once', async () => {
    const { device, file } = await since((device) => device.write('a', 'Emptied by mistake', day(12)));
    const older = { ...context(), keepOlder: true };
    expect(await previewRestore(device, file, older)).toMatchObject({ newer: 0, update: [], add: [{}] });
    expect(await restore(device, file, older)).toMatchObject({ archived: 1, updated: [], added: [] });
    expect(await device.shown()).toEqual({ board: ['Emptied by mistake'], archive: ['As backed up'] });
    expect(changesNothing(await previewRestore(device, file, older))).toBe(true);
    await expectSettled(device, file);
  });

  it('offers the words of a note it brought back once, and that lost them since', async () => {
    const file = await backupOf(await new FakeDevice().put(note('a', 'As backed up', day(5))));
    const to = new FakeDevice();
    await restoreOn(to, file);
    to.write(to.cards()[0].id, 'Emptied by mistake', day(22));
    await restore(to, file, { ...context(day(23)), keepOlder: true });
    expect(await to.shown()).toEqual({ board: ['Emptied by mistake'], archive: ['As backed up'] });
  });

  it('puts no blank version in the Archive', async () => {
    const device = await new FakeDevice().put(note('a', ' <br>', day(5)));
    const file = await backupOf(device);
    device.write('a', 'Written again', day(12));
    const plan = await previewRestore(device, file, { ...context(), keepOlder: true });
    expect(plan).toMatchObject({ newer: 1, add: [], update: [] });
  });

  it('leaves no card silent, which the other tabs would not take', async () => {
    const { device, file } = await since(async (device) => {
      device.write('a', 'Older words', day(2));
      await device.set('ART_BOARD_ITEM__a', { ...note('a').card, silent: true });
    });
    expect(await restoreOn(device, file)).toMatchObject({ updated: [{ id: 'a' }], archived: 1 });
    expect(device.cards().map(({ silent }) => silent)).toEqual([false, false]);
  });

  it('keeps words typed and not saved yet', async () => {
    const { device, file } = await since((device) => {
      device.write('a', 'Older words', day(2));
      device.typed.set('a', { data: 'Being typed', modifiedDate: day(20) });
    });
    const plan = await previewRestore(device, file, context());
    expect(plan).toMatchObject({ newer: 1, update: [] });
  });

  it('leaves the place, pin and colour a note has here', async () => {
    const { device, file } = await since((device) =>
      device.set('ART_BOARD_ITEM__a', note('a', '', day(12), { colorIndex: 1, boardId: undefined }).card),
    );
    await expectSettled(device, file);
  });

  it('brings back a note deleted since, once', async () => {
    const { device, file } = await since((device) => device.delete('a'));
    await restoreOn(device, file);
    expect((await device.shown()).board).toEqual(['As backed up']);
    await expectSettled(device, file);
    // Deleted again, it comes back again, under an id of its own again.
    const [{ id }] = device.cards();
    await device.delete(id);
    await restoreOn(device, file);
    expect(device.cards()).toHaveLength(1);
    expect(device.cards()[0].id).not.toBe(id);
  });

  it('does not bring back a second time a note its owner brought back with Undo', async () => {
    const { device, file } = await since(async (device) => {
      await device.delete('a');
      await device.put(note('b', 'As backed up', day(5), { replaces: ['a'] }));
    });
    await expectSettled(device, file);
  });

  it('takes the newer version of the backup, and keeps the one here in the Archive', async () => {
    const { device, file } = await since((device) => device.write('a', 'Other words', day(3)));
    const result = await restoreOn(device, file);
    expect(result).toMatchObject({ added: [], updated: [{}], archived: 1 });
    expect(await device.shown()).toEqual({ board: ['As backed up'], archive: ['Other words'] });
    // On no other device does the copy take the place of the note.
    expect(device.cards().every(({ replaces }) => !replaces)).toBe(true);
    await expectSettled(device, file);
  });

  it('keeps both of two versions written at the same moment', async () => {
    const { device, file } = await since((device) => device.write('a', 'Other words', day(5)));
    await restoreOn(device, file);
    expect(await device.shown()).toEqual({ board: ['Other words'], archive: ['As backed up'] });
    await expectSettled(device, file);
  });

  it('puts back a picture that is missing here, without touching the note', async () => {
    const from = await new FakeDevice().put(note('a', `![](noteme-image:${PICTURE})`));
    from.images.set(PICTURE, new Blob(['pixels'], { type: 'image/png' }));
    const file = await backupOf(from);
    from.images.clear();
    expect(await restoreOn(from, file)).toMatchObject({ images: 1, updated: [], added: [] });
    await expectSettled(from, file);
  });

  it('leaves a picture that is here as it is', async () => {
    const { device } = await since((device) => device.write('a', `![](noteme-image:${PICTURE})`, day(5)));
    device.images.set(PICTURE, new Blob(['from the file'], { type: 'image/png' }));
    const file = await backupOf(device);
    device.images.set(PICTURE, new Blob(['from here'], { type: 'image/png' }));
    await restoreOn(device, file);
    expect(await device.images.get(PICTURE)!.text()).toBe('from here');
  });
});

describe('carrying notes from one computer to another and back', () => {
  /** The note written on one computer, and restored on another. */
  async function twoComputers() {
    const first = await new FakeDevice().put(note('a', 'One', day(2)));
    const second = new FakeDevice();
    await restoreOn(second, await backupOf(first));
    return { first, second, id: second.cards()[0].id };
  }

  it('takes the newer words, with no copy when nothing was written on the other side', async () => {
    const { first, second, id } = await twoComputers();
    first.write('a', 'Two', day(6));
    expect(await restoreOn(second, await backupOf(first))).toMatchObject({ updated: [{}], archived: 0, added: [] });
    expect(await second.shown()).toEqual({ board: ['Two'], archive: [] });
    second.write(id, 'Three', day(8));
    const file = await backupOf(second);
    expect(await restoreOn(first, file)).toMatchObject({ updated: [{}], archived: 0, added: [] });
    expect(await first.shown()).toEqual({ board: ['Three'], archive: [] });
    await expectSettled(first, file);
    await expectSettled(second, await backupOf(first));
  });

  it('keeps both when both were written in: the newer is the note, the other is in the Archive', async () => {
    const { first, second, id } = await twoComputers();
    first.write('a', 'First computer', day(6));
    second.write(id, 'Second computer', day(8));
    const [fromFirst, fromSecond] = [await backupOf(first), await backupOf(second)];
    await restoreOn(second, fromFirst);
    expect(await second.shown()).toEqual({ board: ['Second computer'], archive: ['First computer'] });
    await restoreOn(first, fromSecond);
    expect(await first.shown()).toEqual({ board: ['Second computer'], archive: ['First computer'] });
    await expectSettled(second, fromFirst);
    await expectSettled(first, fromSecond);
  });
});

describe('workspaces and plans', () => {
  it('puts the notes of a workspace deleted since in a new one, and those of a namesake in it', async () => {
    const from = await new FakeDevice().put(
      note('a', 'Work', day(2), { workspaceId: 'work' }),
      note('b', 'Home', day(2), { workspaceId: 'home' }),
    );
    await from.putWorkspace(workspace('work', 'Work'));
    await from.putWorkspace(workspace('home', 'Home'));
    await from.putWorkspace(workspace('empty', 'Empty'));
    const file = await backupOf(from);
    const to = new FakeDevice();
    await to.putWorkspace(workspace('work', 'Work', { deleted: true, modifiedDate: day(8) }));
    await to.putWorkspace(workspace('empty', 'Empty', { deleted: true, modifiedDate: day(8) }));
    await to.putWorkspace(workspace('mine', 'home'));
    await restoreOn(to, file);
    const [work, home] = to.cards();
    expect(work.workspaceId).toMatch(/^new-/);
    expect(await to.get(`WORKSPACE__${work.workspaceId}`)).toMatchObject({ name: 'Work' });
    expect(home.workspaceId).toBe('mine');
    expect(await to.get('WORKSPACE__work')).toMatchObject({ deleted: true });
    expect([...to.records.keys()].filter((key) => key.startsWith('WORKSPACE__'))).toHaveLength(4);
    await expectSettled(to, file);
  });

  it('takes the newer names of the workspaces, in whatever order the file has them', async () => {
    const from = await new FakeDevice().put(note('n', 'At work', day(2), { workspaceId: 'new' }));
    // One made since, with a name given up by another, which took that of a third.
    await from.putWorkspace(workspace('new', 'Work', { modifiedDate: day(8) }));
    await from.putWorkspace(workspace('a', 'Home', { modifiedDate: day(8) }));
    await from.putWorkspace(workspace('b', 'Garden', { modifiedDate: day(8) }));
    const file = await backupOf(from);
    const to = new FakeDevice();
    await to.putWorkspace(workspace('a', 'Work'));
    await to.putWorkspace(workspace('b', 'Home'));
    expect(await previewRestore(to, file, context())).toMatchObject({ workspacesChanged: 2 });
    await restoreOn(to, file);
    expect(await to.get('WORKSPACE__a')).toMatchObject({ name: 'Home' });
    expect(await to.get('WORKSPACE__b')).toMatchObject({ name: 'Garden' });
    expect(await to.get('WORKSPACE__new')).toMatchObject({ name: 'Work' });
    expect(to.cards()[0].workspaceId).toBe('new');
    await expectSettled(to, file);
  });

  it('leaves a workspace as it is when another one here has its newer name', async () => {
    const from = new FakeDevice();
    await from.putWorkspace(workspace('a', 'Home', { modifiedDate: day(8) }));
    await from.putWorkspace(workspace('default', 'home', { modifiedDate: day(8) }));
    const file = await backupOf(from);
    const to = new FakeDevice();
    await to.putWorkspace(workspace('a', 'Work'));
    await to.putWorkspace(workspace('mine', 'Home'));
    await expectSettled(to, file);
  });

  it('adds the plans that are missing, and leaves the ones here as they are', async () => {
    const from = new FakeDevice();
    await from.putPlans(
      { id: 'p', title: 'Dentist', date: '2026-02-01' },
      { id: 'q', title: 'Run', date: '2026-02-02' },
    );
    const file = await backupOf(from);
    await from.putPlans({ id: 'r', title: 'New', date: '2026-02-03' }, { id: 'p', title: 'Moved', date: '2026-02-09' });
    await restoreOn(from, file);
    const { items } = (await from.get('PLAN__ITEMS')) as { items: { title: string }[] };
    expect(items.map(({ title }) => title)).toEqual(['New', 'Moved', 'Run']);
    await expectSettled(from, file);
  });

  it('leaves the settings chosen here', async () => {
    const from = new FakeDevice();
    from.chosen = { theme: 'dark' };
    const to = new FakeDevice();
    to.chosen = { theme: 'light' };
    await restoreOn(to, await backupOf(from));
    expect(to.chosen).toEqual({ theme: 'light' });
  });
});

describe('a restore that does not go through whole', () => {
  const full = () => {
    throw new DOMException('No room', 'QuotaExceededError');
  };
  const sixty = () => new FakeDevice().put(...Array.from({ length: 60 }, (_, index) => note(`n${index}`)));

  /** Every card has its words and is on the lists, and nothing else is left. */
  async function expectWhole(device: FakeDevice): Promise<void> {
    const ids = device.cards().map(({ id }) => id);
    expect([...((await device.get(artBoardItemIdsKey())) as string[])].sort()).toEqual([...ids].sort());
    const texts = [...device.records.keys()].filter((key) => key.startsWith('ITEM_DATA__'));
    expect(texts.sort()).toEqual(ids.map((id) => `ITEM_DATA__${id}`).sort());
  }

  for (const prefix of ['ITEM_DATA__', 'ART_BOARD_ITEM__', '_ART_BOARD_ITEM__IDS', '_ART_BOARD__']) {
    it(`says what is missing, leaves no broken note, and is completed by a second one (${prefix})`, async () => {
      const file = await backupOf(await sixty());
      const to = await new FakeDevice().put(note('mine', 'Mine'));
      let writes = 0;
      to.onSet = (key) => {
        if (key.startsWith(prefix) && ++writes > (prefix.startsWith('_') ? 1 : 30)) full();
      };
      const result = await restoreOn(to, file);
      expect(result.full).toBe(true);
      expect(result.added.length + result.failedNotes).toBe(60);
      expect(result.added.length).toBeGreaterThan(0);
      expect(result.failedNotes).toBeGreaterThan(0);
      expect(to.cards()).toHaveLength(1 + result.added.length);
      await expectWhole(to);

      to.onSet = () => undefined;
      expect((await restoreOn(to, file)).added).toHaveLength(result.failedNotes);
      expect(to.cards()).toHaveLength(61);
      await expectWhole(to);
      await expectSettled(to, file);
    });
  }

  it('brings the words back when a picture cannot be, and the picture the next time', async () => {
    const from = await new FakeDevice().put(note('a', `![](noteme-image:${PICTURE})`));
    from.images.set(PICTURE, new Blob(['pixels'], { type: 'image/png' }));
    const file = await backupOf(from);
    const to = new FakeDevice();
    to.onImage = full;
    expect(await restoreOn(to, file)).toMatchObject({ failedImages: 1, failedNotes: 0, images: 0, full: true });
    to.onImage = () => undefined;
    expect(await restoreOn(to, file)).toMatchObject({ failedImages: 0, images: 1, added: [] });
  });

  it('never takes the place of words it could not keep', async () => {
    const device = await new FakeDevice().put(note('a', 'In the backup', day(5)));
    const file = await backupOf(device);
    device.write('a', 'Only here', day(3));
    device.onSet = (key) => {
      if (key.startsWith('ITEM_DATA__new')) full();
    };
    expect(await restoreOn(device, file)).toMatchObject({ updated: [], archived: 0, failedNotes: 1 });
    expect(await device.shown()).toEqual({ board: ['Only here'], archive: [] });
    // Kept, but the note itself could not be written: the next time does not keep them twice.
    device.onSet = (key) => {
      if (key === 'ITEM_DATA__a') full();
    };
    expect(await restoreOn(device, file)).toMatchObject({ updated: [], archived: 1, failedNotes: 1 });
    device.onSet = () => undefined;
    expect(await restoreOn(device, file)).toMatchObject({ updated: [{}], archived: 0, failedNotes: 0 });
    expect(await device.shown()).toEqual({ board: ['In the backup'], archive: ['Only here'] });
  });

  it('puts the backup’s version in the Archive when the note is written in meanwhile', async () => {
    const device = await new FakeDevice().put(note('a', 'In the backup', day(5)));
    const file = await backupOf(device);
    device.write('a', 'Only here', day(3));
    // After the plan is made, before the note is written.
    const withLists = device.withLists;
    device.withLists = (change) => {
      device.write('a', 'Written meanwhile', day(20));
      return withLists(change);
    };
    expect(await restoreOn(device, file)).toMatchObject({ updated: [], archived: 1, failedNotes: 0 });
    expect(await device.shown()).toEqual({ board: ['Written meanwhile'], archive: ['In the backup'] });
  });

  it('adds the plans to those stored at that moment, with nobody else changing them', async () => {
    const from = new FakeDevice();
    await from.putPlans({ id: 'p', title: 'Dentist', date: '2026-02-03' });
    const to = new FakeDevice();
    // Another tab has the lock first.
    const withPlans = to.withPlans;
    to.withPlans = async (change) => {
      await to.putPlans({ id: 'q', title: 'Gym', date: '2026-02-04' });
      return withPlans(change);
    };
    expect(await restoreOn(to, await backupOf(from))).toMatchObject({ plans: 1, failedOthers: 0 });
    expect(await to.get('PLAN__ITEMS')).toMatchObject({ items: [{ id: 'q' }, { id: 'p' }] });
  });

  it('puts back on the board the notes an interrupted restore left off the lists', async () => {
    const file = await backupOf(await sixty());
    const to = new FakeDevice();
    await restoreOn(to, file);
    // As a tab closed before the last lists were written leaves them.
    for (const key of ['_ART_BOARD_ITEM__IDS', '_ART_BOARD__ART_BOARD_ITEM_IDS__defaultArtBoard']) {
      await to.set(key, ((await to.get(key)) as string[]).slice(0, 50));
    }
    expect((await to.shown()).board).toHaveLength(50);
    const plan = await previewRestore(to, file, context());
    expect([plan.same, plan.relist.length]).toEqual([50, 10]);
    to.told.length = 0;
    expect((await restoreOn(to, file)).added).toHaveLength(10);
    // The tab that restores them shows them.
    expect(to.told).toHaveLength(10);
    expect((await to.shown()).board).toHaveLength(60);
    expect(to.cards()).toHaveLength(60);
    await expectSettled(to, file);
  });
});
