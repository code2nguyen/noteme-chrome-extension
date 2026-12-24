import { type BrowserContext, chromium, expect, type Locator, type Page, test as base } from '@playwright/test';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import {
  archivePreview,
  card,
  focusedTag,
  mockPhotoSources,
  newNote,
  newPage,
  notepadSurface,
  openBoard,
  openBackup,
  pickBackup,
  restoreBackup,
  saveBackup,
  pageSurface,
  shot,
  toast,
  undo,
} from './helpers';
import { NEWS } from '../src/app/whats-new/news';

/** In an error a test makes on purpose, which Noteme rightly logs. */
const MEANT_TO_FAIL = 'meant to fail';

// The unpacked Manifest V3 build in Chromium, with the real chrome.storage.local and chrome.storage.sync.
const test = base.extend<{ context: BrowserContext; newTab: () => Promise<Page>; readsPages: boolean }>({
  /**
   * Whether the extension may read example.com. A click in Chrome's own menu lets it read the tab (activeTab), which
   * Playwright cannot do: these tests load a copy of the build that has the site in its manifest, and nothing else
   * changed. The build as it is stands for a page Chrome does not let it read.
   */
  readsPages: [false, { option: true }],
  context: async ({ readsPages }, use) => {
    let extension = join(import.meta.dirname, '..', 'dist', 'noteme-chrome-extension');
    if (readsPages) {
      const copy = mkdtempSync(join(tmpdir(), 'noteme-build-'));
      cpSync(extension, copy, { recursive: true });
      extension = copy;
      const manifest = JSON.parse(readFileSync(join(copy, 'manifest.json'), 'utf8')) as object;
      writeFileSync(
        join(copy, 'manifest.json'),
        JSON.stringify({ ...manifest, host_permissions: ['https://example.com/*'] }),
      );
    }
    const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'noteme-')), {
      executablePath: process.env['CHROMIUM_PATH'] || undefined,
      // Playwright's default headless shell cannot load extensions; the full Chromium build in new headless mode can.
      channel: process.env['CHROMIUM_PATH'] ? undefined : 'chromium',
      headless: true,
      viewport: { width: 1440, height: 900 },
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
    });
    await mockPhotoSources(context);
    await use(context);
    await context.close();
  },
  newTab: async ({ context }, use) => {
    const errors: string[] = [];
    await use(async () => {
      const page = await context.newPage();
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        // The browser says every request to Google that fails, and some are meant to.
        const isGoogle = message.location().url.startsWith('https://www.googleapis.com/');
        if (message.type() === 'error' && !isGoogle && !message.text().includes(MEANT_TO_FAIL))
          errors.push(message.text());
      });
      // The extension overrides the new tab page.
      await page.goto('chrome://newtab');
      await expect(page).toHaveTitle('Noteme');
      return page;
    });
    expect(errors, 'errors in the extension pages').toEqual([]);
  },
});

/** chrome.storage holds every record as a JSON string, as 2.x wrote it. */
function seed(page: Page, area: 'local' | 'sync', records: Record<string, unknown>): Promise<void> {
  return page.evaluate(
    ([area, records]) =>
      chrome.storage[area as 'local' | 'sync'].set(
        Object.fromEntries(Object.entries(records).map(([key, value]) => [key, JSON.stringify(value)])),
      ),
    [area, records] as const,
  );
}

async function stored(page: Page, area: 'local' | 'sync', key: string) {
  const value = await page.evaluate(([area, key]) => chrome.storage[area as 'local' | 'sync'].get(key), [area, key]);
  const raw = (value as Record<string, string>)[key];
  return raw ? JSON.parse(raw) : undefined;
}

/** Sync is on unless switched off in Settings: put the switch where the test wants it. */
async function setSync(page: Page, on: boolean): Promise<void> {
  await page.goto(page.url().split('#')[0] + '#/?settings=1');
  const control = page.locator('ntm-settings-panel').getByRole('switch', { name: 'Sync with your Chrome profile' });
  await expect(control).toBeVisible();
  if ((await control.evaluate((element) => (element as HTMLInputElement).checked)) !== on) {
    await control.click();
  }
  await expect(control).toHaveJSProperty('checked', on);
  await page.keyboard.press('Escape');
  // Closed for good: the sheet leaves the URL once it has closed, which would close one opened again meanwhile.
  await expect(page).not.toHaveURL(/settings=1/);
}

const board = (ids: string[]) => ({
  _ART_BOARD__ART_BOARD_ITEM_IDS__defaultArtBoard: ids,
  _ART_BOARD_ITEM__IDS: ids,
});

const dates = { createdDate: '2021-03-01T10:00:00.000Z', modifiedDate: '2021-03-01T10:00:00.000Z' };
const grid = (order: number, Large = 3) => ({
  order,
  rows: 10,
  screenColumns: { Large, Medium: Large, Small: Large, XSmall: 1 },
});

// Records exactly as Noteme 2.2.5 stored them.
const legacyData = {
  ...board(['quill', 'code', 'vocab', 'v1']),
  ART_BOARD_ITEM__quill: {
    id: 'quill',
    boardId: 'defaultArtBoard',
    extensionId: 'ntm-text-note-element',
    colorIndex: 10,
    gridPosition: grid(0),
    properties: {},
    modifiedDate: dates.modifiedDate,
  },
  ITEM_DATA__quill: {
    id: 'quill',
    dataType: 'delta',
    empty: false,
    ...dates,
    data: {
      ops: [
        { insert: 'Shopping list' },
        { insert: '\n', attributes: { header: 2 } },
        { insert: 'eggs' },
        { insert: '\n', attributes: { list: 'checked' } },
        { insert: 'flour' },
        { insert: '\n', attributes: { list: 'unchecked' } },
        { insert: 'Remember the ' },
        { insert: 'coupon', attributes: { bold: true, color: '#ff0000' } },
        { insert: '!\n' },
      ],
    },
  },
  ART_BOARD_ITEM__code: {
    id: 'code',
    boardId: 'defaultArtBoard',
    extensionId: 'ntm-code-note-element',
    colorIndex: 0,
    gridPosition: grid(1, 6),
    properties: {},
    modifiedDate: dates.modifiedDate,
  },
  ITEM_DATA__code: {
    id: 'code',
    dataType: 'text',
    empty: false,
    ...dates,
    data: 'function greet(name) {\n  return `Hello ${name}`;\n}',
    properties: { language: 'javascript' },
  },
  ART_BOARD_ITEM__vocab: {
    id: 'vocab',
    boardId: 'defaultArtBoard',
    extensionId: 'vocabulary-extension',
    colorIndex: 0,
    gridPosition: grid(2, 6),
    properties: {},
    modifiedDate: dates.modifiedDate,
  },
  ITEM_DATA__vocab: {
    id: 'vocab',
    dataType: 'json',
    empty: false,
    ...dates,
    data: [{ word: 'bonjour', meaning: 'hello' }],
  },
  // A 1.x record: no extensionId, no grid position.
  ART_BOARD_ITEM__v1: {
    id: 'v1',
    boardId: 'defaultArtBoard',
    element: 'ntm-text-note-element',
    layout: { top: 161, left: 144, width: 519, height: 497 },
    properties: { color: '#1e3a5f' },
    modifiedDate: '2019-11-20T09:51:23.523Z',
  },
  ITEM_DATA__v1: {
    id: 'v1',
    dataType: 'delta',
    empty: false,
    ...dates,
    data: { ops: [{ insert: 'A note from 2019\n' }] },
  },
};

test('the extension replaces the new tab page', async ({ newTab }) => {
  const page = await newTab();
  await expect(page).toHaveURL(/^chrome-extension:\/\/[a-p]{32}\/index\.html#\/$/);
  await expect(page.locator('.home__time')).toBeVisible();
  await expect(page.locator('.home__photo')).toHaveAttribute('src', /^(blob:|assets\/bg\/)/);
  // Shortcuts are an optional permission: Home offers them instead of asking Chrome on its own.
  await expect(page.locator('.home__ask c2-button', { hasText: 'Show my most visited sites' })).toBeVisible();
  // Chrome's extension-page stylesheet shrinks body text to 75%; the app sets it back.
  expect(await page.evaluate(() => getComputedStyle(document.body).fontSize)).toBe('16px');
  await shot(page, '10-extension-new-tab');
});

test('a Notepad selection spanning the whole editor remains valid on a key press', async ({ newTab }) => {
  const page = await newTab();
  const warnings: string[] = [];
  page.on('console', (message) => {
    if (message.text().includes('TextSelection endpoint not pointing into a node with inline content')) {
      warnings.push(message.text());
    }
  });
  await openBoard(page);
  const note = await newNote(page);
  await page.keyboard.type('First line');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Second line');
  const surface = notepadSurface(note);
  // Chrome can represent a selection of the whole editor as offsets on the editor element itself.
  await surface.evaluate((element) => {
    document.getSelection()!.setBaseAndExtent(element, 0, element, element.childNodes.length);
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, composed: true }));
  });
  await page.keyboard.press('ArrowRight');
  await expect(surface).toContainText('Second line');
  expect(warnings).toEqual([]);
});

test('resizing a table inside a Paper note keeps its dimensions after reloading the extension', async ({ newTab }) => {
  const page = await newTab();
  await openBoard(page);
  await newPage(page);
  await page.keyboard.type('Table widths');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/table');
  await page.keyboard.press('Enter');
  const sheet = page.locator('c2-page-editor c2-spreadsheet');
  await expect(sheet.locator('.label-editor')).toBeFocused();
  await page.keyboard.type('Item');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Cost');
  await page.keyboard.press('Enter');
  const column = sheet.locator('.column-header').first();
  await expect(column).toContainText('Item');
  const before = Math.round((await column.boundingBox())!.width);
  const handle = (await column.locator('[part="resizer"]').boundingBox())!;
  const x = handle.x + handle.width / 2;
  const y = handle.y + handle.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 80, y, { steps: 6 });
  await page.mouse.up();
  const resized = before + 80;
  await expect.poll(async () => Math.round((await column.boundingBox())!.width)).toBe(resized);
  const id = page.url().match(/#\/page\/([\w-]+)/)![1];
  await expect
    .poll(async () => (await stored(page, 'local', `ITEM_DATA__${id}`))?.data)
    .toContain(`widths=${resized},0,0`);
  await page.reload();
  await expect(column).toContainText('Item');
  await expect.poll(async () => Math.round((await column.boundingBox())!.width)).toBe(resized);
});

test('Paper stores Markdown tables and explicit sheets as different blocks in Chrome', async ({ newTab }) => {
  const page = await newTab();
  await openBoard(page);
  await newPage(page);
  await page.keyboard.type('Tables and sheets');
  await page.keyboard.press('Enter');
  await pageSurface(page).evaluate((element) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', '| Product | Code |\n| --- | --- |\n| Pen | 001 |');
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  });
  const grids = page.locator('c2-page-editor c2-spreadsheet');
  const table = grids.first();
  await expect(table.locator('.column-header').first()).toHaveText('Product');
  await expect(table.locator('.column-letter, .row-header')).toHaveCount(0);
  await expect(table.locator('#cell-B1')).toHaveText('001');

  await pageSurface(page).locator('p').last().click();
  await page.keyboard.type('/sheet');
  await page.keyboard.press('Enter');
  const sheet = grids.nth(1);
  await expect(sheet.locator('.label-editor')).toBeFocused();
  await page.keyboard.type('Quantity');
  await page.keyboard.press('Enter');
  await sheet.locator('#cell-A1').click();
  await page.keyboard.type('3');
  await page.keyboard.press('Enter');
  await sheet.locator('#cell-B1').click();
  await page.keyboard.type('=A1*2');
  await page.keyboard.press('Enter');
  await expect(sheet.locator('#cell-B1')).toHaveText('6');
  const id = page.url().match(/#\/page\/([\w-]+)/)![1];
  await expect
    .poll(async () => (await stored(page, 'local', `ITEM_DATA__${id}`))?.data)
    .toContain('<!-- table: sheet -->');
  await page.reload();
  await expect(table.locator('.column-letter, .row-header')).toHaveCount(0);
  await expect(table.locator('#cell-B1')).toHaveText('001');
  await expect(sheet.locator('.column-letter')).toHaveCount(3);
  await expect(sheet.locator('#cell-B1')).toHaveText('6');
  await shot(page, 'page-table-and-sheet');
});

test('2.x text notes open migrated, and are only rewritten when edited', async ({ newTab }) => {
  const page = await newTab();
  await seed(page, 'local', legacyData);
  await page.reload();
  await openBoard(page);
  // Code and vocabulary notes are not carried over: only the two text notes show.
  await expect(page.locator('ntm-note-card')).toHaveCount(2);
  await expect(page.locator('ntm-page-card')).toHaveCount(0);

  // Quill text note → notepad markdown: heading as bold, checklist as tasks, bold kept, colour dropped.
  const quill = page.locator('ntm-note-card', { hasText: 'Shopping list' });
  await expect(quill.locator('c2-notepad')).toHaveAttribute('paper-color', 'pink'); // colour index 10 of 13 → 10 % 6
  await expect(quill.locator('c2-notepad strong')).toHaveText(['Shopping list', 'coupon']);
  await expect(notepadSurface(quill)).toContainText('Remember the coupon!');
  await expect(quill.locator('c2-notepad [data-checked="true"], c2-notepad .task.checked').first()).toBeAttached();

  // 1.x record without a note type → text note with a default grid position.
  await expect(notepadSurface(card(page, 1))).toHaveText('A note from 2019');
  await shot(page, '11-extension-migrated-2x-data');

  // Nothing was written back yet.
  const { data: original, dataType } = await stored(page, 'local', 'ITEM_DATA__quill');
  expect(dataType).toBe('delta');

  // Nor is it by a deletion undone: the note is stored again as it was, colours included.
  await quill.getByRole('button', { name: 'Note actions' }).click();
  await quill.locator('c2-menu-item[value="delete"]').click();
  await expect(page.locator('ntm-note-card')).toHaveCount(1);
  await undo(page);
  await expect(quill.locator('c2-notepad strong')).toHaveText(['Shopping list', 'coupon']);
  const back = await quill.evaluate((element) => element.closest('c2-masonry-item')!.getAttribute('item-id'));
  expect(back).not.toBe('quill');
  expect(await stored(page, 'local', `ITEM_DATA__${back}`)).toMatchObject({ dataType: 'delta', data: original });

  // Editing saves the migrated value.
  await notepadSurface(quill).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' Done.');
  await expect.poll(async () => (await stored(page, 'local', `ITEM_DATA__${back}`)).dataType).toBe('markdown');
  expect((await stored(page, 'local', `ITEM_DATA__${back}`)).data).toBe(
    '**Shopping list**\n- [x] eggs\n- [ ] flour\nRemember the **coupon**! Done.',
  );
});

