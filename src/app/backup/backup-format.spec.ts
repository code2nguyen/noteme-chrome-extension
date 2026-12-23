import { describe, expect, it } from 'vitest';

import { DataType } from '../store/models/data-type';
import { BACKUP_VERSION, BackupRefusedError, readBackup } from './backup-format';
import { backUp } from './backup-restore';
import { backupOf, day, FakeDevice, fileOf, note, PICTURE, workspace } from './backup-testing';

const header = { format: 'noteme-backup', version: BACKUP_VERSION, created: day(10) };
const record = (id: string, card: object = {}, text: object = {}) => {
  const made = note(id);
  return { type: 'note', card: { ...made.card, ...card }, text: { ...made.text, ...text } };
};
const refusal = (file: Blob) =>
  readBackup(file).then(
    () => 'read',
    (error: unknown) => (error instanceof BackupRefusedError ? error.reason : String(error)),
  );
const image = (id: string, mime = 'image/png', data = btoa('pixels')) => ({ type: 'image', id, mime, data });

describe('a backup, written and read', () => {
  it('has the notes as stored, 2.x ones included, without what belongs to the device', async () => {
    const device = new FakeDevice();
    const delta = { ops: [{ insert: 'eggs\n', attributes: { list: 'checked' } }] };
    const old = {
      card: { id: 'old', boardId: 'defaultArtBoard', element: 'ntm-text-note-element', properties: {} },
      text: { id: 'old', dataType: 'delta', data: delta, empty: false, modifiedDate: day(1), createdDate: day(1) },
    };
    await device.put(old as never, note('archived', 'Kept', day(3), { boardId: undefined, starred: true }));
    const file = await backupOf(device);
    expect(file).toMatchObject({ version: 1, created: day(10), damaged: 0, cut: false });
    expect(file.notes[0].text).toEqual(old.text);
    expect(file.notes[0].card).toEqual({ ...old.card, modifiedDate: day(1) });
    expect(file.notes[1].card).toEqual({ ...note('archived', '', day(3)).card, boardId: undefined, starred: true });
  });

  it('has what is typed and not saved yet, and leaves out a note nothing was written in', async () => {
    const device = new FakeDevice();
    await device.put(note('saved'), { card: note('typed').card }, { card: note('blank').card });
    device.typed.set('saved', { data: 'Words of saved, and more', modifiedDate: day(9) });
    device.typed.set('typed', { data: 'First words', dataType: DataType.MARKDOWN, modifiedDate: day(9) });
    const { notes } = await backupOf(device);
    expect(notes.map(({ text }) => text.data)).toEqual(['Words of saved, and more', 'First words']);
  });

  it('has the pictures its notes show, byte for byte, and says which are not on the device', async () => {
    const device = new FakeDevice();
    const elsewhere = PICTURE.replace('0b', '1b');
    await device.put(note('a', `![](noteme-image:${PICTURE}) ![](noteme-image:${elsewhere})`));
    const bytes = Uint8Array.from({ length: 100_000 }, (_, index) => index % 256);
    device.images.set(PICTURE, new Blob([bytes], { type: 'image/webp' }));
    device.images.set(PICTURE.replace('0b', '2b'), new Blob(['cut from a note']));
    const made = await backUp(device, { created: day(10) });
    expect(made).toMatchObject({ images: 1, missingImages: 1 });
    const { images } = await readBackup(made.file);
    expect([...images.keys()]).toEqual([PICTURE]);
    expect(images.get(PICTURE)!.type).toBe('image/webp');
    expect(new Uint8Array(await images.get(PICTURE)!.arrayBuffer())).toEqual(bytes);
  });

  it('has the plans, the settings, and the workspaces that were not deleted', async () => {
    const device = new FakeDevice();
    device.chosen = { theme: 'dark' };
    await device.putPlans({ id: 'p', title: 'Dentist', date: '2026-02-01', start: '09:00', end: '10:00' });
    await device.putWorkspace(workspace('work', 'Work'));
    await device.putWorkspace(workspace('gone', 'Gone', { deleted: true }));
    const file = await backupOf(device);
    expect(file.plans).toEqual([{ id: 'p', title: 'Dentist', date: '2026-02-01', start: '09:00', end: '10:00' }]);
    expect(file.settings).toEqual({ theme: 'dark' });
    expect(file.workspaces.map(({ name }) => name)).toEqual(['Work']);
  });

  it('is packed, and is read unpacked too', async () => {
    const device = await new FakeDevice().put(note('a', 'word '.repeat(5000)));
    const { file } = await backUp(device, { created: day(10) });
    expect(file.size).toBeLessThan(2000);
    const text = await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text();
    expect((await readBackup(new Blob([text]))).notes).toHaveLength(1);
  });
});