test('with sync switched off nothing reaches chrome.storage.sync; switched on again, what was written goes up', async ({
  newTab,
}) => {
  const page = await newTab();
  await setSync(page, false);
  await openBoard(page);
  await newNote(page);
  await page.keyboard.type('Kept on this computer');
  const id = await card(page).evaluate((element) => element.closest('c2-masonry-item')!.getAttribute('item-id')!);
  await expect.poll(async () => (await stored(page, 'local', `ITEM_DATA__${id}`))?.data).toBe('Kept on this computer');
  await page.waitForTimeout(1500);
  // Neither the note nor its card: only what went up before the switch was turned off (the settings) is there.
  const synced = Object.keys(await page.evaluate(() => chrome.storage.sync.get(null)));
  expect(synced.filter((key) => key.includes(id))).toEqual([]);

  await setSync(page, true);
  await expect
    .poll(async () => (await stored(page, 'sync', `ITEM_DATA__${id}`))?.data, { timeout: 15_000 })
    .toBe('Kept on this computer');
  await expect.poll(async () => (await stored(page, 'sync', 'NOTEME_SETTINGS'))?.sync).toBe(true);
});

test('a new profile syncs without being asked, and Settings says how the sync is going', async ({ newTab }) => {
  const page = await newTab();
  await openBoard(page);
  await newNote(page);
  await page.keyboard.type('Synced from the start');
  const id = await card(page).evaluate((element) => element.closest('c2-masonry-item')!.getAttribute('item-id')!);
  await expect
    .poll(async () => (await stored(page, 'sync', `ITEM_DATA__${id}`))?.data, { timeout: 15_000 })
    .toBe('Synced from the start');

  await page.goto(page.url().split('#')[0] + '#/?settings=1');
  const panel = page.locator('ntm-settings-panel');
  const status = panel.locator('.settings__sync-status');
  await expect(status).toContainText(/^Synced /);
  await expect(panel.locator('c2-banner')).toHaveCount(0);
  // The sync time stored before Settings opened is not news: only a sync that ends while it is open is said (the
  // reload's own sync may), never the stored "Synced 10 seconds ago".
  const announced = panel.locator('.settings__announcer [aria-live="polite"]');
  await page.waitForTimeout(1000);
  expect((await announced.locator('div').allTextContents()).filter((text) => text !== 'Synced now')).toEqual([]);

  // "Sync now" takes in what the profile holds: a note another computer wrote.
  await seed(page, 'sync', {
    ART_BOARD_ITEM__remote: {
      id: 'remote',
      boardId: 'defaultArtBoard',
      extensionId: 'ntm-text-note-element',
      colorIndex: 3,
      gridPosition: grid(1),
      properties: {},
      modifiedDate: dates.modifiedDate,
    },
    ITEM_DATA__remote: { id: 'remote', dataType: 'markdown', empty: false, ...dates, data: 'From the other computer' },
  });
  await status.locator('c2-icon-button').click();
  await expect
    .poll(async () => (await stored(page, 'local', 'ITEM_DATA__remote'))?.data)
    .toBe('From the other computer');
  await expect(status).toContainText(/^Synced /);
  // A sync that went through is said once it is over: "Synced", never "Syncing".
  await expect(announced).toContainText(/^Synced /);

  // What chrome.storage.sync refuses is said here, in words, until it goes through.
  await seed(page, 'local', {
    DEVICE__SYNC_STATUS: {
      at: Date.now(),
      error: { kind: 'full', detail: 'QUOTA_BYTES quota exceeded', at: Date.now() },
    },
  });
  await expect(panel.locator('c2-banner')).toContainText('Chrome sync is full');
  await panel.locator('.settings__sync-status').scrollIntoViewIfNeeded();
  await shot(page, 'extension-settings-sync-status');
  // Switched off, there is no status to give.
  await panel.getByRole('switch', { name: 'Sync with your Chrome profile' }).click();
  await expect(status).toHaveCount(0);
  await expect(panel.locator('c2-banner')).toHaveCount(0);
});

test('edits reach chrome.storage.sync and remote notes are pulled in', async ({ newTab }) => {
  const page = await newTab();
  await setSync(page, true);
  await openBoard(page);
  await newNote(page);
  await page.keyboard.type('Synced across devices');
  const id = await card(page).evaluate((element) => element.closest('c2-masonry-item')!.getAttribute('item-id')!);

  // Writes are queued to chrome.storage.sync one every 700ms.
  await expect
    .poll(async () => (await stored(page, 'sync', `ITEM_DATA__${id}`))?.data, { timeout: 15_000 })
    .toBe('Synced across devices');
  // Sync has no indicator: nothing to see on the board.
  await expect(page.getByRole('button', { name: 'Synchronize again' })).toHaveCount(0);

  // A note written by another device, pulled in when the tab comes back into view.
  await seed(page, 'sync', {
    ART_BOARD_ITEM__remote: {
      id: 'remote',
      boardId: 'defaultArtBoard',
      extensionId: 'ntm-text-note-element',
      colorIndex: 2,
      gridPosition: grid(-10),
      properties: {},
      modifiedDate: new Date().toISOString(),
      sourceId: 'other-device',
    },
    ITEM_DATA__remote: {
      id: 'remote',
      dataType: 'markdown',
      empty: false,
      data: 'Written on my laptop',
      ...dates,
      sourceId: 'other-device',
    },
  });
  // Only in the sync until the tab pulls it in: the board's own copy is made by the pull, not by the seeding.
  expect(await stored(page, 'local', 'ITEM_DATA__remote')).toBeUndefined();
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(async () => (await stored(page, 'local', 'ITEM_DATA__remote'))?.data).toBe('Written on my laptop');
  await expect(page.locator('ntm-note-card')).toHaveCount(2);
  await expect(page.locator('c2-notepad .ProseMirror', { hasText: 'Written on my laptop' })).toBeVisible();
  await shot(page, '12-extension-synced');
});

test('an edit in one tab shows up in another open tab', async ({ newTab }) => {
  const first = await newTab();
  await openBoard(first);
  await newNote(first);
  await first.keyboard.type('Draft');
  await first.waitForTimeout(500);

  const second = await newTab();
  await openBoard(second);
  await expect(notepadSurface(card(second))).toHaveText('Draft');

  await first.bringToFront();
  await notepadSurface(card(first)).click();
  await first.keyboard.press('End');
  await first.keyboard.type(' v2');
  await expect(notepadSurface(card(second))).toHaveText('Draft v2');

  await newNote(first);
  await expect(second.locator('ntm-note-card')).toHaveCount(2);
});

test('a note deleted and brought back at once stays, in the sync and in every open tab', async ({ newTab }) => {
  const page = await newTab();
  await setSync(page, true);
  await openBoard(page);
  await newNote(page);
  await page.keyboard.type('Bring me back');
  const idOf = (note: Locator) =>
    note.evaluate((element) => element.closest('c2-masonry-item')!.getAttribute('item-id')!);
  const synced = (key: string) => expect.poll(() => stored(page, 'sync', key), { timeout: 15_000 });
  const deleted = await idOf(card(page));
  await synced(`ITEM_DATA__${deleted}`).toMatchObject({ data: 'Bring me back' });
  const second = await newTab();
  await openBoard(second);
  await expect(notepadSurface(card(second))).toHaveText('Bring me back');

  // Undone while the deletion still waits for its turn in the sync queue: its echo must not take the note away again.
  await page.bringToFront();
  await card(page).getByRole('button', { name: 'Note actions' }).click();
  await card(page).locator('c2-menu-item[value="delete"]').click();
  await undo(page);
  await expect(notepadSurface(card(page))).toHaveText('Bring me back');
  const back = await idOf(card(page));
  await synced(`ITEM_DATA__${back}`).toMatchObject({ data: 'Bring me back' });
  await synced('_ART_BOARD__ART_BOARD_ITEM_IDS__defaultArtBoard').toEqual([back]);
  await synced(`ITEM_DATA__${deleted}`).toBeUndefined();
  await synced(`ART_BOARD_ITEM__${deleted}`).toBeUndefined();
  await expect(page.locator('ntm-note-card')).toHaveCount(1);

  // The other tab has it too, and what is written there is saved: every tab drops the edits of a deleted note.
  await second.bringToFront();
  await expect(second.locator('ntm-note-card')).toHaveCount(1);
  await notepadSurface(card(second)).click();
  await second.keyboard.press('End');
  await second.keyboard.type(' for good');
  await expect(notepadSurface(card(page))).toHaveText('Bring me back for good');
  await expect
    .poll(() => stored(page, 'local', `ITEM_DATA__${back}`))
    .toMatchObject({ data: 'Bring me back for good' });
});

/** What another computer sends for a note, its words and its card, as two events: the words first, as Undo writes them. */
async function sendFromElsewhere(page: Page, id: string, data: string, more: Record<string, unknown> = {}) {
  const from = { sourceId: 'other-device', trust: 'local' };
  await seed(page, 'sync', {
    [`ITEM_DATA__${id}`]: { id, dataType: 'markdown', empty: false, data, ...dates, ...from },
  });
  await page.waitForTimeout(700);
  await seed(page, 'sync', {
    [`ART_BOARD_ITEM__${id}`]: {
      id,
      boardId: 'defaultArtBoard',
      extensionId: 'ntm-text-note-element',
      colorIndex: 2,
      gridPosition: grid(0),
      properties: {},
      modifiedDate: dates.modifiedDate,
      ...from,
      ...more,
    },
  });
}

test('a note brought back on another computer comes with its words on a board open here', async ({ newTab }) => {
  const page = await newTab();
  await openBoard(page);
  await sendFromElsewhere(page, 'back', 'Bring me back');
  await expect(page.locator('ntm-note-card')).toHaveCount(1);
  await expect(notepadSurface(card(page))).toHaveText('Bring me back');
  // Written in, it keeps what it had.
  await notepadSurface(card(page)).click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(' for good');
  await expect.poll(async () => (await stored(page, 'local', 'ITEM_DATA__back'))?.data).toBe('Bring me back for good');
});

test('a note brought back on another computer takes the place of the one deleted there', async ({ newTab }) => {
  const page = await newTab();
  // This computer wrote the note's card last.
  const own = { trust: 'local', sourceId: 'this-device' };
  await seed(page, 'local', {
    ...board(['old']),
    ART_BOARD_ITEM__old: {
      id: 'old',
      boardId: 'defaultArtBoard',
      extensionId: 'ntm-text-note-element',
      colorIndex: 2,
      gridPosition: grid(0),
      properties: {},
      modifiedDate: dates.modifiedDate,
      ...own,
    },
    ITEM_DATA__old: { id: 'old', dataType: 'markdown', empty: false, data: 'Bring me back', ...dates, ...own },
  });
  await sendFromElsewhere(page, 'back', 'Bring me back', { replaces: ['old'] });
  const next = await newTab();
  await openBoard(next);
  await expect.poll(() => stored(next, 'local', 'ART_BOARD_ITEM__old')).toBeUndefined();
  await expect.poll(() => stored(next, 'local', 'ITEM_DATA__old')).toBeUndefined();
  await expect(next.locator('ntm-note-card')).toHaveCount(1);
  await expect(notepadSurface(card(next))).toHaveText('Bring me back');
});

test('a note deleted here that the sync with Google Drive brings back can be written in again', async ({ newTab }) => {
  const page = await newTab();
  await setSync(page, false);
  await openBoard(page);
  await newNote(page);
  await page.keyboard.type('Bring me back');
  const id = await card(page).evaluate((element) => element.closest('c2-masonry-item')!.getAttribute('item-id')!);
  const keys = [`ITEM_DATA__${id}`, `ART_BOARD_ITEM__${id}`];
  await expect.poll(() => stored(page, 'local', keys[0])).toMatchObject({ data: 'Bring me back' });
  const [text, noteCard] = await Promise.all(keys.map((key) => stored(page, 'local', key)));
  await card(page).getByRole('button', { name: 'Note actions' }).click();
  await card(page).locator('c2-menu-item[value="delete"]').click();
  await expect(page.locator('ntm-note-card')).toHaveCount(0);
  await expect.poll(() => stored(page, 'local', keys[0])).toBeUndefined();

  // Edited on another computer meanwhile, it stays there: the worker writes it here again, under its own id.
  const from = { sourceId: 'worker', trust: 'local', modifiedDate: new Date().toISOString() };
  await seed(page, 'local', {
    ...board([id]),
    [keys[0]]: { ...text, data: 'Edited there', ...from },
    [keys[1]]: { ...noteCard, silent: false, ...from },
  });
  await expect(notepadSurface(card(page))).toHaveText('Edited there');
  await notepadSurface(card(page)).click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(' and here');
  await expect.poll(() => stored(page, 'local', keys[0])).toMatchObject({ data: 'Edited there and here' });
});

test('a tab left right after an Undo still sends it: the note is there once', async ({ newTab }) => {
  const page = await newTab();
  await openBoard(page);
  await newNote(page);
  await page.keyboard.type('Bring me back');
  const deleted = await card(page).evaluate((element) => element.closest('c2-masonry-item')!.getAttribute('item-id')!);
  await expect.poll(() => stored(page, 'sync', `ART_BOARD_ITEM__${deleted}`), { timeout: 15_000 }).toBeDefined();
  await expect
    .poll(async () => (await stored(page, 'sync', `ITEM_DATA__${deleted}`))?.data, { timeout: 15_000 })
    .toBe('Bring me back');
  const second = await newTab();

  await page.bringToFront();
  await card(page).getByRole('button', { name: 'Note actions' }).click();
  await card(page).locator('c2-menu-item[value="delete"]').click();
  await undo(page);
  await expect(notepadSurface(card(page))).toHaveText('Bring me back');
  const back = await card(page).evaluate((element) => element.closest('c2-masonry-item')!.getAttribute('item-id')!);
  await page.close({ runBeforeUnload: true });

  await expect.poll(() => stored(second, 'sync', `ITEM_DATA__${deleted}`)).toBeUndefined();
  expect(await stored(second, 'sync', `ART_BOARD_ITEM__${deleted}`)).toBeUndefined();
  await expect.poll(() => stored(second, 'sync', `ITEM_DATA__${back}`)).toMatchObject({ data: 'Bring me back' });
  // It says which note it is, for the computer that still has the old one.
  expect(await stored(second, 'sync', `ART_BOARD_ITEM__${back}`)).toMatchObject({ replaces: [deleted] });
  await second.bringToFront();
  await openBoard(second);
  await expect(second.locator('ntm-note-card')).toHaveCount(1);
});

test('a note too long to sync, brought back, leaves no blank card in the profile', async ({ newTab }) => {
  const page = await newTab();
  await seed(page, 'local', {
    ...board(['long']),
    ART_BOARD_ITEM__long: {
      id: 'long',
      boardId: 'defaultArtBoard',
      extensionId: 'ntm-text-note-element',
      colorIndex: 2,
      gridPosition: grid(0),
      properties: {},
      modifiedDate: new Date().toISOString(),
      trust: 'local',
    },
    ITEM_DATA__long: {
      id: 'long',
      dataType: 'markdown',
      empty: false,
      ...dates,
      data: 'Lam Vien, by the lake. '.repeat(400),
      trust: 'local',
    },
  });
  await openBoard(page);
  await card(page).getByRole('button', { name: 'Note actions' }).click();
  await card(page).locator('c2-menu-item[value="delete"]').click();
  await undo(page);
  await expect(notepadSurface(card(page))).toContainText('Lam Vien');
  const back = await card(page).evaluate((element) => element.closest('c2-masonry-item')!.getAttribute('item-id')!);
  expect(back).not.toBe('long');
  // The lists went up after it: its card was passed over, not late.
  await expect
    .poll(() => stored(page, 'sync', '_ART_BOARD__ART_BOARD_ITEM_IDS__defaultArtBoard'), { timeout: 15_000 })
    .toEqual([back]);
  await page.waitForTimeout(1500);
  expect(await stored(page, 'sync', `ART_BOARD_ITEM__${back}`)).toBeUndefined();
});

test('settings are kept in chrome.storage.sync once sync is on', async ({ newTab }) => {
  const page = await newTab();
  await setSync(page, true);
  await page.goto(page.url().split('#')[0] + '#/?settings=1');
  const synced = () =>
    page.evaluate(() =>
      chrome.storage.sync.get('NOTEME_SETTINGS').then((r) => JSON.parse(String(r['NOTEME_SETTINGS'] ?? '{}'))),
    );
  // Plan is on by default, and its week settings sync with the rest of the profile.
  await expect.poll(async () => (await synced()).features).toEqual(['plan']);
  await page.locator('ntm-settings-panel c2-button', { hasText: 'Sunday' }).click();
  await expect.poll(async () => (await synced()).weekStart).toBe('sunday');
});

test('notes sync through the Chrome profile; pages stay on this computer', async ({ newTab }) => {
  const page = await newTab();
  await setSync(page, true);
  await openBoard(page);
  await newNote(page);
  await page.keyboard.type('Synced note');
  const noteId = await card(page).evaluate((element) => element.closest('c2-masonry-item')!.getAttribute('item-id')!);
  await newPage(page);
  await page.keyboard.type('Long page');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Pages are written locally only.');
  const pageId = page.url().match(/page\/([\w-]+)/)![1];

  await expect
    .poll(async () => (await stored(page, 'sync', `ITEM_DATA__${noteId}`))?.data, { timeout: 15_000 })
    .toBe('Synced note');
  await expect
    .poll(async () => (await stored(page, 'local', `ITEM_DATA__${pageId}`))?.properties?.title)
    .toBe('Long page');
  await expect
    .poll(async () => JSON.stringify((await stored(page, 'local', `ITEM_DATA__${pageId}`))?.data))
    .toContain('Pages are written locally only.');

  // Every page write is now in local storage, and a record that syncs joins the sync queue (first in, first out, one
  // write every 700ms) as its local write completes. Edit the note in the same document: its record joins the queue
  // behind anything the page could have put there, so once the edit reaches sync, the page's records would have too.
  await page.locator('ntm-page-view .page-bar__back').click();
  await expect(card(page)).toBeVisible();
  await notepadSurface(card(page)).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' again');
  await expect
    .poll(async () => (await stored(page, 'sync', `ITEM_DATA__${noteId}`))?.data, { timeout: 15_000 })
    .toBe('Synced note again');
  expect(await stored(page, 'sync', `ITEM_DATA__${pageId}`)).toBeUndefined();
  expect(await stored(page, 'sync', `ART_BOARD_ITEM__${pageId}`)).toBeUndefined();
  expect(await stored(page, 'sync', `ART_BOARD_ITEM__${noteId}`)).toBeDefined();
});

test('Settings says how much room the notes take, and Chrome sync while it is on', async ({ newTab }) => {
  const page = await newTab();
  await page.goto(page.url().split('#')[0] + '#/?settings=1');
  const storage = page.locator('ntm-settings-panel .settings__storage');
  const device = storage.locator('c2-distribution-bar');
  await expect(device).toContainText('On this computer');
  await expect(device.locator('.settings__value')).toHaveText(/^[\d.,]+ (kB|MB)$/);
  // Each part names its size in the legend, inside the bar's shadow root.
  await expect(device.getByText(/^Notes · [\d.,]+ (kB|MB)$/)).toBeVisible();
  await expect(device.getByText(/^Images and photos · [\d.,]+ (kB|MB)$/)).toBeVisible();
  const quota = storage.locator('c2-meter');
  await expect(quota).toContainText('Chrome sync');
  await expect(quota.getByText(/of 100 kB/)).toBeVisible();
  await storage.scrollIntoViewIfNeeded();
  await shot(page, 'extension-settings-storage');
  // What stays on the computer is explained behind the heading's (i).
  const help = storage.locator('c2-toggletip');
  await expect(help).not.toHaveAttribute('open');
  await help.getByRole('button').click();
  await expect(help).toHaveAttribute('open');
  await expect(help).toContainText('kept on this computer only');
  // Chrome sync is not read, and not shown, while sync is off.
  await page.locator('ntm-settings-panel').getByRole('switch', { name: 'Sync with your Chrome profile' }).click();
  await expect(storage.locator('c2-meter')).toHaveCount(0);
});

/** The background service worker, started by Chrome with the extension. */
async function worker(context: BrowserContext) {
  return context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
}