describe('a file that is not a sound backup', () => {
  it('is refused when it is something else', async () => {
    expect(await refusal(new Blob([]))).toBe('unknown');
    expect(await refusal(new Blob(['%PDF-1.7\n…']))).toBe('unknown');
    expect(await refusal(new Blob([new Uint8Array([0x1f, 0x8b, 1, 2, 3])]))).toBe('unknown');
    expect(await refusal(fileOf([header]))).toBe('unknown');
    expect(await refusal(fileOf({ ...header, version: '1' }))).toBe('unknown');
    expect(await refusal(fileOf(record('a')))).toBe('unknown');
  });

  it('is refused when a newer Noteme made it', async () => {
    expect(await refusal(fileOf({ ...header, version: BACKUP_VERSION + 1 }, record('a')))).toBe('newer');
  });

  it('gives the notes around a damaged one', async () => {
    const file = await readBackup(
      fileOf(header, record('a'), '{"type":"note","card":{"id":', record('b'), '', { type: 'end', records: 4 }),
    );
    expect(file.notes.map(({ card }) => card.id)).toEqual(['a', 'b']);
    expect(file).toMatchObject({ damaged: 2, cut: false });
  });

  it('gives what comes before a cut', async () => {
    const device = new FakeDevice();
    // Words that do not pack, so the cut falls in the middle of the notes.
    const noise = () => Array.from({ length: 400 }, () => crypto.randomUUID()).join('');
    await device.put(...Array.from({ length: 40 }, (_, index) => note(`n${index}`, noise())));
    const { file } = await backUp(device, { created: day(10) });
    const cut = await readBackup(file.slice(0, file.size / 2));
    expect(cut.cut).toBe(true);
    expect(cut.notes.length).toBeGreaterThan(5);
    expect(cut.notes.length).toBeLessThan(40);
    expect((await readBackup(fileOf(header, record('a')))).cut).toBe(true);
  });

  it('leaves out the records that are not what they say', async () => {
    const wrong = [
      null,
      [],
      { type: 'other' },
      { type: 'note', card: note('a').card },
      record('', { id: '' }, { id: '' }),
      record('two', { id: 'one' }),
      record('kind', {}, { dataType: 'script' }),
      record('object', {}, { data: { ops: [] } }),
      { type: 'plan', plan: { id: 'p', title: 'No day', date: '2026-02-31' } },
      { type: 'workspace', workspace: { id: 'w', modifiedDate: day(1) } },
      { type: 'settings', settings: 'dark' },
      image('not-an-id'),
      image(PICTURE, 'text/html'),
      image(PICTURE, 'image/png', '***'),
      image(PICTURE, 'image/png', 'A'.repeat(15 * 1024 * 1024)),
    ];
    const file = await readBackup(fileOf(header, ...wrong, record('good'), { type: 'end', records: 16 }));
    expect(file).toMatchObject({ damaged: wrong.length, cut: false, plans: [], workspaces: [] });
    expect(file.notes.map(({ card }) => card.id)).toEqual(['good']);
  });

  it('does without the fields the app could not use, and keeps the ones it does not know', async () => {
    const card = {
      properties: null,
      gridPosition: { order: 'first', rows: 1e9 },
      starred: 'yes',
      colorIndex: '3',
      workspaceId: {},
      boardId: 'elsewhere',
      replaces: [1],
      modifiedDate: '2199-01-01T00:00:00.000Z',
      sourceId: 'tab',
      from2x: 'kept',
    };
    const text = { properties: { title: 5, tags: 'a', tocCollapsed: true }, modifiedDate: 'soon', from2x: 'kept' };
    const [read] = (await readBackup(fileOf(header, record('a', card, text)))).notes;
    expect(read.card).toEqual({
      id: 'a',
      extensionId: 'ntm-text-note-element',
      boardId: 'defaultArtBoard',
      properties: {},
      modifiedDate: day(1),
      from2x: 'kept',
    });
    expect(read.text).toMatchObject({ properties: { tocCollapsed: true }, modifiedDate: day(1), from2x: 'kept' });
  });

  it('keeps the first of two records with the same id, and only the pictures the notes show', async () => {
    const file = await readBackup(
      fileOf(header, record('a', {}, { data: 'First' }), record('a', {}, { data: 'Second' }), image(PICTURE)),
    );
    expect(file.notes.map(({ text }) => text.data)).toEqual(['First']);
    expect(file.damaged).toBe(1);
    expect(file.images.size).toBe(0);
  });

  it('keeps the place and width of a card as tall as its content, stored as 0 rows', async () => {
    const gridPosition = { order: 5, rows: 0, screenColumns: { Large: 6, Medium: 6, Small: 3, XSmall: 1 } };
    const [read] = (await readBackup(fileOf(header, record('a', { extensionId: 'ntm-sheet', gridPosition })))).notes;
    expect(read.card.gridPosition).toEqual(gridPosition);
    // No other kind can be 0 rows high.
    const [text] = (await readBackup(fileOf(header, record('a', { gridPosition })))).notes;
    expect(text.card.gridPosition).toBeUndefined();
  });

  it('is refused when it unpacks to more than it may, in pictures or in lines that are no record', async () => {
    const pictures = [PICTURE, PICTURE.replace('0b', '1c')].map((id) => ({ ...image(id), data: 'A'.repeat(4000) }));
    const refusal = (file: Blob) =>
      readBackup(file, 6000).then(
        () => 'read',
        ({ reason }) => reason,
      );
    expect(await refusal(fileOf(header, ...pictures.slice(1)))).toBe('read');
    expect(await refusal(fileOf(header, ...pictures))).toBe('size');
    expect(await refusal(fileOf(header, 'x'.repeat(7000)))).toBe('size');
    expect(await refusal(fileOf(header, '\n'.repeat(7000)))).toBe('size');
  });

  it('reads a record with a field named as what every object has', async () => {
    const line = JSON.stringify(record('a')).replace('"card":{', '"card":{"__proto__":1,"toString":2,');
    expect((await readBackup(fileOf(header, line))).notes.map(({ card }) => card.id)).toEqual(['a']);
  });

  it('leaves out a line longer than any record', async () => {
    const chunk = new Blob(['x'.repeat(1024 * 1024)]);
    const long = new Blob([
      fileOf(header),
      '\n',
      ...Array.from({ length: 40 }, () => chunk),
      '\n',
      fileOf(record('a')),
    ]);
    const file = await readBackup(long);
    expect(file.notes).toHaveLength(1);
    expect(file.damaged).toBe(1);
  });
});