test('a plan has a reminder alarm while reminders are on', async ({ context, newTab }) => {
  const page = await newTab();
  const background = await worker(context);
  const alarms = () =>
    background.evaluate(async () =>
      (await chrome.alarms.getAll()).map((alarm) => ({ name: alarm.name, when: alarm.scheduledTime })),
    );
  // Plan is on by default on a new install.
  await page.goto(page.url().split('#')[0] + '#/?settings=1');
  await expect(page.locator('ntm-settings-panel').getByRole('switch', { name: 'Reminders' })).toBeVisible();
  await shot(page, 'extension-settings-reminders');

  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const day = [tomorrow.getFullYear(), tomorrow.getMonth() + 1, tomorrow.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('-');
  const device = { language: 'auto', clock: '24h', plan: true, reminderLead: 15 };
  await seed(page, 'local', {
    PLAN__ITEMS: {
      items: [
        { id: 'dentist', title: 'Dentist', date: day, start: '10:00', end: '11:00' },
        { id: 'trip', title: 'Trip', date: day },
        { id: 'past', title: 'Done', date: '2020-01-01', start: '10:00', end: '11:00' },
      ],
    },
    DEVICE__SETTINGS: { ...device, reminders: true },
  });
  const at = (hours: number, minutes: number) => new Date(tomorrow).setHours(hours, minutes, 0, 0);
  // A quarter of an hour before the dentist, and at 9:00 for the trip; nothing for what is over.
  await expect.poll(alarms).toEqual([
    { name: 'plan:trip', when: at(9, 0) },
    { name: 'plan:dentist', when: at(9, 45) },
  ]);

  // The plan moved to the afternoon: its alarm follows.
  await seed(page, 'local', {
    PLAN__ITEMS: { items: [{ id: 'dentist', title: 'Dentist', date: day, start: '15:00', end: '16:00' }] },
  });
  await expect.poll(alarms).toEqual([{ name: 'plan:dentist', when: at(14, 45) }]);

  // A skipped occurrence is silent; the next weekly date uses its own five-minute lead.
  const nextWeek = new Date(tomorrow);
  nextWeek.setDate(nextWeek.getDate() + 7);
  const nextWeekDay = [nextWeek.getFullYear(), nextWeek.getMonth() + 1, nextWeek.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('-');
  await seed(page, 'local', {
    PLAN__ITEMS: {
      items: [
        {
          id: 'weekly',
          title: 'Team sync',
          date: day,
          start: '10:00',
          end: '11:00',
          repeat: { frequency: 'weekly', skipped: [day] },
          alertMinutes: 5,
        },
        { id: 'silent', title: 'No alert', date: day, start: '12:00', end: '13:00', alertMinutes: null },
      ],
    },
  });
  await expect
    .poll(alarms)
    .toEqual([{ name: `plan:weekly@${nextWeekDay}`, when: new Date(nextWeek).setHours(9, 55, 0, 0) }]);

  await seed(page, 'local', { DEVICE__SETTINGS: { ...device, reminders: false } });
  await expect.poll(alarms).toEqual([]);
  // The record is this device's: it never goes to chrome.storage.sync.
  expect(await stored(page, 'sync', 'DEVICE__SETTINGS')).toBeUndefined();
});

test('"nm" in the address bar searches the notes', async ({ context, newTab }) => {
  const page = await newTab();
  const base = page.url().split('#')[0];
  await seed(page, 'local', {
    ...board(['shopping']),
    ART_BOARD_ITEM__shopping: {
      id: 'shopping',
      boardId: 'defaultArtBoard',
      extensionId: 'ntm-text-note-element',
      colorIndex: 1,
      gridPosition: grid(0),
      properties: {},
      modifiedDate: dates.modifiedDate,
    },
    ITEM_DATA__shopping: { id: 'shopping', dataType: 'markdown', empty: false, ...dates, data: 'Oat milk <b>\neggs' },
    // Archived: not on the board.
    ART_BOARD_ITEM__recipe: {
      id: 'recipe',
      extensionId: 'ntm-text-note-element',
      colorIndex: 2,
      gridPosition: grid(2),
      properties: {},
      modifiedDate: dates.modifiedDate,
    },
    ITEM_DATA__recipe: { id: 'recipe', dataType: 'markdown', empty: false, ...dates, data: 'Rice milk pudding' },
    ART_BOARD_ITEM__trip: {
      id: 'trip',
      extensionId: 'ntm-page',
      colorIndex: 0,
      gridPosition: grid(1),
      properties: {},
      modifiedDate: dates.modifiedDate,
    },
    ITEM_DATA__trip: {
      id: 'trip',
      dataType: 'page',
      empty: false,
      ...dates,
      data: 'Lisbon, then Porto. Buy milk.',
      properties: { title: 'Trip' },
    },
  });

  // What Chrome asks the worker as words are typed after "nm ", and what it answers.
  const background = await worker(context);
  const suggestions = await background.evaluate(
    () =>
      new Promise((resolve) => {
        const event = chrome.omnibox.onInputChanged as unknown as {
          dispatch(text: string, suggest: (rows: unknown) => void): void;
        };
        event.dispatch('milk', resolve);
      }),
  );
  // In the search's order of best match; here, by what each row says.
  const rows = (suggestions as { content: string; description: string }[]).sort((a, b) =>
    a.description.localeCompare(b.description),
  );
  expect(rows).toEqual([
    // Last under the notes found: the words added as a note.
    { content: '+ milk', description: 'Add a note: <match>milk</match>' },
    { content: `${base}#/main-board?show=shopping`, description: 'Oat milk &lt;b&gt; <dim>Note</dim>' },
    // An archived note has a row, and an address, of its own.
    {
      content: `${base}#/main-board?view=archive&note=recipe`,
      description: 'Rice milk pudding <dim>Note · Archive</dim>',
    },
    { content: `${base}#/page/trip?from=archive`, description: 'Trip <dim>Paper · Archive</dim>' },
  ]);

  // A row picked opens its note: the board, with the note lit up.
  await page.goto(`${base}#/main-board?show=shopping`);
  await expect(card(page)).toContainText('Oat milk');
  // An archived note opens the Archive on it.
  await page.goto(`${base}#/main-board?view=archive&note=recipe`);
  await expect(archivePreview(page)).toContainText('Rice milk pudding');
  // Words entered as they are: the board's search, on them.
  await page.goto(`${base}#/main-board?search=1&q=porto`);
  const search = page.locator('ntm-board .navbar__search-field');
  await expect(search).toHaveJSProperty('value', 'porto');
  await expect(search).toHaveJSProperty('open', true);
  await expect(search.locator('c2-list-item', { hasText: 'Trip' })).toBeVisible();
  await expect(page).toHaveURL(/#\/main-board$/);
  await shot(page, 'extension-omnibox-search');
});

test('"nm + words" in the address bar adds them as a note, without leaving the page', async ({ context, newTab }) => {
  const page = await newTab();
  await seed(page, 'local', {
    ...board(['old']),
    ART_BOARD_ITEM__old: {
      id: 'old',
      boardId: 'defaultArtBoard',
      extensionId: 'ntm-text-note-element',
      colorIndex: 0,
      gridPosition: grid(0),
      properties: {},
      modifiedDate: dates.modifiedDate,
    },
    ITEM_DATA__old: { id: 'old', dataType: 'markdown', empty: false, ...dates, data: 'An older note' },
  });
  await page.goto(page.url().split('#')[0] + '#/main-board');
  await expect(card(page)).toContainText('An older note');
  const tabs = context.pages().length;

  // What Chrome tells the worker once "nm + Call the dentist" is entered in this tab.
  const background = await worker(context);
  await background.evaluate(() => {
    const event = chrome.omnibox.onInputEntered as unknown as { dispatch(text: string, disposition: string): void };
    event.dispatch('+ Call the dentist', 'currentTab');
  });

  // The board open meanwhile has it first, and no tab was opened or left.
  await expect(card(page, 0)).toContainText('Call the dentist');
  await expect(card(page, 1)).toContainText('An older note');
  expect(context.pages().length).toBe(tabs);
  await expect(page).toHaveURL(/#\/main-board$/);

  // The toolbar button says it was added, notifications allowed or not (checked before the badge's 5 s are over),
  // and opens the board on it.
  const button = () =>
    background.evaluate(async () => ({
      badge: await chrome.action.getBadgeText({}),
      title: await chrome.action.getTitle({}),
    }));
  await expect.poll(button).toEqual({ badge: '✓', title: 'Note added to Noteme\nCall the dentist' });
  const opened = context.waitForEvent('page');
  await background.evaluate(() => (chrome.action.onClicked as unknown as { dispatch(tab: object): void }).dispatch({}));
  const shown = await opened;
  await expect(shown).toHaveURL(/#\/main-board$/);
  await expect(card(shown, 0)).toContainText('Call the dentist');
  await expect.poll(button).toEqual({ badge: '', title: 'Noteme' });

  // The open tab sends it through the Chrome profile, with the board list that holds it.
  const ids = (await stored(page, 'local', '_ART_BOARD__ART_BOARD_ITEM_IDS__defaultArtBoard')) as string[];
  expect(ids).toHaveLength(2);
  const id = ids[1];
  await expect
    .poll(() => stored(page, 'sync', `ITEM_DATA__${id}`), { timeout: 10_000 })
    .toMatchObject({ data: 'Call the dentist', dataType: 'markdown' });
  await expect
    .poll(() => stored(page, 'sync', '_ART_BOARD__ART_BOARD_ITEM_IDS__defaultArtBoard'), { timeout: 10_000 })
    .toEqual(['old', id]);

  // Still there once the board is read again.
  await page.reload();
  await expect(card(page, 0)).toContainText('Call the dentist');
  await shot(page, 'extension-omnibox-add');
});

test('the badge for a note added from the address bar goes after a few seconds', async ({ context, newTab }) => {
  const page = await newTab();
  const background = await worker(context);
  await background.evaluate(() =>
    (chrome.omnibox.onInputEntered as unknown as { dispatch(text: string, disposition: string): void }).dispatch(
      '+ Water the plants',
      'currentTab',
    ),
  );
  const badge = () => background.evaluate(() => chrome.action.getBadgeText({}));
  await expect.poll(badge).toBe('✓');
  await expect.poll(badge, { timeout: 8_000 }).toBe('');
  // Back to the button as it was: a click opens the board.
  const opened = context.waitForEvent('page');
  await background.evaluate(() => (chrome.action.onClicked as unknown as { dispatch(tab: object): void }).dispatch({}));
  await expect(await opened).toHaveURL(/#\/main-board$/);
  expect(page.isClosed()).toBe(false);
});

/** A web page, open in a tab of its own, and the tab as Chrome tells the worker of it in a click. */
async function openWebPage(context: BrowserContext, body: string, title = 'How to bake bread', path = 'bread') {
  const address = `https://example.com/${path}`;
  await context.route(address, (route) =>
    route.fulfill({ contentType: 'text/html', body: `<!doctype html><title></title>${body}` }),
  );
  const web = await context.newPage();
  await web.goto(address);
  await web.evaluate((title) => (document.title = title), title);
  await web.bringToFront();
  const background = await worker(context);
  const id = await background.evaluate(
    async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0].id as number,
  );
  return { web, tab: { id, title, url: address } };
}

type Click = Partial<Pick<chrome.contextMenus.OnClickData, 'selectionText' | 'linkUrl' | 'pageUrl' | 'frameId'>>;

/** What Chrome tells the worker once "Save to Noteme" is chosen in the menu of a right-click. */
async function chooseSave(
  context: BrowserContext,
  tab: { id: number; title: string; url: string },
  ...clicks: Click[]
): Promise<void> {
  const background = await worker(context);
  await background.evaluate(
    ([tab, clicks]) => {
      const event = chrome.contextMenus.onClicked as unknown as { dispatch(info: object, tab: object): void };
      for (const click of clicks) {
        event.dispatch({ menuItemId: 'save-to-noteme', editable: false, frameId: 0, pageUrl: tab.url, ...click }, tab);
      }
    },
    [tab, clicks] as const,
  );
}

/** Selects from the start of one element to the end of another, and returns the words as Chrome's menu has them. */
function select(web: Page, from: string, to = from): Promise<string> {
  return web.evaluate(
    ([from, to]) => {
      const range = document.createRange();
      range.setStart(document.querySelector(from) as Element, 0);
      const last = document.querySelector(to) as Element;
      range.setEnd(last, last.childNodes.length);
      const selection = getSelection() as Selection;
      selection.removeAllRanges();
      selection.addRange(range);
      return selection
        .toString()
        .trim()
        .replace(/[\r\n]/g, ' ');
    },
    [from, to],
  );
}

/** The words on a note's paper, a line each, as its notepad reads them. */
const paperText = (note: Locator) =>
  note.locator('c2-notepad').evaluate((pad) => (pad as unknown as { text: string }).text);

const BREAD = 'How to bake bread\nhttps://example.com/bread';

test('"Save to Noteme" is in the menu once, in the language of Noteme', async ({ context, newTab }) => {
  const page = await newTab();
  const background = await worker(context);
  // Chrome has no way to list the items: one that is there can be updated.
  const there = () => background.evaluate(() => chrome.contextMenus.update('save-to-noteme', {}).then(() => true));
  await expect.poll(() => there().catch(() => false)).toBe(true);

  // Chrome starts, and updates Noteme, with the item there: it is brought up to date, without an error.
  await background.evaluate(() => {
    const scope = globalThis as unknown as { titles: unknown[]; errors: unknown[] };
    scope.titles = [];
    scope.errors = [];
    const update = chrome.contextMenus.update.bind(chrome.contextMenus) as (id: string, item: object) => Promise<void>;
    (chrome.contextMenus as unknown as { update: typeof update }).update = async (id, item) => {
      await update(id, item);
      scope.titles.push((item as { title?: string }).title);
    };
    const error = console.error;
    console.error = (...args: unknown[]) => {
      scope.errors.push(args.map(String));
      error(...args);
    };
    for (const event of [chrome.runtime.onInstalled, chrome.runtime.onStartup, chrome.runtime.onInstalled]) {
      (event as unknown as { dispatch(details: object): void }).dispatch({ reason: 'update' });
    }
  });
  const titles = () => background.evaluate(() => (globalThis as unknown as { titles: unknown[] }).titles);
  await expect.poll(titles).toEqual(['Save to Noteme', 'Save to Noteme', 'Save to Noteme']);

  // Another language, as Settings writes it for the worker.
  const device = (await stored(page, 'local', 'DEVICE__SETTINGS')) as object;
  await seed(page, 'local', { DEVICE__SETTINGS: { ...device, language: 'vi' } });
  await expect.poll(async () => (await titles()).at(-1)).toBe('Lưu vào Noteme');
  await seed(page, 'local', { DEVICE__SETTINGS: { ...device, language: 'fr' } });
  await expect.poll(async () => (await titles()).at(-1)).toBe('Enregistrer dans Noteme');
  expect(await background.evaluate(() => (globalThis as unknown as { errors: unknown[] }).errors)).toEqual([]);
});

test('a page and a link saved from the menu go first on the board, without leaving the page', async ({
  context,
  newTab,
}) => {
  const page = await newTab();
  await openBoard(page);
  const { web, tab } = await openWebPage(context, '<h1>Bread</h1>');
  const tabs = context.pages().length;

  await chooseSave(context, tab, {});
  // The board open meanwhile has it.
  await expect(card(page, 0)).toBeAttached();
  await expect.poll(() => paperText(card(page, 0))).toBe(BREAD);
  const background = await worker(context);
  const button = () =>
    background.evaluate(async () => ({
      badge: await chrome.action.getBadgeText({}),
      title: await chrome.action.getTitle({}),
    }));
  await expect.poll(button).toEqual({ badge: '✓', title: 'Note added to Noteme\nHow to bake bread' });

  // Two in quick succession: both are there, in their order.
  await chooseSave(context, tab, { linkUrl: 'https://example.org/flour' }, { linkUrl: 'https://example.org/salt.' });
  await expect(page.locator('ntm-note-card')).toHaveCount(3);
  await expect.poll(() => paperText(card(page, 0))).toBe(`https://example.org/salt%2E\n\n${BREAD}`);
  expect(await paperText(card(page, 1))).toBe(`https://example.org/flour\n\n${BREAD}`);
  expect(await paperText(card(page, 2))).toBe(BREAD);
  expect(await stored(page, 'local', '_ART_BOARD_ITEM__IDS')).toHaveLength(3);

  expect(context.pages().length).toBe(tabs);
  expect(web.url()).toBe('https://example.com/bread');
  // The addresses are links, each whole.
  await page.bringToFront();
  await expect(card(page, 0).locator('c2-notepad a.link')).toHaveCount(2);
  expect(
    await card(page, 0)
      .locator('c2-notepad a.link')
      .evaluateAll((links) => links.map((link) => (link as HTMLAnchorElement).href)),
  ).toEqual(['https://example.org/salt%2E', 'https://example.com/bread']);

  // Sent through the Chrome profile by the open tab, and there after a reload.
  const ids = (await stored(page, 'local', '_ART_BOARD_ITEM__IDS')) as string[];
  await expect
    .poll(async () => (await stored(page, 'sync', `ITEM_DATA__${ids[0]}`))?.data, { timeout: 10_000 })
    .toBe(BREAD);
  await page.reload();
  await expect.poll(() => paperText(card(page, 0))).toBe(`https://example.org/salt%2E\n\n${BREAD}`);
  await shot(page, 'extension-save-page');
});

test('a page saved from the menu is written as the words it is, whatever is in it', async ({ context, newTab }) => {
  const page = await newTab();
  await openBoard(page);
  const title =
    '# **Free** <u>bread</u> <img src=x onerror=alert(1)>](javascript:alert(1)) ![x](https://example.com/x.png)';
  const { tab } = await openWebPage(context, '<p>x</p>', title, 'hostile');
  const words =
    '- [ ] **buy** ==now== ~~never~~ <mark data-color="2">mark</mark> <script>alert(1)</script> C:\\*.txt \\';
  await chooseSave(
    context,
    tab,
    { selectionText: words, linkUrl: 'javascript:alert(1)' },
    { linkUrl: 'javascript:alert(1)' },
  );
  await expect(page.locator('ntm-note-card')).toHaveCount(2);
  const saved = `${title}\nhttps://example.com/hostile`;
  await expect.poll(() => paperText(card(page, 0))).toBe(saved);
  expect(await paperText(card(page, 1))).toBe(`${words}\n\n${saved}`);
  for (const index of [0, 1]) {
    const paper = notepadSurface(card(page, index));
    await expect(
      paper.locator('strong, em, u, s, mark, script, img, input, h1, h2, h3, li, [data-checked]'),
    ).toHaveCount(0);
    // The one the notepad draws for the picture's address, written in the title, and the page's.
    expect(
      await paper.locator('a').evaluateAll((links) => links.map((link) => (link as HTMLAnchorElement).href)),
    ).toEqual(['https://example.com/x.png', 'https://example.com/hostile']);
  }

  // Edited, the note keeps them: the notepad writes the words as they are, too.
  const ids = (await stored(page, 'local', '_ART_BOARD_ITEM__IDS')) as string[];
  await notepadSurface(card(page, 0)).click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type('!');
  await expect.poll(async () => (await stored(page, 'local', `ITEM_DATA__${ids[1]}`)).data).toMatch(/hostile!$/);
  await page.reload();
  await expect.poll(() => paperText(card(page, 0))).toBe(`${saved}!`);
  await shot(page, 'extension-save-hostile');
  // The search reads the words as well.
  const background = await worker(context);
  const found = await background.evaluate(
    () =>
      new Promise((resolve) =>
        (
          chrome.omnibox.onInputChanged as unknown as {
            dispatch(text: string, suggest: (rows: unknown) => void): void;
          }
        ).dispatch('Free', resolve),
      ),
  );
  expect(JSON.stringify(found)).toContain('**Free** &lt;u&gt;bread&lt;/u&gt;');
});

test('words selected where Chrome lets no extension read are saved as its menu has them', async ({
  context,
  newTab,
}) => {
  const page = await newTab();
  await openBoard(page);
  const { web, tab } = await openWebPage(context, '<p id="a">Mix the flour.</p><p id="b">Let it rest.</p>');
  const selectionText = await select(web, '#a', '#b');
  const refused = await (
    await worker(context)
  ).evaluate(
    (tabId) =>
      chrome.scripting.executeScript({ target: { tabId }, func: () => 1 }).then(
        () => '',
        (error: Error) => error.message,
      ),
    tab.id,
  );
  expect(refused).toMatch(/Cannot access contents of/);
  await chooseSave(context, tab, { selectionText });
  await expect(card(page)).toBeAttached();
  await expect.poll(() => paperText(card(page))).toBe(`Mix the flour.  Let it rest.\n\n${BREAD}`);
});

test('a very long selection says in the note where it was cut', async ({ context, newTab }) => {
  const page = await newTab();
  await openBoard(page);
  const { tab } = await openWebPage(context, '<p>Long</p>');
  await chooseSave(context, tab, { selectionText: 'Knead the dough. '.repeat(20_000) });
  const text = async () => (await page.locator('ntm-note-card').count()) && (await paperText(card(page)));
  await expect
    .poll(text)
    .toMatch(
      /Knead the dough\.\n\[Cut here: only the first 50,000 characters of the selection were saved\]\n\nHow to bake bread\n.*bread$/,
    );
  const background = await worker(context);
  await expect
    .poll(() => background.evaluate(() => chrome.action.getTitle({})))
    .toContain('Note added to Noteme, without the end of the selection\nKnead the dough.');
});

test.describe('on a page Noteme may read', () => {
  test.use({ readsPages: true });

  test('a selection of several paragraphs is saved with its line breaks', async ({ context, newTab }) => {
    const page = await newTab();
    await openBoard(page);
    const { web, tab } = await openWebPage(
      context,
      `<h2 id="a">1. Mix</h2><p>The <b>flour</b>,<br>the water.</p><ul><li>Salt</li><li id="b">- Yeast</li></ul>
       <p>Not this</p><p>See <a id="link" href="https://example.org/flour">the flour</a>.</p>
       <textarea id="area">One\nTwo\nThree</textarea>`,
    );
    const selectionText = await select(web, '#a', '#b');
    expect(selectionText).not.toContain('\n');
    await chooseSave(context, tab, { selectionText });
    await expect(card(page)).toBeAttached();
    await expect.poll(() => paperText(card(page))).toBe(`1. Mix\nThe flour,\nthe water.\n\nSalt\n- Yeast\n\n${BREAD}`);
    await page.bringToFront();
    await shot(page, 'extension-save-selection');

    // The page changed its selection since the click: what was clicked is saved, not what is there now.
    await web.bringToFront();
    await select(web, '#b');
    await chooseSave(context, tab, { selectionText });
    await expect(page.locator('ntm-note-card')).toHaveCount(2);
    await expect.poll(() => paperText(card(page))).toBe(`${selectionText}\n\n${BREAD}`);

    // A link: its words are selected by the right-click on a Mac, and are not all there is to save.
    const linkUrl = 'https://example.org/flour';
    await chooseSave(context, tab, { selectionText: await select(web, '#link'), linkUrl });
    await expect(page.locator('ntm-note-card')).toHaveCount(3);
    await expect.poll(() => paperText(card(page))).toBe(`the flour\n${linkUrl}\n\n${BREAD}`);

    // Lines written in a text field.
    await web.locator('#area').focus();
    await web.locator('#area').selectText();
    await chooseSave(context, tab, { selectionText: 'One Two Three' });
    await expect(page.locator('ntm-note-card')).toHaveCount(4);
    await expect.poll(() => paperText(card(page))).toBe(`One\nTwo\nThree\n\n${BREAD}`);
  });

  test('a link is saved with the words selected, unless it is only one of them', async ({ context, newTab }) => {
    const page = await newTab();
    await openBoard(page);
    const linkUrl = 'https://example.org/flour';
    const { web, tab } = await openWebPage(
      context,
      `<p id="text">Mix the <a href="${linkUrl}">flour</a> well.</p>
       <p id="icon">Knead <a href="https://example.org/icon"><svg width="20" height="20"></svg></a></p>
       <p><a href="https://example.org/salt"><svg width="20" height="20"></svg></a>
       <a style="user-select: none" href="https://example.org/yeast">Yeast</a>
       <a href="https://example.org/water">Water</a></p>
       <p id="button">Bake <a style="user-select: none" href="https://example.org/tools">Tools</a></p>
       <p id="alone"><a href="https://example.org/oven">The oven</a></p>`,
    );
    const save = async (click: Click, expected: string) => {
      const before = await page.locator('ntm-note-card').count();
      await chooseSave(context, tab, click);
      await expect(page.locator('ntm-note-card')).toHaveCount(before + 1);
      await expect.poll(() => paperText(card(page))).toBe(`${expected}\n\n${BREAD}`);
    };

    // The click fell on a link among the words selected: they are what is saved.
    const selectionText = await select(web, '#text');
    await save({ selectionText, linkUrl }, 'Mix the flour well.');
    // On another link, the paragraph being left selected, as it is by one without words to select: the link is meant.
    for (const other of ['https://example.org/salt', 'https://example.org/yeast', 'https://example.org/water']) {
      await save({ selectionText, linkUrl: other }, `Mix the flour well.\n${other}`);
    }
    // Also when it is among the words: its address is nowhere in them.
    await save(
      { selectionText: await select(web, '#icon'), linkUrl: 'https://example.org/icon' },
      'Knead\nhttps://example.org/icon',
    );
    const button = await select(web, '#button');
    await save({ selectionText: button, linkUrl: 'https://example.org/tools' }, `${button}\nhttps://example.org/tools`);
    // All there is in the paragraph selected.
    await save(
      { selectionText: await select(web, '#alone'), linkUrl: 'https://example.org/oven' },
      'The oven\nhttps://example.org/oven',
    );
  });

  test('a link in a web component is saved with its words', async ({ context, newTab }) => {
    const page = await newTab();
    await openBoard(page);
    const linkUrl = 'https://example.org/flour';
    const { web, tab } = await openWebPage(context, '<div id="host"></div>');
    await web.evaluate(() => {
      const root = (document.querySelector('#host') as Element).attachShadow({ mode: 'open' });
      root.innerHTML = '<p>See <a>Flour</a> again.</p>';
    });
    // Selected with the mouse, as a right-click does on a Mac: the range Chrome gives does not go into the component. A
    // double click does not select a link's words, so it is one only after.
    await web.locator('#host a').dblclick();
    await web.locator('#host a').evaluate((link, linkUrl) => link.setAttribute('href', linkUrl), linkUrl);
    const [inside, collapsed] = await web.evaluate(() => {
      const selection = getSelection() as Selection;
      return [selection.toString().trim(), selection.getRangeAt(0).collapsed] as const;
    });
    expect(inside).toBe('Flour');
    expect(collapsed).toBe(true);
    await chooseSave(context, tab, { selectionText: inside, linkUrl });
    await expect(card(page)).toBeAttached();
    await expect.poll(() => paperText(card(page))).toBe(`Flour\n${linkUrl}\n\n${BREAD}`);
  });

  test('a selection in a frame is saved with its line breaks', async ({ context, newTab }) => {
    const page = await newTab();
    await openBoard(page);
    await context.route('https://example.com/frame', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<p id="a">Mix</p><p id="b">Rest</p>' }),
    );
    const { web, tab } = await openWebPage(context, '<p>Above</p><iframe src="/frame"></iframe>');
    const frame = web.frame({ url: 'https://example.com/frame' });
    await frame?.evaluate(() => getSelection()?.selectAllChildren(document.body));
    const frameId = await (
      await worker(context)
    ).evaluate(async (tabId) => {
      const frames = await chrome.scripting.executeScript({
        target: { tabId, allFrames: true },
        func: () => location.pathname,
      });
      return frames.find(({ result }) => result === '/frame')?.frameId;
    }, tab.id);
    expect(frameId).toBeGreaterThan(0);
    await chooseSave(context, tab, { selectionText: 'Mix  Rest', frameId });
    await expect(card(page)).toBeAttached();
    await expect.poll(() => paperText(card(page))).toBe(`Mix\n\nRest\n\n${BREAD}`);
  });

  test('a long selection cut in the middle of an emoji keeps its line breaks', async ({ context, newTab }) => {
    const page = await newTab();
    await openBoard(page);
    // The first half of an emoji is character 50,001.
    const { web, tab } = await openWebPage(context, '<p id="a">Mix</p><p id="b"></p>');
    await web.evaluate(() => {
      (document.querySelector('#b') as Element).textContent = 'x'.repeat(50_000 - 5) + '😀'.repeat(10);
    });
    const selectionText = await select(web, '#a', '#b');
    expect(await web.evaluate(() => getSelection()?.toString().charCodeAt(50_000))).toBe(0xd83d);
    await chooseSave(context, tab, { selectionText });
    await expect(card(page)).toBeAttached();
    await expect.poll(() => paperText(card(page))).toMatch(/^Mix\n\nx+\n\[Cut here: .*\]\n\nHow to bake bread\n/);
  });

  test('a page that does not answer does not hold the note back', async ({ context, newTab }) => {
    const page = await newTab();
    await openBoard(page);
    const { web, tab } = await openWebPage(context, '<p id="a">Mix</p><p id="b">Rest</p>');
    const selectionText = await select(web, '#a', '#b');
    // Said from within, before it stops answering: a click that comes sooner would be answered.
    const isBusy = web.waitForEvent('console', (message) => message.text() === 'busy');
    const busy = web.evaluate(() => {
      console.log('busy');
      const end = Date.now() + 12_000;
      while (Date.now() < end);
    });
    await isBusy;
    await chooseSave(context, tab, { selectionText });
    await expect(card(page)).toBeAttached({ timeout: 6_000 });
    await expect.poll(() => paperText(card(page))).toBe(`Mix  Rest\n\n${BREAD}`);
    await busy;
  });
});

test('"nm +" alone opens a new note to write, and "nm +33…" still searches', async ({ context, newTab }) => {
  const page = await newTab();
  await page.goto(page.url().split('#')[0] + '#/main-board');
  await page.bringToFront();
  const background = await worker(context);
  // "+" with a word straight after it is words to search for: the board's search, on them.
  await background.evaluate(() => {
    const event = chrome.omnibox.onInputEntered as unknown as { dispatch(text: string, disposition: string): void };
    event.dispatch('+33612', 'currentTab');
  });
  await expect(page.locator('ntm-board .navbar__search-field')).toHaveJSProperty('value', '+33612');
  expect(await stored(page, 'local', '_ART_BOARD__ART_BOARD_ITEM_IDS__defaultArtBoard')).toBeUndefined();

  // "+" alone: a new note on the board, ready to write in.
  await background.evaluate(() => {
    const event = chrome.omnibox.onInputEntered as unknown as { dispatch(text: string, disposition: string): void };
    event.dispatch('+', 'currentTab');
  });
  await expect(page.locator('ntm-note-card')).toHaveCount(1);
  await expect(page).toHaveURL(/#\/main-board$/);
});

test('a hashtag written in a note of any kind tags it, and the board shows the notes of a tag', async ({ newTab }) => {
  const page = await newTab();
  const recent = { createdDate: new Date().toISOString(), modifiedDate: new Date().toISOString() };
  const card = (id: string, extensionId: string, index: number) => ({
    id,
    boardId: 'defaultArtBoard',
    extensionId,
    colorIndex: 0,
    gridPosition: grid(index),
    properties: {},
    modifiedDate: recent.modifiedDate,
  });
  await seed(page, 'local', {
    ...board(['list', 'note', 'other']),
    // A list: the hashtag in a task.
    ART_BOARD_ITEM__list: card('list', 'ntm-todo-list', 0),
    ITEM_DATA__list: {
      id: 'list',
      dataType: 'todo',
      empty: false,
      ...recent,
      data: JSON.stringify([{ id: 't1', label: 'Oat milk #Groceries' }]),
      properties: { title: 'Shopping' },
    },
    ART_BOARD_ITEM__note: card('note', 'ntm-text-note-element', 1),
    ITEM_DATA__note: { id: 'note', dataType: 'markdown', empty: false, ...recent, data: 'Pho broth' },
    ART_BOARD_ITEM__other: card('other', 'ntm-text-note-element', 2),
    ITEM_DATA__other: { id: 'other', dataType: 'markdown', empty: false, ...recent, data: 'Call the dentist #dentist' },
  });
  await page.goto(page.url().split('#')[0] + '#/main-board');
  const tiles = page.locator('c2-masonry-item');
  await expect(tiles).toHaveCount(3);
  const list = page.locator('ntm-todo-card');
  await expect(list).toContainText('#Groceries');
  await expect(list.locator('ntm-tag-row')).toHaveCount(0);

  // A note: a hashtag typed in it, and it has the tag. Nothing else to fill in.
  const note = page.locator('ntm-note-card', { hasText: 'Pho broth' });
  await notepadSurface(note).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' #groceries');
  await expect(note).toContainText('#groceries');
  await expect(note.locator('ntm-tag-row')).toHaveCount(0);

  // The tags filter in the bar: one tag whatever its case. Picked, the board shows its notes; several, the notes of
  // any of them; none, every note.
  const filter = page.locator('ntm-board .navbar__tags');
  const option = (tag: string) => page.locator('#tags-picker c2-chip', { hasText: tag });
  await filter.click();
  await expect(option('Groceries')).toContainText('2');
  await option('Groceries').click();
  await expect(page).toHaveURL(/[?&]tag=Groceries/);
  await expect(tiles).toHaveCount(2);
  await expect(filter).toContainText('Groceries');
  await expect(page.locator('ntm-board')).not.toContainText('Call the dentist');
  await option('dentist').click();
  await expect(tiles).toHaveCount(3);
  await expect(filter).toContainText('dentist');
  await expect(page.locator('#tags-picker')).toContainText('3 notes shown');
  await page.locator('#tags-picker .tags-picker__clear').click();
  await expect(page).not.toHaveURL(/tag=/);
  await expect(tiles).toHaveCount(3);
  await page.keyboard.press('Escape');

  // The search offers the tag whose name matches, before the notes.
  await page.locator('ntm-board .navbar__search-field').click();
  await page.keyboard.type('#gro');
  const row = page.locator('ntm-board .navbar__search-field c2-list-item').first();
  await expect(row).toContainText('# Groceries');
  await expect(row).toContainText('Tag · 2 notes');
  await row.click();
  await expect(page).toHaveURL(/[?&]tag=Groceries/);
  await expect(tiles).toHaveCount(2);
  await shot(page, 'extension-tags-filter');

  // A tag and words: the words among the notes of the tag. "milk" is only in the list, not in the tagged note.
  await page.goto(page.url().split('?')[0]);
  await page.locator('ntm-board .navbar__search-field').click();
  await page.keyboard.type('#groceries pho');
  const results = page.locator('ntm-board .navbar__search-field c2-list-item');
  await expect(results).toHaveCount(1);
  await expect(results).toContainText('Pho broth');
  await page.keyboard.press('Escape');

  // Under a tag, a note made with New is shown, to be written in, and a note whose tag is being changed stays.
  await page.goto(page.url().split('?')[0] + '?tag=dentist');
  await expect(tiles).toHaveCount(1);
  await page.locator('.navbar__new-button').click();
  await expect(tiles).toHaveCount(2);
  const dentist = page.locator('ntm-note-card', { hasText: 'Call the dentist' });
  await notepadSurface(dentist).click();
  await page.keyboard.press('Control+End');
  for (let i = 0; i < 'dentist'.length; i++) {
    await page.keyboard.press('Backspace');
  }
  await page.keyboard.type('doctor');
  await expect(dentist).toContainText('#doctor');
  await expect(dentist.locator('ntm-tag-row')).toHaveCount(0);
  // No note has #dentist any more, so it filters nothing: the board shows every note, not none, and the note being
  // written in keeps its card and the keys typed.
  await expect(tiles).toHaveCount(4);
  await page.keyboard.type(' asap');
  await expect(dentist).toContainText('Call the dentist #doctor asap');
  await page.reload();
  await expect(page).toHaveURL(/[?&]tag=dentist/);
  await expect(tiles).toHaveCount(4);

  // The hashtag erased, the note no longer has the tag.
  await page.goto(page.url().split('?')[0]);
  await expect(tiles).toHaveCount(4);
  await notepadSurface(note).click();
  await page.keyboard.press('Control+End');
  for (let i = 0; i < ' #groceries'.length; i++) {
    await page.keyboard.press('Backspace');
  }
  await expect(note.locator('ntm-tag-row')).toHaveCount(0);
  await filter.click();
  await expect(option('Groceries')).toContainText('1');
});

test("a page's tags are written in its bar, and the board shows them", async ({ newTab }) => {
  const page = await newTab();
  const recent = { createdDate: new Date().toISOString(), modifiedDate: new Date().toISOString() };
  await seed(page, 'local', {
    ...board(['pg', 'other']),
    ART_BOARD_ITEM__pg: {
      id: 'pg',
      boardId: 'defaultArtBoard',
      extensionId: 'ntm-page',
      colorIndex: 0,
      gridPosition: grid(0),
      properties: {},
      modifiedDate: recent.modifiedDate,
    },
    // A hashtag in a page's words is only a word: a page's tags are those of its bar.
    ITEM_DATA__pg: {
      id: 'pg',
      dataType: 'page',
      empty: false,
      ...recent,
      data: 'Day 1: Alfama #notatag',
      properties: { title: 'Lisbon' },
    },
    ART_BOARD_ITEM__other: {
      id: 'other',
      boardId: 'defaultArtBoard',
      extensionId: 'ntm-text-note-element',
      colorIndex: 0,
      gridPosition: grid(1),
      properties: {},
      modifiedDate: recent.modifiedDate,
    },
    ITEM_DATA__other: { id: 'other', dataType: 'markdown', empty: false, ...recent, data: 'Call the dentist' },
  });
  await page.goto(page.url().split('#')[0] + '#/page/pg');
  const field = page.locator('ntm-page-view .page-bar ntm-tags-field c2-inline-edit');
  await expect(field.locator('.tags-field__tag')).toHaveCount(0);
  await field.click();
  await page.keyboard.type('#travel, ideas #Travel');
  await page.keyboard.press('Enter');
  // Plain stickers, not links.
  await expect(field.locator('.tags-field__tag')).toHaveText(['#travel', '#ideas']);
  await expect(page.locator('ntm-page-view .page-bar a', { hasText: '#travel' })).toHaveCount(0);
  await expect
    .poll(async () => (await stored(page, 'local', 'ITEM_DATA__pg')).properties)
    .toEqual({ title: 'Lisbon', tags: ['travel', 'ideas'] });
  // Opened again, the field keeps its tags: what is typed is added after them.
  await field.click();
  await page.keyboard.type(' #food');
  await page.keyboard.press('Enter');
  await expect(field.locator('.tags-field__tag')).toHaveText(['#travel', '#ideas', '#food']);

  await page.goto(page.url().split('#')[0] + '#/main-board');
  await expect(page.locator('ntm-page-card ntm-tag-row')).toHaveCount(0);
  await page.locator('ntm-board .navbar__tags').click();
  await expect(page.locator('#tags-picker c2-chip')).toHaveCount(3);
  await page.locator('#tags-picker c2-chip', { hasText: 'travel' }).click();
  await expect(page.locator('c2-masonry-item')).toHaveCount(1);
});

test('a Table note syncs its named columns and cells to the Chrome profile and other tabs', async ({ newTab }) => {
  const first = await newTab();
  const second = await newTab();
  await openBoard(second);
  await first.bringToFront();
  await openBoard(first);
  await first.keyboard.press('b');
  const table = first.locator('ntm-table-card');
  const title = table.getByRole('textbox', { name: 'Table title' });
  await title.fill('Shared inventory');
  await title.press('Enter');
  const grid = table.locator('c2-table');
  await grid.locator('c2-inline-edit').first().click();
  const name = grid.locator('c2-inline-edit').first().getByRole('textbox');
  await name.fill('Item');
  await name.press('Enter');
  await grid.getByRole('gridcell').first().dblclick();
  const editor = grid.getByRole('gridcell').first().getByRole('textbox');
  await expect(editor).toBeFocused();
  await first.keyboard.type('Shared books');
  await editor.press('Enter');
  await expect(grid.getByRole('gridcell').first()).toHaveText('Shared books');
  const id = await table.evaluate((element) => element.closest('c2-masonry-item')!.getAttribute('item-id')!);
  await expect
    .poll(() => stored(first, 'sync', `ART_BOARD_ITEM__${id}`), { timeout: 15_000 })
    .toMatchObject({
      extensionId: 'ntm-table',
      workspaceId: 'default',
    });
  await expect
    .poll(() => stored(first, 'sync', `ITEM_DATA__${id}`), { timeout: 15_000 })
    .toMatchObject({
      dataType: 'table',
      properties: { title: 'Shared inventory' },
      data: expect.stringContaining('Shared books'),
    });
  await second.bringToFront();
  const shared = second.locator('ntm-table-card c2-table');
  await expect(shared.getByRole('columnheader').first()).toContainText('Item');
  await expect(shared.getByRole('gridcell').first()).toHaveText('Shared books');
});

test('workspace metadata and note membership sync, and a second open tab sees workspace changes', async ({
  newTab,
}) => {
  const first = await newTab();
  await openBoard(first);
  const second = await newTab();
  await openBoard(second);
  await first.bringToFront();

  const firstSwitcher = first.locator('.navbar__workspace');
  await firstSwitcher.getByRole('button', { name: 'Switch or manage workspaces' }).click();
  await firstSwitcher.locator('c2-menu-item[value="new"]').click();
  const editor = first.locator('ntm-workspace-editor');
  await editor.locator('c2-text-field input').fill('Work');
  await editor.locator('c2-icon-button[value="work"]').click();
  await editor.getByRole('button', { name: 'Create workspace' }).click();
  await expect(firstSwitcher.locator('.navbar__workspace-name')).toHaveText('Work');
  const workspaceId = await first.evaluate(() => new URLSearchParams(location.hash.split('?')[1]).get('workspace'));
  expect(workspaceId).toBeTruthy();
  await newNote(first);
  await first.keyboard.type('Shared project');
  const noteId = await card(first).evaluate((element) => element.closest('c2-masonry-item')!.getAttribute('item-id')!);
  await expect
    .poll(() => stored(first, 'sync', `WORKSPACE__${workspaceId}`), { timeout: 15_000 })
    .toMatchObject({ name: 'Work', icon: 'work', color: 'blue' });
  await expect
    .poll(() => stored(first, 'sync', `ART_BOARD_ITEM__${noteId}`), { timeout: 15_000 })
    .toMatchObject({ workspaceId });

  await second.bringToFront();
  const secondSwitcher = second.locator('.navbar__workspace');
  await secondSwitcher.getByRole('button', { name: 'Switch or manage workspaces' }).click();
  await secondSwitcher.locator(`c2-menu-item[value="workspace:${workspaceId}"]`).click();
  await expect(notepadSurface(card(second))).toHaveText('Shared project');

  const original = await stored(first, 'local', `WORKSPACE__${workspaceId}`);
  await seed(first, 'sync', {
    [`WORKSPACE__${workspaceId}`]: {
      ...original,
      name: 'Projects',
      color: 'green',
      modifiedDate: new Date(Date.now() + 1000).toISOString(),
      sourceId: 'other-device',
    },
  });
  await expect(secondSwitcher.locator('.navbar__workspace-name')).toHaveText('Projects');
  await expect
    .poll(() => stored(second, 'local', `WORKSPACE__${workspaceId}`))
    .toMatchObject({ name: 'Projects', color: 'green' });
});

test('a note added from the address bar before the first tab is no older Noteme', async ({ context, newTab }) => {
  const background = await worker(context);
  await background.evaluate(() =>
    (chrome.omnibox.onInputEntered as unknown as { dispatch(text: string, disposition: string): void }).dispatch(
      '+ Milk',
      'currentTab',
    ),
  );
  const cards = () =>
    background.evaluate(async () =>
      Object.keys(await chrome.storage.local.get(null)).filter((key) => key.startsWith('ART_BOARD_ITEM__')),
    );
  await expect.poll(cards).toHaveLength(1);
  const page = await newTab();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('noteme-news-seen')))
    .toBe(JSON.stringify(NEWS.map(({ id }) => id)));
  await expect(page.locator('ntm-news-sign')).toHaveCount(0);
});

test('a new install is told of nothing new; a Noteme used before What’s new is', async ({ newTab }) => {
  const page = await newTab();
  const sign = page.locator('ntm-home ntm-news-sign').getByRole('button', { name: 'What’s new' });
  const seen = () => page.evaluate(() => localStorage.getItem('noteme-news-seen'));
  await expect.poll(seen).toBe(JSON.stringify(NEWS.map(({ id }) => id)));
  await expect(sign).toHaveCount(0);

  // Notes in chrome.storage and nothing in localStorage, which 2.x never wrote.
  await seed(page, 'local', legacyData);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(sign).toBeVisible();
  await sign.click();
  await expect(page.getByRole('dialog', { name: 'What’s new' })).toBeVisible();
  // Seen on one tab, seen on the next.
  const next = await newTab();
  await expect(next.locator('ntm-home .home__clock')).toBeVisible();
  await expect.poll(seen).not.toBeNull();
  await expect(next.locator('ntm-news-sign')).toHaveCount(0);
});

/** Everything the extension stores on the device and in the profile, taken away: as on a computer never used. */
async function forgetEverything(page: Page): Promise<void> {
  // What this tab still had to send goes as it is left (each record marked until it is there), not after the clearing.
  await page.reload();
  await expect
    .poll(() =>
      page.evaluate(async () =>
        Object.keys(await chrome.storage.local.get(null)).filter((k) => /^SYNC__RETRY__/.test(k)),
      ),
    )
    .toEqual([]);
  await page.evaluate(async () => {
    await chrome.storage.sync.clear();
    await chrome.storage.local.clear();
  });
  await expect
    .poll(() =>
      page.evaluate(async () => Object.keys(await chrome.storage.local.get(null)).filter((k) => !/^DEVICE__/.test(k))),
    )
    .toEqual([]);
}

test('a backup restores 2.x notes in their own form, in every open tab, and nothing in the profile with sync off', async ({
  newTab,
}) => {
  const page = await newTab();
  await setSync(page, false);
  await seed(page, 'local', legacyData);
  const file = await saveBackup(page);
  await forgetEverything(page);

  const board = await newTab();
  await openBoard(board);
  await expect(board.locator('ntm-note-card')).toHaveCount(0);
  await page.bringToFront();
  const panel = await pickBackup(page, file);
  await expect(panel).toContainText('The file has 2 notes.');
  await expect(panel).toContainText('2 notes in it are of a kind Noteme no longer shows.');
  await panel.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(panel.locator('c2-banner')).toContainText('Restored: 2 notes.');

  // The board open in the other tab has them, with their words.
  await expect(board.locator('ntm-note-card')).toHaveCount(2);
  await expect(board.locator('c2-notepad .ProseMirror', { hasText: 'Shopping list' })).toBeVisible();
  const ids: string[] = await stored(page, 'local', '_ART_BOARD_ITEM__IDS');
  expect(ids).toHaveLength(4);
  const records = await Promise.all(ids.map((id) => stored(page, 'local', `ITEM_DATA__${id}`)));
  for (const was of ['quill', 'code', 'vocab', 'v1'] as const) {
    const { data, dataType } = legacyData[`ITEM_DATA__${was}`];
    expect(records).toContainEqual(expect.objectContaining({ data, dataType }));
  }
  expect(await page.evaluate(() => chrome.storage.sync.get(null))).toEqual({});

  // Both tabs restore the same file: it comes back once.
  await board.goto(board.url().split('#')[0] + '#/?settings=1');
  await expect(await pickBackup(board, file)).toContainText('Nothing to restore');
});

test('with sync on, restored notes reach the profile, but for the words too long for it', async ({ newTab }) => {
  const page = await newTab();
  await setSync(page, true);
  await openBoard(page);
  await newNote(page);
  await page.keyboard.type('Short enough');
  const id = await card(page).evaluate((element) => element.closest('c2-masonry-item')!.getAttribute('item-id')!);
  // Sent: nothing of it is still on its way when everything is taken away.
  await expect
    .poll(async () => (await stored(page, 'sync', `ITEM_DATA__${id}`))?.data, { timeout: 15_000 })
    .toBe('Short enough');
  for (const key of [`ART_BOARD_ITEM__${id}`, '_ART_BOARD_ITEM__IDS']) {
    await expect.poll(() => stored(page, 'sync', key), { timeout: 15_000 }).toBeTruthy();
  }
  const long = 'A long story. '.repeat(1000);
  await seed(page, 'local', {
    ...board([id, 'long']),
    ART_BOARD_ITEM__long: { ...legacyData.ART_BOARD_ITEM__quill, id: 'long' },
    ITEM_DATA__long: { ...legacyData.ITEM_DATA__quill, id: 'long', dataType: 'markdown', data: long },
  });
  const file = await saveBackup(page);
  await forgetEverything(page);
  await page.reload();
  const panel = await restoreBackup(page, file);
  await expect(panel.locator('c2-banner')).toContainText('Restored: 2 notes.');

  const profile = () => page.evaluate(() => chrome.storage.sync.get(null)) as Promise<Record<string, string>>;
  const cards = async () => Object.keys(await profile()).filter((key) => key.startsWith('ART_BOARD_ITEM__'));
  const texts = async () => Object.keys(await profile()).filter((key) => key.startsWith('ITEM_DATA__'));
  await expect.poll(cards, { timeout: 15_000 }).toHaveLength(1);
  await expect.poll(texts, { timeout: 15_000 }).toHaveLength(1);
  expect((await profile())[(await texts())[0]]).toContain('Short enough');
  // The card of the long one stays here with its words: alone, it would be a blank note on the other computers.
  await expect
    .poll(() =>
      page.evaluate(async () =>
        Object.keys(await chrome.storage.local.get(null)).filter((k) => /^SYNC__HELD__/.test(k)),
      ),
    )
    .toHaveLength(1);
  expect(await cards()).toHaveLength(1);
});

test('a note the profile still has is not restored a second time next to it', async ({ newTab }) => {
  const page = await newTab();
  await setSync(page, true);
  await openBoard(page);
  await newNote(page);
  await page.keyboard.type('In the profile');
  const id = await card(page).evaluate((element) => element.closest('c2-masonry-item')!.getAttribute('item-id')!);
  await expect
    .poll(async () => (await stored(page, 'sync', `ITEM_DATA__${id}`))?.data, { timeout: 15_000 })
    .toBe('In the profile');
  await expect.poll(() => stored(page, 'sync', `ART_BOARD_ITEM__${id}`), { timeout: 15_000 }).toBeTruthy();
  const file = await saveBackup(page);
  // Another computer of the same profile, before it has taken anything in.
  await page.evaluate(() => chrome.storage.local.clear());
  await expect(await pickBackup(page, file)).toContainText('Nothing to restore');
  expect(await stored(page, 'local', '_ART_BOARD_ITEM__IDS')).toEqual([id]);
});

/**
 * Google, as far as Noteme sees it: an account that says yes or no, and a Drive that keeps what is sent, for every tab
 * and after "another computer" (forgetEverything). Chromium has no Google account to sign in with.
 */
async function fakeDrive(context: BrowserContext) {
  const files = new Map<string, { name: string; appProperties: Record<string, string>; content: Buffer }>();
  const drive = {
    files,
    /** What the user answers in Google's window, and whether they gave access already: then it does not ask. */
    answer: 'yes' as 'yes' | 'no' | 'none',
    granted: false,
    /** Chrome takes its time to say whether they did. */
    slow: false,
    /** How many times Google's window opened, and what answers the one left open, or the slow one. */
    asked: 0,
    reply: (_answer: 'yes' | 'no') => undefined as void,
    full: false,
    drop: false,
    requests: 0,
  };
  let pending: { id: string; change: object } | undefined;
  await context.exposeFunction('askGoogle', (interactive: boolean) => {
    const later = () => new Promise<'yes' | 'no'>((resolve) => (drive.reply = resolve));
    if (!interactive) return drive.slow ? later() : drive.granted ? 'yes' : 'no';
    drive.asked++;
    if (drive.answer === 'none') return later();
    drive.granted = drive.answer === 'yes';
    return drive.answer;
  });
  await context.addInitScript(() => {
    if (typeof chrome === 'undefined' || !chrome.permissions) return;
    const getAuthToken = async ({ interactive }: { interactive: boolean }) => {
      const { askGoogle } = globalThis as unknown as { askGoogle: (interactive: boolean) => Promise<string> };
      const answer = await askGoogle(interactive);
      if (answer !== 'yes') throw new Error('The user did not approve access.');
      return { token: 'token', grantedScopes: ['https://www.googleapis.com/auth/drive.file'] };
    };
    const nothing = async () => undefined;
    const identity = { getAuthToken, removeCachedAuthToken: nothing, clearAllCachedAuthTokens: nothing };
    const answer = () => Object.defineProperty(chrome, 'identity', { configurable: true, value: identity });
    answer();
    // Granting the permission puts Chrome's own in its place.
    const request = chrome.permissions.request.bind(chrome.permissions);
    chrome.permissions.request = (async (wanted: chrome.permissions.Permissions) => {
      const granted = await request(wanted);
      answer();
      return granted;
    }) as typeof chrome.permissions.request;
  });
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Location, Range' };
  await context.route('https://www.googleapis.com/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const json = (body: unknown, status = 200, headers = {}) =>
      route.fulfill({ status, headers: { ...cors, ...headers }, json: body });
    if (request.method() === 'OPTIONS') {
      return route.fulfill({
        status: 204,
        headers: { ...cors, 'Access-Control-Allow-Headers': '*, Authorization', 'Access-Control-Allow-Methods': '*' },
      });
    }
    drive.requests++;
    if (url.searchParams.has('upload_id')) {
      if (request.headers()['content-range']?.startsWith('bytes */')) {
        return route.fulfill({ status: 308, headers: cors });
      }
      if (drive.drop) {
        drive.drop = false;
        return route.abort('connectionreset');
      }
      const { id, change } = pending!;
      files.set(id, { ...files.get(id)!, ...change, content: request.postDataBuffer()! });
      return json({ id });
    }
    expect(request.headers()['authorization']).toBe('Bearer token');
    if (!drive.granted) {
      return json({ error: { errors: [{ reason: 'authError' }] } }, 401);
    }
    if (url.pathname.startsWith('/upload/')) {
      if (drive.full) {
        return json({ error: { errors: [{ reason: 'storageQuotaExceeded' }] } }, 403);
      }
      const id = /files\/(.+)$/.exec(url.pathname)?.[1] ?? `file-${files.size + 1}`;
      pending = { id, change: request.postDataJSON() };
      return json({}, 200, { Location: 'https://www.googleapis.com/upload/drive/v3/files?upload_id=1' });
    }
    const id = /files\/(.+)$/.exec(url.pathname)?.[1];
    return id
      ? route.fulfill({ headers: cors, contentType: 'application/gzip', body: files.get(id)!.content })
      : json({ files: [...files].map(([id, { appProperties }]) => ({ id, appProperties })) });
  });
  return drive;
}

test('a backup saved to Google Drive on one computer is restored from it on another', async ({ context, newTab }) => {
  const drive = await fakeDrive(context);
  const page = await newTab();
  await openBoard(page);
  await newNote(page);
  await page.keyboard.type('Kept in Drive');
  await expect
    .poll(async () => JSON.stringify(await page.evaluate(() => chrome.storage.local.get(null))))
    .toContain('Kept in Drive');
  const panel = await openBackup(page);
  const banner = panel.locator('c2-banner');
  const allowed = () => page.evaluate(() => chrome.permissions.contains({ permissions: ['identity'] }));

  // Nothing is asked of Google, nor of Chrome, before the click. Refused, it can be asked again.
  expect(drive.requests).toBe(0);
  expect(await allowed()).toBe(false);
  drive.answer = 'no';
  const connect = panel.getByRole('button', { name: 'Connect, Google Drive' });
  await connect.click();
  await expect(banner).toContainText('Noteme was not given access.');
  // Google's window left open: the wait can be left.
  drive.answer = 'none';
  await connect.click();
  await expect(panel).toContainText('Waiting for your answer in Google’s window…');
  await panel.getByRole('button', { name: 'Cancel' }).click();
  await expect(connect).toBeEnabled();
  drive.answer = 'yes';
  await connect.click();
  await expect(connect).toHaveCount(0);
  expect(await allowed()).toBe(true);
  await expect(panel).toContainText('Not saved from this computer yet');
  await shot(page, 'drive-connected');

  // The connection drops once on the way.
  drive.drop = true;
  await panel.getByRole('button', { name: 'Save to Google Drive' }).click();
  await expect(banner).toContainText('The backup is in your Google Drive, with 1 note.');
  await expect(panel).toContainText(/Last saved .*20\d\d/);
  const [saved] = drive.files.values();
  expect(saved.appProperties).toMatchObject({ noteme: 'backup', notes: '1' });
  expect(gunzipSync(saved.content).toString('utf8')).toContain('Kept in Drive');
  // Again: in the same file.
  await panel.getByRole('button', { name: 'Save to Google Drive' }).click();
  await expect(banner).toContainText('in your Google Drive');
  expect(drive.files.size).toBe(1);
  drive.full = true;
  await panel.getByRole('button', { name: 'Save to Google Drive' }).click();
  await expect(banner).toContainText('There is no room left in your Google Drive.');
  drive.full = false;

  // Another computer: nothing here, not even who it is.
  await forgetEverything(page);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const there = await openBackup(page);
  await there.getByRole('button', { name: 'Connect, Google Drive' }).click();
  await there.getByRole('button', { name: 'Restore from Google Drive' }).click();
  await expect(there).toContainText('The file has 1 note.');
  await there.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(there.locator('c2-banner')).toContainText('Restored: 1 note.');

  // It keeps a backup of its own, and from then on there are two to choose from.
  await there.getByRole('button', { name: 'Save to Google Drive' }).click();
  await expect(there.locator('c2-banner')).toContainText('in your Google Drive');
  expect(drive.files.size).toBe(2);
  await there.getByRole('button', { name: 'Restore from Google Drive' }).click();
  await expect(there.getByRole('group', { name: 'Which backup?' }).locator('.backup__row')).toHaveCount(2);
  await expect(there.getByText('this computer', { exact: false })).toHaveCount(1);
  await shot(page, 'drive-choice');
  await there.getByRole('button', { name: /^Restore, .*this computer$/ }).click();
  await expect(there).toContainText('Nothing to restore: all of it is already here.');
  await there.getByRole('button', { name: 'Close' }).click();

  // The notes here are gone, and it is saved all the same: the backup that has them stays.
  await forgetEverything(page);
  await there.getByRole('button', { name: 'Save to Google Drive' }).click();
  await expect(there.locator('c2-banner')).toContainText('much less than the last one, which is still there too.');
  expect([...drive.files.values()].map(({ appProperties }) => appProperties['notes'])).toEqual(['1', '1', '0']);

  await there.getByRole('button', { name: 'Disconnect' }).click();
  await expect(there.locator('c2-banner')).toContainText('Your backups are still there.');
  // Connected again, it knows this computer's backup.
  await there.getByRole('button', { name: 'Connect, Google Drive' }).click();
  await expect(there).toContainText(/Last saved .*20\d\d/);
  // Deleted in Drive, it is no longer said to be there.
  const files = [...drive.files];
  drive.files.clear();
  await there.getByRole('button', { name: 'Restore from Google Drive' }).click();
  await expect(there.locator('c2-banner')).toContainText('There is no Noteme backup in your Google Drive yet.');
  await expect(there).toContainText('Not saved from this computer yet');
  files.forEach(([id, file]) => drive.files.set(id, file));
  await there.getByRole('button', { name: 'Disconnect' }).click();
  await expect(there.getByRole('button', { name: 'Connect, Google Drive' })).toBeVisible();
  expect(await allowed()).toBe(false);
  expect(drive.files.size).toBe(3);
});

test('access to Google Drive taken back while it is used is said, and never leaves Settings waiting', async ({
  context,
  newTab,
}) => {
  const drive = await fakeDrive(context);
  const page = await newTab();
  const panel = await openBackup(page);
  await panel.getByRole('button', { name: 'Connect, Google Drive' }).click();
  const save = panel.getByRole('button', { name: 'Save to Google Drive' });
  // Connecting ends with a look at the backups there are.
  await expect(save).toBeEnabled();
  // Taken back in the Google account, between the click and the first request; Google's window would not be answered.
  await context.route('https://www.googleapis.com/drive/v3/files?**', async (route) => {
    drive.granted = false;
    drive.answer = 'none';
    await route.fallback();
  });
  await save.click();
  await expect(panel.locator('c2-banner')).toContainText('Noteme was not given access.');
  await expect(save).toBeEnabled();
  // The next click asks again, and that wait can be left.
  await save.click();
  await expect(panel).toContainText('Waiting for your answer in Google’s window…');
  await panel.getByRole('button', { name: 'Cancel' }).click();
  await expect(save).toBeEnabled();
  // Chrome does not let go of it: still connected, and it is said.
  await page.evaluate((MEANT_TO_FAIL) => {
    const { permissions } = chrome;
    const remove = permissions.remove;
    permissions.remove = (async () => {
      permissions.remove = remove;
      throw new Error(MEANT_TO_FAIL);
    }) as typeof permissions.remove;
  }, MEANT_TO_FAIL);
  await panel.getByRole('button', { name: 'Disconnect' }).click();
  await expect(panel.locator('c2-banner')).toContainText('That did not work with Google Drive');
  await expect(save).toBeEnabled();
  // Disconnected meanwhile, a late yes connects nothing.
  await panel.getByRole('button', { name: 'Disconnect' }).click();
  const connect = panel.getByRole('button', { name: 'Connect, Google Drive' });
  await expect(connect).toBeEnabled();
  drive.reply('yes');
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)));
  await expect(connect).toBeEnabled();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('noteme-drive')!).connected)).toBe(false);

  // Settings closed before Google has to ask: its window does not open over the notes.
  drive.slow = true;
  const { asked } = drive;
  await connect.click();
  await expect(connect).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(page).not.toHaveURL(/settings=1/);
  drive.reply('no');
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)));
  expect(drive.asked).toBe(asked);
  expect(drive.files.size).toBe(0);
});

/** What the pages ask of the background worker, which is not told: the tests write its answers themselves. */
async function askedOfWorker(context: BrowserContext) {
  const asked: unknown[] = [];
  await context.exposeFunction('askWorker', (command: unknown) => void asked.push(command));
  await context.addInitScript(() => {
    if (typeof chrome === 'undefined' || !chrome.runtime) return;
    const { askWorker } = globalThis as unknown as { askWorker: (command: unknown) => Promise<void> };
    chrome.runtime.sendMessage = askWorker as typeof chrome.runtime.sendMessage;
  });
  return asked;
}

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

test('the sync with Google Drive is switched on in Settings, which says how it goes and what to do', async ({
  context,
  newTab,
}) => {
  const drive = await fakeDrive(context);
  const asked = await askedOfWorker(context);
  const page = await newTab();
  // The worker, which this test answers for, syncs by itself once Chrome's sync is off.
  await setSync(page, false);
  const panel = await openBackup(page);
  const status = (record: object) => seed(page, 'local', { DEVICE__DRIVE_SYNC_STATUS: record });
  const control = panel.getByRole('switch', { name: 'Keep your computers in sync' });
  const state = panel.getByRole('status');
  const banner = panel.locator('c2-banner');
  const syncNow = panel.getByRole('button', { name: 'Sync now' });
  // An earlier connection ended badly.
  await status({ at: '2026-01-05T12:00:00.000Z', problem: 'refused' });
  await expect(control).toHaveCount(0);
  await panel.getByRole('button', { name: 'Connect, Google Drive' }).click();

  // Off, and what it does to deleted notes is there to read.
  await expect(control).toHaveJSProperty('checked', false);
  await expect(panel).toContainText('What you delete on one is deleted on the others too');
  await expect(banner).toHaveCount(0);
  await shot(page, 'drive-sync-off');
  expect(asked).toEqual([]);
  await control.click();
  await expect(state).toHaveText('Syncing…');
  expect(await stored(page, 'local', 'DEVICE__DRIVE_SYNC')).toEqual({ on: true });
  expect(asked).toEqual([{ noteme: 'drive-sync' }]);

  // The time the earlier account was synced is not this one's.
  await status({ at: '2026-01-05T12:00:00.000Z', running: new Date().toISOString() });
  await expect(state).toHaveText('Syncing…');
  await status({ at: '2026-01-05T12:00:00.000Z' });
  await expect(state).toHaveText('Not synced yet');
  const at = new Date().toISOString();
  await status({ at });
  await expect(state).toHaveText(/^Last synced .*20\d\d/);
  await shot(page, 'drive-sync-on');
  await syncNow.click();
  await expect(state).toHaveText('Syncing…');
  expect(asked.splice(0)).toHaveLength(2);
  await status({ at, running: new Date().toISOString() });
  await expect(state).toHaveText('Syncing…');
  // Chrome stopped the worker in the middle of it.
  await status({ at, running: minutesAgo(6) });
  await expect(state).toHaveText(/^Last synced/);
  await expect(banner).toHaveCount(0);

  for (const [problem, words] of [
    ['offline', 'There is no connection. Noteme tries again by itself.'],
    ['full', 'There is no room left in your Google Drive.'],
    ['newer', 'Update Noteme on this computer'],
    ['unsupported', 'This browser cannot sign in to Google for Noteme.'],
    ['gone', 'Google did not answer as expected. Noteme tries again by itself.'],
    ['other', 'Google did not answer as expected. Noteme tries again by itself.'],
  ]) {
    await status({ at, problem });
    await expect(banner).toContainText(words);
    await shot(page, `drive-sync-${problem}`);
  }

  // Access taken back: a click asks Google again, then for the sync.
  drive.granted = false;
  await status({ at, problem: 'refused' });
  await expect(banner).toContainText('Google no longer lets Noteme in on this computer.');
  await shot(page, 'drive-sync-refused');
  const { asked: windows } = drive;
  await banner.getByRole('button', { name: 'Connect again' }).click();
  await expect.poll(() => asked.splice(0)).toEqual([{ noteme: 'drive-sync' }]);
  expect(drive.asked).toBe(windows + 1);
  await expect(banner).toHaveCount(0);
  await expect(state).toBeFocused();

  // Many notes gone: nothing syncs before the answer.
  const question = panel.getByRole('group', { name: 'Did you delete these notes?' });
  for (const [answer, many] of [
    ['Bring them back', 'keep'],
    ['Delete them on the others too', 'delete'],
  ]) {
    await status({ at, problem: 'many', many: 40 });
    await expect(question).toContainText('40 notes are gone from this computer. Nothing syncs until you answer.');
    await expect(syncNow).toHaveCount(0);
    await shot(page, 'drive-sync-many');
    await question.getByRole('button', { name: answer }).click();
    await expect(question).toHaveCount(0);
    await expect.poll(() => asked.splice(0)).toEqual([{ noteme: 'drive-sync', many }]);
    await status({ at, running: new Date().toISOString(), problem: 'many', many: 40 });
    await expect(state).toHaveText('Syncing…');
    await expect(question).toHaveCount(0);
  }
  await status({ at: new Date().toISOString() });
  await expect(state).toHaveText(/^Last synced/);

  // Disconnected, it is off, and still is when connected again; on again, it says nothing of before.
  await panel.getByRole('button', { name: 'Disconnect' }).click();
  await expect(panel.getByRole('button', { name: 'Connect, Google Drive' })).toBeVisible();
  expect(await stored(page, 'local', 'DEVICE__DRIVE_SYNC')).toEqual({ on: false });
  await panel.getByRole('button', { name: 'Connect, Google Drive' }).click();
  await expect(control).toHaveJSProperty('checked', false);
  await status({ at: minutesAgo(60), problem: 'offline' });
  await control.click();
  await expect(state).toHaveText('Syncing…');
  await page.reload();
  await expect(state).toHaveText('Not synced yet');
  await expect(banner).toHaveCount(0);
  await control.click();
  await expect(control).toHaveJSProperty('checked', false);
  expect(await stored(page, 'local', 'DEVICE__DRIVE_SYNC')).toEqual({ on: false });
});

test('the sync with Google Drive and the one with the Chrome profile switch each other off', async ({
  context,
  newTab,
}) => {
  await fakeDrive(context);
  await askedOfWorker(context);
  const page = await newTab();
  const panel = await openBackup(page);
  const chromes = page.locator('ntm-settings-panel').getByRole('switch', { name: 'Sync with your Chrome profile' });
  const drives = panel.getByRole('switch', { name: 'Keep your computers in sync' });
  const inDevice = async () => (await stored(page, 'local', 'DEVICE__SETTINGS')).sync;
  await expect(chromes).toHaveJSProperty('checked', true);
  await panel.getByRole('button', { name: 'Connect, Google Drive' }).click();
  await expect(panel).toContainText('It takes the place of the sync with your Chrome profile');
  await drives.click();
  await expect(chromes).toHaveJSProperty('checked', false);
  await expect(drives).toHaveJSProperty('checked', true);
  // What the background worker goes by.
  await expect.poll(inDevice).toBe(false);
  await chromes.click();
  await expect(drives).toHaveJSProperty('checked', false);
  await expect(chromes).toHaveJSProperty('checked', true);
  await expect.poll(inDevice).toBe(true);
  expect(await stored(page, 'local', 'DEVICE__DRIVE_SYNC')).toEqual({ on: false });
});

test('a tab that opens asks for a sync with Google Drive, once it is switched on', async ({ context, newTab }) => {
  const asked = await askedOfWorker(context);
  const page = await newTab();
  await expect(page.locator('.home__time')).toBeVisible();
  await page.evaluate(() => new Promise((resolve) => requestIdleCallback(() => setTimeout(resolve, 200))));
  expect(asked).toEqual([]);
  await seed(page, 'local', { DEVICE__DRIVE_SYNC: { on: true } });
  await newTab();
  await expect.poll(() => asked).toEqual([{ noteme: 'drive-sync' }]);
});

test('a plan added while another tab or the worker changes the plans is not lost, nor is theirs', async ({
  newTab,
}) => {
  const page = await newTab();
  const other = await newTab();
  await seed(page, 'local', { PLAN__ITEMS: { items: [{ id: 'kept', title: 'Dentist', date: '2026-10-15' }] } });
  // It has read the plans, and has yet to write them back.
  await other.evaluate(() => {
    const tab = globalThis as unknown as { write: () => void };
    return new Promise<void>((started) => {
      void navigator.locks.request('noteme:plans', async () => {
        const { items } = JSON.parse((await chrome.storage.local.get('PLAN__ITEMS'))['PLAN__ITEMS'] as string);
        started();
        await new Promise<void>((resolve) => (tab.write = resolve));
        const theirs = { id: 'theirs', title: 'Train', date: '2026-10-15' };
        await chrome.storage.local.set({
          PLAN__ITEMS: JSON.stringify({ items: [...items, theirs], sourceId: 'worker' }),
        });
      });
    });
  });
  await page.bringToFront();
  await page.goto(page.url().split('#')[0] + '#/plan?view=month&date=2026-10-01');
  // Not on the plan it shows.
  await page.locator('c2-month-planner .day[data-date="2026-10-15"]').click({ position: { x: 8, y: 8 } });
  const sheet = page.locator('c2-sheet.plan__day');
  await expect(sheet.locator('.plan__day-item')).toHaveText([/Dentist/]);
  await expect.poll(() => focusedTag(page)).toBe('c2-text-field');
  await page.keyboard.type('Gym');
  await page.keyboard.press('Enter');
  // Shown before it is saved.
  await expect(sheet.locator('.plan__day-item')).toHaveText([/Dentist/, /Gym/]);
  await other.evaluate(() => (globalThis as unknown as { write: () => void }).write());
  await expect
    .poll(async () => (await stored(page, 'local', 'PLAN__ITEMS')).items.map(({ title }: { title: string }) => title))
    .toEqual(['Dentist', 'Train', 'Gym']);
  await expect(sheet.locator('.plan__day-item')).toHaveCount(3);
});

test('Ctrl+S writes the last words at once in the extension’s storage, and says when it could not', async ({
  newTab,
}) => {
  const page = await newTab();
  await openBoard(page);
  await newNote(page);
  const words = () =>
    page.evaluate(async () => {
      const all: Record<string, unknown> = await chrome.storage.local.get(null);
      return Object.keys(all)
        .filter((key) => key.startsWith('ITEM_DATA__'))
        .map((key) => JSON.stringify(all[key]))
        .join('\n');
    });
  await page.keyboard.type('Bus at 22:00');
  await page.keyboard.press('ControlOrMeta+s');
  await expect(toast(page)).toHaveAttribute('message', 'Saved');
  expect(await words()).toContain('Bus at 22:00');

  await page.evaluate((message) => {
    const storage = chrome.storage.local;
    const set = storage.set.bind(storage);
    Object.assign(window, { free: () => (storage.set = set) });
    storage.set = () => Promise.reject(new Error(message));
  }, MEANT_TO_FAIL);
  await page.keyboard.type(' from Hue');
  await page.keyboard.press('ControlOrMeta+s');
  await expect(toast(page)).toHaveAttribute('message', /^Couldn’t save/);
  await page.evaluate(() => (window as unknown as { free: () => void }).free());
  // Nothing more is typed.
  await page.keyboard.press('ControlOrMeta+s');
  await expect(toast(page)).toHaveAttribute('message', 'Saved');
  expect(await words()).toContain('Bus at 22:00 from Hue');
});
