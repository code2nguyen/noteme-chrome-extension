import { expect, type Locator, type Page, test as base } from '@playwright/test';
import { gunzipSync } from 'node:zlib';
import {
  archivePreview,
  archiveRows,
  backgroundState,
  bell,
  nextDay,
  card,
  chooseMore,
  commonsCredits,
  focusedTag,
  mockPhotoSources,
  newNote,
  newPage,
  notepadSurface,
  notifications,
  openBackup,
  openBoard,
  pickBackup,
  restoreBackup,
  saveBackup,
  pageSurface,
  shot,
  tiles,
  toast,
  undo,
} from './helpers';
import { NEWS, NEWS_SHOWN, type NewsId } from '../src/app/whats-new/news';
import { NEWS_TEXTS } from '../src/app/whats-new/news-texts';

// The production build served as a web page: storage is localStorage (DevStorageApi). Every test fails on an
// uncaught error or a console error.
const test = base.extend<{ errors: string[] }>({
  errors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      await use(errors);
      expect(errors, 'errors in the page').toEqual([]);
    },
    { auto: true },
  ],
});

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Add to a page's or flow's title and choose an item of its menu, as typing and then a quick click would, but in one
 * go in the page: the menu then always acts while that edit still waits for its save (300ms), however slow the
 * machine. A zero timeout in between lets Angular render the edit first, as it would between a key and a click; it
 * is due long before the save's timer, so it runs first.
 */
const editTitleAndChoose = (page: Page, title: string, menu: string, text: string, value: string) =>
  page.evaluate(
    async ([title, menu, text, value]) => {
      const field = document.querySelector(title) as HTMLElement & { value: string; editing?: boolean };
      // An open inline edit would commit its (empty) draft over this value when it closes: close it first, unsaved.
      if (field.editing) {
        field.editing = false;
      }
      field.value += text;
      // A title (an inline edit) saves once committed, on change.
      field.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve));
      document.querySelector(menu)!.dispatchEvent(new CustomEvent('menu-select', { detail: { value } }));
    },
    [title, menu, text, value],
  );
const PAGE_TITLE = 'ntm-page-view c2-inline-edit.page__title';
const PAGE_MENU = 'ntm-page-view c2-menu';

/** Wait for a page or flow title to be stored (saves are debounced), rather than for a fixed time. */
const saved = (page: Page, title: string) =>
  expect
    .poll(() =>
      page.evaluate(() =>
        Object.entries(localStorage)
          .filter(([key]) => key.startsWith('noteme-dev:ITEM_DATA__'))
          .map(([, value]) => JSON.parse(value).properties?.title),
      ),
    )
    .toContain(title);

/** A note: its id, kind, type of data, title and data. */
type SampleNote = [string, string, string, string, string];

/** One note of each kind but the quick note, as Noteme stores them. */
const SAMPLES: SampleNote[] = [
  [
    'list',
    'ntm-todo-list',
    'todo',
    'Before the trip',
    JSON.stringify([
      { id: '1', label: 'Passport', done: true },
      { id: '2', label: 'Tickets' },
    ]),
  ],
  ['page', 'ntm-page', 'page', 'Trip plan', '## Day one\n\nWalk by the lake'],
  [
    'sheet',
    'ntm-sheet',
    'sheet',
    'Budget',
    JSON.stringify({
      columns: [{ label: 'Item' }, { label: 'Price' }],
      data: [
        ['Hotel', '120'],
        ['Total', '=B1'],
      ],
      rows: 2,
    }),
  ],
  [
    'table',
    'ntm-table',
    'table',
    'People',
    JSON.stringify({
      columns: [
        { id: 'a', label: 'Name' },
        { id: 'b', label: 'City' },
      ],
      rows: [{ id: 'r', a: 'Linh', b: 'Hue' }],
    }),
  ],
  [
    'flow',
    'ntm-flow',
    'flow',
    '',
    JSON.stringify({
      nodes: [
        { id: '1', label: 'Pack' },
        { id: '2', label: 'Leave' },
      ],
      edges: [{ source: '1', target: '2' }],
    }),
  ],
];

/** `count` notes last written in three months ago, "Note 0" first: the board keeps ten, the others are Older notes. */
const seedOldNotes = (page: Page, count: number) =>
  page.evaluate((count) => {
    const set = (key: string, value: unknown) => localStorage.setItem(`noteme-dev:${key}`, JSON.stringify(value));
    const date = new Date(Date.now() - 90 * 86_400_000).toISOString();
    const ids = Array.from({ length: count }, (_, index) => `old-${index}`);
    set('_ART_BOARD_ITEM__IDS', ids);
    set('_ART_BOARD__ART_BOARD_ITEM_IDS__defaultArtBoard', ids);
    ids.forEach((id, order) => {
      set(`ART_BOARD_ITEM__${id}`, {
        id,
        boardId: 'defaultArtBoard',
        extensionId: 'ntm-text-note-element',
        colorIndex: 0,
        gridPosition: { order, rows: 10, screenColumns: { Large: 3, Medium: 3, Small: 3, XSmall: 1 } },
        properties: {},
        modifiedDate: date,
      });
      set(`ITEM_DATA__${id}`, {
        id,
        dataType: 'markdown',
        empty: false,
        data: `Note ${order}`,
        createdDate: date,
        modifiedDate: date,
      });
    });
  }, count);

/** A message has the colour and the icon of its kind, on screen as under the bell. */
async function expectToastLook(message: Locator, colour: string, icon: string): Promise<void> {
  await expect(message.locator('[part="container"]')).toHaveCSS('background-color', colour);
  await expect(message.locator(`c2-phosphor-${icon}`)).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await mockPhotoSources(page);
  await page.goto('/');
});

test('home shows the clock, a photo and the quote, and opens the board', async ({ page }) => {
  await expect(page.locator('.home__time')).toHaveText(/^\d{2}:\d{2}$/);
  await expect(page.locator('.home__date')).toContainText(String(new Date().getFullYear()));
  // A bundled photo stands in on the very first tab, then the first downloaded one takes over.
  await expect(page.locator('.home__credit a')).toHaveText(new RegExp(commonsCredits.map(escape).join('|')));
  await expect(page.locator('.home__photo')).toHaveAttribute('src', /^blob:/);
  await expect(page.locator('.home__quote blockquote')).not.toBeEmpty();
  // Site shortcuts need chrome.topSites: nothing to show in a plain web page.
  await expect(page.locator('.home__sites, .home__ask')).toHaveCount(0);
  await shot(page, '01-home');
  await openBoard(page);
  await expect(page).toHaveURL(/#\/main-board$/);
  await expect(page.locator('.board__empty [slot="title"]')).toHaveText('Nothing here yet');
  await expect(page.locator('.board__empty [slot="description"]')).toHaveText(
    'Press N for a note, P for a paper, F for a flow or T for a to do.',
  );
  await shot(page, '02-board-empty');
});

test('the clock opens the notes, and only the clock: a click beside it stays home', async ({ page }) => {
  const clock = page.locator('.home__clock');
  const box = (await clock.boundingBox())!;
  const main = (await page.locator('.home__main').boundingBox())!;
  // As wide as its text, not the whole column, so the shortcuts and the space around it are not part of it.
  expect(box.width).toBeLessThan(main.width / 2);
  await page.mouse.click(box.x - 40, box.y + box.height / 2);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height + 20);
  await expect(page).toHaveURL(/#\/$/);
  await clock.click();
  await expect(page).toHaveURL(/#\/main-board$/);
});

test('a note is focused and lit up on creation, saved and restored after a reload', async ({ page }) => {
  await openBoard(page);
  const note = await newNote(page);
  await expect(notepadSurface(note)).toHaveAttribute('autocorrect', 'off');
  await expect(notepadSurface(note)).toHaveAttribute('spellcheck', 'false');
  await expect(note.locator('.note__beam')).toBeVisible();
  // Typing right away must land in the new note (spaces included), not on the button that created it.
  await page.keyboard.type('Buy milk and bread');
  await expect(notepadSurface(note)).toHaveText('Buy milk and bread');
  await expect(page.locator('ntm-note-card')).toHaveCount(1);
  await page.waitForTimeout(500); // edits are saved after a 300ms debounce
  await shot(page, '03-text-note');

  await page.reload();
  await openBoard(page);
  await expect(notepadSurface(card(page))).toHaveText('Buy milk and bread');
});

test('notepad formatting is stored as markdown', async ({ page }) => {
  await openBoard(page);
  const note = await newNote(page);
  await page.keyboard.type('plain ');
  await page.keyboard.press('ControlOrMeta+b');
  await page.keyboard.type('bold');
  await page.waitForTimeout(500);
  const stored = await page.evaluate(() =>
    Object.entries(localStorage)
      .filter(([key]) => key.startsWith('noteme-dev:ITEM_DATA__'))
      .map(([, value]) => JSON.parse(value)),
  );
  expect(stored).toHaveLength(1);
  expect(stored[0]).toMatchObject({ dataType: 'markdown', data: 'plain **bold**' });
  await expect(note.locator('c2-notepad strong')).toHaveText('bold');
});

test('tearing off a page clears the note, and the cleared note is saved', async ({ page }) => {
  await openBoard(page);
  const note = await newNote(page);
  await page.keyboard.type('Call the plumber');
  await expect(notepadSurface(note)).toHaveText('Call the plumber');
  await note.hover();
  await note.locator('c2-notepad').getByRole('button', { name: 'Tear off' }).click();
  // The torn sheet is a copy of the page while it flies off: wait for it to go.
  await expect(note.locator('c2-notepad .ProseMirror')).toHaveCount(1);
  await expect(notepadSurface(note)).toHaveText('');
  await expect
    .poll(() =>
      page.evaluate(() =>
        Object.entries(localStorage)
          .filter(([key]) => key.startsWith('noteme-dev:ITEM_DATA__'))
          .map(([, value]) => JSON.parse(value).data),
      ),
    )
    .toEqual(['']);
  // The stack of sheets under a tear-off pad still fits the card.
  const body = note.locator('.note__body');
  expect(await body.evaluate((element) => element.scrollHeight - element.clientHeight)).toBe(0);
  await page.reload();
  await openBoard(page);
  await expect(notepadSurface(card(page))).toHaveText('');
});

test('a page is written full screen, with markdown and code, and shows as a card', async ({ page }) => {
  await openBoard(page);
  await newPage(page);
  await page.keyboard.type('Setting up the new laptop');
  await page.keyboard.press('Enter'); // from the title to the page
  await expect.poll(() => focusedTag(page)).toBe('c2-page-editor');
  await expect(pageSurface(page)).toHaveAttribute('autocorrect', 'off');
  await expect(pageSurface(page)).toHaveAttribute('spellcheck', 'false');
  await page.keyboard.type('## Install');
  await page.keyboard.press('Enter');
  await page.keyboard.type('[] Back up the old laptop');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('```sh');
  await page.keyboard.press('Enter');
  await page.keyboard.type('brew install node git');
  const surface = pageSurface(page);
  await expect(surface.locator('h2')).toHaveText('Install');
  await expect(page.locator('.page__outline-link')).toHaveText('Install');
  await expect(surface.locator('pre')).toContainText('brew install node git');
  await expect(page.locator('.page-bar__status')).toHaveText(/^Saved/);
  // Said to a screen reader once the save ends, through the page's one live region.
  await expect(page.locator('[data-c2-live-region] [aria-live="polite"]')).toContainText('Saved');
  await shot(page, '04-page');

  const stored = await page.evaluate(() =>
    Object.entries(localStorage)
      .filter(([key]) => key.startsWith('noteme-dev:ITEM_DATA__'))
      .map(([, value]) => JSON.parse(value)),
  );
  expect(stored).toHaveLength(1);
  expect(stored[0]).toMatchObject({ dataType: 'page', properties: { title: 'Setting up the new laptop' } });
  expect(stored[0].data).toContain('## Install');
  expect(stored[0].data).toContain('- [ ] Back up the old laptop');
  expect(stored[0].data).toContain('```sh\nbrew install node git\n```');

  // Reloading the page keeps it; back on the board it is a card that opens it again.
  await page.reload();
  await expect(page.locator(PAGE_TITLE)).toHaveJSProperty('value', 'Setting up the new laptop');
  await expect(pageSurface(page).locator('h2')).toHaveText('Install');
  await page.locator('.page-bar__back').click();
  const pageCard = page.locator('ntm-page-card');
  await expect(pageCard.locator('.page-card__title')).toHaveText('Setting up the new laptop');
  await expect(pageCard.locator('.page-card__kind')).toHaveAttribute('aria-label', 'Paper');
  await expect(pageCard.locator('c2-phosphor-scroll svg')).toBeVisible();
  await expect(pageCard.locator('c2-relative-time')).toHaveCount(0);
  // Its card shows the page as it is laid out, read-only.
  const cardText = pageCard.locator('c2-page-editor .ProseMirror');
  await expect(cardText.locator('h2')).toHaveText('Install');
  await expect(cardText).toContainText('Back up the old laptop');
  await expect(cardText.locator('pre')).toContainText('brew install node git');
  await expect(cardText).toHaveAttribute('contenteditable', 'false');
  await shot(page, '05-board-with-page');
  await pageCard.click();
  await expect(pageSurface(page)).toContainText('Back up the old laptop');
});

test('a paper has a live collapsible outline and saves its own page width', async ({ page }) => {
  await openBoard(page);
  await newPage(page);
  await page.keyboard.type('Long paper');
  await page.keyboard.press('Enter');
  await saved(page, 'Long paper');
  // An older paper has Markdown and a title but no layout preferences.
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((key) => key.startsWith('noteme-dev:ITEM_DATA__'))!;
    const data = JSON.parse(localStorage.getItem(key)!);
    data.data = [
      '# Introduction',
      ...Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1}`),
      '## Details',
      '```md\n# Inside code\n```',
      '# Conclusion',
      'Last paragraph',
    ].join('\n\n');
    localStorage.setItem(key, JSON.stringify(data));
  });
  const firstUrl = page.url().replace('?new=1', '');
  await page.goto(firstUrl);
  await page.reload();
  const outline = page.locator('.page__outline');
  const links = outline.locator('c2-button');
  await expect(links).toHaveText(['Introduction', 'Details', 'Conclusion']);
  const editor = page.locator('.page__editor');
  const normalWidth = (await editor.boundingBox())!.width;
  await links.nth(1).click();
  await expect(pageSurface(page).locator('h2')).toBeInViewport();
  await pageSurface(page).locator('h2').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' revised');
  await expect(links.nth(1)).toHaveText('Details revised');

  const actions = page.locator('ntm-page-view c2-icon-button[aria-label="Paper actions"]');
  await actions.click();
  await page.locator('c2-menu-item[value="width"]').hover();
  await expect(page.locator('c2-menu-item[value="width-normal"]')).toHaveJSProperty('checked', true);
  await page.locator('c2-menu-item[value="width-wide"]').click();
  await expect(page.locator('.page')).toHaveClass(/page--wide/);
  expect((await editor.boundingBox())!.width).toBeGreaterThan(normalWidth);
  await page.locator('c2-icon-button[aria-label="Hide table of contents"]').click();
  await expect(outline).toHaveCount(0);
  await expect(page.locator('.page-bar__status')).toHaveText(/^Saved/);
  await page.reload();
  await expect(page.locator('.page')).toHaveClass(/page--wide/);
  await expect(outline).toHaveCount(0);
  await page.locator('c2-icon-button[aria-label="Show table of contents"]').click();
  await expect(links).toHaveText(['Introduction', 'Details revised', 'Conclusion']);
  await shot(page, 'page-wide-outline');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(outline).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('.page-bar__back').click();
  await newPage(page);
  await page.keyboard.type('Other paper');
  await page.keyboard.press('Enter');
  await page.keyboard.type('## Other section');
  await page.keyboard.press('Enter');
  await expect(links).toHaveText('Other section');
  await expect(page.locator('.page')).not.toHaveClass(/page--wide/);
  await expect(page.locator('.page-bar__status')).toHaveText(/^Saved/);
  await page.goto(firstUrl);
  await expect(page.locator('.page')).toHaveClass(/page--wide/);
  await expect(links).toHaveText(['Introduction', 'Details revised', 'Conclusion']);
  await actions.click();
  await page.locator('c2-menu-item[value="width"]').hover();
  await expect(page.locator('c2-menu-item[value="width-wide"]')).toHaveJSProperty('checked', true);
  await page.locator('c2-menu-item[value="width-normal"]').click();
  await expect(page.locator('.page')).not.toHaveClass(/page--wide/);
  await expect(page.locator('.page-bar__status')).toHaveText(/^Saved/);
  await page.reload();
  await expect(page.locator('.page')).not.toHaveClass(/page--wide/);
});

test('a page left empty is not kept, and a page can be deleted', async ({ page }) => {
  await openBoard(page);
  await newPage(page);
  await page.locator('.page-bar__back').click();
  await expect(page.locator('.board__empty')).toBeVisible();
  await expect(tiles(page)).toHaveCount(0);

  await newPage(page);
  await page.keyboard.type('Short-lived');
  await page.locator('ntm-page-view c2-icon-button[aria-label="Paper actions"]').click();
  await page.locator('ntm-page-view c2-menu-item[value="delete"]').click();
  await expect(page).toHaveURL(/#\/main-board$/);
  await expect(tiles(page)).toHaveCount(0);
  const keys = await page.evaluate(() => Object.keys(localStorage).filter((key) => key.includes('ITEM_DATA__')));
  expect(keys).toEqual([]);
});

test('a page shows its editor only once its stored data is read', async ({ page }) => {
  await openBoard(page);
  await newPage(page);
  await page.keyboard.type('Alpha');
  await page.keyboard.press('Enter'); // the title is saved once committed
  await saved(page, 'Alpha');
  await page.reload();
  await expect(page.locator(PAGE_TITLE)).toHaveJSProperty('value', 'Alpha');
  await expect(page.locator('ntm-page-view c2-page-editor')).toHaveCount(1);
  await expect(page.locator('ntm-page-view main[aria-busy]')).toHaveCount(0);
  await expect(page.locator('.page-bar__status')).not.toHaveText('Loading…');

  await page.goto(`/#/page/${crypto.randomUUID()}`);
  await expect(page.locator('ntm-page-view .page--missing')).toBeVisible();
  await expect(page.locator('ntm-page-view c2-page-editor')).toHaveCount(0);
});

test('a page or flow view reused for another one shows that one', async ({ page }) => {
  const idOf = () => new URL(page.url()).hash.match(/^#\/(?:page|flow)\/([\w-]+)/)![1];
  await openBoard(page);
  const pages: Record<string, string> = {};
  for (const title of ['Alpha', 'Beta']) {
    await newPage(page);
    await page.keyboard.type(title);
    await page.keyboard.press('Enter');
    pages[title] = idOf();
    await saved(page, title);
    await page.locator('.page-bar__back').click();
  }
  const pageTitle = page.locator(PAGE_TITLE);
  for (const title of ['Alpha', 'Beta', 'Alpha']) {
    await page.evaluate((id) => (location.hash = `#/page/${id}`), pages[title]);
    await expect(pageTitle).toHaveJSProperty('value', title);
  }

  await page.locator('.page-bar__back').click();
  const flows: Record<string, string> = {};
  for (const title of ['Gamma', 'Delta']) {
    await page.keyboard.press('f');
    await expect(page).toHaveURL(/#\/flow\/[\w-]+\?new=1$/);
    await expect.poll(() => focusedTag(page)).toBe('c2-inline-edit');
    await page.keyboard.type(title);
    await page.keyboard.press('Enter');
    flows[title] = idOf();
    await saved(page, title);
    await page.locator('.flow-bar__back').click();
    await expect(page.locator('ntm-board')).toBeVisible();
  }
  const flowTitle = page.locator('ntm-flow-view c2-inline-edit.flow-bar__title');
  for (const title of ['Gamma', 'Delta', 'Gamma']) {
    await page.evaluate((id) => (location.hash = `#/flow/${id}`), flows[title]);
    await expect(flowTitle).toHaveJSProperty('value', title);
  }
});

test('a long paper is read on its card: it scrolls there, its text can be selected, and a click opens it', async ({
  page,
}) => {
  await page.evaluate(() => {
    const put = (key: string, value: unknown) => localStorage.setItem(`noteme-dev:${key}`, JSON.stringify(value));
    const now = new Date().toISOString();
    put('_ART_BOARD_ITEM__IDS', ['long']);
    put('_ART_BOARD__ART_BOARD_ITEM_IDS__defaultArtBoard', ['long']);
    put('ART_BOARD_ITEM__long', {
      id: 'long',
      boardId: 'defaultArtBoard',
      extensionId: 'ntm-page',
      colorIndex: 0,
      properties: {},
      gridPosition: { order: 0, rows: 0, screenColumns: { Large: 3, Medium: 3, Small: 3, XSmall: 1 } },
      modifiedDate: now,
    });
    const lines = Array.from({ length: 40 }, (_, index) => `Paragraph ${index + 1} of the paper`);
    put('ITEM_DATA__long', {
      id: 'long',
      data: ['## Plan', '- [x] Done already', '| a | b |\n| --- | --- |\n| 1 | 2 |', ...lines].join('\n\n'),
      dataType: 'page',
      empty: false,
      properties: { title: 'Long read' },
      createdDate: now,
      modifiedDate: now,
    });
  });
  await page.reload();
  await openBoard(page);
  const pageCard = page.locator('ntm-page-card');
  const body = pageCard.locator('.page-card__body');
  const text = body.locator('.ProseMirror');
  await expect(text.locator('h2')).toHaveText('Plan');
  await expect(text.locator('c2-spreadsheet')).toBeVisible();
  const last = text.getByText('Paragraph 40 of the paper');
  await expect(last).not.toBeInViewport();
  await shot(page, 'paper-card');

  await body.hover();
  await page.mouse.wheel(0, 5000);
  await expect(last).toBeInViewport();

  // Selecting a passage is not a click.
  const box = (await last.boundingBox())!;
  await page.mouse.move(box.x + 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 90, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('ntm-board')).toBeVisible();
  await expect(page).toHaveURL(/#\/main-board$/);

  await last.click();
  await expect(page).toHaveURL(/#\/page\/long$/);
  await page.locator('.page-bar__back').click();
  await pageCard.getByRole('link', { name: 'Long read' }).press('Enter');
  await expect(page).toHaveURL(/#\/page\/long$/);
});

test('a new page or flow left immediately is not kept', async ({ page }) => {
  const itemDataKeys = () =>
    page.evaluate(() => Object.keys(localStorage).filter((key) => key.includes('ITEM_DATA__')));
  await openBoard(page);
  for (const [key, route] of [
    ['p', 'page'],
    ['f', 'flow'],
  ]) {
    await page.keyboard.press(key);
    await expect(page).toHaveURL(new RegExp(`#/${route}/[\\w-]+\\?new=1$`));
    await page.goBack();
    await expect(page).toHaveURL(/#\/main-board$/);
    await expect(page.locator('ntm-board')).toBeVisible();
    await expect(tiles(page)).toHaveCount(0);
    await expect.poll(itemDataKeys).toEqual([]);
  }
});

test('holding P creates a single page', async ({ page }) => {
  await openBoard(page);
  // A held key repeats: the second and third keydown carry `repeat`.
  for (let i = 0; i < 3; i++) {
    await page.keyboard.down('p');
  }
  await page.keyboard.up('p');
  await expect(page).toHaveURL(/#\/page\/[\w-]+\?new=1$/);
  await expect.poll(() => focusedTag(page)).toBe('c2-inline-edit');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Held');
  await page.keyboard.press('Enter');
  await saved(page, 'Held');
  await page.locator('.page-bar__back').click();
  await expect(page.locator('ntm-page-card')).toHaveCount(1);
  await expect(tiles(page)).toHaveCount(1);
  const boardIds = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('noteme-dev:_ART_BOARD__ART_BOARD_ITEM_IDS__defaultArtBoard') ?? '[]'),
  );
  expect(boardIds).toHaveLength(1);
});

test('N and P start a note or a page from the keyboard', async ({ page }) => {
  await openBoard(page);
  await page.keyboard.press('n');
  await expect(page.locator('ntm-note-card')).toHaveCount(1);
  await expect.poll(() => focusedTag(page)).toBe('c2-notepad');
  // Typing in a note never starts another one.
  await page.keyboard.type('no new pages');
  await expect(page.locator('ntm-note-card')).toHaveCount(1);
  await page.locator('c2-masonry').click({ position: { x: 5, y: 5 }, force: true });
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('p');
  await expect(page).toHaveURL(/#\/page\//);
});

test('the New menu opens with the mouse resting on New, and leaves the focus in the note being written', async ({
  page,
}) => {
  await openBoard(page);
  const menu = page.locator('c2-menu.navbar__new');
  const isOpen = () => menu.evaluate((element) => (element as HTMLElement & { open: boolean }).open);
  // With nothing focused, the menu does not keep the focus either: a note about to take it (one "+ Note" on Home
  // creates, with the pointer left where New appears) still can.
  await page.locator('.navbar__new-button').hover();
  await expect.poll(isOpen).toBe(true);
  for (const [kind, icon] of [
    ['note', 'notepad'],
    ['page', 'scroll'],
    ['flow', 'share-network'],
    ['todo', 'check-square'],
    ['table', 'list-dashes'],
    ['sheet', 'dots-nine'],
  ]) {
    const typeIcon = menu.locator(`c2-menu-item[value="${kind}"] c2-phosphor-${icon}`);
    await expect(typeIcon.locator('svg')).toBeVisible();
    await expect(typeIcon).toHaveJSProperty('weight', 'regular');
    await expect(typeIcon).toHaveCSS('width', '20px');
    await expect(typeIcon).toHaveCSS('height', '20px');
  }
  const firstItem = (await menu.locator('c2-menu-item').first().boundingBox())!;
  const lastItem = (await menu.locator('c2-menu-item').last().boundingBox())!;
  await page.screenshot({
    path: 'test-results/screenshots/note-type-icons.png',
    animations: 'disabled',
    clip: {
      x: firstItem.x - 4,
      y: firstItem.y - 4,
      width: firstItem.width + 8,
      height: lastItem.y + lastItem.height - firstItem.y + 8,
    },
  });
  await expect.poll(() => focusedTag(page)).toBe('body');
  await page.mouse.move(400, 600);
  await expect.poll(isOpen).toBe(false);
  await page.keyboard.press('n');
  await expect.poll(() => focusedTag(page)).toBe('c2-notepad');
  await page.keyboard.type('hello');

  // Resting on New opens the menu; the keys still go to the note.
  await page.locator('.navbar__new-button').hover();
  await expect.poll(isOpen).toBe(true);
  await page.keyboard.type(' world');
  await expect(notepadSurface(card(page))).toHaveText('hello world');
  // Crossing over to the menu keeps it open; leaving both closes it.
  await page.locator('.navbar__new c2-menu-item[value="flow"]').hover();
  await expect.poll(isOpen).toBe(true);
  await page.mouse.move(400, 600);
  await expect.poll(isOpen).toBe(false);

  // A kind picked from the hover menu is created.
  await page.locator('.navbar__new-button').hover();
  await expect.poll(isOpen).toBe(true);
  await page.locator('.navbar__new c2-menu-item[value="todo"]').click();
  await expect(page.locator('ntm-todo-card')).toHaveCount(1);

  // A click on New writes a note at once, and the menu stays shut while the pointer is still on New.
  await page.mouse.move(400, 600);
  await page.locator('.navbar__new-button').click();
  await expect(page.locator('ntm-note-card')).toHaveCount(2);
  await expect.poll(() => focusedTag(page)).toBe('c2-notepad');
  await page.waitForTimeout(400);
  expect(await isOpen()).toBe(false);
  // Leaving New and resting on it again opens the menu.
  await page.mouse.move(400, 600);
  await page.locator('.navbar__new-button').hover();
  await expect.poll(isOpen).toBe(true);
});

test('the customize panel of a to-do list floats whole in the window, however short its card', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await openBoard(page);
  await page.keyboard.press('t');
  const list = page.locator('ntm-todo-card');
  await expect(list).toHaveCount(1);
  await page.keyboard.press('Escape');
  await list.getByRole('button', { name: 'Customize look' }).click();
  const panel = list.getByRole('region', { name: 'Customize the list' });
  await expect(panel).toBeVisible();
  // All of it is in view without scrolling the card, its last choices included.
  await expect(panel.getByRole('radio', { name: 'None' })).toBeInViewport({ ratio: 1 });
  await panel.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
  await shot(page, '04-todo-customize');
  await panel.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(panel).toHaveCount(0);
});

test('a to-do list reopens on the filter tab it was left on', async ({ page }) => {
  await openBoard(page);
  await page.keyboard.press('t');
  const list = page.locator('ntm-todo-card');
  await page.keyboard.type('Groceries');
  await page.keyboard.press('Enter');
  const add = list.getByRole('textbox', { name: 'New task' });
  for (const task of ['Oat milk', 'Bread']) {
    await add.fill(task);
    await add.press('Enter');
  }
  await list.getByRole('checkbox').last().click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        Object.entries(localStorage).some(
          ([key, value]) => key.startsWith('noteme-dev:ITEM_DATA__') && /done\W+true/.test(value),
        ),
      ),
    )
    .toBe(true);
  await list.locator('c2-tab[for="filter-done"]').click();
  await expect(list.getByRole('checkbox')).toHaveCount(1);

  await page.reload();
  await expect(list.locator('c2-tabs')).toHaveAttribute('selected-tab', 'filter-done');
  await expect(list.getByRole('checkbox')).toHaveCount(1);

  // Deleted, the list leaves nothing of it behind in localStorage.
  await list.getByRole('button', { name: 'To do actions' }).click();
  await list.locator('c2-menu-item[value="delete"]').click();
  await expect
    .poll(() => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('c2-todo-list:'))))
    .toEqual([]);
});

test('a to-do list is named, filled and checked off on its card, and kept after a reload', async ({ page }) => {
  await openBoard(page);
  await page.keyboard.press('t');
  const list = page.locator('ntm-todo-card');
  await expect(list).toHaveCount(1);
  // A new list opens with its title ready for writing, in place.
  const title = list.getByRole('textbox', { name: 'List title' });
  await expect(title).toBeFocused();
  await page.keyboard.type('Groceries');
  await page.keyboard.press('Enter');
  await expect(title).toHaveCount(0);
  await expect(list.getByRole('heading', { name: 'Groceries' })).toBeVisible();

  // The tile's actions come after the list's palette button, as on a note.
  const order = await list
    .locator('c2-todo-list .actions')
    .evaluate((actions) => [...actions.children].map((child) => child.localName));
  expect(order).toEqual(['button', 'slot']);

  const add = list.getByRole('textbox', { name: 'New task' });
  for (const task of ['Oat milk - the barista one', 'Bread']) {
    await add.fill(task);
    await add.press('Enter');
  }
  await expect(list.getByRole('checkbox')).toHaveCount(2);
  await list.getByRole('checkbox').last().click();
  await expect(list.getByRole('checkbox').last()).toHaveAttribute('aria-checked', 'true');
  await shot(page, 'todo-list-card');

  await expect
    .poll(() =>
      page.evaluate(() =>
        Object.entries(localStorage)
          .filter(([key]) => key.startsWith('noteme-dev:ITEM_DATA__'))
          .map(([, value]) => JSON.parse(value))
          .filter((data) => data.dataType === 'todo')
          .map((data) => [
            data.properties?.title,
            JSON.parse(data.data).map((task: { label: string; done?: boolean }) => [task.label, !!task.done]),
          ]),
      ),
    )
    .toEqual([
      [
        'Groceries',
        [
          ['Oat milk', false],
          ['Bread', true],
        ],
      ],
    ]);

  await page.reload();
  await expect(list.getByRole('heading', { name: 'Groceries' })).toBeVisible();

  // Renamed in place from its menu.
  await list.getByRole('button', { name: 'To do actions' }).click();
  await list.locator('c2-menu-item[value="rename"]').click();
  await expect(title).toBeFocused();
  await page.keyboard.type('Weekend shopping');
  await page.keyboard.press('Enter');
  await expect(list.getByRole('heading', { name: 'Weekend shopping' })).toBeVisible();
  await saved(page, 'Weekend shopping');
  await expect(list.getByRole('checkbox')).toHaveCount(2);
  await expect(list.getByRole('checkbox').last()).toHaveAttribute('aria-checked', 'true');

  // The search finds it by a task, and lights it up on the board.
  const search = page.locator('c2-autocomplete input');
  await search.click();
  await search.pressSequentially('oat milk');
  const result = page.locator('c2-autocomplete c2-list-item', { hasText: 'Weekend shopping' });
  await expect(result).toContainText('To do ·');
  await result.click();
  await expect(list).toHaveClass(/todo--blink/);

  // Deleted from its menu.
  await list.getByRole('button', { name: 'To do actions' }).click();
  await list.locator('c2-menu-item[value="delete"]').click();
  await expect(list).toHaveCount(0);
});

/** Pastes a 400×200 PNG into an editor's surface, as a screenshot is. */
async function pasteScreenshot(surface: Locator): Promise<void> {
  await surface.evaluate(async (element) => {
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 200;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#2563eb';
    context.fillRect(0, 0, 400, 200);
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((png) => resolve(png!), 'image/png'));
    const transfer = new DataTransfer();
    transfer.items.add(new File([blob], 'shot.png', { type: 'image/png' }));
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: transfer });
    element.dispatchEvent(event);
  });
}

const drawnWidth = (surface: Locator) =>
  surface.locator('.image-block img').evaluate((image: HTMLImageElement) => (image.complete ? image.naturalWidth : 0));

const storedData = (page: Page) =>
  page.evaluate(() =>
    Object.entries(localStorage)
      .filter(([key]) => key.startsWith('noteme-dev:ITEM_DATA__'))
      .map(([, value]) => JSON.parse(value).data as string),
  );

test('an image pasted into a note or a page is kept on the device, out of the text, and drawn again after a reload', async ({
  page,
}) => {
  await openBoard(page);
  const note = await newNote(page);
  await page.keyboard.type('Screenshot:');
  await page.keyboard.press('Enter');
  await pasteScreenshot(notepadSurface(note));
  await expect.poll(() => drawnWidth(notepadSurface(note))).toBe(400);
  // The note holds an id; the image itself is in IndexedDB, not in localStorage or chrome.storage.
  await expect
    .poll(() => storedData(page))
    .toEqual([expect.stringMatching(/^Screenshot:\n!\[\]\(noteme-image:[\w-]{36}\)$/)]);

  await newPage(page);
  await page.keyboard.type('With a picture');
  await page.keyboard.press('Enter');
  await pasteScreenshot(pageSurface(page));
  await expect.poll(() => drawnWidth(pageSurface(page))).toBe(400);
  await expect(page.locator('.page-bar__status')).toHaveText(/^Saved/);
  await shot(page, '04b-page-image');
  const data = await storedData(page);
  expect(data.find((text) => text !== data[0] && text.includes('noteme-image:'))).toMatch(
    /!\[\]\(noteme-image:[\w-]{36}\)/,
  );
  expect(JSON.stringify(data)).not.toContain('data:image');

  await page.reload();
  await expect.poll(() => drawnWidth(pageSurface(page))).toBe(400);
  await page.goto('/#/main-board');
  await openBoard(page);
  const kept = page.locator('ntm-note-card').filter({ hasText: 'Screenshot:' });
  await expect.poll(() => drawnWidth(notepadSurface(kept))).toBe(400);
  // The card grows to hold the image: nothing of it is cut off.
  await expect
    .poll(() =>
      kept.evaluate((element) => {
        const tile = element.closest('c2-masonry-item')!.getBoundingClientRect();
        const image = element
          .querySelector('c2-notepad')!
          .shadowRoot!.querySelector('.image-block img')!
          .getBoundingClientRect();
        return image.bottom <= tile.bottom;
      }),
    )
    .toBe(true);
  await shot(page, '03b-note-image');
});

test('delete a note', async ({ page }) => {
  await openBoard(page);
  await newNote(page);
  await page.keyboard.type('Delete me');
  await page.waitForTimeout(500);
  await card(page).getByRole('button', { name: 'Note actions' }).click();
  await expect(card(page).locator('c2-menu-item[value="delete"]')).toBeVisible();
  await shot(page, '06-delete-confirm');
  await card(page).locator('c2-menu-item[value="delete"]').click();
  await expect(page.locator('ntm-note-card')).toHaveCount(0);
  const keys = await page.evaluate(() => Object.keys(localStorage).filter((key) => key.includes('ITEM_DATA__')));
  expect(keys).toEqual([]);
});

test.describe('undo after Delete', () => {
  const rows = (page: Page) => notifications(page).getByRole('listitem');
  const texts = (page: Page) => page.locator('ntm-note-card c2-notepad .ProseMirror');
  /** Whether a note with these words is stored (saves are debounced: poll it after typing). */
  const isStored = (page: Page, words: string) =>
    page.evaluate((words) => Object.values(localStorage).some((value) => value.includes(words)), words);

  async function deleteFromCard(note: Locator): Promise<void> {
    await note.getByRole('button', { name: 'Note actions' }).click();
    await note.locator('c2-menu-item[value="delete"]').click();
  }

  test('a deleted note comes back where it was and as it was written, and is kept', async ({ page }) => {
    await openBoard(page);
    for (const text of ['First', 'Second', 'Third']) {
      await newNote(page);
      await page.keyboard.type(text);
      await expect.poll(() => isStored(page, text)).toBe(true);
    }
    await expect(texts(page)).toHaveText(['Third', 'Second', 'First']);

    await deleteFromCard(card(page, 1));
    await expect(texts(page)).toHaveText(['Third', 'First']);
    await expect(toast(page)).toContainText('“Second” deleted');
    // Gone at once, not once the message has gone: the tab may be closed before that.
    expect(await isStored(page, 'Second')).toBe(false);
    await shot(page, '06b-delete-undo');

    await undo(page);
    await expect(texts(page)).toHaveText(['Third', 'Second', 'First']);
    await expect(card(page, 1)).toHaveClass(/note--blink/);
    // Nothing else to undo: the bell's list has closed, and the message says it is done.
    await expect(notifications(page)).toBeHidden();
    await expect(toast(page)).toContainText('“Second” is back');

    // An ordinary note again: what is written in it now is saved.
    await notepadSurface(card(page, 1)).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' thoughts');
    await expect.poll(() => isStored(page, 'Second thoughts')).toBe(true);
    await page.reload();
    await openBoard(page);
    await expect(texts(page)).toHaveText(['Third', 'Second thoughts', 'First']);
  });

  test('a note of any kind comes back the same, on its card as in its data: only its id is new', async ({ page }) => {
    const notes: SampleNote[] = [...SAMPLES, ['note', 'ntm-text-note-element', 'markdown', '', 'Buy a map']];
    await page.evaluate((notes) => {
      const put = (key: string, value: unknown) => localStorage.setItem(`noteme-dev:${key}`, JSON.stringify(value));
      const ids = notes.map(([id]) => id);
      put('_ART_BOARD_ITEM__IDS', ids);
      put('_ART_BOARD__ART_BOARD_ITEM_IDS__defaultArtBoard', ids);
      notes.forEach(([id, extensionId, dataType, title, data], order) => {
        const dates = { createdDate: '2026-01-02T08:00:00.000Z', modifiedDate: `2026-02-0${order + 1}T08:00:00.000Z` };
        put(`ART_BOARD_ITEM__${id}`, {
          id,
          extensionId,
          boardId: 'defaultArtBoard',
          colorIndex: order,
          starred: order % 2 === 0,
          properties: {},
          gridPosition: { order, rows: 10 + order, screenColumns: { Large: 3, Medium: 3, Small: 3, XSmall: 1 } },
          modifiedDate: dates.modifiedDate,
        });
        put(`ITEM_DATA__${id}`, { id, dataType, data, empty: false, properties: { title, tags: ['trip'] }, ...dates });
      });
    }, notes);
    /** Every note stored, in the board's order: its card and its data, but for its ids and the tab that wrote it. */
    const records = () =>
      page.evaluate(() => {
        const read = (key: string) => JSON.parse(localStorage.getItem(`noteme-dev:${key}`)!);
        const without = ({
          id: _id,
          replaces: _replaces,
          sourceId: _sourceId,
          silent: _silent,
          ...record
        }: Record<string, unknown>) => record;
        return (read('_ART_BOARD__ART_BOARD_ITEM_IDS__defaultArtBoard') as string[])
          .map((id) => ({ card: without(read(`ART_BOARD_ITEM__${id}`)), data: without(read(`ITEM_DATA__${id}`)) }))
          .sort((a, b) => String(a.data['modifiedDate']).localeCompare(String(b.data['modifiedDate'])));
      });
    await page.reload();
    await openBoard(page);
    await expect(tiles(page)).toHaveCount(notes.length);
    const before = await records();

    for (const [id] of notes) {
      const tile = page.locator(`c2-masonry-item[item-id="${id}"]`);
      await tile.scrollIntoViewIfNeeded();
      await tile.hover();
      await tile.locator('c2-menu > c2-icon-button[slot="trigger"]').click();
      await tile.locator('c2-menu-item[value="delete"]').click();
      await expect(tiles(page)).toHaveCount(notes.length - 1);
      await undo(page);
      await expect(tiles(page)).toHaveCount(notes.length);
      await expect.poll(records, `the ${id} brought back`).toEqual(before);
      await expect(tile).toHaveCount(0);
    }
  });

  test('a page or a flow deleted from its view comes back whole, with the words typed just before', async ({
    page,
  }) => {
    await openBoard(page);
    await newPage(page);
    await page.keyboard.type('Da Lat');
    await page.keyboard.press('Enter');
    await page.keyboard.type('The bus leaves Friday');
    await pasteScreenshot(pageSurface(page));
    await expect.poll(() => drawnWidth(pageSurface(page))).toBe(400);
    await editTitleAndChoose(page, PAGE_TITLE, PAGE_MENU, ' in May', 'delete');
    await expect(page).toHaveURL(/#\/main-board$/);
    await expect(toast(page)).toContainText('“Da Lat in May” deleted');
    await expect(tiles(page)).toHaveCount(0);
    await undo(page);
    await tiles(page).locator('.page-card').click();
    await expect(page.locator(PAGE_TITLE)).toHaveJSProperty('value', 'Da Lat in May');
    await expect(pageSurface(page)).toContainText('The bus leaves Friday');
    await expect.poll(() => drawnWidth(pageSurface(page))).toBe(400);
    await page.locator('.page-bar__back').click();

    await page.keyboard.press('f');
    await expect.poll(() => focusedTag(page)).toBe('c2-inline-edit');
    const flowTitle = 'ntm-flow-view c2-inline-edit.flow-bar__title';
    await editTitleAndChoose(page, flowTitle, 'ntm-flow-view c2-menu', 'Moving house', 'delete');
    await expect(toast(page)).toContainText('“Moving house” deleted');
    await expect(tiles(page)).toHaveCount(1);
    await undo(page);
    await tiles(page).locator('.flow-card').click();
    await expect(page.locator(flowTitle)).toHaveJSProperty('value', 'Moving house');
  });

  test('a page deleted from its view comes back with its pictures, though the cleanup of images was due', async ({
    page,
  }) => {
    await openBoard(page);
    await newPage(page);
    await page.keyboard.type('Da Lat');
    await page.keyboard.press('Enter');
    await pasteScreenshot(pageSurface(page));
    await expect.poll(() => drawnWidth(pageSurface(page))).toBe(400);
    await expect.poll(() => isStored(page, 'noteme-image:')).toBe(true);
    // Pasted a month ago, and no cleanup since.
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const open = indexedDB.open('noteme-images', 1);
        open.onsuccess = () => resolve(open.result);
      });
      const transaction = db.transaction('images', 'readwrite');
      const images = transaction.objectStore('images');
      images.getAll().onsuccess = ({ target }) => {
        for (const image of (target as IDBRequest).result) {
          images.put({ id: image.id, blob: image.blob, created: Date.now() - 30 * 86_400_000 });
        }
      };
      await new Promise((resolve) => (transaction.oncomplete = resolve));
      db.close();
      localStorage.removeItem('noteme:images-cleaned');
    });
    // Opened by its link: the board, and its cleanup, come with the deletion.
    await page.reload();
    await expect.poll(() => drawnWidth(pageSurface(page))).toBe(400);
    await page.locator('ntm-page-view .page-bar c2-menu c2-icon-button').last().click();
    await page.locator('ntm-page-view c2-menu-item[value="delete"]').click();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('noteme:images-cleaned'))).not.toBeNull();
    await undo(page);
    await expect(tiles(page)).toHaveCount(1);
    await page.reload();
    await tiles(page).locator('.page-card').click();
    await expect.poll(() => drawnWidth(pageSurface(page))).toBe(400);
  });

  test('a note that cannot be written back says so, and can still be undone', async ({ page, errors }) => {
    await openBoard(page);
    await newNote(page);
    await page.keyboard.type('Do not lose me');
    await expect.poll(() => isStored(page, 'Do not lose me')).toBe(true);
    await deleteFromCard(card(page));
    await expect(toast(page)).toContainText('deleted');
    await page.evaluate(() => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key.includes('ITEM_DATA__') && !Object.hasOwn(window, 'roomAgain')) {
          throw new DOMException('full', 'QuotaExceededError');
        }
        write.call(this, key, value);
      };
    });
    await undo(page);
    await expect(toast(page)).toContainText('Couldn’t bring back “Do not lose me”');
    await expectToastLook(toast(page), 'rgb(184, 59, 50)', 'warning');
    await expect(page.locator('ntm-note-card')).toHaveCount(0);
    expect(errors.splice(0)).toEqual([expect.stringContaining('create Art Board Item Failure')]);

    await page.evaluate(() => Object.assign(window, { roomAgain: true }));
    await undo(page);
    await expect(toast(page)).toContainText('“Do not lose me” is back');
    await expect(texts(page)).toHaveText(['Do not lose me']);
    expect(await isStored(page, 'Do not lose me')).toBe(true);
  });

  test('a message is under the bell, on one line or two in a small window, and a click goes through it', async ({
    page,
  }) => {
    const message = toast(page).locator('[part="message"]');
    const lines = () =>
      message.evaluate((element) =>
        Math.round(element.clientHeight / parseFloat(getComputedStyle(element).lineHeight)),
      );
    /** How far it is below the bell, and its right edge from the bell's. */
    const place = async () => {
      const [icon, box] = await Promise.all([bell(page).boundingBox(), toast(page).boundingBox()]);
      return {
        below: Math.round(box!.y - icon!.y - icon!.height),
        right: Math.round(box!.x + box!.width - icon!.x - icon!.width),
      };
    };
    await openBoard(page);
    await newNote(page);
    await page.keyboard.type('Call the bank about the new card before Friday and ask them about the fees abroad');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Their number is on the back');

    // Its right edge is the bell's, but for a phone, whose messages reach the window's edge.
    for (const [width, rightEdge, most] of [
      [1280, 0, 1],
      [700, 0, 2],
      [390, 40, 2],
    ]) {
      await page.setViewportSize({ width, height: 780 });
      await deleteFromCard(card(page));
      await expect(toast(page)).toContainText('“Call the bank about the new card before…” deleted');
      await expect.poll(place, `in a window of ${width}px`).toEqual({ below: 8, right: rightEdge });
      expect(await lines()).toBeLessThanOrEqual(most);
      await expectToastLook(toast(page), 'rgb(58, 54, 49)', 'trash');
      await expect(toast(page).getByRole('button')).toHaveCount(0);
      const hit = await toast(page).evaluate((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return document.elementFromPoint(x + width / 2, y + height / 2)?.closest('ntm-toast, ntm-board')?.localName;
      });
      expect(hit).toBe('ntm-board');
      await undo(page);
      await expect(texts(page)).toContainText('ask them about the fees abroad');
    }
  });

  test('the bell lists the messages of the last minute, with one of them on screen at a time', async ({ page }) => {
    await page.clock.install();
    await seedOldNotes(page, 3);
    await page.reload();
    await openBoard(page);
    const dot = page.locator('ntm-bell c2-indicator');
    const focused = () => page.evaluate(() => document.activeElement?.textContent?.trim());
    await expect(texts(page)).toHaveText(['Note 0', 'Note 1', 'Note 2']);
    await expect(dot).toHaveJSProperty('shown', false);
    for (let left = 3; left > 0; left--) {
      await expect(texts(page)).toHaveCount(left);
      await deleteFromCard(card(page));
    }
    await expect(toast(page)).toHaveCount(1);
    await expect(toast(page)).toContainText('“Note 2” deleted');
    await expect(dot).toHaveJSProperty('shown', true);

    await bell(page).click();
    await expect(rows(page)).toHaveText([/“Note 2” deleted/, /“Note 1” deleted/, /“Note 0” deleted/]);
    await expect(dot).toHaveJSProperty('shown', false);
    // It has the message that was on screen, which would cover it.
    await expect(toast(page)).toBeHidden();
    await shot(page, '06c-notifications');

    // Undone, a message says so where it was: no other row moves, and it is not on screen again once the list closes.
    const last = await rows(page).nth(2).boundingBox();
    await rows(page).nth(1).getByRole('button', { name: 'Undo' }).click();
    await expect(rows(page)).toHaveText([/“Note 2” deleted/, /“Note 1” is back/, /“Note 0” deleted/]);
    expect(await rows(page).nth(2).boundingBox()).toEqual(last);
    await expect(texts(page)).toHaveText(['Note 1']);

    // From the keyboard, the others: with nothing left to undo it closes, and the focus is back on the bell.
    await page.keyboard.press('Escape');
    await expect(notifications(page)).toBeHidden();
    await expect(toast(page)).toBeHidden();
    await bell(page).focus();
    await page.keyboard.press('Enter');
    await expect(notifications(page)).toBeVisible();
    for (const text of ['Note 2', 'Note 0']) {
      await page.keyboard.press('Tab');
      await expect.poll(focused).toBe('Undo');
      await page.keyboard.press('Enter');
      // The button is gone, and the board went to the note: the keyboard is still in the list, on the row.
      await expect(page.locator('ntm-note-card.note--blink', { hasText: text })).toHaveCount(1);
      if (text === 'Note 2') {
        await expect(rows(page).first()).toBeFocused();
      }
    }
    await expect(notifications(page)).toBeHidden();
    await expect(bell(page)).toBeFocused();
    await expect(texts(page)).toHaveText(['Note 0', 'Note 1', 'Note 2']);

    // A minute later there is nothing left to undo.
    await deleteFromCard(card(page));
    await expect(toast(page)).toContainText('“Note 0” deleted');
    await expect(dot).toHaveJSProperty('shown', true);
    await page.clock.fastForward(61_000);
    await expect(toast(page)).toBeHidden();
    await expect(dot).toHaveJSProperty('shown', false);
    await bell(page).click();
    await expect(notifications(page)).toContainText('Nothing right now.');
    await expect(rows(page)).toHaveCount(0);
  });

  test('a message is said to a screen reader each time, and the bell’s tooltip never covers it', async ({ page }) => {
    await openBoard(page);
    for (const count of [1, 2]) {
      await newNote(page);
      await page.keyboard.type('Milk');
      await expect(texts(page)).toHaveCount(1);
      await deleteFromCard(card(page));
      await expect(texts(page)).toHaveCount(0);
      // The same words as before, said again.
      await expect(page.locator('body > [data-c2-live-region] [aria-live="polite"] > *')).toHaveText(
        Array.from({ length: count }, () => '“Milk” deleted'),
      );
    }
    const tooltip = page.locator('ntm-bell c2-tooltip');
    await bell(page).hover();
    await expect(toast(page)).toBeVisible();
    await expect(tooltip).toHaveCount(0);
    await expect(toast(page)).toBeHidden();
    await page.mouse.move(5, 400);
    await bell(page).hover();
    await expect(tooltip).toHaveJSProperty('open', true);
  });

  /** What the browser draws over the page, the last on top: the class of each element, or its tag's name. */
  const topLayer = async (page: Page): Promise<string[]> => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('DOM.getDocument', { depth: 0 });
    const { nodeIds } = await cdp.send('DOM.getTopLayerElements');
    const names = [];
    for (const nodeId of nodeIds) {
      const { node } = await cdp.send('DOM.describeNode', { nodeId });
      const at = node.attributes?.indexOf('class') ?? -1;
      names.push(at < 0 ? node.localName : node.attributes![at + 1]);
    }
    await cdp.detach();
    return names.filter((name) => name !== '::backdrop' && name !== '');
  };

  test('a message is over a sheet opened after it, and said in it, and its minute starts once the bell is back', async ({
    page,
  }) => {
    await page.clock.install();
    await seedOldNotes(page, 13);
    await page.reload();
    await openBoard(page);
    const older = page.locator('c2-sheet.older');
    const labels = older.locator('.older__label');
    await deleteFromCard(card(page));
    await expect(toast(page)).toBeVisible();
    await page.locator('.navbar__older').click();
    // One left the board, so the most recent of the older ones took its place.
    await expect(labels).toHaveCount(2);
    const name = await labels.first().innerText();
    const note = older.locator('.older__note').first();
    await note.locator('.older__summary').click();
    await note.getByRole('button', { name: 'More actions' }).click();
    await note.locator('c2-menu-item[value="delete"]').click();
    await expect(toast(page)).toContainText(`“${name}” deleted`);
    expect((await topLayer(page)).at(-1), 'the message is over the sheet').toBe('toast');
    await expect(older.getByRole('log').filter({ hasText: `“${name}” deleted` })).toHaveCount(1);

    // The bell is out of reach under the sheet: the minute waits.
    await page.clock.fastForward(90_000);
    await page.keyboard.press('Escape');
    await expect(older).not.toHaveAttribute('open');
    await page.clock.fastForward(50_000);
    await undo(page);
    await expect(page.locator('ntm-note-card', { hasText: name })).toHaveClass(/note--blink/);
  });

  test('a message whose toast could not be read is its words alone', async ({ page, errors }) => {
    await page.route(/chunk-.*\.js$/, async (route) => {
      const response = await route.fetch();
      const code = await response.text();
      await (code.includes('ntm-toast`') || code.includes('"ntm-toast"') ? route.abort() : route.fulfill({ response }));
    });
    await page.reload();
    await openBoard(page);
    await newNote(page);
    await page.keyboard.type('Milk');
    await deleteFromCard(card(page));
    await expect(page.locator('.app__plain')).toHaveText('“Milk” deleted');
    await expect(toast(page)).toHaveCount(0);
    await expect(page.locator('.app__plain')).toBeHidden();
    // The read that failed is all the page complains of.
    expect(errors.filter((error) => !/ERR_FAILED|dynamically imported|NG0?750|defer/i.test(error))).toEqual([]);
    errors.length = 0;
  });

  test('a note with nothing written goes without a message: there is nothing to bring back', async ({ page }) => {
    await openBoard(page);
    await newNote(page);
    await deleteFromCard(card(page));
    await expect(page.locator('ntm-note-card')).toHaveCount(0);
    // The next one deleted has words: the only message is its own.
    await newNote(page);
    await page.keyboard.type('Worth keeping');
    await deleteFromCard(card(page));
    await expect(toast(page)).toContainText('“Worth keeping” deleted');
    await bell(page).click();
    await expect(rows(page)).toHaveText([/“Worth keeping” deleted/]);
  });

  test('a note deleted from the Older notes comes back once they are closed, and after a look at Home', async ({
    page,
  }) => {
    await seedOldNotes(page, 13);
    await page.reload();
    await openBoard(page);
    const older = page.locator('c2-sheet.older');
    const labels = older.locator('.older__label');
    await page.locator('.navbar__older').click();
    await expect(labels).toHaveCount(3);
    const names = await labels.allTextContents();
    const note = older.locator('.older__note', { hasText: names[1] });
    await note.locator('.older__summary').click();
    await note.getByRole('button', { name: 'More actions' }).click();
    await note.locator('c2-menu-item[value="delete"]').click();
    await expect(labels).toHaveText([names[0], names[2]]);
    await expect(toast(page)).toContainText(`“${names[1]}” deleted`);
    await shot(page, '06d-delete-older');

    // Shown on the board, though it is an older one.
    await page.keyboard.press('Escape');
    await expect(older).not.toHaveAttribute('open');
    await undo(page);
    const back = page.locator('ntm-note-card', { hasText: names[1] });
    await expect(back).toHaveClass(/note--blink/);

    // The bell still has it when the board is left and come back to.
    await deleteFromCard(back);
    await expect(back).toHaveCount(0);
    await page.locator('.navbar__logo').click();
    await expect(page.locator('ntm-home')).toBeVisible();
    await openBoard(page);
    await undo(page);
    await expect(back).toHaveClass(/note--blink/);
  });

  test('a note brought back is shown whatever the tags picked, or the message says where it is', async ({ page }) => {
    await page.evaluate(() =>
      localStorage.setItem(
        'noteme-dev:WORKSPACE__work',
        JSON.stringify({
          id: 'work',
          name: 'Work',
          icon: 'work',
          color: 'blue',
          order: 1,
          createdDate: '2026-01-01T00:00:00.000Z',
          modifiedDate: '2026-01-01T00:00:00.000Z',
        }),
      ),
    );
    await page.reload();
    await openBoard(page);
    const pick = (name: string, exact = true) =>
      page.locator('.navbar__workspace').getByRole('button', { name, exact }).click();
    const switchTo = async (id: string) => {
      await pick('Switch or manage workspaces');
      await page.locator(`.navbar__workspace c2-menu-item[value="workspace:${id}"]`).click();
    };
    for (const text of ['Meeting #work', 'Groceries']) {
      await newNote(page);
      await page.keyboard.type(text);
    }
    await expect(page.locator('.navbar__tags')).toBeVisible();

    // Deleted, then the board is filtered by a tag it does not have.
    await deleteFromCard(page.locator('ntm-note-card', { hasText: 'Groceries' }));
    await page.locator('.navbar__tags').click();
    await page.locator('.tags-picker__sticker').click();
    await page.keyboard.press('Escape');
    await expect(texts(page)).toHaveText([/Meeting/]);
    await undo(page);
    await expect(page.locator('ntm-note-card.note--blink', { hasText: 'Groceries' })).toHaveCount(1);
    await expect(toast(page)).toHaveText(/“Groceries” is back\s*$/);

    // Brought back from another workspace, and from the Archive.
    await deleteFromCard(page.locator('ntm-note-card', { hasText: 'Groceries' }));
    await switchTo('work');
    await undo(page);
    await expect(toast(page)).toContainText('“Groceries” is back in My notes');
    await expect(page.locator('ntm-note-card')).toHaveCount(0);
    await switchTo('default');
    await deleteFromCard(page.locator('ntm-note-card', { hasText: 'Groceries' }));
    await page.locator('.navbar__archive').click();
    await undo(page);
    await expect(toast(page)).toContainText('“Groceries” is back in My notes');
    await pick('My notes');
    await expect(page.locator('ntm-note-card', { hasText: 'Groceries' })).toHaveCount(1);
  });

  test('an archived page brought back is said to be in the Archive', async ({ page }) => {
    await openBoard(page);
    await newPage(page);
    await page.keyboard.type('Old plan');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Kept for later');
    await expect(page.locator('.page-bar__status')).toHaveText(/^Saved/);
    await page.locator('ntm-page-view .page-bar c2-menu c2-icon-button').last().click();
    await page.locator('ntm-page-view c2-menu-item[value="archive"]').click();
    await page.locator('.navbar__archive').click();
    await archivePreview(page).locator('c2-button', { hasText: 'Open' }).click();
    await page.locator('ntm-page-view .page-bar c2-menu c2-icon-button').last().click();
    await page.locator('ntm-page-view c2-menu-item[value="delete"]').click();
    await undo(page);
    await expect(toast(page)).toContainText('“Old plan” is back in Archive');
    await page.locator('.navbar__archive').click();
    await expect(archiveRows(page)).toHaveText([/Old plan/]);
  });

  test('a note pinned from the Older notes goes back to them, unless it was put away meanwhile', async ({ page }) => {
    await seedOldNotes(page, 13);
    await page.reload();
    await openBoard(page);
    const older = page.locator('c2-sheet.older');
    const pinFirst = async () => {
      await page.locator('.navbar__older').click();
      const note = older.locator('.older__note').first();
      const name = await note.locator('.older__label').innerText();
      await note.locator('.older__summary').click();
      await note.locator('.older__pin').click();
      await expect(toast(page)).toContainText(`“${name}” is pinned to the board`);
      await expectToastLook(toast(page), 'rgb(47, 111, 115)', 'push-pin');
      const onBoard = page.locator('ntm-note-card', { hasText: name });
      await expect(onBoard).toHaveCount(1);
      return { name, onBoard };
    };
    /** Home and back: another board than the one it was pinned on. */
    const leave = async () => {
      await page.locator('.navbar__logo').click();
      await expect(page.locator('ntm-home')).toBeVisible();
      await openBoard(page);
    };

    const first = await pinFirst();
    await expect(page.locator('.navbar__older')).toContainText('2');
    await leave();
    await undo(page);
    await expect(toast(page)).toContainText(`“${first.name}” is no longer pinned`);
    await expect(first.onBoard).toHaveCount(0);
    await expect(page.locator('.navbar__older')).toContainText('3');

    // Archived since: it stays there.
    const second = await pinFirst();
    await leave();
    await second.onBoard.getByRole('button', { name: 'Note actions' }).click();
    await second.onBoard.locator('c2-menu-item[value="archive"]').click();
    await expect(second.onBoard).toHaveCount(0);
    await undo(page);
    await expect(toast(page)).toContainText(`“${second.name}” is no longer pinned`);
    await page.locator('.navbar__archive').click();
    await expect(archiveRows(page)).toHaveText([new RegExp(second.name)]);

    // Deleted since: that is what can be undone, and it comes back pinned.
    await page.locator('.navbar__workspace').getByRole('button', { name: 'My notes', exact: true }).click();
    const third = await pinFirst();
    await deleteFromCard(third.onBoard);
    await bell(page).click();
    await expect(rows(page).first()).toContainText(`“${third.name}” deleted`);
    await expect(rows(page).filter({ hasText: `“${third.name}” is pinned` })).toHaveCount(0);
    await rows(page).first().getByRole('button', { name: 'Undo' }).click();
    await expect(third.onBoard).toHaveCount(1);
    await expect(page.locator('.board__pin')).toHaveCount(1);
  });
});

/** A board whose header has all it can hold, with one tag, in the language given. */
async function fullHeader(page: Page, language: string): Promise<void> {
  await seedOldNotes(page, 13);
  await page.evaluate((language) => {
    const key = 'noteme-dev:ITEM_DATA__old-0';
    localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)!), data: 'Lessons #home' }));
    localStorage.setItem('noteme-settings', JSON.stringify({ language, features: ['plan'] }));
  }, language);
  await page.goto('/#/main-board');
  // Reloaded before the router is done with Home, it would be Home again.
  await expect(page.locator('ntm-board')).toBeVisible();
  await page.reload();
  await expect(card(page)).toBeVisible();
}
const moreButton = (page: Page) => page.locator('.navbar__more-button');
const moreRow = (page: Page, value: string) => page.locator(`.navbar__more c2-menu-item[value="${value}"]`);

for (const language of ['en', 'fr', 'vi']) {
  test(`the header is one row in any window, with the rest in its More menu (${language})`, async ({ page }) => {
    await fullHeader(page, language);
    /** Each control of the header by the value of its row in the menu. */
    const controls = {
      older: page.locator('.navbar__older'),
      tags: page.locator('.navbar__tags'),
      today: page.locator('.today-trigger'),
      plan: page.locator('.plan-actions__link'),
      archive: page.locator('.navbar__archive'),
      settings: page.locator('.navbar__settings'),
    };
    const layout = () =>
      page.evaluate(() => {
        const shown = [...document.querySelector('.navbar')!.children].filter(
          (child) => child.checkVisibility() && !child.matches('h1, span, c2-overlay') && child.clientWidth > 0,
        );
        const boxes = shown.map((child) => child.getBoundingClientRect());
        return {
          rows: new Set(boxes.map(({ top, bottom }) => Math.round((top + bottom) / 2))).size,
          offScreen: boxes.filter(({ left, right }) => left < 0 || right > innerWidth).length,
          overlapping: boxes.filter(({ left }, index) => index > 0 && left < boxes[index - 1].right).length,
          sideways: document.documentElement.scrollWidth - innerWidth,
        };
      });
    for (const width of [1500, 1280, 1000, 820, 700, 640, 560, 430, 390, 360, 1500]) {
      await page.setViewportSize({ width, height: 800 });
      await expect
        .poll(layout, `in a window of ${width}px`)
        .toEqual({ rows: 1, offScreen: 0, overlapping: 0, sideways: 0 });
      for (const kept of ['.navbar__logo', '.navbar__workspace', '.navbar__new-button', '.bell__button']) {
        await expect(page.locator(kept)).toBeInViewport({ ratio: 1 });
      }
      await expect(page.locator('.navbar__search, .navbar__search-button').filter({ visible: true })).toHaveCount(1);
      // In the bar or in the menu, never in both.
      const folded = await moreButton(page).isVisible();
      if (width === 1500 || width < 1200) {
        expect(folded, `folded at ${width}px`).toBe(width < 1200);
      }
      if (folded) {
        for (const [value, control] of Object.entries(controls)) {
          await expect(moreRow(page, value), `${value} at ${width}px`).toHaveCount((await control.isVisible()) ? 0 : 1);
        }
      }
    }
  });
}

test('what the header folded works from its More menu, with the keyboard too', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await fullHeader(page, 'en');
  const more = moreButton(page).getByRole('button');
  const choose = async (value: string) => {
    await expect(moreButton(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(() => focusedTag(page)).toBe('c2-menu-item');
    // By the arrows: the menu takes letters typed within 600ms of the last ones for the same word.
    while (!(await moreRow(page, value).evaluate((row) => row === document.activeElement))) {
      const row = await page.evaluateHandle(() => document.activeElement);
      await page.keyboard.press('ArrowDown');
      await expect.poll(() => row.evaluate((was) => was !== document.activeElement)).toBe(true);
    }
    await page.keyboard.press('Enter');
    await expect(moreRow(page, 'settings')).toBeHidden();
  };
  const dialog = (name: string) => page.getByRole('dialog', { name });

  // Tab goes on in the order seen: New, the bell, More.
  await page.locator('.navbar__new-button').focus();
  await page.keyboard.press('Tab');
  await expect(bell(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(moreButton(page)).toBeFocused();

  await expect(moreRow(page, 'older')).toContainText('3');
  await choose('older');
  await expect(page.locator('c2-sheet.older .older__note')).toHaveCount(3);
  await page.keyboard.press('Escape');
  await expect(page.locator('c2-sheet.older')).not.toHaveAttribute('open');

  await choose('today');
  await expect(dialog('Today’s plans')).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.type('10:30 Doctor');
  await page.keyboard.press('Enter');
  await expect(dialog('Today’s plans')).toContainText('Doctor');
  await page.keyboard.press('Escape');
  await expect(moreRow(page, 'today')).toContainText('1');

  // The tags picked are said by the button, and by their row.
  await choose('tags');
  await expect(dialog('Show the notes of a tag')).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.locator('ntm-note-card')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(dialog('Show the notes of a tag')).toBeHidden();
  await expect(more).toHaveAccessibleName('More: home');
  await expect(moreRow(page, 'tags')).toContainText('home');

  await choose('archive');
  await expect(page.locator('.navbar__title')).toHaveText('Archive');
  await expect(more).toHaveAccessibleName('More: Archive');
  await expect(moreRow(page, 'archive')).toHaveJSProperty('checked', true);
  // Nothing scrolls under the header there.
  expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBe(0);
  await page.locator('.navbar__workspace').getByRole('button', { name: 'My notes', exact: true }).click();
  await expect(page.locator('ntm-note-card')).toHaveCount(10);
  await expect(moreRow(page, 'archive')).toHaveJSProperty('checked', false);
  await expect(more).toHaveAccessibleName('More');

  await moreButton(page).focus();
  await choose('settings');
  await expect(page.locator('ntm-settings-panel c2-sheet')).toHaveJSProperty('open', true);
  await page.keyboard.press('Escape');
  await expect(page).not.toHaveURL(/settings/);
  await moreButton(page).focus();
  await choose('plan');
  await expect(page).toHaveURL(/#\/plan$/);
});

test.describe('the search of a narrow window', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 800 } });

  test('is a button that opens it, and it closes again once it is left', async ({ page }) => {
    await fullHeader(page, 'en');
    const button = page.locator('.navbar__search-button');
    const field = page.locator('.navbar__search-field');
    const input = field.locator('input');
    const result = page.locator('c2-autocomplete c2-list-item', { hasText: 'Note 5' });
    await expect(field).toBeHidden();

    // The first letter typed is the search's, and the note picked is lit up.
    await button.click();
    await page.keyboard.type('Note 5');
    await expect(input).toHaveValue('Note 5');
    await expect(bell(page)).toBeInViewport({ ratio: 1 });
    await result.click();
    await expect(page.locator('ntm-note-card.note--blink')).toHaveCount(1);
    await expect(field).toBeHidden();
    // Back under the pointer or not, New waits to be pointed at.
    await expect(page.locator('.navbar__new')).toHaveJSProperty('open', false);

    await button.tap();
    await input.fill('Note 5');
    await result.tap();
    await expect(page.locator('ntm-note-card.note--blink')).toHaveCount(1);
    await expect(field).toBeHidden();

    // The shortcut opens it too; Escape gives the focus back to the button. Left for somewhere else, it closes.
    await page.keyboard.press('Escape');
    await page.locator('.navbar__logo').focus();
    await page.keyboard.press('ControlOrMeta+k');
    await expect(field).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(button).toBeFocused();
    await button.click();
    await bell(page).click();
    await expect(notifications(page)).toBeVisible();
    await expect(field).toBeHidden();
    await page.keyboard.press('Escape');

    // Words that filter the Archive stay in sight. In a wider window, the field is there all along.
    await chooseMore(page, 'archive');
    await button.click();
    await page.keyboard.type('nothing like it');
    await page.locator('main.board').click({ position: { x: 5, y: 300 } });
    await expect(input).toHaveValue('nothing like it');
    await expect(field).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(page.locator('.navbar__workspace')).toBeVisible();
    await expect(input).toHaveValue('nothing like it');
  });
});

test('search finds a note and highlights it, and opens a page', async ({ page }) => {
  await openBoard(page);
  for (const text of ['Groceries: apples, pears', 'Meeting with Linh on Friday', 'Release checklist']) {
    await newNote(page);
    await page.keyboard.type(text);
  }
  await newPage(page);
  await page.keyboard.type('Trip to Da Lat');
  await page.keyboard.press('Enter');
  await page.keyboard.type('The bus leaves Friday at 22:00');
  await page.waitForTimeout(500);
  await page.locator('.page-bar__back').click();

  const search = page.locator('c2-autocomplete input');
  await search.click();
  await search.pressSequentially('meeting');
  const suggestion = page.locator('c2-autocomplete c2-list-item', { hasText: 'Meeting with Linh on Friday' });
  await expect(suggestion).toBeVisible();
  await expect(page.locator('c2-autocomplete c2-list-item')).toHaveCount(1);
  await shot(page, '07-search');

  await suggestion.click();
  await expect(search).toHaveValue('');
  await expect(page.locator('ntm-note-card.note--blink')).toHaveCount(1);
  await expect(notepadSurface(page.locator('ntm-note-card.note--blink'))).toHaveText('Meeting with Linh on Friday');

  // Words inside a page find it too, and choosing it opens it.
  await search.click();
  await search.pressSequentially('bus leaves');
  const pageResult = page.locator('c2-autocomplete c2-list-item', { hasText: 'Trip to Da Lat' });
  await expect(pageResult).toContainText('Paper ·');
  await pageResult.click();
  await expect(page).toHaveURL(/#\/page\/[\w-]+$/);
  await expect(pageSurface(page)).toHaveText('The bus leaves Friday at 22:00');
});

test('a legacy archived note is found by search and restored to My notes explicitly', async ({ page }) => {
  await page.evaluate(() => {
    const set = (key: string, value: unknown) => localStorage.setItem(`noteme-dev:${key}`, JSON.stringify(value));
    const dates = { createdDate: '2024-03-01T10:00:00.000Z', modifiedDate: '2024-03-01T10:00:00.000Z' };
    set('_ART_BOARD_ITEM__IDS', ['old']);
    set('ART_BOARD_ITEM__old', {
      id: 'old',
      extensionId: 'ntm-text-note-element',
      colorIndex: 1,
      gridPosition: { order: 0, rows: 10, screenColumns: { Large: 3, Medium: 3, Small: 3, XSmall: 1 } },
      properties: {},
      modifiedDate: dates.modifiedDate,
    });
    set('ITEM_DATA__old', { id: 'old', dataType: 'markdown', empty: false, data: 'Recipe for lemon tart', ...dates });
  });
  await page.reload();
  await openBoard(page);
  await expect(page.locator('ntm-note-card')).toHaveCount(0);
  await page.locator('c2-autocomplete input').pressSequentially('lemon');
  await page.locator('c2-autocomplete c2-list-item', { hasText: 'Recipe for lemon tart' }).click();
  await expect(archivePreview(page).locator('.archive__title')).toHaveText('Recipe for lemon tart');
  await archivePreview(page).locator('.archive__restore').click();
  await page.locator('.navbar__workspace').getByRole('button', { name: 'My notes', exact: true }).click();
  await expect(page.locator('ntm-note-card')).toHaveCount(1);
  await expect(notepadSurface(card(page))).toHaveText('Recipe for lemon tart');
});

test('changing the paper colour is saved on the note', async ({ page }) => {
  await openBoard(page);
  const note = await newNote(page);
  await page.keyboard.type('Colourful');
  const notepad = note.locator('c2-notepad');
  await notepad.getByRole('button', { name: /paper/i }).first().click();
  await notepad.getByRole('radio', { name: /pink/i }).click();
  await expect(notepad).toHaveAttribute('paper-color', 'pink');
  await notepad.getByRole('radio', { name: /legal pad/i }).click();
  await expect(notepad).toHaveAttribute('pad', 'legal');
  await page.waitForTimeout(400);
  await shot(page, '08-paper-colour');
  await page.reload();
  await openBoard(page);
  await expect(card(page).locator('c2-notepad')).toHaveAttribute('paper-color', 'pink');
  await expect(card(page).locator('c2-notepad')).toHaveAttribute('pad', 'legal');
});

test('a new memo keeps its title, icon and expanded paper color after reload', async ({ page }) => {
  await openBoard(page);
  const note = await newNote(page);
  const notepad = note.locator('c2-notepad');
  await expect(notepad).toHaveAttribute('pad', 'memo');
  await expect(notepad).toHaveAttribute('paper', 'blank');
  await expect(notepad.locator('.memo-icon')).toHaveText('💡');
  await expect(notepad.getByRole('button', { name: 'Title' })).toBeVisible();
  await shot(page, 'memo-default-title');
  await notepad.getByRole('button', { name: 'Title' }).click();
  await expect(notepad).toHaveJSProperty('value', '');
  await page.keyboard.type('Project ideas');
  await expect(notepad.locator('h1')).toHaveText('Project ideas');
  await notepad.getByRole('button', { name: /paper/i }).first().click();
  await notepad.getByRole('radio', { name: 'Mint' }).click();
  await expect(notepad).toHaveAttribute('paper-color', 'mint');
  await page.keyboard.press('Escape');
  await shot(page, 'memo-mint-corners');
  await notepad.getByRole('button', { name: /paper/i }).first().click();
  await notepad.getByRole('radio', { name: 'Violet' }).click();
  await notepad.getByRole('radio', { name: '🚀' }).click();
  await expect(notepad).toHaveAttribute('paper-color', 'violet');
  await expect(notepad).toHaveAttribute('paper-icon', '🚀');
  await shot(page, 'memo-note');
  await page.keyboard.press('Escape');
  const radii = await notepad.evaluate((element) => ({
    sheet: getComputedStyle(element.shadowRoot!.querySelector('[part="sheet"]')!).borderRadius,
    body: getComputedStyle(element.parentElement!).borderRadius,
  }));
  expect(radii.sheet).toBe(radii.body);
  await shot(page, 'memo-corners');
  await expect
    .poll(() =>
      page.evaluate(() =>
        Object.entries(localStorage)
          .filter(([key]) => key.startsWith('noteme-dev:ITEM_DATA__'))
          .map(([, value]) => JSON.parse(value).data),
      ),
    )
    .toContain('# Project ideas');

  await page.reload();
  await openBoard(page);
  const restored = card(page).locator('c2-notepad');
  await expect(restored).toHaveAttribute('pad', 'memo');
  await expect(restored).toHaveAttribute('paper', 'blank');
  await expect(restored).toHaveAttribute('paper-color', 'violet');
  await expect(restored).toHaveAttribute('paper-icon', '🚀');
  await expect(restored.locator('h1')).toHaveText('Project ideas');

  await card(page).getByRole('button', { name: 'Note actions' }).click();
  await card(page).locator('c2-menu-item[value="archive"]').click();
  await page.locator('.navbar__views c2-button[value="archive"]').click();
  await archiveRows(page).filter({ hasText: 'Project ideas' }).click();
  const archived = archivePreview(page).locator('c2-notepad');
  await expect(archived).toHaveAttribute('paper-color', 'violet');
  await expect(archived).toHaveAttribute('paper-icon', '🚀');
  await expect(archived.locator('h1')).toHaveText('Project ideas');
});

test('switching from a blank memo to an index card restores full ruling', async ({ page }) => {
  await openBoard(page);
  const note = await newNote(page);
  const notepad = note.locator('c2-notepad');
  await expect(notepad).toHaveAttribute('pad', 'memo');
  await expect(notepad).toHaveAttribute('paper', 'blank');
  await notepad.getByRole('button', { name: /paper/i }).first().click();
  await notepad.getByRole('radio', { name: 'Index card', exact: true }).click();
  await expect(notepad).toHaveAttribute('pad', 'index-card');
  await expect(notepad).toHaveAttribute('paper', 'lined');
  await expect(notepad.getByRole('radio', { name: 'Lined', exact: true })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  const ruling = await notepad.evaluate((element) => {
    const sheet = element.shadowRoot!.querySelector('.sheet')!;
    const writing = element.shadowRoot!.querySelector('.writing')!;
    return {
      rule: getComputedStyle(writing).getPropertyValue('--_rule-c').trim(),
      writingHeight: writing.getBoundingClientRect().height,
      bottomGap: sheet.getBoundingClientRect().bottom - writing.getBoundingClientRect().bottom,
    };
  });
  expect(ruling.rule).not.toBe('transparent');
  expect(ruling.writingHeight).toBeGreaterThan(200);
  expect(ruling.bottomGap).toBeLessThanOrEqual(1);
  await shot(page, 'index-card-full-ruling');
  await page.reload();
  await openBoard(page);
  await expect(card(page).locator('c2-notepad')).toHaveAttribute('paper', 'lined');
});

test('a titled memo keeps ruling across its whole page', async ({ page }) => {
  await page.evaluate(() => {
    const set = (key: string, value: unknown) => localStorage.setItem(`noteme-dev:${key}`, JSON.stringify(value));
    set('_ART_BOARD_ITEM__IDS', ['ruled-memo']);
    set('_ART_BOARD__ART_BOARD_ITEM_IDS__defaultArtBoard', ['ruled-memo']);
    set('ART_BOARD_ITEM__ruled-memo', {
      id: 'ruled-memo',
      boardId: 'defaultArtBoard',
      extensionId: 'ntm-text-note-element',
      colorIndex: 3,
      gridPosition: { order: 0, rows: 10, screenColumns: { Large: 3, Medium: 3, Small: 3, XSmall: 1 } },
      properties: { pad: 'memo', paper: 'lined' },
      modifiedDate: '2026-12-01T10:00:00.000Z',
    });
    set('ITEM_DATA__ruled-memo', {
      id: 'ruled-memo',
      dataType: 'markdown',
      empty: false,
      data: '# test 1',
      properties: { title: 'test 1' },
      createdDate: '2026-12-01T10:00:00.000Z',
      modifiedDate: '2026-12-01T10:00:00.000Z',
    });
  });
  await page.goto('/#/main-board');
  const notepad = page.locator('ntm-note-card c2-notepad');
  await expect(notepad).toHaveAttribute('pad', 'memo');
  await expect(notepad).toHaveAttribute('paper', 'lined');
  const heights = await notepad.evaluate((element) => {
    const sheet = element.shadowRoot!.querySelector('.sheet')!;
    const writing = element.shadowRoot!.querySelector('.writing')!;
    return { sheet: sheet.getBoundingClientRect().height, writing: writing.getBoundingClientRect().height };
  });
  expect(heights.writing).toBeGreaterThanOrEqual(heights.sheet - 1);
  await shot(page, 'memo-full-ruling');
});

test('tag metadata stays searchable without card tag rows', async ({ page }) => {
  await page.evaluate(() => {
    const set = (key: string, value: unknown) => localStorage.setItem(`noteme-dev:${key}`, JSON.stringify(value));
    const ids = ['memo', 'page', 'flow', 'list', 'sheet', 'untagged'];
    const dates = { createdDate: '2026-12-01T10:00:00.000Z', modifiedDate: '2026-12-01T10:00:00.000Z' };
    const kinds = [
      'ntm-text-note-element',
      'ntm-page',
      'ntm-flow',
      'ntm-todo-list',
      'ntm-sheet',
      'ntm-text-note-element',
    ];
    const types = ['markdown', 'page', 'flow', 'todo', 'sheet', 'markdown'];
    const data = [
      '# Memo title\nText #topic',
      'Page body',
      JSON.stringify({ nodes: [{ id: 'one', label: 'First' }], edges: [] }),
      JSON.stringify([{ id: 'one', label: 'Task #topic' }]),
      JSON.stringify({ columns: [{ label: 'Column #topic' }], data: [['Cell']], rows: 3 }),
      'A plain note',
    ];
    set('_ART_BOARD_ITEM__IDS', ids);
    set('_ART_BOARD__ART_BOARD_ITEM_IDS__defaultArtBoard', ids);
    ids.forEach((id, index) => {
      set(`ART_BOARD_ITEM__${id}`, {
        id,
        boardId: 'defaultArtBoard',
        extensionId: kinds[index],
        colorIndex: 0,
        gridPosition: {
          order: index,
          rows: 10,
          screenColumns: { Large: 3, Medium: 3, Small: 3, XSmall: 1 },
        },
        properties: id === 'memo' || id === 'untagged' ? { pad: 'memo', paper: 'blank' } : {},
        modifiedDate: dates.modifiedDate,
      });
      set(`ITEM_DATA__${id}`, {
        id,
        dataType: types[index],
        empty: false,
        data: data[index],
        properties: id === 'page' || id === 'flow' ? { title: id, tags: ['topic'] } : { title: id },
        ...dates,
      });
    });
  });
  await page.goto('/#/main-board');
  await expect(tiles(page)).toHaveCount(6);
  await expect(page.locator('ntm-tag-row')).toHaveCount(0);
  await expect(page.locator('ntm-note-card c2-notepad .memo-icon').first()).toBeVisible();
  await shot(page, 'card-tags-hidden');

  await page.locator('.navbar__tags').click();
  const topic = page.locator('.tags-picker c2-chip').filter({ hasText: '#topic' });
  await expect(topic).toContainText('5');
  await topic.click();
  await expect(tiles(page)).toHaveCount(5);
  await expect(page.locator('ntm-tag-row')).toHaveCount(0);
});

test('long cards reveal their scrollbars only while in use', async ({ page }) => {
  await page.evaluate(() => {
    const set = (key: string, value: unknown) => localStorage.setItem(`noteme-dev:${key}`, JSON.stringify(value));
    const ids = ['memo-one', 'memo-two', 'long-list'];
    set('_ART_BOARD_ITEM__IDS', ids);
    set('_ART_BOARD__ART_BOARD_ITEM_IDS__defaultArtBoard', ids);
    ids.forEach((id, index) => {
      set(`ART_BOARD_ITEM__${id}`, {
        id,
        boardId: 'defaultArtBoard',
        extensionId: index === 2 ? 'ntm-todo-list' : 'ntm-text-note-element',
        colorIndex: index,
        gridPosition: {
          order: index,
          rows: 8,
          screenColumns: { Large: 3, Medium: 3, Small: 3, XSmall: 1 },
        },
        properties: index === 0 ? { pad: 'memo', paper: 'blank' } : {},
        modifiedDate: '2026-12-01T10:00:00.000Z',
      });
      set(`ITEM_DATA__${id}`, {
        id,
        dataType: index === 2 ? 'todo' : 'markdown',
        empty: false,
        data:
          index === 2
            ? JSON.stringify(Array.from({ length: 25 }, (_, task) => ({ id: String(task), label: `Task ${task + 1}` })))
            : Array.from({ length: 40 }, (_, line) => `Line ${line + 1}`).join('\n'),
        properties: { title: id },
        createdDate: '2026-12-01T10:00:00.000Z',
        modifiedDate: '2026-12-01T10:00:00.000Z',
      });
    });
  });
  await page.goto('/#/main-board');

  const scrollers = page.locator('ntm-note-card .note__body, ntm-todo-card .todo__body');
  await expect(scrollers).toHaveCount(3);
  for (const scroller of await scrollers.all()) {
    expect(await scroller.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  }
  await page.mouse.move(2, 2);
  const restingColors = await scrollers.evaluateAll((elements) =>
    elements.map((element) => getComputedStyle(element).scrollbarColor),
  );
  expect(new Set(restingColors).size).toBe(1);
  await shot(page, 'quiet-card-scrollbars');

  const first = scrollers.first();
  await first.hover();
  await expect
    .poll(() => first.evaluate((element) => getComputedStyle(element).scrollbarColor))
    .not.toBe(restingColors[0]);
  await first.evaluate((element) => (element.scrollTop = 100));
  expect(await first.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  expect(await scrollers.nth(1).evaluate((element) => getComputedStyle(element).scrollbarColor)).toBe(restingColors[1]);
});

test('a note archived with nothing written is removed, not kept in the Archive', async ({ page }) => {
  await openBoard(page);
  await newNote(page);
  await card(page).getByRole('button', { name: 'Note actions' }).click();
  await card(page).locator('c2-menu-item[value="archive"]').click();
  await expect(page.locator('ntm-note-card')).toHaveCount(0);
  await page.locator('.navbar__views c2-button[value="archive"]').click();
  await expect(page.locator('.board__empty [slot="title"]')).toHaveText('The archive is empty');
});

test('archive a note, find it in the Archive and restore it to the board', async ({ page }) => {
  await openBoard(page);
  await newNote(page);
  await page.keyboard.type('Keep me for later');
  await page.waitForTimeout(500); // an empty note is deleted rather than archived: let the text be saved
  await card(page).getByRole('button', { name: 'Note actions' }).click();
  await card(page).locator('c2-menu-item[value="archive"]').click();
  await expect(page.locator('ntm-note-card')).toHaveCount(0);

  await page.locator('.navbar__views c2-button[value="archive"]').click();
  await expect(page).toHaveURL(/#\/main-board\?view=archive$/);
  await expect(page.locator('.navbar__title')).toHaveText('Archive');
  // A list, not the board: the note is a row, and the preview shows it on its paper, read only.
  await expect(tiles(page)).toHaveCount(0);
  await expect(archiveRows(page)).toHaveCount(1);
  await expect(archiveRows(page).first()).toContainText('Keep me for later');
  await expect(notepadSurface(archivePreview(page))).toHaveText('Keep me for later');
  await expect(archivePreview(page).locator('c2-notepad')).toHaveAttribute('readonly', '');
  await shot(page, '09-archive');

  await archivePreview(page).locator('.archive__restore').click();
  await expect(archiveRows(page)).toHaveCount(0);
  await expect(page.locator('.board__empty [slot="title"]')).toHaveText('The archive is empty');

  await page.locator('.navbar__workspace').getByRole('button', { name: 'My notes', exact: true }).click();
  await expect(page).toHaveURL(/#\/main-board$/);
  await expect(page.locator('ntm-note-card')).toHaveCount(1);
  await expect(notepadSurface(card(page))).toHaveText('Keep me for later');
  await page.reload();
  await openBoard(page);
  await expect(notepadSurface(card(page))).toHaveText('Keep me for later');
});

test('the Archive restores several notes at once, and deletes forever only once asked', async ({ page }) => {
  await openBoard(page);
  for (const text of ['Tram times', 'Old budget', 'Spare keys']) {
    await newNote(page);
    await page.keyboard.type(text);
    await page.waitForTimeout(500);
    await card(page).getByRole('button', { name: 'Note actions' }).click();
    await card(page).locator('c2-menu-item[value="archive"]').click();
    await expect(page.locator('ntm-note-card')).toHaveCount(0);
  }
  await page.locator('.navbar__views c2-button[value="archive"]').click();
  // Most recently archived first, the first one in the preview.
  await expect(archiveRows(page)).toHaveText([/Spare keys/, /Old budget/, /Tram times/]);
  await expect(archivePreview(page).locator('.archive__title')).toHaveText('Spare keys');

  await archiveRows(page).nth(0).locator('c2-checkbox').click();
  await expect(page.locator('.archive__bulk-count')).toHaveText('1 selected');
  await archiveRows(page).nth(2).locator('c2-checkbox').click();
  await expect(page.locator('.archive__bulk-count')).toHaveText('2 selected');
  await shot(page, '06c-archive-action-bar');
  // Ticking a row leaves the preview where it was.
  await archiveRows(page).nth(1).click();
  await archiveRows(page).nth(2).locator('c2-checkbox').click();
  await archiveRows(page).nth(2).locator('c2-checkbox').click();
  await expect(archivePreview(page).locator('.archive__title')).toHaveText('Old budget');
  await page.locator('.archive__bulk .archive__restore').click();
  await expect(archiveRows(page)).toHaveText([/Old budget/]);
  await expect(page.locator('c2-toast')).toContainText('2 notes are back on the board');

  // Delete forever asks first; Cancel keeps the note.
  await archivePreview(page).locator('.archive__delete').click();
  const confirm = page.locator('c2-modal.archive__confirm');
  await expect(confirm).toContainText('Delete “Old budget” forever?');
  await confirm.locator('.archive__secondary').click();
  await expect(archiveRows(page)).toHaveCount(1);
  await archivePreview(page).locator('.archive__delete').click();
  await confirm.locator('.archive__confirm-delete').click();
  await expect(page.locator('.board__empty [slot="title"]')).toHaveText('The archive is empty');

  await page.locator('.navbar__workspace').getByRole('button', { name: 'My notes', exact: true }).click();
  await expect(page.locator('ntm-note-card')).toHaveCount(2);
  // It asked, and said forever: no message offers to bring the note back.
  await bell(page).click();
  await expect(notifications(page)).toContainText('2 notes are back on the board');
  await expect(notifications(page)).not.toContainText('Old budget');
  await page.reload();
  await openBoard(page);
  await expect(page.locator('ntm-note-card')).toHaveCount(2);
});

test('the kind filter of the Archive and of Older notes offers only the kinds they hold, with their counts', async ({
  page,
}) => {
  await openBoard(page);
  for (const text of ['Tram times', 'Old budget']) {
    await newNote(page);
    await page.keyboard.type(text);
    await page.waitForTimeout(500);
    await card(page).getByRole('button', { name: 'Note actions' }).click();
    await card(page).locator('c2-menu-item[value="archive"]').click();
    await expect(page.locator('ntm-note-card')).toHaveCount(0);
  }
  await page.locator('.navbar__views c2-button[value="archive"]').click();
  const kinds = page.locator('c2-select.archive__kind-select');
  await expect(kinds.locator('c2-list-item')).toHaveText([/All · 2/, /Notes · 2/]);
  await kinds.click();
  await kinds.locator('c2-list-item[value="Note"]').click();
  await expect(kinds).toHaveJSProperty('value', ['Note']);
  await expect(archiveRows(page)).toHaveCount(2);
  await shot(page, '06b-archive-kinds');
});

test('select all in the Archive acts on the kind listed: a note the filter hides keeps its tick', async ({ page }) => {
  await openBoard(page);
  await newNote(page);
  await page.keyboard.type('Tram times');
  await page.waitForTimeout(500);
  await card(page).getByRole('button', { name: 'Note actions' }).click();
  await card(page).locator('c2-menu-item[value="archive"]').click();
  await expect(page.locator('ntm-note-card')).toHaveCount(0);
  await newPage(page);
  await editTitleAndChoose(page, PAGE_TITLE, PAGE_MENU, 'Old recipes', 'archive');
  await expect(page).toHaveURL(/#\/main-board$/);

  await page.locator('.navbar__views c2-button[value="archive"]').click();
  await expect(archiveRows(page)).toHaveCount(2);
  await archiveRows(page).filter({ hasText: 'Tram times' }).locator('c2-checkbox').click();
  const kinds = page.locator('c2-select.archive__kind-select');
  await kinds.click();
  await kinds.locator('c2-list-item[value="Page"]').click();
  await expect(archiveRows(page)).toHaveText([/Old recipes/]);
  // Nothing listed is ticked yet: select all ticks the page, and leaves the hidden note ticked.
  await page.locator('.archive__all').click();
  await kinds.click();
  await kinds.locator('c2-list-item[value="all"]').click();
  await expect(archiveRows(page)).toHaveCount(2);
  await expect(page.locator('.archive__bulk-count')).toHaveText('2 selected');
});

test('the Archive view filters by the search, and N brings back the board with a new note', async ({ page }) => {
  await openBoard(page);
  for (const text of ['Recipe for lemon tart', 'Bike repair checklist']) {
    await newNote(page);
    await page.keyboard.type(text);
    await page.waitForTimeout(500);
    await card(page).getByRole('button', { name: 'Note actions' }).click();
    await card(page).locator('c2-menu-item[value="archive"]').click();
    await expect(page.locator('ntm-note-card')).toHaveCount(0);
  }
  await page.locator('.navbar__views c2-button[value="archive"]').click();
  await expect(archiveRows(page)).toHaveText([/Bike repair checklist/, /Recipe for lemon tart/]);
  const search = page.locator('c2-autocomplete input');
  await search.pressSequentially('lemon');
  await expect(archiveRows(page)).toHaveText([/Recipe for lemon tart/]);
  await expect(notepadSurface(archivePreview(page))).toHaveText('Recipe for lemon tart');
  await search.fill('');
  await search.pressSequentially('nothing like it');
  await expect(page.locator('.board__empty [slot="title"]')).toHaveText('Nothing archived matches');

  await page.locator('main.board').click({ position: { x: 4, y: 4 } });
  await page.keyboard.press('n');
  await expect(page).toHaveURL(/#\/main-board$/);
  await expect(page.locator('ntm-note-card')).toHaveCount(1);
  await expect.poll(() => focusedTag(page)).toBe('c2-notepad');
});

test('typing in the Archive search stays in the search when a note created earlier shows again', async ({ page }) => {
  await openBoard(page);
  await newNote(page);
  await page.keyboard.type('Bike repair checklist');
  await expect
    .poll(() => page.evaluate(() => Object.values(localStorage).some((value) => value.includes('Bike repair'))))
    .toBe(true);
  await card(page).getByRole('button', { name: 'Note actions' }).click();
  await card(page).locator('c2-menu-item[value="archive"]').click();
  await expect(page.locator('ntm-note-card')).toHaveCount(0);
  await page.locator('.navbar__views c2-button[value="archive"]').click();
  await expect(archiveRows(page)).toHaveCount(1);

  // The search hides the note, then shows it again: drawn anew, it must not take the focus it had when created.
  const search = page.locator('c2-autocomplete input');
  await search.pressSequentially('zz');
  await expect(page.locator('.board__empty [slot="title"]')).toHaveText('Nothing archived matches');
  await search.press('Backspace');
  await search.press('Backspace');
  await expect(archiveRows(page)).toHaveCount(1);
  await page.keyboard.type('bike', { delay: 50 });
  await expect(search).toHaveValue('bike');
  await expect(notepadSurface(archivePreview(page))).toHaveText('Bike repair checklist');
});

test('archive a page from its view; it opens from the Archive and is restored from there', async ({ page }) => {
  await openBoard(page);
  await newPage(page);
  await expect(page.locator('ntm-page-view c2-menu-item[value="restore"]')).toHaveCount(0);
  // Archived before its first edit is saved: the page is archived with it, not removed as empty.
  await editTitleAndChoose(page, PAGE_TITLE, PAGE_MENU, 'Old recipes', 'archive');
  await expect(page).toHaveURL(/#\/main-board$/);
  await expect(tiles(page)).toHaveCount(0);

  await page.locator('.navbar__views c2-button[value="archive"]').click();
  await expect(archiveRows(page)).toHaveText([/Old recipes/]);
  const meta = archivePreview(page).locator('.archive__meta');
  await expect(meta.locator('.archive__workspace')).toHaveText('My notes');
  await expect(meta.locator('ntm-workspace-icon')).toHaveCSS('height', '14px');
  const centers = await meta.evaluate((element) =>
    ['ntm-workspace-icon', '.archive__workspace > span', '.archive__meta-details'].map((selector) => {
      const { y, height } = element.querySelector(selector)!.getBoundingClientRect();
      return y + height / 2;
    }),
  );
  expect(Math.max(...centers) - Math.min(...centers)).toBeLessThan(1);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await meta.screenshot({ path: 'test-results/screenshots/archive-workspace-metadata.png' });
  const open = archivePreview(page).locator('c2-button', { hasText: 'Open' });
  await open.click();
  // It says where it was opened from, so the way back leads to the Archive before the page is even read.
  await expect(page).toHaveURL(/#\/page\/[\w-]+\?from=archive$/);
  await expect(page.locator(PAGE_TITLE)).toHaveJSProperty('value', 'Old recipes');
  await expect(page.locator('.page-bar__back')).toHaveText('Archive');
  await page.locator('.page-bar__back').click();
  await expect(page).toHaveURL(/#\/main-board\?view=archive$/);
  await open.click();

  // Restored right after an edit, in a tab that did not write the stored page: the edit stays on screen and is saved.
  await page.reload();
  const title = page.locator(PAGE_TITLE);
  await expect(title).toHaveJSProperty('value', 'Old recipes');
  await expect(page.locator('ntm-page-view c2-menu-item[value="archive"]')).toHaveCount(0);
  await editTitleAndChoose(page, PAGE_TITLE, PAGE_MENU, ' and new', 'restore');
  await expect(page.locator('.page-bar__back')).toHaveText('Notes');
  await saved(page, 'Old recipes and new');
  await expect(title).toHaveJSProperty('value', 'Old recipes and new');
  await page.locator('.page-bar__back').click();
  await expect(page).toHaveURL(/#\/main-board$/);
  await expect(page.locator('ntm-page-card .page-card__title')).toHaveText('Old recipes and new');
});

test('arrange: cards move and resize without a mode, and the order is kept after a reload', async ({ page }) => {
  await openBoard(page);
  await newNote(page);
  await page.keyboard.type('Second');
  await newNote(page);
  await page.keyboard.type('First');
  await page.waitForTimeout(500);

  // A short note fills its card without a scrollbar.
  for (const body of await page.locator('.note__body').all()) {
    expect(await body.evaluate((element) => element.scrollHeight - element.clientHeight)).toBe(0);
  }

  // No Arrange button: every card has its move handle and resize edge.
  await expect(page.getByRole('button', { name: 'Arrange' })).toHaveCount(0);
  const handles = tiles(page).getByRole('button', { name: /^Move / });
  await expect(handles).toHaveCount(2);
  await expect(tiles(page).getByRole('button', { name: /^Resize / })).toHaveCount(2);
  await tiles(page).first().hover();
  await shot(page, '10-arrange');

  // The newest note comes first; move it one step on: Enter, ArrowRight, Enter.
  await expect(notepadSurface(card(page, 0))).toHaveText('First');
  const orders = () =>
    page.evaluate(() =>
      Object.fromEntries(
        Object.entries(localStorage)
          .filter(([key]) => key.startsWith('noteme-dev:ART_BOARD_ITEM__'))
          .map(([, value]) => JSON.parse(value))
          .map((item) => [item.id, item.gridPosition.order]),
      ),
    );
  const before: Record<string, number> = await orders();
  await handles.first().focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  // The two notes swap the order values they held; no other note's changes.
  const [a, b] = Object.keys(before);
  await expect.poll(orders).toEqual({ [a]: before[b], [b]: before[a] });

  // Resize the first card three rows taller from its bottom edge: Enter, ArrowDown ×3, Enter. The new span is saved.
  const rows = () =>
    page.evaluate(() =>
      Object.fromEntries(
        Object.entries(localStorage)
          .filter(([key]) => key.startsWith('noteme-dev:ART_BOARD_ITEM__'))
          .map(([, value]) => JSON.parse(value))
          .map((item) => [item.id, item.gridPosition.rows]),
      ),
    );
  // Once the move shows: the card resized is the one measured after the reload.
  await expect(notepadSurface(card(page, 0))).toHaveText('Second');
  const id = (await tiles(page).nth(0).getAttribute('item-id'))!;
  const rowsBefore: Record<string, number> = await rows();
  const heightBefore = (await tiles(page).nth(0).boundingBox())!.height;
  await tiles(page)
    .nth(0)
    .getByRole('button', { name: /^Resize / })
    .focus();
  await page.keyboard.press('Enter');
  for (let step = 0; step < 3; step++) {
    await page.keyboard.press('ArrowDown');
  }
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await rows())[id]).toBe(rowsBefore[id] + 3);

  await page.reload();
  await openBoard(page);
  await expect(notepadSurface(card(page, 0))).toHaveText('Second');
  await expect(notepadSurface(card(page, 1))).toHaveText('First');
  // Once the board has laid them out.
  const left = async (index: number) => (await tiles(page).nth(index).boundingBox())?.x ?? NaN;
  await expect.poll(async () => (await left(0)) < (await left(1))).toBe(true);
  // The resized card keeps its height after the reload.
  const resized = (await page.locator(`c2-masonry-item[item-id="${id}"]`).boundingBox())!;
  expect(resized.height).toBeGreaterThan(heightBefore + 20);
});

test('a Table note can tint its header and alternate rows independently, including in the Archive', async ({
  page,
}) => {
  await openBoard(page);
  await page.keyboard.press('b');
  const card = page.locator('ntm-table-card');
  const title = card.getByRole('textbox', { name: 'Table title' });
  await expect(title).toBeFocused();
  await title.fill('Packing list');
  await title.press('Enter');
  const grid = card.locator('c2-table');
  const headers = grid.locator('c2-inline-edit');
  for (const [index, name] of ['Item', 'Quantity'].entries()) {
    await headers.nth(index).click();
    const field = headers.nth(index).getByRole('textbox');
    await field.fill(name);
    await field.press('Enter');
  }
  for (const [index, value] of ['T-shirts', '3', 'Socks', '5', 'Notebook', '1'].entries()) {
    const cell = grid.getByRole('gridcell').nth(index);
    await cell.dblclick();
    await cell.getByRole('textbox').fill(value);
    await cell.getByRole('textbox').press('Enter');
  }
  await page.mouse.move(0, 0);

  const background = (element: Locator) => element.evaluate((node) => getComputedStyle(node).backgroundColor);
  const header = (table: Locator) => table.locator('[part~="header-row"]');
  const rowsDiffer = async (table: Locator) =>
    (await background(table.getByRole('row').nth(1))) !== (await background(table.getByRole('row').nth(2)));
  const headerColor = await background(header(grid));
  await expect.poll(() => rowsDiffer(grid)).toBe(false);

  const style = card.locator('c2-menu-item[value="style"]');
  const tint = style.locator('c2-menu-item[value="header-background"]');
  const stripe = style.locator('c2-menu-item[value="alternating-rows"]');
  const openStyle = async () => {
    await card.getByRole('button', { name: 'Table actions' }).click();
    await style.hover();
    await expect(tint).toBeVisible();
  };
  await openStyle();
  await expect(tint).toHaveJSProperty('checked', false);
  await expect(stripe).toHaveJSProperty('checked', false);
  await tint.click();
  await expect(tint).toHaveJSProperty('checked', true);
  await expect.poll(() => background(header(grid))).not.toBe(headerColor);
  await expect(stripe).toBeVisible();
  await stripe.click();
  await expect(stripe).toHaveJSProperty('checked', true);
  await expect.poll(() => rowsDiffer(grid)).toBe(true);
  await page.screenshot({ path: 'test-results/screenshots/table-style-picker.png', animations: 'disabled' });
  await page.mouse.click(1200, 400);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const record = Object.entries(localStorage)
          .filter(([key]) => key.startsWith('noteme-dev:ITEM_DATA__'))
          .map(([, value]) => JSON.parse(value))
          .find((item) => item.dataType === 'table');
        return record ? JSON.parse(record.data).style : null;
      }),
    )
    .toEqual({ headerBackground: true, alternatingRows: true });
  await page.reload();
  await expect(grid).toHaveJSProperty('stripe', true);
  await expect.poll(() => background(header(grid))).not.toBe(headerColor);
  await card.screenshot({ path: 'test-results/screenshots/table-style-light.png', animations: 'disabled' });
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect.poll(() => rowsDiffer(grid)).toBe(true);
  await card.screenshot({ path: 'test-results/screenshots/table-style-dark.png', animations: 'disabled' });

  await card.getByRole('button', { name: 'Table actions' }).click();
  await card.locator('c2-menu-item[value="archive"]').click();
  await page.locator('.navbar__archive').click();
  const preview = archivePreview(page).locator('c2-table');
  await expect(preview).toHaveJSProperty('stripe', true);
  await expect.poll(async () => (await background(header(preview))) !== (await background(preview))).toBe(true);
  await expect.poll(() => rowsDiffer(preview)).toBe(true);
  await archivePreview(page).getByRole('button', { name: 'Restore to My notes' }).click();
  await page.locator('.navbar__workspace').getByRole('button', { name: 'My notes', exact: true }).click();
  await openStyle();
  await expect(tint).toHaveJSProperty('checked', true);
  await expect(stripe).toHaveJSProperty('checked', true);
  await tint.click();
  await expect.poll(async () => (await background(header(grid))) === (await background(grid))).toBe(true);
  await expect(grid).toHaveJSProperty('stripe', true);
});

test('a Table note fills its card after column resizing and scrolls when the columns are wider', async ({ page }) => {
  await openBoard(page);
  await page.keyboard.press('b');
  const card = page.locator('ntm-table-card');
  const title = card.getByRole('textbox', { name: 'Table title' });
  await expect(title).toBeFocused();
  await title.fill('Widths');
  await title.press('Enter');
  const grid = card.locator('c2-table');
  const headers = grid.getByRole('columnheader');
  await expect(headers).toHaveCount(2);
  await expect(headers.first().locator('[part~="resizer"]')).toBeVisible();
  await expect(headers.last().locator('[part~="resizer"]')).toBeVisible();
  const firstHandle = headers.first().locator('[part~="resizer"]');
  const dividerColor = () => firstHandle.evaluate((element) => getComputedStyle(element, '::after').backgroundColor);
  await page.mouse.move(0, 0);
  await expect.poll(dividerColor).toBe('rgba(0, 0, 0, 0)');
  const lastHandle = headers.last().locator('[part~="resizer"]');
  const lastDividerColor = () => lastHandle.evaluate((element) => getComputedStyle(element, '::after').backgroundColor);
  await expect.poll(lastDividerColor).toBe('rgba(0, 0, 0, 0)');
  await headers.last().locator('c2-inline-edit').hover();
  await expect.poll(lastDividerColor).not.toBe('rgba(0, 0, 0, 0)');
  await page.mouse.move(0, 0);
  await headers.first().locator('c2-inline-edit').hover();
  await expect.poll(dividerColor).not.toBe('rgba(0, 0, 0, 0)');
  await page.mouse.move(0, 0);
  await expect.poll(dividerColor).toBe('rgba(0, 0, 0, 0)');
  const cardWidth = (await card.boundingBox())!.width;
  const gridWidth = (await grid.boundingBox())!.width;
  expect(gridWidth).toBeCloseTo(cardWidth - 2, 0);
  const resizeColumn = async (index: number, width: number) => {
    const header = headers.nth(index);
    const handle = header.locator('[part~="resizer"]');
    await handle.scrollIntoViewIfNeeded();
    const bounds = (await header.boundingBox())!;
    const grip = (await handle.boundingBox())!;
    const x = grip.x + grip.width / 2;
    const y = grip.y + grip.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + width - bounds.width, y, { steps: 6 });
    await page.mouse.up();
  };
  const tracksWidth = () =>
    headers.evaluateAll((elements) =>
      elements.reduce((width, element) => width + element.getBoundingClientRect().width, 0),
    );
  const storedWidths = () =>
    page.evaluate(() => {
      const record = Object.entries(localStorage)
        .filter(([key]) => key.startsWith('noteme-dev:ITEM_DATA__'))
        .map(([, value]) => JSON.parse(value))
        .find((item) => item.dataType === 'table');
      return record ? JSON.parse(record.data).columns.map((column: { width?: number }) => column.width ?? null) : [];
    });

  await resizeColumn(0, 120);
  await resizeColumn(1, 140);
  await expect.poll(storedWidths).toEqual([120, 140]);
  await expect.poll(tracksWidth).toBeGreaterThanOrEqual(gridWidth - 1);
  await page.reload();
  await expect(headers).toHaveCount(2);
  await expect(headers.last().locator('[part~="resizer"]')).toBeVisible();
  await expect.poll(tracksWidth).toBeGreaterThanOrEqual(gridWidth - 1);
  await page.setViewportSize({ width: 1800, height: 900 });
  await expect.poll(async () => (await grid.boundingBox())!.width).toBeGreaterThan(gridWidth);
  await expect.poll(async () => (await tracksWidth()) - (await grid.boundingBox())!.width).toBeGreaterThanOrEqual(-1);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(async () => (await grid.boundingBox())!.width).toBeCloseTo(gridWidth, 0);
  await resizeColumn(1, gridWidth + 40);
  const viewport = grid.locator('[part="viewport"]');
  await expect.poll(() => viewport.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeGreaterThan(0);
  expect((await card.boundingBox())!.width).toBeCloseTo(cardWidth, 0);
  await expect.poll(storedWidths).toEqual([120, Math.round(gridWidth + 40)]);
  await page.reload();
  await expect.poll(() => viewport.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeGreaterThan(0);
  await resizeColumn(1, 140);
  await expect.poll(storedWidths).toEqual([120, 140]);
  await expect.poll(() => viewport.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
  await expect.poll(tracksWidth).toBeGreaterThanOrEqual(gridWidth - 1);

  // The card's own right edge below the header remains a separate resize target.
  const edge = page.locator('c2-masonry-item').filter({ has: card }).locator('[part~="resize-edge"]');
  const target = (await edge.boundingBox())!;
  const x = target.x + target.width / 2;
  const y = target.y + target.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 130, y, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await card.boundingBox())!.width).toBeGreaterThan(cardWidth);
  await expect.poll(async () => (await tracksWidth()) - (await grid.boundingBox())!.width).toBeGreaterThanOrEqual(-1);

  // A table that fits before the card is made narrower should keep fitting and retain its preferred widths.
  const wider = (await grid.boundingBox())!.width;
  const firstWidth = Math.floor(wider * 0.55);
  const lastWidth = Math.floor(wider * 0.35);
  await resizeColumn(0, firstWidth);
  await resizeColumn(1, lastWidth);
  await expect.poll(storedWidths).toEqual([firstWidth, lastWidth]);
  await expect.poll(() => viewport.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
  const tile = page.locator('c2-masonry-item').filter({ has: card });
  const id = (await tile.getAttribute('item-id'))!;
  const storedColumns = () =>
    page.evaluate(
      (noteId) =>
        JSON.parse(localStorage.getItem('noteme-dev:ART_BOARD_ITEM__' + noteId)!).gridPosition.screenColumns.Large,
      id,
    );
  const beforeColumns = await storedColumns();
  const narrowHandle = (await edge.boundingBox())!;
  const narrowX = narrowHandle.x + narrowHandle.width / 2;
  const narrowY = narrowHandle.y + narrowHandle.height / 2;
  await page.mouse.move(narrowX, narrowY);
  await page.mouse.down();
  await page.mouse.move(narrowX - 240, narrowY, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await grid.boundingBox())!.width).toBeLessThan(firstWidth + lastWidth);
  await expect.poll(() => viewport.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
  await expect.poll(storedWidths).toEqual([firstWidth, lastWidth]);
  await expect.poll(storedColumns).toBeLessThan(beforeColumns);
  await page.reload();
  await expect(headers).toHaveCount(2);
  await expect.poll(() => viewport.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
  await expect.poll(storedWidths).toEqual([firstWidth, lastWidth]);
});

test('double-clicking a table column separator fits its content and saves the width', async ({ page }) => {
  await openBoard(page);
  await page.keyboard.press('b');
  const card = page.locator('ntm-table-card');
  const title = card.getByRole('textbox', { name: 'Table title' });
  await expect(title).toBeFocused();
  await title.fill('Auto fit');
  await title.press('Enter');
  const grid = card.locator('c2-table');
  const headers = grid.getByRole('columnheader');
  const handles = grid.locator('[part~="resizer"]');
  const cell = grid.getByRole('gridcell').first();
  await cell.dblclick();
  await cell.getByRole('textbox').fill('Longer item name for auto fit');
  await cell.getByRole('textbox').press('Enter');
  const storedWidths = () =>
    page.evaluate(() => {
      const record = Object.entries(localStorage)
        .filter(([key]) => key.startsWith('noteme-dev:ITEM_DATA__'))
        .map(([, value]) => JSON.parse(value))
        .find((item) => item.dataType === 'table');
      return record ? JSON.parse(record.data).columns.map((column: { width?: number }) => column.width ?? null) : [];
    });
  const resizeColumn = async (index: number, width: number) => {
    const handle = handles.nth(index);
    await handle.scrollIntoViewIfNeeded();
    const bounds = (await headers.nth(index).boundingBox())!;
    const grip = (await handle.boundingBox())!;
    const x = grip.x + grip.width / 2;
    const y = grip.y + grip.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + width - bounds.width, y, { steps: 6 });
    await page.mouse.up();
  };
  await resizeColumn(0, 100);
  await expect.poll(storedWidths).toEqual([100, null]);
  await handles.first().dblclick();
  await expect.poll(async () => (await storedWidths())[0]).toBeGreaterThan(100);
  const fittedWidth = (await storedWidths())[0];
  await expect.poll(async () => (await headers.first().boundingBox())!.width).toBeCloseTo(fittedWidth, 0);

  const gridWidth = (await grid.boundingBox())!.width;
  await resizeColumn(1, gridWidth + 40);
  const viewport = grid.locator('[part="viewport"]');
  await expect.poll(() => viewport.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeGreaterThan(0);
  await handles.last().scrollIntoViewIfNeeded();
  await handles.last().dblclick();
  await expect.poll(async () => (await storedWidths())[1]).toBeLessThan(gridWidth);
  await expect.poll(() => viewport.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
  const widths = await storedWidths();
  await page.reload();
  await expect(headers).toHaveCount(2);
  await expect.poll(storedWidths).toEqual(widths);
  await expect.poll(async () => (await headers.first().boundingBox())!.width).toBeCloseTo(fittedWidth, 0);
  await expect.poll(() => viewport.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
});

test('a Table note edits named columns and cells, manages rows and columns, and survives Archive and search', async ({
  page,
}) => {
  await openBoard(page);
  await page.locator('.navbar__workspace').getByRole('button', { name: 'Switch or manage workspaces' }).click();
  await page.locator('.navbar__workspace c2-menu-item[value="new"]').click();
  await page.locator('ntm-workspace-editor c2-text-field input').fill('Work');
  await page.locator('ntm-workspace-editor').getByRole('button', { name: 'Create workspace' }).click();
  await expect(page.locator('.navbar__workspace-name')).toHaveText('Work');

  await page.keyboard.press('b');
  const card = page.locator('ntm-table-card');
  const grid = card.locator('c2-table');
  const title = card.getByRole('textbox', { name: 'Table title' });
  await expect(title).toBeFocused();
  await title.fill('Inventory');
  await title.press('Enter');
  const headers = grid.locator('c2-inline-edit');
  await expect(headers).toHaveCount(2);
  await expect(grid.getByRole('rowheader')).toHaveCount(0);
  await expect(card.locator('c2-spreadsheet')).toHaveCount(0);
  const renameColumn = async (index: number, name: string) => {
    await headers.nth(index).click();
    const field = headers.nth(index).getByRole('textbox');
    await field.fill(name);
    await field.press('Enter');
  };
  await renameColumn(0, 'Item');
  await renameColumn(1, 'Quantity');
  const cell = (row: number, column: number) =>
    grid
      .getByRole('row')
      .nth(row + 1)
      .getByRole('gridcell')
      .nth(column);
  const writeCell = async (row: number, column: number, value: string) => {
    await cell(row, column).dblclick();
    const field = cell(row, column).getByRole('textbox');
    await field.fill(value);
    await field.press('Enter');
    await expect(cell(row, column)).toHaveText(value);
  };
  const contextAction = async (target: Locator, action: string) => {
    await target.click({ button: 'right' });
    await card.locator(`c2-context-menu c2-menu-item[value="${action}"]`).click();
  };
  await writeCell(0, 0, 'Books');
  await writeCell(0, 1, '3');
  await expect(card).toHaveCount(1);
  await contextAction(cell(2, 0), 'row-below');
  await expect(grid.getByRole('row')).toHaveCount(5);
  await writeCell(3, 0, 'Pens');
  await contextAction(headers.nth(1), 'column-right');
  await expect(headers).toHaveCount(3);
  const added = headers.nth(2).getByRole('textbox');
  if (await added.isVisible()) await added.press('Escape');
  await renameColumn(2, 'Location');
  await writeCell(0, 2, 'Office');
  await contextAction(headers.nth(1), 'remove-column');
  await expect(headers).toHaveCount(2);
  await expect(cell(0, 1)).toHaveText('Office');
  await contextAction(cell(1, 0), 'remove-row');
  await expect(grid.getByRole('row')).toHaveCount(4);
  await expect(cell(2, 0)).toHaveText('Pens');
  await expect
    .poll(() =>
      page.evaluate(() => {
        const record = Object.entries(localStorage)
          .filter(([key]) => key.startsWith('noteme-dev:ITEM_DATA__'))
          .map(([, value]) => JSON.parse(value))
          .find((item) => item.dataType === 'table' && item.properties?.title === 'Inventory');
        if (!record) return null;
        const { columns, rows } = JSON.parse(record.data) as {
          columns: Array<{ id: string; label: string }>;
          rows: Array<Record<string, string>>;
        };
        return {
          columns: columns.map((column) => column.label),
          rows: rows.map((row) => columns.map((column) => row[column.id] ?? '')),
        };
      }),
    )
    .toEqual({
      columns: ['Item', 'Location'],
      rows: [
        ['Books', 'Office'],
        ['', ''],
        ['Pens', ''],
      ],
    });
  await page.reload();
  await expect(card.locator('.table-note__title')).toContainText('Inventory');
  await expect(cell(0, 0)).toHaveText('Books');
  await expect(cell(0, 1)).toHaveText('Office');
  await expect(cell(2, 0)).toHaveText('Pens');
  const paper = card.locator('.table-note__paper');
  await expect(paper).toHaveCSS('border-top-width', '1px');
  await expect(grid).toHaveCSS('border-top-width', '0px');
  await expect(grid).toHaveCSS(
    'background-color',
    await paper.evaluate((element) => getComputedStyle(element).backgroundColor),
  );
  await shot(page, 'table-note');
  await card.screenshot({ path: 'test-results/screenshots/table-note-light.png' });
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(grid).toHaveCSS(
    'background-color',
    await paper.evaluate((element) => getComputedStyle(element).backgroundColor),
  );
  await card.screenshot({ path: 'test-results/screenshots/table-note-dark.png' });
  await cell(0, 0).click({ button: 'right' });
  await expect(card.locator('c2-context-menu c2-menu-item[value="row-above"]')).toBeVisible();
  await shot(page, 'table-context-menu');
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(card).toBeVisible();
  // The header folds with the next frame.
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expect(card.getByRole('button', { name: 'Add a row' })).toHaveCount(0);
  await card.screenshot({ path: 'test-results/screenshots/table-note-mobile.png' });
  await page.setViewportSize({ width: 1440, height: 900 });

  await card.getByRole('button', { name: 'Table actions' }).click();
  await card.locator('c2-menu-item[value="archive"]').click();
  await expect(card).toHaveCount(0);
  await page.locator('.navbar__archive').click();
  await expect(archiveRows(page).filter({ hasText: 'Inventory' })).toContainText('Work');
  await expect(archivePreview(page).locator('c2-table').getByRole('gridcell').first()).toHaveText('Books');
  await archivePreview(page).getByRole('button', { name: 'Restore to Work' }).click();
  await page.locator('.navbar__workspace').getByRole('button', { name: 'Work', exact: true }).click();
  await expect(card).toHaveCount(1);
  const search = page.locator('c2-autocomplete input');
  await search.fill('Office');
  await page.locator('c2-autocomplete c2-list-item', { hasText: 'Inventory' }).click();
  await expect(card.locator('.table-note__beam')).toBeVisible();
  for (let remaining = 3; remaining > 0; remaining--) {
    await contextAction(grid.getByRole('gridcell').first(), 'remove-row');
    await expect
      .poll(() => grid.evaluate((element) => (element as HTMLElement & { rows: unknown[] }).rows.length))
      .toBe(remaining - 1);
  }
  await contextAction(headers.first(), 'add-row');
  await writeCell(0, 0, 'New entry');
  await expect
    .poll(() => page.evaluate(() => Object.values(localStorage).some((value) => value.includes('New entry'))))
    .toBe(true);
  await page.reload();
  await expect(cell(0, 0)).toHaveText('New entry');
});

test('a Sheet note fills its card as it resizes and keeps intentional column overflow', async ({ page }) => {
  await openBoard(page);
  await page.keyboard.press('s');
  const card = page.locator('ntm-sheet-card');
  await expect(card.getByRole('textbox', { name: 'Sheet title' })).toBeFocused();
  await page.keyboard.press('Escape');
  const sheet = card.locator('c2-spreadsheet');
  const scroller = sheet.locator('.scroller');
  const headers = sheet.locator('.column-header');
  await expect(headers).toHaveCount(3);
  const width = async () => (await scroller.boundingBox())!.width;
  const overflow = () => scroller.evaluate((element) => element.scrollWidth - element.clientWidth);
  const tracks = () =>
    headers.evaluateAll((elements) => elements.reduce((sum, header) => sum + header.getBoundingClientRect().width, 36));
  const initialWidth = await width();
  expect((await sheet.boundingBox())!.width).toBeCloseTo((await card.boundingBox())!.width - 2, 0);
  await expect.poll(overflow).toBe(0);
  await expect.poll(tracks).toBeCloseTo(initialWidth, 0);
  // Shrinking a column must not leave the sheet's cells narrower than the card, even during the drag.
  const firstGrip = (await headers.first().locator('[part="resizer"]').boundingBox())!;
  const gripX = firstGrip.x + firstGrip.width / 2;
  const gripY = firstGrip.y + firstGrip.height / 2;
  await page.mouse.move(gripX, gripY);
  await page.mouse.down();
  await page.mouse.move(gripX - 60, gripY, { steps: 4 });
  await expect.poll(tracks).toBeGreaterThanOrEqual(initialWidth - 1);
  await page.mouse.up();
  const drag = async (target: Locator, delta: number) => {
    await target.scrollIntoViewIfNeeded();
    const box = (await target.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + delta, y, { steps: 6 });
    await page.mouse.up();
  };
  const resizeColumn = async (index: number, preferred: number) => {
    const header = headers.nth(index);
    await drag(header.locator('[part="resizer"]'), preferred - (await header.boundingBox())!.width);
  };
  const stored = () =>
    page.evaluate(() => {
      const entry = Object.entries(localStorage)
        .filter(([key]) => key.startsWith('noteme-dev:ITEM_DATA__'))
        .map(([, value]) => JSON.parse(value))
        .find((item) => item.dataType === 'sheet');
      const doc = entry ? JSON.parse(entry.data) : null;
      return doc
        ? { widths: doc.columns.map((column: { width?: number }) => column.width ?? null), fit: doc.fitColumns }
        : null;
    });

  const edge = page.locator('c2-masonry-item').filter({ has: card }).locator('[part~="resize-edge"]');
  await drag(edge, 130);
  await expect.poll(width).toBeGreaterThan(initialWidth);
  const wide = await width();
  const preferred = [0.35, 0.3, 0.25].map((fraction) => Math.floor((wide - 36) * fraction));
  for (let index = 0; index < preferred.length; index++) await resizeColumn(index, preferred[index]);
  await expect.poll(stored).toEqual({ widths: preferred, fit: true });
  await expect.poll(tracks).toBeCloseTo(wide, 0);

  // The final column cannot leave a gap either. Returning the divider to its starting point keeps the saved widths.
  const lastGrip = (await headers.last().locator('[part="resizer"]').boundingBox())!;
  const lastX = lastGrip.x + lastGrip.width / 2;
  const lastY = lastGrip.y + lastGrip.height / 2;
  await page.mouse.move(lastX, lastY);
  await page.mouse.down();
  await page.mouse.move(lastX - 60, lastY, { steps: 4 });
  await expect.poll(tracks).toBeCloseTo(wide, 0);
  await page.mouse.move(lastX, lastY, { steps: 4 });
  await page.mouse.up();
  await expect.poll(stored).toEqual({ widths: preferred, fit: true });

  // Sheets saved before responsive sizing have the same columns, but no fit preference yet.
  await page.evaluate(() => {
    for (const [key, value] of Object.entries(localStorage)) {
      if (!key.startsWith('noteme-dev:ITEM_DATA__')) continue;
      const record = JSON.parse(value);
      if (record.dataType !== 'sheet') continue;
      const data = JSON.parse(record.data);
      delete data.fitColumns;
      localStorage.setItem(key, JSON.stringify({ ...record, data: JSON.stringify(data) }));
    }
  });
  await page.reload();
  await expect(headers).toHaveCount(3);
  await expect.poll(tracks).toBeCloseTo(wide, 0);
  await drag(edge, -240);
  await expect.poll(width).toBeLessThan(preferred.reduce((sum, value) => sum + value, 36));
  await expect.poll(overflow).toBe(0);
  const narrow = await width();
  await expect.poll(tracks).toBeCloseTo(narrow, 0);
  await expect.poll(stored).toEqual({ widths: preferred, fit: true });
  await page.reload();
  await expect(headers).toHaveCount(3);
  await expect.poll(overflow).toBe(0);
  await expect.poll(stored).toEqual({ widths: preferred, fit: true });

  await headers.first().dblclick();
  const name = card.getByRole('textbox', { name: 'Name of column A' });
  await name.fill('Item');
  await name.press('Enter');
  await expect(headers.first()).toContainText('Item');
  await expect.poll(stored).toEqual({ widths: preferred, fit: true });

  await resizeColumn(2, Math.round(narrow + 60));
  await expect.poll(overflow).toBeGreaterThan(0);
  await expect.poll(async () => (await stored())?.fit).toBe(false);
  await page.reload();
  await expect.poll(overflow).toBeGreaterThan(0);
  await headers.last().locator('[part="resizer"]').dblclick();
  await expect.poll(overflow).toBe(0);
  await expect.poll(async () => (await stored())?.fit).toBe(true);
  await expect.poll(tracks).toBeCloseTo(narrow, 0);
  await card.screenshot({ path: 'test-results/screenshots/sheet-responsive.png' });
});

test('a sheet grown past its card scrolls inside it, and the card keeps its size', async ({ page }) => {
  await openBoard(page);
  await page.keyboard.press('s');
  const card = page.locator('ntm-sheet-card');
  await expect(card.getByRole('textbox', { name: 'Sheet title' })).toBeFocused();
  await page.keyboard.press('Escape');
  const size = () =>
    card.evaluate((element) => {
      const paper = element.querySelector('.sheet__paper')!;
      return { width: element.getBoundingClientRect().width, overflow: paper.scrollWidth - paper.clientWidth };
    });
  const height = async () => (await card.boundingBox())!.height;
  const shortHeight = await height();
  const before = await size();
  const contextAction = async (action: string) => {
    await card.locator('c2-spreadsheet #cell-A1').click({ button: 'right' });
    await card.locator(`c2-menu-item[value="${action}"]`).click();
  };
  for (let i = 0; i < 8; i++) {
    await contextAction('column-right');
  }
  for (let i = 0; i < 15; i++) {
    await contextAction('row-below');
  }
  await expect(card.locator('c2-spreadsheet #cell-K18')).toHaveCount(1);
  expect(await size()).toEqual({ width: before.width, overflow: 0 });
  // The sheet scrolls, across and down, inside the card.
  const scroller = card.locator('c2-spreadsheet .scroller');
  expect(await scroller.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  // Taller, once saved, as tall as twelve rows: past them the sheet scrolls down too.
  await expect.poll(height).toBeGreaterThan(shortHeight + 200);
  expect(await scroller.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  await expect(card.getByRole('button', { name: 'Add a row' })).toHaveCount(0);
  await contextAction('delete-rows');
  await contextAction('delete-columns');
  await expect(card.locator('c2-spreadsheet #cell-J17')).toHaveCount(1);
  await expect(card.locator('c2-spreadsheet #cell-K18')).toHaveCount(0);
  await shot(page, 'sheet-card-grown');
});

test('a new sheet left unnamed does not name its first column at a later rename', async ({ page }) => {
  await openBoard(page);
  await page.keyboard.press('s');
  const card = page.locator('ntm-sheet-card');
  const title = card.getByRole('textbox', { name: 'Sheet title' });
  await expect(title).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(title).toHaveCount(0);

  await card.getByRole('button', { name: 'Sheet actions' }).first().click();
  await card.locator('c2-menu-item[value="rename"]').click();
  await expect(title).toBeFocused();
  await page.keyboard.type('Trip budget');
  await page.keyboard.press('Enter');
  await expect(title).toHaveCount(0);
  await page.waitForTimeout(100);
  await expect(card.getByRole('textbox', { name: 'Name of column A' })).toHaveCount(0);
});

test("typing in a sheet's selected cell writes in it, and starts no note, page or sheet", async ({ page }) => {
  await openBoard(page);
  await page.keyboard.press('s');
  const card = page.locator('ntm-sheet-card');
  await expect(card.getByRole('textbox', { name: 'Sheet title' })).toBeFocused();
  await page.keyboard.press('Escape');

  const stored = () =>
    page.evaluate(() =>
      Object.entries(localStorage)
        .filter(([key]) => key.startsWith('noteme-dev:ITEM_DATA__'))
        .map(([, value]) => JSON.parse(value))
        .filter((data) => data.dataType === 'sheet')
        .map((data) => data.data as string)
        .join(''),
    );
  await card.locator('c2-spreadsheet #cell-A1').click();
  await page.keyboard.type('Nuts and pasta');
  await page.keyboard.press('Enter');
  await expect(card.locator('c2-spreadsheet #cell-A1')).toContainText('Nuts and pasta');
  await expect.poll(stored).toContain('Nuts and pasta');
  await expect(page).toHaveURL(/#\/main-board/);
  await expect(page.locator('ntm-note-card')).toHaveCount(0);
  await expect(card).toHaveCount(1);
});

test('a sheet copied as a table says so, and says so too when the clipboard refuses it', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openBoard(page);
  await page.keyboard.press('s');
  const card = page.locator('ntm-sheet-card');
  await expect(card.getByRole('textbox', { name: 'Sheet title' })).toBeFocused();
  await page.keyboard.press('Escape');
  await card.locator('c2-spreadsheet #cell-A1').click();
  await page.keyboard.type('Hotel');
  await page.keyboard.press('Enter');
  const copy = async () => {
    await card.locator('c2-menu c2-icon-button[slot="trigger"]').click();
    await card.locator('c2-menu-item[value="copy-table"]').click();
  };

  await copy();
  await expect(page.locator('c2-toast')).toContainText('Copied: paste it in a page');
  await expectToastLook(page.locator('c2-toast'), 'rgb(47, 110, 67)', 'check');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Hotel');

  await page.evaluate(() => {
    navigator.clipboard.writeText = () =>
      Promise.reject(new DOMException('Document is not focused.', 'NotAllowedError'));
  });
  await copy();
  await expect(page.locator('c2-toast', { hasText: 'Couldn’t copy' })).toBeVisible();
  await expectToastLook(page.locator('c2-toast', { hasText: 'Couldn’t copy' }), 'rgb(184, 59, 50)', 'warning');
});

test('a sheet is named, filled and styled on its card, kept after a reload, and found by a cell', async ({ page }) => {
  await openBoard(page);
  await page.keyboard.press('s');
  const card = page.locator('ntm-sheet-card');
  await expect(card).toHaveCount(1);
  const cell = (ref: string) => card.locator(`c2-spreadsheet #cell-${ref}`);

  // A new sheet asks for its title, then its first column's name; Tab goes on to the next column.
  const title = card.getByRole('textbox', { name: 'Sheet title' });
  await expect(title).toBeFocused();
  await page.keyboard.type('Trip budget');
  await page.keyboard.press('Enter');
  await expect(card.getByRole('textbox', { name: 'Name of column A' })).toBeFocused();
  await page.keyboard.type('Item');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Cost');
  await page.keyboard.press('Enter');

  await cell('A1').click();
  await page.keyboard.type('Hotel');
  await page.keyboard.press('Tab');
  await page.keyboard.type('420');
  await page.keyboard.press('Enter');
  await cell('A2').click();
  await page.keyboard.type('Taxi');
  await page.keyboard.press('Tab');
  await page.keyboard.type('30');
  await page.keyboard.press('Enter');

  // Its own right-click menu: bold for the selection.
  await cell('A1').click();
  await page.keyboard.press('Shift+ArrowDown');
  await cell('A1').click({ button: 'right' });
  await card.locator('c2-menu-item[value="bold"]').click();
  await expect(cell('A2')).toHaveClass(/bold/);
  await shot(page, 'sheet-card');

  // Elsewhere on the board, the sheet shows no selection left behind.
  await expect(cell('A1')).not.toHaveCSS('outline-style', 'none');
  await card.getByRole('button', { name: 'Sheet actions' }).first().focus();
  await expect(cell('A1')).toHaveCSS('outline-style', 'none');
  await expect(cell('A2')).toHaveCSS('background-image', 'none');
  const paper = card.locator('.sheet__paper');
  const grid = card.locator('c2-spreadsheet .spreadsheet');
  await expect(paper).toHaveCSS('border-top-width', '1px');
  await expect(grid).toHaveCSS('border-top-width', '1px');
  await expect(grid).toHaveCSS(
    'background-color',
    await paper.evaluate((element) => getComputedStyle(element).backgroundColor),
  );
  await expect(card.locator('.sheet__beam')).toHaveCount(0);
  await page.mouse.click(1200, 400);
  await card.screenshot({ path: 'test-results/screenshots/sheet-note-light.png', animations: 'disabled' });
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(grid).toHaveCSS(
    'background-color',
    await paper.evaluate((element) => getComputedStyle(element).backgroundColor),
  );
  await card.screenshot({ path: 'test-results/screenshots/sheet-note-dark.png', animations: 'disabled' });

  const stored = () =>
    page.evaluate(() =>
      Object.entries(localStorage)
        .filter(([key]) => key.startsWith('noteme-dev:ITEM_DATA__'))
        .map(([, value]) => JSON.parse(value))
        .filter((data) => data.dataType === 'sheet')
        .map((data) => {
          const sheet = JSON.parse(data.data);
          return [
            data.properties?.title,
            sheet.columns.map((column: { label?: string }) => column.label ?? ''),
            sheet.data,
            sheet.styles,
          ];
        }),
    );
  await expect.poll(stored).toEqual([
    [
      'Trip budget',
      ['Item', 'Cost', ''],
      [
        ['Hotel', '420'],
        ['Taxi', '30'],
      ],
      { A1: { bold: true }, A2: { bold: true } },
    ],
  ]);

  await page.reload();
  await expect(cell('A2')).toHaveText('Taxi');
  await expect(cell('A2')).toHaveClass(/bold/);

  // The formula bar, from the card's menu.
  await card.getByRole('button', { name: 'Sheet actions' }).click();
  await card.locator('c2-menu-item[value="formula-bar"]').click();
  await expect(card.locator('c2-spreadsheet .formula-input')).toBeVisible();

  // The search finds it by a cell, and lights it up on the board.
  const search = page.locator('c2-autocomplete input');
  await search.click();
  await search.pressSequentially('taxi');
  const result = page.locator('c2-autocomplete c2-list-item', { hasText: 'Trip budget' });
  await expect(result).toContainText('Sheet ·');
  await result.click();
  await expect(card.locator('.sheet__beam')).toHaveCount(1);

  await card.getByRole('button', { name: 'Sheet actions' }).click();
  await card.locator('c2-menu-item[value="delete"]').click();
  await expect(card).toHaveCount(0);
});

test('Ctrl+K behind the Older notes leaves a phone’s header as it was', async ({ page }) => {
  await seedOldNotes(page, 13);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await openBoard(page);
  await page.locator('.navbar__more c2-icon-button').click();
  await page.locator('.navbar__more c2-menu-item[value="older"]').click();
  // Open, and holding the keyboard: what is behind it can no longer take the focus.
  await expect.poll(() => page.evaluate(() => document.activeElement?.localName)).toBe('c2-sheet');
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.press('Escape');
  await expect(page.locator('c2-sheet.older')).not.toHaveAttribute('open');
  await expect(page.locator('.navbar__new-button')).toBeVisible();
  await expect(page.locator('.navbar__search-button')).toBeVisible();
});

test('phone width: one column, no horizontal scroll', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openBoard(page);
  await newNote(page);
  await page.keyboard.type('On the go');
  await newNote(page);
  await page.keyboard.type('Second thought');
  const [first, second] = [await tiles(page).nth(0).boundingBox(), await tiles(page).nth(1).boundingBox()];
  expect(first!.x).toBe(second!.x); // stacked
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await shot(page, '13-phone');
});

test.describe('home', () => {
  test('falls back to a bundled photo when Commons is unreachable', async ({ page, errors }) => {
    // Layered over the online mocks (the latest route wins): removing those first would let a download the first
    // page started reach the real network.
    await mockPhotoSources(page, { offline: true });
    await page.evaluate(() => localStorage.removeItem('noteme-background'));
    await page.reload();
    await expect(page.locator('.home__photo')).toHaveAttribute('src', /^assets\/bg\/bg-\d+\.avif$/);
    await expect(page.locator('.home__credit')).toHaveText('Photo from Noteme');
    // Chrome logs the failed requests itself; those are expected.
    await expect.poll(() => errors.some((error) => /ERR_INTERNET_DISCONNECTED/.test(error))).toBe(true);
    errors.splice(0, errors.length, ...errors.filter((error) => !/ERR_INTERNET_DISCONNECTED/.test(error)));
  });

  test('photos are downloaded ahead, so a new tab shows one without the network', async ({ page, errors }) => {
    // The first tab fills the queue in the background, swaps its bundled stand-in for the first photo downloaded,
    // and tops the queue up again: wait for all of it, or that last download is counted against the offline tab.
    await expect
      .poll(
        async () => {
          const state = await backgroundState(page);
          return state.queue.length === 3 && state.current?.bundled !== true;
        },
        { timeout: 15_000 },
      )
      .toBe(true);

    // A new tab, offline: the photo still comes from the cache.
    const requests = await mockPhotoSources(page, { offline: true });
    await nextDay(page);
    const queued = (await backgroundState(page)).queue[0];
    await page.reload();
    await expect(page.locator('.home__photo')).toHaveAttribute('src', /^blob:/);
    await expect(page.locator('.home__photo')).toHaveClass(/home__photo--shown/);
    await expect(page.locator('.home__credit a')).toHaveText(new RegExp(commonsCredits.map(escape).join('|')));
    expect((await backgroundState(page)).current?.id).toBe(queued.id);
    // Shown from the cache: never requested. The refill, once the page is idle, may already be trying other photos.
    expect(requests.imageUrls).not.toContain(queued.url);
    await page.waitForTimeout(1500); // the refill runs (and fails, offline) after the page is up
    errors.splice(0, errors.length, ...errors.filter((error) => !/ERR_INTERNET_DISCONNECTED/.test(error)));
  });

  test('the photo stays the same all day, and the next day brings another; "Change now" too', async ({ page }) => {
    await expect.poll(async () => (await backgroundState(page)).queue.length, { timeout: 15_000 }).toBe(3);
    const today = (await backgroundState(page)).current!.id;
    for (let i = 0; i < 2; i++) {
      await page.reload();
      await expect(page.locator('.home__photo')).toHaveClass(/home__photo--shown/);
      expect((await backgroundState(page)).current!.id).toBe(today);
    }
    await nextDay(page);
    await page.reload();
    await expect(page.locator('.home__photo')).toHaveAttribute('src', /^blob:/);
    expect((await backgroundState(page)).current!.id).not.toBe(today);

    await page.goto('/#/?settings=1');
    const before = await page.locator('.home__credit').textContent();
    const shownBefore = (await backgroundState(page)).current!.id;
    await page.locator('ntm-settings-panel c2-button', { hasText: 'Change now' }).click();
    await expect.poll(async () => (await backgroundState(page)).current!.id).not.toBe(shownBefore);
    expect(before).toBeTruthy();
  });

  test('the photo themes chosen in settings are what is searched', async ({ page }) => {
    // A fresh count, layered over the first mocks (the latest route wins).
    const requests = await mockPhotoSources(page);
    await page.goto('/#/?settings=1');
    const themes = page.locator('ntm-settings-panel c2-select[aria-labelledby="settings-themes"]');
    await themes.click();
    // Keep only "Night sky and space": tick it, then untick the defaults (one theme always stays chosen).
    await page.locator('c2-list-item', { hasText: 'Night sky and space' }).click();
    for (const label of ['Nature', 'Mountains', 'Sea and coast']) {
      await page.locator('c2-list-item', { hasText: label }).first().click();
    }
    await page.keyboard.press('Escape');
    await expect
      .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('noteme-settings') ?? '{}').photoThemes))
      .toEqual(['space']);
    await expect
      .poll(() => requests.searches.some((search) => search.includes('astronomy')), { timeout: 15_000 })
      .toBe(true);
    // The queue is filled again for the new theme only.
    await expect
      .poll(async () => (await backgroundState(page)).queue.map((photo) => photo.theme), { timeout: 15_000 })
      .toEqual(['space', 'space', 'space']);
  });

  test('settings change the clock, the theme and the quote, and survive a reload', async ({ page }) => {
    // A fresh start follows the system: dark here, so picking Light is a change.
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.locator('ntm-home c2-icon-button[aria-label="Settings"]').click();
    await expect(page).toHaveURL(/settings=1/);
    const sheet = page.locator('ntm-settings-panel c2-sheet');
    await expect(sheet).toHaveJSProperty('open', true);
    await shot(page, '03-settings');

    await sheet.locator('c2-button', { hasText: '12 h' }).click();
    await expect(page.locator('.home__time')).toHaveText(/^\d{1,2}:\d{2}\s?(AM|PM)$/i);

    await sheet.locator('c2-button', { hasText: 'Light' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    // A switch is named and described by its row, and a click anywhere on the row flips it.
    const quote = sheet.getByRole('switch', { name: 'Quote of the day' });
    await expect(quote).toHaveAccessibleDescription('A short quote under the clock, a new one each day');
    await expect(quote).toBeChecked();
    await sheet.locator('c2-list-item > [slot="description"]', { hasText: 'A short quote' }).click();
    await expect(quote).not.toBeChecked();
    await expect(page.locator('.home__quote')).toHaveCount(0);
    await shot(page, '04-settings-light');

    await page.keyboard.press('Escape');
    await expect(page).not.toHaveURL(/settings=1/);
    await shot(page, '05-home-light');

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.locator('.home__time')).toHaveText(/(AM|PM)$/i);
    await expect(page.locator('.home__quote')).toHaveCount(0);
  });

  test('the Auto theme, the default, follows the system', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/#/?settings=1');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.keyboard.press('Escape');
    await shot(page, '06-home-auto');
  });

  test('"+ Note" opens the board with a new note ready for typing', async ({ page }) => {
    await page.locator('.home__glass-button', { hasText: 'Note' }).click();
    await expect(page.locator('ntm-note-card')).toHaveCount(1);
    await expect(page).toHaveURL(/#\/main-board$/);
    await expect.poll(() => page.evaluate(() => document.activeElement?.localName)).toBe('c2-notepad');
    await page.keyboard.type('From home');
    await expect(page.locator('ntm-note-card c2-notepad .ProseMirror')).toHaveText('From home');
  });

  test('"+ Note" does not open the New menu under the pointer it leaves on New', async ({ page }) => {
    const plus = page.locator('.home__glass-button', { hasText: 'Note' });
    await plus.click();
    await expect(page.locator('ntm-note-card')).toHaveCount(1);
    const menu = page.locator('c2-menu.navbar__new');
    const isOpen = () => menu.evaluate((element) => (element as HTMLElement & { open: boolean }).open);
    // The pointer comes to rest on New, wherever Home's button left it, and nudges: no menu, the note keeps the keys.
    const button = await page.locator('.navbar__new-button').boundingBox();
    await page.mouse.move(button!.x + button!.width / 2, button!.y + button!.height / 2);
    await page.mouse.move(button!.x + button!.width / 2 + 2, button!.y + button!.height / 2 + 1);
    await page.waitForTimeout(400);
    expect(await isOpen()).toBe(false);
    await page.keyboard.type('Still here');
    await expect(page.locator('ntm-note-card c2-notepad .ProseMirror')).toHaveText('Still here');
    // Once the pointer has been away, resting on New opens it again.
    await page.mouse.move(400, 600);
    await page.locator('.navbar__new-button').hover();
    await expect.poll(isOpen).toBe(true);
  });

  test('Home searches in place: a note picked opens the board on it, lit up, and a page opens full screen', async ({
    page,
  }) => {
    await openBoard(page);
    await newNote(page);
    await page.keyboard.type('Dentist on Tuesday');
    await newPage(page);
    await page.keyboard.type('Garden plans');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Tomatoes along the south wall');
    await page.waitForTimeout(500);
    await page.goto('/');

    // Ctrl K focuses the search on Home, which stays Home.
    await expect(page.locator('ntm-home c2-autocomplete').getByRole('combobox')).toBeVisible();
    await page.keyboard.press('Control+k');
    await expect.poll(() => focusedTag(page)).toBe('c2-autocomplete');
    await expect(page.locator('ntm-home')).toBeVisible();
    await page.keyboard.type('dentist');
    const note = page.locator('ntm-home c2-autocomplete c2-list-item', { hasText: 'Dentist on Tuesday' });
    await expect(note).toContainText('Note ·');
    await shot(page, '05-home-search');
    await note.click();
    await expect(page).toHaveURL(/#\/main-board$/);
    await expect(page.locator('ntm-note-card.note--blink c2-border-beam')).toHaveCount(1);
    await expect(notepadSurface(page.locator('ntm-note-card.note--blink'))).toHaveText('Dentist on Tuesday');

    await page.locator('ntm-board c2-icon-button[aria-label="Home"]').click();
    await page.locator('.home__search c2-autocomplete').click();
    await page.keyboard.type('tomatoes');
    await page.locator('ntm-home c2-autocomplete c2-list-item', { hasText: 'Garden plans' }).click();
    await expect(page).toHaveURL(/#\/page\/[\w-]+$/);
    await expect(pageSurface(page)).toHaveText('Tomatoes along the south wall');
  });
});

test('search finds a word far down a long page', async ({ page }) => {
  await openBoard(page);
  await newPage(page);
  await page.keyboard.type('Reading list');
  await page.keyboard.press('Enter');
  await page.keyboard.type(
    'Books people recommended over the summer, with a line on why each one is worth the time it takes to read. ' +
      'Near the end of the list sits the one about lighthouses.',
  );
  await page.waitForTimeout(500);
  await page.locator('.page-bar__back').click();
  await page.locator('c2-autocomplete input').pressSequentially('lighthouses');
  await expect(page.locator('c2-autocomplete c2-list-item', { hasText: 'Reading list' })).toBeVisible();
});

test('Home loads only its own components; the board, settings and pages load theirs', async ({ page }) => {
  const defined = (tag: string) => page.evaluate((name) => !!customElements.get(name), tag);
  await expect(page.locator('.home__time')).toBeVisible();
  expect(await defined('c2-icon-button')).toBe(true);
  // Home has its own search field, so c2-autocomplete loads with it.
  for (const tag of ['c2-notepad', 'c2-masonry', 'c2-sheet', 'c2-page-editor']) {
    expect(await defined(tag), `${tag} on Home`).toBe(false);
  }
  await page.locator('ntm-home c2-icon-button[aria-label="Settings"]').click();
  await expect.poll(() => defined('c2-sheet')).toBe(true);
  await page.keyboard.press('Escape');
  await openBoard(page);
  expect(await defined('c2-notepad')).toBe(true);
  expect(await defined('c2-page-editor')).toBe(false);
});

test('a note shows its actions button only while hovered or written in', async ({ page }) => {
  await openBoard(page);
  const note = await newNote(page);
  await page.keyboard.type('Hover me');
  const toolbar = note.locator('c2-notepad .controls');
  const opacity = () => toolbar.evaluate((element) => getComputedStyle(element).opacity);
  await expect.poll(opacity).toBe('1'); // focused: being written in
  await page.locator('main.board').click({ position: { x: 4, y: 4 } });
  await page.mouse.move(5, 300);
  await expect.poll(opacity).toBe('0');
  await note.hover();
  await expect.poll(opacity).toBe('1');
});

test.describe('touch screen', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('the actions button shows once the note is tapped to write in it', async ({ page }) => {
    await openBoard(page);
    const note = await newNote(page);
    await page.keyboard.type('On the go');
    const opacity = () => note.locator('c2-notepad .controls').evaluate((element) => getComputedStyle(element).opacity);
    await page.locator('main.board').tap({ position: { x: 4, y: 4 } });
    await expect.poll(opacity).toBe('0');
    await note.locator('c2-notepad .ProseMirror').tap();
    await expect.poll(opacity).toBe('1');
  });

  test("a flow's + button is dragged with a finger, not taken for a page scroll", async ({ page }) => {
    await openBoard(page);
    await page.locator('c2-button.navbar__new-button').tap();
    await page.locator('c2-menu-item[value="flow"]').tap();
    const plus = page.locator('c2-flow c2-icon-button[aria-label="Add a box"]');
    await expect(plus).toBeVisible();
    expect(await plus.evaluate((element) => getComputedStyle(element).touchAction)).toBe('none');
    await expect(page.locator('.flow__hint')).toContainText('Tap or drag + to add a box');
  });
});

test.describe('flow', () => {
  // By accessible name: a box's text also holds the names of the boxes it connects to (its hidden description).
  const box = (page: Page, label: string) => page.locator(`c2-flow .node[aria-label^="${label},"]`);
  const editor = (page: Page) => page.locator('c2-flow .label-editor');
  const storedFlow = (page: Page) =>
    page.evaluate(() =>
      Object.entries(localStorage)
        .filter(([key]) => key.startsWith('noteme-dev:ITEM_DATA__'))
        .map(([, value]) => JSON.parse(value))
        .find((data) => data.dataType === 'flow'),
    );
  /** The boxes saved so far: none until the first save lands. */
  const storedBoxes = async (page: Page): Promise<{ label: string; position?: unknown }[]> =>
    JSON.parse((await storedFlow(page))?.data ?? '{"nodes":[]}').nodes;

  /** Drag + from the toolbar onto an empty spot of the canvas: low on the stage, at a given fraction across. */
  async function addBoxAt(page: Page, across: number, label: string): Promise<void> {
    const stage = (await page.locator('c2-flow .stage').boundingBox())!;
    const plus = (await page.locator('c2-flow c2-icon-button[aria-label="Add a box"]').boundingBox())!;
    await page.mouse.move(plus.x + plus.width / 2, plus.y + plus.height / 2);
    await page.mouse.down();
    await page.mouse.move(stage.x + stage.width * across, stage.y + stage.height - 80, { steps: 8 });
    await expect(page.locator('c2-flow .ghost')).toBeVisible();
    await page.mouse.up();
    await expect(editor(page)).toBeVisible();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(label);
    await page.keyboard.press('Enter');
    await expect(box(page, label)).toBeVisible();
  }

  test('a flow archived right after its title is typed lands in the Archive with it', async ({ page }) => {
    await openBoard(page);
    await page.keyboard.press('f');
    await expect.poll(() => focusedTag(page)).toBe('c2-inline-edit');
    // Before its first edit is saved: the flow is archived with its title, not removed as empty.
    await editTitleAndChoose(
      page,
      'ntm-flow-view c2-inline-edit.flow-bar__title',
      'ntm-flow-view c2-menu',
      'Moving house',
      'archive',
    );
    await expect(page).toHaveURL(/#\/main-board$/);
    await expect(tiles(page)).toHaveCount(0);
    await page.locator('.navbar__views c2-button[value="archive"]').click();
    await expect(archiveRows(page)).toHaveText([/Moving house/]);
    await archivePreview(page).locator('c2-button', { hasText: 'Open' }).click();
    await expect(page).toHaveURL(/#\/flow\/[\w-]+\?from=archive$/);
    await expect(page.locator('.flow-bar__back')).toHaveText('Archive');

    // Found by the search on the Notes view, it opens as from the Archive too.
    await page.locator('.flow-bar__back').click();
    await page.locator('.navbar__workspace').getByRole('button', { name: 'My notes', exact: true }).click();
    await page.locator('c2-autocomplete input').pressSequentially('Moving');
    await page.locator('c2-autocomplete c2-list-item', { hasText: 'Moving house' }).click();
    await expect(page).toHaveURL(/#\/flow\/[\w-]+\?from=archive$/);
    await expect(page.locator('.flow-bar__back')).toHaveText('Archive');
  });

  test('a box takes a shape, a paper, an ink and an icon from its right-click menu, and can be duplicated', async ({
    page,
  }) => {
    const item = (value: string) => page.locator(`c2-menu-item[value="${value}"]`);
    await openBoard(page);
    await page.keyboard.press('f');
    await page.keyboard.type('Weekend');
    await page.keyboard.press('Enter');
    await addBoxAt(page, 0.3, 'Check the forecast');
    await addBoxAt(page, 0.6, 'Weather ok?');

    // Each choice applies at once and the menu stays open, to try another.
    await box(page, 'Weather ok?').click({ button: 'right' });
    await item('box:shape:diamond').click();
    await item('box:paper:yellow').click();
    await expect(item('box:paper:yellow')).toBeVisible();
    await expect(box(page, 'Weather ok?')).toHaveClass(/shape--diamond/);
    await expect.poll(async () => (await storedBoxes(page))[1]).toMatchObject({ shape: 'diamond', paper: 'yellow' });
    await page.keyboard.press('Escape');

    await box(page, 'Check the forecast').click({ button: 'right' });
    await item('box:ink:blue').click();
    await page.locator('c2-menu-item[label="Icon"]').hover();
    await item('box:icon:sun').click();
    await expect(box(page, 'Check the forecast').locator('.node-icon c2-phosphor-sun')).toHaveCount(1);
    await expect.poll(async () => (await storedBoxes(page))[0]).toMatchObject({ ink: 'blue', icon: 'sun' });

    await box(page, 'Check the forecast').click({ button: 'right' });
    await item('box:duplicate').click();
    await expect.poll(async () => (await storedBoxes(page)).length).toBe(3);

    // The canvas keeps its own menu, without the box rows.
    const stage = (await page.locator('c2-flow .stage').boundingBox())!;
    await page.mouse.click(stage.x + 30, stage.y + stage.height - 30, { button: 'right' });
    await expect(item('flow:zoom-in')).toBeVisible();
    await expect(item('box:shape:rect')).toHaveCount(0);
    await page.keyboard.press('Escape');

    await page.reload();
    await expect(box(page, 'Weather ok?')).toHaveClass(/shape--diamond/);
    await expect(page.locator('c2-flow .node-icon c2-phosphor-sun')).toHaveCount(2);
  });

  test('a flow is drawn with boxes and arrows, saved, and shown on the board', async ({ page }) => {
    await openBoard(page);
    await page.keyboard.press('f');
    await expect(page).toHaveURL(/#\/flow\/[\w-]+\?new=1$/);
    await expect.poll(() => focusedTag(page)).toBe('c2-inline-edit');
    await page.keyboard.type('Long weekend in Da Lat?');
    await page.keyboard.press('Enter');
    await expect(page.locator('.flow__hint')).toContainText('Click or drag + to add a box');
    // Double-clicking the canvas no longer adds a box: the + button does.
    const stage = (await page.locator('c2-flow .stage').boundingBox())!;
    await page.mouse.dblclick(stage.x + stage.width / 2, stage.y + stage.height / 2);
    await expect(editor(page)).toHaveCount(0);
    await expect(page.locator('c2-flow .node')).toHaveCount(0);

    await addBoxAt(page, 0.25, 'Weather ok?');
    // The hint is for an empty flow only.
    await expect(page.locator('.flow__hint')).toHaveCount(0);
    await addBoxAt(page, 0.6, 'Book the night bus');

    // Connect the two by dragging from the first box's right handle onto the second's left side: a box has a handle on
    // each side, and the arrow is kept between the sides it was drawn from and to.
    const first = box(page, 'Weather ok?');
    await first.hover();
    const handle = first.locator('.connector--right');
    await expect(handle).toHaveCSS('opacity', '1');
    const from = (await handle.boundingBox())!;
    const to = (await box(page, 'Book the night bus').boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + 4, to.y + to.height / 2, { steps: 8 });
    await page.mouse.up();
    await expect
      .poll(async () => (await storedFlow(page))?.data && JSON.parse((await storedFlow(page)).data).edges.length)
      .toBe(1);
    expect(JSON.parse((await storedFlow(page)).data).edges[0]).toMatchObject({
      sourceSide: 'right',
      targetSide: 'left',
    });
    // The arrow ends in an arrowhead; a box is its label only, without the pipeline status marker.
    await expect(page.locator('c2-flow .arrow')).toHaveCount(1);
    await expect(page.locator('c2-flow .arrow')).toBeVisible();
    await expect(first.locator('.status')).toBeHidden();

    // Name the arrow: double-click it, type, Enter.
    await page.locator('c2-flow .edge-hit').dblclick();
    await expect(page.locator('c2-flow .label-editor--edge')).toBeVisible();
    await page.keyboard.type('if it is sunny');
    await page.keyboard.press('Enter');
    await expect(page.locator('c2-flow .edge-label')).toHaveText('if it is sunny');
    await expect
      .poll(async () => JSON.parse((await storedFlow(page)).data).edges.map((edge: { label?: string }) => edge.label))
      .toEqual(['if it is sunny']);
    await shot(page, '14-flow');

    const stored = await storedFlow(page);
    expect(stored.properties.title).toBe('Long weekend in Da Lat?');
    const doc = JSON.parse(stored.data);
    expect(doc.nodes.map((node: { label: string }) => node.label)).toEqual(['Weather ok?', 'Book the night bus']);
    expect(doc.nodes.every((node: { position?: unknown }) => node.position)).toBe(true);

    // After a reload the boxes come back where they were on the canvas (the view itself re-fits), with their arrow.
    const saved = Object.fromEntries(
      doc.nodes.map((node: { id: string; position: { x: number; y: number } }) => [node.id, node.position]),
    );
    await page.reload();
    await expect(box(page, 'Book the night bus')).toBeVisible();
    await expect(page.locator('c2-flow .edge')).toHaveCount(1);
    await expect(page.locator('c2-flow .edge-label')).toHaveText('if it is sunny');
    expect(
      await page.locator('c2-flow').evaluate((flow) => (flow as unknown as { getLayout(): unknown }).getLayout()),
    ).toEqual(saved);

    // On the board: a card with the title and the flow itself, drawn still (a click anywhere opens it); search finds
    // an arrow's label and opens the flow.
    await page.locator('.flow-bar__back').click();
    const card = page.locator('ntm-flow-card');
    await expect(card.locator('.flow-card__title')).toHaveText('Long weekend in Da Lat?');
    await expect(card.locator('.flow-card__kind')).toHaveAttribute('aria-label', 'Flow');
    await expect(card.locator('c2-relative-time')).toHaveCount(0);
    await expect(card.locator('c2-flow .node .label')).toHaveText(['Weather ok?', 'Book the night bus']);
    await expect(card.locator('c2-flow .edge-label')).toHaveText('if it is sunny');
    await expect(card.locator('c2-flow')).toHaveAttribute('inert', '');
    await shot(page, '15-board-with-flow');
    await page.locator('c2-autocomplete input').pressSequentially('sunny');
    await page.locator('c2-autocomplete c2-list-item', { hasText: 'Long weekend' }).click();
    await expect(page).toHaveURL(/#\/flow\//);
  });

  test('renaming and deleting boxes are saved; an empty flow is not kept', async ({ page }) => {
    await openBoard(page);
    await page.keyboard.press('f');
    await page.keyboard.press('Enter');
    await addBoxAt(page, 0.3, 'Pack');
    // A click on + adds one box (the press did not move, so it is not also a drop), named straight away.
    await page.locator('c2-flow c2-icon-button[aria-label="Add a box"]').click();
    await expect(editor(page)).toBeVisible();
    await expect(page.locator('c2-flow .node')).toHaveCount(2);
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Ask Linh');
    await page.keyboard.press('Enter');
    await expect(box(page, 'Ask Linh')).toBeVisible();
    // Tidy up forgets where the boxes were dropped: the automatic layout places them again.
    await expect
      .poll(async () => (await storedBoxes(page)).filter((n) => n.position).map((n) => n.label))
      .toEqual(['Pack', 'Ask Linh']);
    await page.locator('c2-flow c2-icon-button[aria-label="Tidy up"]').click();
    await expect.poll(async () => (await storedBoxes(page)).filter((n) => n.position).length).toBe(0);
    await box(page, 'Pack').dblclick();
    await expect(editor(page)).toBeVisible();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Pack the bags');
    await page.keyboard.press('Enter');
    await box(page, 'Ask Linh').click();
    await page.keyboard.press('Delete');
    await expect(box(page, 'Ask Linh')).toHaveCount(0);
    await expect
      .poll(async () =>
        JSON.parse((await storedFlow(page))?.data ?? '{"nodes":[]}').nodes.map((n: { label: string }) => n.label),
      )
      .toEqual(['Pack the bags']);

    // A flow with no title and no box disappears when you leave it.
    await box(page, 'Pack the bags').click();
    await page.keyboard.press('Delete');
    await expect(box(page, 'Pack the bags')).toHaveCount(0);
    await page.waitForTimeout(500);
    await page.locator('.flow-bar__back').click();
    await expect(page.locator('ntm-flow-card')).toHaveCount(0);
  });
});

test.describe('plan', () => {
  // Plan is opt-in: switched on in the settings, as Settings stores them, before the app reads them.
  test.beforeEach(async ({ page }) => {
    await page.evaluate(() => localStorage.setItem('noteme-settings', JSON.stringify({ features: ['plan'] })));
    await page.reload();
  });

  const stored = (page: Page) =>
    page.evaluate(() => JSON.parse(localStorage.getItem('noteme-dev:PLAN__ITEMS') ?? '{"items":[]}').items);
  const dialog = (page: Page) => page.locator('c2-modal.plan__dialog');

  test('week: click an empty hour, type, Enter; the plan is kept, edited and deleted', async ({ page }) => {
    await page.goto('/#/plan?view=week&date=2026-10-15');
    const planner = page.locator('c2-week-planner');
    await expect(planner.locator('.day')).toHaveCount(7);
    // Thursday is the fourth column of a week starting on Monday; aim at about 10:00.
    const thursday = (await planner.locator('.day').nth(3).boundingBox())!;
    const firstHour = (await planner.locator('.hour-label').first().boundingBox())!;
    const hourHeight = 48;
    await page.mouse.click(thursday.x + thursday.width / 2, firstHour.y + (10 - 7) * hourHeight + 10);
    await expect(dialog(page)).toHaveJSProperty('open', true);
    await expect(dialog(page).locator('.plan__dialog-when')).toContainText('15');
    await page.keyboard.type('Dentist');
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toHaveJSProperty('open', false);
    await expect(planner.getByRole('button', { name: /^Dentist/ })).toBeVisible();
    await page.waitForTimeout(400); // the dialog's closing fade
    await expect
      .poll(() => stored(page))
      .toEqual([expect.objectContaining({ title: 'Dentist', date: '2026-10-15', start: '10:00', end: '11:00' })]);
    await shot(page, '16-plan-week');

    await page.reload();
    await planner.getByRole('button', { name: /^Dentist/ }).click();
    await expect(dialog(page)).toHaveJSProperty('open', true);
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Dentist, bring the card');
    await page.keyboard.press('Enter');
    await expect(planner.getByRole('button', { name: /^Dentist, bring the card/ })).toBeVisible();
    await planner.getByRole('button', { name: /^Dentist/ }).click();
    await dialog(page).locator('.plan__dialog-delete').click();
    await expect(planner.getByRole('button', { name: /^Dentist/ })).toHaveCount(0);
    await expect.poll(() => stored(page)).toEqual([]);
  });

  test('month: click a day to add, with or without a time; drag across days for a longer plan', async ({ page }) => {
    await page.goto('/#/plan?view=month&date=2026-10-01');
    const planner = page.locator('c2-month-planner');
    await planner.locator('.day[data-date="2026-10-15"]').click();
    const sheet = page.locator('c2-sheet.plan__day');
    await expect(sheet).toHaveJSProperty('open', true);
    await expect(sheet).toContainText('Nothing planned yet.');
    await expect.poll(() => focusedTag(page)).toBe('c2-text-field');
    await page.keyboard.type('Dinner with Linh 19:00');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Pack');
    await page.keyboard.press('Enter');
    await expect(sheet.locator('.plan__day-item')).toHaveText([/all day\s*Pack/, /19:00 – 20:00\s*Dinner with Linh/]);
    await shot(page, '17-plan-day');
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveJSProperty('open', false);
    await expect(planner.locator('.event', { hasText: '19:00 Dinner with Linh' })).toBeVisible();

    // Drag from the 20th to the 22nd: one plan over three days.
    const from = (await planner.locator('.day[data-date="2026-10-20"]').boundingBox())!;
    const to = (await planner.locator('.day[data-date="2026-10-22"]').boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height - 8);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height - 8, { steps: 8 });
    await page.mouse.up();
    await expect(dialog(page)).toHaveJSProperty('open', true);
    await expect(dialog(page).locator('.plan__dialog-when')).toContainText('20');
    await expect(dialog(page).locator('.plan__dialog-when')).toContainText('22');
    await page.keyboard.type('Đà Lạt');
    await page.keyboard.press('Enter');
    await expect(planner.locator('.event', { hasText: 'Đà Lạt' }).first()).toBeVisible();
    await page.mouse.move(5, 5);
    await page.waitForTimeout(400); // the dialog's closing fade
    await shot(page, '18-plan-month');
    await expect
      .poll(() => stored(page))
      .toEqual(
        expect.arrayContaining([
          expect.objectContaining({ title: 'Đà Lạt', date: '2026-10-20', endDate: '2026-10-22' }),
        ]),
      );

    // The week of the 15th shows the timed plan in its grid and the all-day one above it.
    await page.locator('.plan-bar__views c2-button', { hasText: 'Week' }).click();
    await page.goto('/#/plan?view=week&date=2026-10-15');
    await expect(page.locator('c2-week-planner').getByRole('button', { name: /^Dinner with Linh/ })).toBeVisible();
    await expect(page.locator('.plan__all-day .plan__chip')).toHaveText([/Pack/]);
  });

  test('the dialog: From makes an all-day plan timed, clearing it makes it all day again', async ({ page }) => {
    await page.evaluate(() =>
      localStorage.setItem(
        'noteme-dev:PLAN__ITEMS',
        JSON.stringify({ items: [{ id: 'pack', title: 'Pack', date: '2026-10-15' }] }),
      ),
    );
    await page.goto('/#/plan?view=week&date=2026-10-15');
    const planner = page.locator('c2-week-planner');
    const time = (label: string) => dialog(page).locator(`c2-time-input[aria-label="${label}"] input`);
    const save = async () => {
      await dialog(page).locator('.plan__dialog-save').click();
      await expect(dialog(page)).toHaveJSProperty('open', false);
    };

    await page.locator('.plan__all-day .plan__chip', { hasText: 'Pack' }).click();
    await expect(dialog(page)).toHaveJSProperty('open', true);
    await time('From').fill('09:00');
    await save();
    await expect(planner.getByRole('button', { name: /^Pack/ })).toBeVisible();
    await expect(page.locator('.plan__all-day')).toHaveCount(0);
    await expect
      .poll(() => stored(page))
      .toEqual([expect.objectContaining({ title: 'Pack', start: '09:00', end: '10:00' })]);

    await planner.getByRole('button', { name: /^Pack/ }).click();
    await expect(dialog(page)).toHaveJSProperty('open', true);
    await time('From').fill('');
    await save();
    await expect(page.locator('.plan__all-day .plan__chip')).toHaveText([/Pack/]);
    await expect(planner.getByRole('button', { name: /^Pack/ })).toHaveCount(0);
    await expect.poll(async () => Object.keys((await stored(page))[0])).not.toContain('start');
    expect(Object.keys((await stored(page))[0])).not.toContain('end');

    // An end before the start: the plan lasts an hour from its start.
    await page.locator('.plan__all-day .plan__chip', { hasText: 'Pack' }).click();
    await time('From').fill('10:00');
    await time('To').fill('09:00');
    await save();
    await expect
      .poll(() => stored(page))
      .toEqual([expect.objectContaining({ title: 'Pack', start: '10:00', end: '11:00' })]);
  });

  test('a weekly series keeps its color and alert; deleting one date leaves the rest', async ({ page }) => {
    await page.goto('/#/plan?view=week&date=2026-10-15');
    const planner = page.locator('c2-week-planner');
    const thursday = (await planner.locator('.day').nth(3).boundingBox())!;
    const firstHour = (await planner.locator('.hour-label').first().boundingBox())!;
    await page.mouse.click(thursday.x + thursday.width / 2, firstHour.y + 3 * 48 + 10);
    await expect(dialog(page)).toHaveJSProperty('open', true);
    await page.keyboard.type('Team sync');

    const choose = async (label: string, value: string) => {
      const select = dialog(page).locator(`c2-select[aria-label="${label}"]`);
      await select.click();
      await select.locator(`c2-list-item[value="${value}"]`).click();
    };
    await choose('Colour', 'coral');
    await choose('Repeat', 'weekly');
    await dialog(page).locator('c2-date-input input').fill('2026-10-29');
    await choose('Alert', '5');
    await shot(page, 'plan-series-dialog');
    await dialog(page).locator('.plan__dialog-save').click();
    await expect(dialog(page)).toHaveJSProperty('open', false);
    await expect
      .poll(() => stored(page))
      .toEqual([
        expect.objectContaining({
          title: 'Team sync',
          date: '2026-10-15',
          color: 'coral',
          alertMinutes: 5,
          repeat: expect.objectContaining({ frequency: 'weekly', until: '2026-10-29' }),
        }),
      ]);

    await page.goto('/#/plan?view=week&date=2026-10-22');
    await expect(planner.getByRole('button', { name: /^Team sync/ })).toHaveCSS('background-color', 'rgb(185, 79, 88)');
    await planner.getByRole('button', { name: /^Team sync/ }).click();
    await dialog(page).locator('.plan__dialog-delete').click();
    await expect(dialog(page).locator('c2-menu-item[value="occurrence"]')).toContainText('Only this date');
    await expect(dialog(page).locator('c2-menu-item[value="series"]')).toContainText('All dates in this series');
    await page.waitForTimeout(300); // Let the menu's opening animation finish for the visual check.
    await shot(page, 'plan-delete-menu');
    await dialog(page).locator('c2-menu-item[value="occurrence"]').click();
    await expect(planner.getByRole('button', { name: /^Team sync/ })).toHaveCount(0);
    await expect.poll(async () => (await stored(page))[0].repeat.skipped).toContain('2026-10-22');

    await page.goto('/#/plan?view=week&date=2026-10-29');
    await planner.getByRole('button', { name: /^Team sync/ }).click();
    await dialog(page).locator('.plan__dialog-delete').click();
    await dialog(page).locator('c2-menu-item[value="series"]').click();
    await expect(planner.getByRole('button', { name: /^Team sync/ })).toHaveCount(0);
    await expect.poll(() => stored(page)).toEqual([]);
  });

  test('a weekly series can repeat on Monday and Friday', async ({ page }) => {
    await page.goto('/#/plan?view=week&date=2026-10-15');
    const planner = page.locator('c2-week-planner');
    const thursday = (await planner.locator('.day').nth(3).boundingBox())!;
    const firstHour = (await planner.locator('.hour-label').first().boundingBox())!;
    await page.mouse.click(thursday.x + thursday.width / 2, firstHour.y + 3 * 48 + 10);
    await dialog(page).locator('c2-text-field input').fill('Training');
    const repeat = dialog(page).locator('c2-select[aria-label="Repeat"]');
    await repeat.click();
    await repeat.locator('c2-list-item[value="weekly"]').click();
    const weekdays = dialog(page).locator('c2-button-group[aria-label="Repeat on"]');
    await weekdays.locator('c2-button[value="1"]').click();
    await weekdays.locator('c2-button[value="5"]').click();
    await weekdays.locator('c2-button[value="4"]').click();
    await expect(weekdays).toHaveJSProperty('value', '1,5');
    await expect(weekdays.locator('c2-button[value="1"]')).toHaveAttribute('selected', '');
    await expect(weekdays.locator('c2-button[value="5"]')).toHaveAttribute('selected', '');
    await expect(weekdays.locator('c2-button[value="4"]')).not.toHaveAttribute('selected', '');
    await expect
      .poll(async () => {
        const colors = await Promise.all(
          ['1', '4', '5'].map((day) =>
            weekdays
              .locator(`c2-button[value="${day}"] button`)
              .evaluate((button) => getComputedStyle(button).backgroundColor),
          ),
        );
        return colors[0] === colors[2] && colors[0] !== colors[1];
      })
      .toBe(true);
    await shot(page, 'plan-weekdays');
    await dialog(page).locator('.plan__dialog-save').click();
    await expect
      .poll(() => stored(page))
      .toEqual([
        expect.objectContaining({ repeat: expect.objectContaining({ frequency: 'weekly', weekdays: [1, 5] }) }),
      ]);
    await expect(planner.getByRole('button', { name: /^Training/ })).toHaveCount(1); // Friday, not Thursday.
    await page.goto('/#/plan?view=week&date=2026-10-22');
    await expect(planner.getByRole('button', { name: /^Training/ })).toHaveCount(2);
    await planner
      .getByRole('button', { name: /^Training/ })
      .first()
      .click();
    await expect(dialog(page)).toHaveJSProperty('open', true);
    await page.waitForTimeout(300);
    const deleteButton = dialog(page).locator('.plan__dialog-delete button');
    await expect(deleteButton).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(deleteButton).toHaveCSS('border-top-style', 'solid');
    await shot(page, 'plan-delete-outline');
  });

  test('an invalid date in the link shows the current month', async ({ page }) => {
    await page.goto('/#/plan?view=month&date=2026-02-31');
    const today = new Date();
    const month = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
    await expect(page.locator('c2-month-planner')).toHaveJSProperty('month', month);
  });

  test('Plan is one click from Home and from the notes', async ({ page }) => {
    await page.locator('ntm-home .home__link', { hasText: 'Plan' }).click();
    await expect(page.locator('c2-week-planner')).toBeVisible();
    await page.locator('.plan-bar__back').click();
    await page.locator('ntm-board ntm-today-agenda c2-link-button.plan-actions__link').click();
    await expect(page).toHaveURL(/#\/plan/);
  });

  test('Today’s plans can add the first event from an empty day', async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 11, 14, 9, 0));
    await page.evaluate(() => localStorage.setItem('noteme-dev:PLAN__ITEMS', JSON.stringify({ items: [] })));
    await page.goto('/#/main-board');
    const overlay = page.locator('ntm-today-agenda c2-overlay#today-agenda');
    const button = page.locator('ntm-today-agenda c2-button.today-trigger');
    await expect(button).toContainText('Today’s plans');
    await expect(button.locator('c2-badge')).toHaveJSProperty('count', 0);
    await button.click();
    await expect(overlay).toHaveJSProperty('open', true);
    await expect(overlay.locator('.today-agenda__empty')).toBeVisible();
    const field = overlay.locator('c2-text-field input');
    await field.fill('10:30 Dentist');
    await field.press('Enter');
    await expect(overlay.locator('c2-timeline-item')).toHaveCount(1);
    await expect(overlay.locator('c2-timeline-item')).toHaveAttribute('timestamp', '10:30–11:30');
  });

  test('Today’s plans lists the day’s events in time order without leaving the board', async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 11, 14, 13, 30));
    await page.evaluate(() => {
      const iso = (date: Date) =>
        [date.getFullYear(), date.getMonth() + 1, date.getDate()]
          .map((part) => String(part).padStart(2, '0'))
          .join('-');
      const now = new Date();
      const tomorrow = new Date(now);
      tomorrow.setDate(tomorrow.getDate() + 1);
      const day = iso(now);
      localStorage.setItem(
        'noteme-dev:PLAN__ITEMS',
        JSON.stringify({
          items: [
            { id: 'doctor', title: 'Doctor', date: day, start: '10:00', end: '11:00' },
            { id: 'review', title: 'Review', date: day, start: '10:30', end: '11:30' },
            { id: 'work', title: 'Work session', date: day, start: '13:00', end: '14:00' },
            { id: 'dinner', title: 'Dinner', date: day, start: '18:00', end: '19:00' },
            { id: 'movie', title: 'Movie', date: day, start: '21:00', end: '22:00' },
            { id: 'yoga', title: 'Yoga', date: day, repeat: { frequency: 'weekly' } },
            { id: 'tomorrow', title: 'Later', date: iso(tomorrow) },
          ],
        }),
      );
    });
    await page.goto('/#/main-board');
    const overlay = page.locator('ntm-today-agenda c2-overlay#today-agenda');
    const button = page.locator('ntm-today-agenda c2-button.today-trigger');
    const planActions = page.locator('ntm-today-agenda c2-button-group.plan-actions');
    await expect(planActions.locator('c2-link-button.plan-actions__link')).toBeVisible();
    await expect(planActions.locator('c2-button.today-trigger')).toBeVisible();
    await expect(button).toContainText('Today’s plans');
    await expect(button.locator('c2-badge')).toHaveJSProperty('count', 6);
    await button.click();
    await expect(overlay).toHaveJSProperty('open', true);
    const items = overlay.locator('c2-timeline-item');
    await expect(items).toHaveCount(6);
    await expect(items.nth(0)).toHaveAttribute('timestamp', 'All day');
    await expect(items.nth(0).locator('[slot="label"]')).toContainText('Yoga');
    await expect(items.nth(0)).toHaveClass(/today-agenda__item--ongoing/);
    await expect(items.nth(1)).toHaveAttribute('timestamp', '10:00–11:00');
    await expect(items.nth(1)).toHaveClass(/today-agenda__item--past/);
    await expect(items.nth(2)).toHaveAttribute('timestamp', '10:30–11:30');
    await expect(items.nth(3)).toHaveAttribute('timestamp', '13:00–14:00');
    await expect(items.nth(3)).toHaveClass(/today-agenda__item--ongoing/);
    await expect(items.nth(3)).toHaveAttribute('tone', 'warning');
    await expect(items.nth(3).locator('[slot="label"]')).toContainText('Now');
    await expect(items.nth(4)).toHaveAttribute('timestamp', '18:00–19:00');
    await expect(items.nth(4)).toHaveClass(/today-agenda__item--next/);
    await expect(items.nth(5)).toHaveClass(/today-agenda__item--future/);
    await expect(items.nth(5)).not.toHaveClass(/today-agenda__item--next/);
    await expect(page).toHaveURL(/#\/main-board/);
    await page.waitForTimeout(300); // Let the menu finish opening for the visual check.
    await shot(page, 'today-plans-menu');
    await overlay.locator('c2-text-field input').fill('14:30 Call bank');
    await overlay.locator('c2-text-field input').press('Enter');
    await expect(items).toHaveCount(7);
    await expect(items.nth(4)).toHaveAttribute('timestamp', '14:30–15:30');
    await expect(items.nth(4).locator('[slot="label"]')).toContainText('Call bank');
    await expect(items.nth(4)).toHaveClass(/today-agenda__item--next/);
    await expect(button.locator('c2-badge')).toHaveJSProperty('count', 7);
    await expect(page).toHaveURL(/#\/main-board/);
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 390, height: 850 });
    await expect(button).toBeHidden();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.locator('.navbar__more-button').click();
    await expect(page.locator('.navbar__more c2-menu-item[value="today"]')).toContainText('7');
    await page.locator('.navbar__more c2-menu-item[value="today"]').click();
    await expect(overlay).toHaveJSProperty('open', true);
    await page.waitForTimeout(300);
    await shot(page, 'today-plans-mobile');
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await shot(page, 'today-plans-dark');
    await page.keyboard.press('Escape');
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    await page.waitForTimeout(300);
    await shot(page, 'board-mobile-header');
  });
});

test('Plan is on by default and can be switched off in Settings', async ({ page }) => {
  await expect(page.locator('ntm-home .home__link', { hasText: 'Notes' })).toBeVisible();
  await expect(page.locator('ntm-home .home__link', { hasText: 'Plan' })).toBeVisible();
  await page.goto('/#/plan');
  await expect(page.locator('c2-week-planner')).toBeVisible();

  await page.goto('/#/?settings=1');
  const features = page.locator('ntm-settings-panel c2-select.settings__features');
  const plan = page.locator('c2-list-item', { hasText: 'A week and month calendar' });
  await expect(features).toHaveJSProperty('value', ['plan']);
  await expect(page.locator('#settings-plan')).toBeVisible();
  await features.click();
  await plan.click();
  await page.keyboard.press('Escape');
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('noteme-settings') ?? '{}').features))
    .toEqual([]);
  await expect(page.locator('#settings-plan')).toHaveCount(0);
  await page.goto('/#/');
  await expect(page.locator('ntm-home .home__link', { hasText: 'Plan' })).toHaveCount(0);
  await page.goto('/#/plan');
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.locator('c2-week-planner')).toHaveCount(0);
  await openBoard(page);
  await expect(page.locator('ntm-board ntm-today-agenda c2-link-button.plan-actions__link')).toHaveCount(0);
});

test('Older notes fits a narrow window in French: its kinds scroll in their row, the panel only up and down', async ({
  page,
}) => {
  await page.setViewportSize({ width: 520, height: 930 });
  await seedOldNotes(page, 40);
  await page.evaluate(() => {
    localStorage.setItem(
      'noteme-settings',
      JSON.stringify({ ...JSON.parse(localStorage.getItem('noteme-settings') ?? '{}'), language: 'fr' }),
    );
  });
  await page.reload();
  await openBoard(page);
  await chooseMore(page, 'older');
  const body = page.locator('c2-sheet.older .c2-sheet__body');
  await expect(page.locator('c2-sheet.older .older__note').first()).toBeVisible();
  await page
    .locator('c2-sheet.older dialog[part="panel"]')
    .evaluate((panel) =>
      Promise.all(panel.getAnimations().map((animation) => animation.finished.catch(() => undefined))),
    );
  const overflow = await body.evaluate((element) => ({
    sideways: element.scrollWidth - element.clientWidth,
    down: element.scrollHeight - element.clientHeight,
    scrollbar: getComputedStyle(element).scrollbarWidth,
  }));
  expect(overflow.sideways).toBeLessThanOrEqual(0);
  expect(overflow.down).toBeGreaterThan(0);
  expect(overflow.scrollbar).toBe('thin');
  await shot(page, '05b-older-notes-fr');
});

test('Home shows the notes in a carousel under Notes, in the order chosen in Settings, and opens one on the board', async ({
  page,
}) => {
  const minutes = (n: number) => new Date(Date.now() - n * 60_000).toISOString();
  const notes = [
    { id: 'old-pin', text: 'Wi-Fi password\nhoa-sua-2026', edited: 600, pinned: minutes(300) },
    { id: 'new-pin', text: 'Launch checklist\n- [ ] screenshots', edited: 120, pinned: minutes(5) },
    { id: 'recent', text: 'Groceries\n- oat milk', edited: 2 },
    { id: 'older', text: 'Book ideas', edited: 60 },
    { id: 'blank', text: '', edited: 1 },
  ];
  await page.evaluate((notes) => {
    const set = (key: string, value: unknown) => localStorage.setItem(`noteme-dev:${key}`, JSON.stringify(value));
    const ids = notes.map((note) => note.id);
    set('_ART_BOARD_ITEM__IDS', ids);
    set('_ART_BOARD__ART_BOARD_ITEM_IDS__defaultArtBoard', ids);
    notes.forEach((note, order) => {
      const date = new Date(Date.now() - note.edited * 60_000).toISOString();
      set(`ART_BOARD_ITEM__${note.id}`, {
        id: note.id,
        boardId: 'defaultArtBoard',
        extensionId: 'ntm-text-note-element',
        colorIndex: 0,
        gridPosition: { order, rows: 10, screenColumns: { Large: 3, Medium: 3, Small: 3, XSmall: 1 } },
        properties: {},
        modifiedDate: date,
        ...(note.pinned ? { starred: true, starredDate: note.pinned } : {}),
      });
      set(`ITEM_DATA__${note.id}`, {
        id: note.id,
        dataType: 'markdown',
        empty: !note.text,
        data: note.text,
        createdDate: date,
        modifiedDate: date,
      });
    });
  }, notes);
  await page.reload();

  const titles = page.locator('ntm-notes-carousel .note__title');
  // Auto, the default: pinned notes first, newest pin first, then the others by last edit; an empty note is left out.
  await expect(titles).toHaveText(['Launch checklist', 'Wi-Fi password', 'Groceries', 'Book ideas']);
  await expect(page.locator('ntm-notes-carousel .note__head').first()).toContainText('Pinned');

  // Edited: every note by last edit, pins ignored.
  await page.goto('/#/?settings=1');
  await page
    .locator('ntm-settings-panel c2-button-group[aria-labelledby="settings-home-notes"] c2-button', {
      hasText: 'Edited',
    })
    .click();
  await expect(titles).toHaveText(['Groceries', 'Book ideas', 'Launch checklist', 'Wi-Fi password']);
  // Pinned: the pinned notes only.
  await page
    .locator('ntm-settings-panel c2-button-group[aria-labelledby="settings-home-notes"] c2-button', {
      hasText: 'Pinned',
    })
    .click();
  await expect(titles).toHaveText(['Launch checklist', 'Wi-Fi password']);
  // Off: no carousel.
  await page
    .locator('ntm-settings-panel c2-button-group[aria-labelledby="settings-home-notes"] c2-button', { hasText: 'Off' })
    .click();
  await expect(page.locator('ntm-notes-carousel')).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('noteme-settings') ?? '{}').homeNotes))
    .toBe('off');

  // Back to Auto, the second note opens the board on it.
  await page
    .locator('ntm-settings-panel c2-button-group[aria-labelledby="settings-home-notes"] c2-button', { hasText: 'Auto' })
    .click();
  await page.keyboard.press('Escape');
  await page.locator('ntm-notes-carousel c2-carousel').hover();
  await page.locator('ntm-notes-carousel c2-carousel').getByRole('button', { name: 'Next note' }).click();
  await page.locator('ntm-notes-carousel .note', { hasText: 'Wi-Fi password' }).click();
  await expect(page.locator('ntm-board')).toBeVisible();
  await expect(page).toHaveURL(/#\/main-board$/);
  // The board brings the note into view and lights it up.
  const picked = page.locator('ntm-board c2-masonry-item[item-id="old-pin"]');
  await expect(picked.locator('.note__beam')).toBeVisible();
  await expect(picked).toBeInViewport({ ratio: 0.8 });

  // Back on Home, the note just opened comes first.
  await page.goto('/');
  await expect(titles).toHaveText(['Wi-Fi password', 'Launch checklist', 'Groceries', 'Book ideas']);
});
test('the Archive says a list with no task has nothing written, rather than showing it blank', async ({ page }) => {
  await openBoard(page);
  await page.keyboard.press('t');
  const list = page.locator('ntm-todo-card');
  await expect(list.getByRole('textbox', { name: 'List title' })).toBeFocused();
  await page.keyboard.type('Someday');
  await page.keyboard.press('Enter');
  await list.locator('c2-menu.todo__actions c2-icon-button[slot="trigger"]').click();
  await list.locator('c2-menu-item[value="archive"]').click();
  await expect(list).toHaveCount(0);

  await page.locator('.navbar__views c2-button[value="archive"]').click();
  await archiveRows(page).filter({ hasText: 'Someday' }).click();
  await expect(archivePreview(page).locator('ntm-note-preview')).toHaveText('Nothing written yet.');
  await expect(archivePreview(page).locator('c2-todo-list')).toHaveCount(0);
});

test('the Archive shows a page, a list and a sheet as they look, not as their text', async ({ page }) => {
  await openBoard(page);
  // A list and a sheet, archived from their cards right after an edit, before it is saved: archived, not removed as
  // empty.
  await page.keyboard.press('t');
  const list = page.locator('ntm-todo-card');
  await expect(list.getByRole('textbox', { name: 'List title' })).toBeFocused();
  await page.keyboard.type('Groceries');
  await page.keyboard.press('Enter');
  const add = list.getByRole('textbox', { name: 'New task' });
  await add.fill('Bread');
  await add.press('Enter');
  await list.locator('c2-menu.todo__actions c2-icon-button[slot="trigger"]').click();
  await list.locator('c2-menu-item[value="archive"]').click();
  await expect(list).toHaveCount(0);

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('s');
  const sheet = page.locator('ntm-sheet-card');
  await expect(sheet.getByRole('textbox', { name: 'Sheet title' })).toBeFocused();
  await page.keyboard.type('Budget');
  await page.keyboard.press('Enter');
  await expect(sheet.getByRole('textbox', { name: 'Name of column A' })).toBeFocused();
  await page.keyboard.press('Escape');
  await sheet.locator('c2-spreadsheet #cell-A1').click();
  await page.keyboard.type('Hotel');
  await page.keyboard.press('Enter');
  await sheet.locator('c2-menu c2-icon-button[slot="trigger"]').click();
  await sheet.locator('c2-menu-item[value="archive"]').click();
  await expect(tiles(page)).toHaveCount(0);

  // A page, archived from its own view.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('p');
  await expect(page).toHaveURL(/#\/page\//);
  await page.locator('ntm-page-view c2-page-editor .ProseMirror').click();
  await page.keyboard.type('## Packing');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Passports');
  await page.locator('ntm-page-view c2-menu c2-icon-button[slot="trigger"]').click();
  await page.locator('ntm-page-view c2-menu-item[value="archive"]').click();
  await expect(page).toHaveURL(/#\/main-board/);

  await page.locator('.navbar__views c2-button[value="archive"]').click();
  await expect(archiveRows(page)).toHaveCount(3);
  await archiveRows(page).filter({ hasText: 'Packing' }).click();
  await expect(archivePreview(page).locator('c2-page-editor h2')).toHaveText('Packing');
  await shot(page, 'archive-page-preview');
  await archiveRows(page).filter({ hasText: 'Groceries' }).click();
  await expect(archivePreview(page).locator('c2-todo-list').getByRole('checkbox')).toHaveCount(1);
  await shot(page, 'archive-list-preview');
  await archiveRows(page).filter({ hasText: 'Budget' }).click();
  await expect(archivePreview(page).locator('c2-spreadsheet #cell-A1')).toHaveText('Hotel');
  await expect(archivePreview(page).locator('c2-spreadsheet #cell-A1')).toHaveCSS('outline-style', 'none');
  await shot(page, 'archive-sheet-preview');
});

test('the text size picked in Settings scales the text of Noteme and of its notes, and is kept', async ({ page }) => {
  const fontSize = (locator: Locator) => locator.evaluate((element) => getComputedStyle(element).fontSize);
  await openBoard(page);
  await page.locator('c2-masonry').click({ position: { x: 5, y: 5 }, force: true });
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('n');
  const writing = page.locator('ntm-note-card c2-notepad .ProseMirror').first();
  await expect(writing).toBeVisible();
  expect(await fontSize(writing)).toBe('14px');

  await page.goto('/#/?settings=1');
  const sizes = page.locator('ntm-settings-panel c2-button-group[aria-labelledby="settings-text-size"]');
  await sizes.locator('c2-button', { hasText: 'Larger' }).click();
  await expect.poll(() => fontSize(page.locator('body'))).toBe('20px');
  // Noteme's own sizes (15px for a settings row).
  await expect.poll(() => fontSize(page.locator('ntm-settings-panel .settings__row').first())).toBe('18.75px');
  await shot(page, 'text-size-settings');

  // Kept after a reload; a memo's writing follows its 14px base size.
  await page.goto('/#/main-board');
  await expect.poll(() => fontSize(writing)).toBe('17.5px');
  await writing.click();
  await page.keyboard.type('Bigger text, still on its lines');
  await shot(page, 'text-size-board');

  await page.goto('/#/?settings=1');
  await sizes.locator('c2-button', { hasText: 'Default' }).click();
  await expect.poll(() => fontSize(page.locator('body'))).toBe('16px');
});

test('the language picked in Settings changes the whole app at once, with no reload, and is kept', async ({ page }) => {
  await page.goto('/#/?settings=1');
  const language = page.locator('ntm-settings-panel c2-select[aria-labelledby="settings-language"]');
  await language.click();
  await page.locator('c2-list-item[value="fr"]').click();
  // Home, Settings and the page's lang (which the c2 components and the relative times follow), all at once.
  await expect(page.locator('html')).toHaveAttribute('lang', /^fr/);
  await expect(page.locator('ntm-settings-panel [slot="title"]')).toHaveText('Réglages');
  await expect(page.locator('ntm-home c2-autocomplete')).toHaveJSProperty('placeholder', 'Rechercher dans mes notes');
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('noteme-settings') ?? '{}').language))
    .toBe('fr');

  // Kept after a reload, and the board speaks it too.
  await page.goto('/#/main-board');
  await expect(page.locator('.board__empty [slot="title"]')).toHaveText('Rien pour l’instant');
  await expect(page.locator('.navbar__new-button')).toContainText('Nouveau');

  // Vietnamese, then back to Auto, which follows the browser (English here).
  await page.goto('/#/?settings=1');
  await language.click();
  await page.locator('c2-list-item[value="vi"]').click();
  await expect(page.locator('ntm-settings-panel [slot="title"]')).toHaveText('Cài đặt');
  await language.click();
  await page.locator('c2-list-item[value="auto"]').click();
  await expect(page.locator('ntm-settings-panel [slot="title"]')).toHaveText('Settings');
  await expect(page.locator('html')).toHaveAttribute('lang', /^en/);
});

test('workspace navigation has consistent pointer and keyboard states in both themes', async ({ page }) => {
  await page.evaluate(() => {
    localStorage.setItem(
      'noteme-dev:WORKSPACE__work',
      JSON.stringify({
        id: 'work',
        name: 'Work',
        icon: 'work',
        color: 'orange',
        createdDate: new Date().toISOString(),
        modifiedDate: new Date().toISOString(),
      }),
    );
  });
  await page.goto('/#/main-board?workspace=work');
  const switcher = page.locator('.navbar__workspace');
  const main = switcher.getByRole('button', { name: 'Work', exact: true });
  const caret = switcher.getByRole('button', { name: 'Switch or manage workspaces' });
  const archive = page.locator('.navbar__archive').getByRole('button', { name: 'Archive' });
  const menuItem = switcher.locator('c2-menu-item[value="new"]');
  const background = (button: Locator) => button.evaluate((element) => getComputedStyle(element).backgroundColor);
  const differentBackground = (button: Locator, previous: string) =>
    expect.poll(() => background(button)).not.toBe(previous);
  const sameBackground = () =>
    expect
      .poll(async () => {
        const [mainColor, caretColor] = await Promise.all([background(main), background(caret)]);
        return caretColor === mainColor;
      })
      .toBe(true);

  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
    await page.mouse.move(0, 0);
    await sameBackground();
    const resting = await background(main);
    const caretRestingColor = await caret.evaluate((element) => getComputedStyle(element).color);
    await expect(main).toHaveAttribute('aria-pressed', 'true');
    await page.locator('ntm-workspace-switcher').screenshot({
      path: `test-results/screenshots/workspace-navigation-${colorScheme}.png`,
      animations: 'disabled',
    });
    await main.hover();
    await differentBackground(main, resting);
    await sameBackground();
    await caret.hover();
    await sameBackground();
    await expect.poll(() => caret.evaluate((element) => getComputedStyle(element).color)).not.toBe(caretRestingColor);
    const hovered = await background(main);
    await page.mouse.down();
    await differentBackground(main, hovered);
    await sameBackground();
    await page.mouse.up();
    await expect(menuItem).toBeVisible();
    await page.mouse.move(0, 0);
    await differentBackground(main, resting);
    await sameBackground();
    await page.keyboard.press('Escape');
    await expect(menuItem).not.toBeVisible();
    await expect(caret).toBeFocused();
    await expect(caret).toHaveCSS('outline-offset', '-2px');
    await expect(caret).toHaveCSS('outline-style', 'solid');
    await page.locator('ntm-workspace-switcher').screenshot({
      path: `test-results/screenshots/workspace-navigation-focus-${colorScheme}.png`,
      animations: 'disabled',
    });
    await page.keyboard.press('Tab');
    await expect(archive).toBeFocused();
    await expect(archive).toHaveCSS('outline-offset', '-2px');
    await expect(archive).toHaveCSS('outline-style', 'solid');
    await page.keyboard.press('Enter');
    await expect(archive).toHaveAttribute('aria-pressed', 'true');
    await expect(main).toHaveAttribute('aria-pressed', 'false');
    await page.mouse.move(0, 0);
    await sameBackground();
    const archiveResting = await background(archive);
    await archive.hover();
    await differentBackground(archive, archiveResting);
    const archiveHovered = await background(archive);
    await page.mouse.down();
    await differentBackground(archive, archiveHovered);
    await page.mouse.up();
    await expect(archive).toHaveAttribute('aria-pressed', 'true');
    await caret.hover();
    await sameBackground();
    await main.click();
    await expect(main).toHaveAttribute('aria-pressed', 'true');
    await expect(archive).toHaveAttribute('aria-pressed', 'false');
  }
});

test('workspaces migrate existing notes, scope tags, navigate search, move notes, share Archive and persist edits', async ({
  page,
}) => {
  await page.evaluate(() => {
    const put = (key: string, value: unknown) => localStorage.setItem(`noteme-dev:${key}`, JSON.stringify(value));
    const now = new Date().toISOString();
    put('_ART_BOARD_ITEM__IDS', ['legacy', 'archived']);
    put('_ART_BOARD__ART_BOARD_ITEM_IDS__defaultArtBoard', ['legacy']);
    for (const [id, text, boardId] of [
      ['legacy', 'Legacy note #home', 'defaultArtBoard'],
      ['archived', 'Legacy archived', undefined],
    ]) {
      put(`ART_BOARD_ITEM__${id}`, {
        id,
        boardId,
        extensionId: 'ntm-text-note-element',
        colorIndex: 1,
        properties: {},
        gridPosition: { order: 0, rows: 10, screenColumns: { Large: 3, Medium: 3, Small: 3, XSmall: 1 } },
        modifiedDate: now,
      });
      put(`ITEM_DATA__${id}`, {
        id,
        data: text,
        dataType: 'markdown',
        empty: false,
        createdDate: now,
        modifiedDate: now,
      });
    }
  });
  await page.reload();
  await openBoard(page);
  const switcher = page.locator('.navbar__workspace');
  const openMenu = () => switcher.getByRole('button', { name: 'Switch or manage workspaces' }).click();
  await expect(switcher.locator('.navbar__workspace-name')).toHaveText('My notes');
  await expect(notepadSurface(card(page))).toHaveText('Legacy note #home');
  const original = await page.evaluate(() => JSON.parse(localStorage.getItem('noteme-dev:ART_BOARD_ITEM__legacy')!));
  expect(original.workspaceId).toBeUndefined();

  await openMenu();
  await switcher.locator('c2-menu-item[value="new"]').click();
  const editor = page.locator('ntm-workspace-editor');
  await expect(editor.locator('c2-modal')).toBeVisible();
  await expect(editor.locator('c2-button-group').nth(0)).toHaveJSProperty('value', 'folder');
  await expect(editor.locator('c2-button-group').nth(1)).toHaveJSProperty('value', 'blue');
  await editor.locator('c2-text-field input').fill('Work');
  await editor.locator('c2-icon-button[value="work"]').click();
  await editor.locator('c2-icon-button[value="violet"]').click();
  await editor.getByRole('button', { name: 'Create workspace' }).click();
  await expect(switcher.locator('.navbar__workspace-name')).toHaveText('Work');
  const workId = await page.evaluate(() => new URLSearchParams(location.hash.split('?')[1]).get('workspace'));
  expect(workId).toBeTruthy();
  await expect(tiles(page)).toHaveCount(0);
  await newNote(page);
  await page.keyboard.type('Workspace note #work');
  await expect(page.locator('.navbar__tags')).toBeVisible();
  await page.locator('.navbar__tags').click();
  await expect(page.locator('.tags-picker__stickers')).toContainText('work');
  await expect(page.locator('.tags-picker__stickers')).not.toContainText('home');
  await page.keyboard.press('Escape');

  const search = page.locator('c2-autocomplete input');
  await search.fill('Legacy note');
  const found = page.locator('c2-autocomplete c2-list-item', { hasText: 'Legacy note' });
  await expect(found).toContainText('My notes');
  await found.click();
  await expect(switcher.locator('.navbar__workspace-name')).toHaveText('My notes');
  await expect(notepadSurface(card(page))).toHaveText('Legacy note #home');
  await expect(page.locator('ntm-note-card.note--blink')).toHaveCount(1);

  await card(page).getByRole('button', { name: 'Note actions' }).click();
  const move = card(page).locator('c2-menu-item[ntmWorkspaceMove]');
  await move.hover();
  await move.locator('c2-menu-item', { hasText: 'Work' }).click();
  await expect(tiles(page)).toHaveCount(0);
  await openMenu();
  await switcher.locator(`c2-menu-item[value="workspace:${workId}"]`).click();
  await expect(tiles(page)).toHaveCount(2);

  const workNote = page.locator('ntm-note-card').filter({ hasText: 'Workspace note' });
  await workNote.getByRole('button', { name: 'Note actions' }).click();
  await workNote.locator('c2-menu-item[value="archive"]').click();
  await page.locator('.navbar__archive').click();
  await expect(archiveRows(page)).toHaveCount(2);
  await expect(archiveRows(page).filter({ hasText: 'Workspace note' })).toContainText('Work');
  await expect(archiveRows(page).filter({ hasText: 'Legacy archived' })).toContainText('My notes');
  await archiveRows(page).filter({ hasText: 'Workspace note' }).click();
  const meta = archivePreview(page).locator('.archive__meta');
  await expect(meta.locator('.archive__workspace')).toHaveText('Work');
  await expect(meta.locator('ntm-workspace-icon c2-feather-briefcase')).toHaveCSS('height', '14px');
  await archivePreview(page).getByRole('button', { name: 'Restore to Work' }).click();
  await switcher.getByRole('button', { name: 'Work', exact: true }).click();
  await expect(tiles(page)).toHaveCount(2);

  await openMenu();
  await switcher.locator('c2-menu-item[value="edit"]').click();
  await editor.locator('c2-text-field input').fill('Projects');
  await editor.locator('c2-icon-button[value="green"]').click();
  await editor.getByRole('button', { name: 'Save changes' }).click();
  await expect(switcher.locator('.navbar__workspace-name')).toHaveText('Projects');
  await page.reload();
  await expect(switcher.locator('.navbar__workspace-name')).toHaveText('Projects');
  await expect(tiles(page)).toHaveCount(2);
  await openMenu();
  await switcher.locator('c2-menu-item[value="delete"]').click();
  await page.locator('c2-confirm-dialog').getByRole('button', { name: 'Delete workspace' }).click();
  await expect(switcher.locator('.navbar__workspace-name')).toHaveText('My notes');
  await expect(tiles(page)).toHaveCount(2);
  await page.locator('.navbar__archive').click();
  await expect(archiveRows(page)).toHaveCount(1);
  await expect(archiveRows(page)).toContainText('Legacy archived');
});

test('the selected workspace stays selected from one view to the next, after a reload and in a new tab', async ({
  page,
  context,
}) => {
  await page.evaluate(() => {
    const now = new Date().toISOString();
    const work = { id: 'work', name: 'Work', icon: 'work', color: 'blue', createdDate: now, modifiedDate: now };
    localStorage.setItem('noteme-dev:WORKSPACE__work', JSON.stringify(work));
  });
  await page.reload();
  await openBoard(page);
  const name = page.locator('.navbar__workspace-name');
  const select = async (id: string) => {
    await page.locator('.navbar__workspace').getByRole('button', { name: 'Switch or manage workspaces' }).click();
    await page.locator(`.navbar__workspace c2-menu-item[value="workspace:${id}"]`).click();
  };
  const goHome = async () => {
    await page.locator('.navbar__logo').click();
    await expect(page.locator('ntm-home')).toBeVisible();
  };
  await expect(name).toHaveText('My notes');
  await select('work');
  await expect(name).toHaveText('Work');

  // Back and Forward still go through the workspaces visited.
  await page.goBack();
  await expect(name).toHaveText('My notes');
  await page.goForward();
  await expect(name).toHaveText('Work');

  // Home and back, by its link, by "+ Note" and by the browser.
  await goHome();
  await openBoard(page);
  await expect(name).toHaveText('Work');
  await goHome();
  await page.goBack();
  await expect(name).toHaveText('Work');
  await goHome();
  await page.locator('.home__glass-button').first().click();
  await expect(name).toHaveText('Work');
  await expect(tiles(page)).toHaveCount(1);
  await page.keyboard.type('Written from Home');
  await expect
    .poll(() =>
      page.evaluate(() =>
        Object.entries(localStorage)
          .filter(([key]) => key.startsWith('noteme-dev:ART_BOARD_ITEM__'))
          .map(([, value]) => JSON.parse(value).workspaceId),
      ),
    )
    .toEqual(['work']);

  // The Archive, and an address without a workspace, typed over the board or loaded.
  await page.locator('.navbar__archive').click();
  await goHome();
  await openBoard(page);
  await expect(name).toHaveText('Work');
  await page.evaluate(() => (location.hash = '#/main-board'));
  await expect(page).toHaveURL(/workspace=work/);
  await expect(name).toHaveText('Work');
  await goHome();
  await page.reload();
  await openBoard(page);
  await expect(name).toHaveText('Work');

  // A page moved to another workspace leaves the selection alone.
  await page.keyboard.press('p');
  await expect(page).toHaveURL(/#\/page\//);
  await pageSurface(page).click();
  await page.keyboard.type('A page');
  await page.getByRole('button', { name: 'Paper actions' }).click();
  const move = page.locator('ntm-page-view c2-menu-item[ntmWorkspaceMove]');
  await move.hover();
  await move.locator('c2-menu-item', { hasText: 'My notes' }).click();
  await page.locator('.page-bar__back').click();
  await expect(name).toHaveText('Work');

  const second = await context.newPage();
  await second.goto('/#/main-board');
  await expect(second.locator('.navbar__workspace-name')).toHaveText('Work');
  await second.close();

  // My notes is remembered as any other.
  await select('default');
  await expect(name).toHaveText('My notes');
  await goHome();
  await openBoard(page);
  await expect(name).toHaveText('My notes');
  await expect(page).toHaveURL(/#\/main-board$/);
});

test('every open tab follows the workspace selected in one, and a paper open in one of them stays open', async ({
  page,
  context,
}) => {
  await page.evaluate(() => {
    const now = new Date().toISOString();
    for (const name of ['Work', 'Home']) {
      const id = name.toLowerCase();
      const record = { id, name, icon: 'work', color: 'blue', createdDate: now, modifiedDate: now };
      localStorage.setItem(`noteme-dev:WORKSPACE__${id}`, JSON.stringify(record));
    }
  });
  await page.reload();
  await openBoard(page);
  const nameIn = (tab: Page) => tab.locator('.navbar__workspace-name');
  const switcher = page.locator('.navbar__workspace');
  const openMenu = () => switcher.getByRole('button', { name: 'Switch or manage workspaces' }).click();
  const select = async (id: string) => {
    await openMenu();
    await switcher.locator(`c2-menu-item[value="workspace:${id}"]`).click();
  };
  const board = await context.newPage();
  await board.goto('/#/main-board');
  const archive = await context.newPage();
  await archive.goto('/#/main-board?view=archive');
  const paper = await context.newPage();
  await paper.goto('/#/main-board');
  await newPage(paper);
  await paper.keyboard.type('Kept open');
  await paper.keyboard.press('Enter');
  await expect(paper.locator('.page-bar__status')).toHaveText(/^Saved/);

  await select('work');
  for (const tab of [page, board]) await expect(nameIn(tab)).toHaveText('Work');
  await expect(archive).toHaveURL(/view=archive.*workspace=work/);
  await expect(paper).toHaveURL(/#\/page\//);
  // The browser's Back from the paper, too, leads to the workspace selected since, and switches no other tab.
  await paper.goBack();
  await expect(nameIn(paper)).toHaveText('Work');
  await expect(nameIn(page)).toHaveText('Work');

  // A workspace created in one tab opens in the others.
  await openMenu();
  await switcher.locator('c2-menu-item[value="new"]').click();
  await page.locator('ntm-workspace-editor c2-text-field input').fill('Garden');
  await page.locator('ntm-workspace-editor').getByRole('button', { name: 'Create workspace' }).click();
  for (const tab of [page, board, paper]) await expect(nameIn(tab)).toHaveText('Garden');

  // A tab that slept through a change comes back with an old workspace in its URL: it follows, the others stay.
  await page.evaluate(() => localStorage.setItem('noteme-selected-workspace', 'home'));
  await expect(nameIn(board)).toHaveText('Home');
  await page.reload();
  await expect(nameIn(page)).toHaveText('Home');
  await expect(nameIn(board)).toHaveText('Home');

  // A hidden tab does not redraw for a switch: it follows as it is shown. (Headless Chromium shows every tab.)
  const setVisibility = (state: string) =>
    board.evaluate((state) => {
      Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);
  await setVisibility('hidden');
  await select('default');
  for (const tab of [page, paper]) await expect(nameIn(tab)).toHaveText('My notes');
  await expect(nameIn(board)).toHaveText('Home');
  await setVisibility('visible');
  await expect(nameIn(board)).toHaveText('My notes');
  await expect(board).toHaveURL(/#\/main-board$/);
});

test('Home shows notes of every kind, draws only the slides near the one shown, and loads no editor for them', async ({
  page,
}) => {
  await page.evaluate((samples) => {
    const put = (key: string, value: unknown) => localStorage.setItem(`noteme-dev:${key}`, JSON.stringify(value));
    const at = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
    put('WORKSPACE__work', {
      id: 'work',
      name: 'Work',
      icon: 'work',
      color: 'blue',
      createdDate: at(1),
      modifiedDate: at(1),
    });
    const notes = [
      ...samples,
      ...Array.from({ length: 30 }, (_, index): SampleNote => [
        `note${index}`,
        'ntm-text-note-element',
        'markdown',
        '',
        `Note ${index}`,
      ]),
    ];
    put(
      '_ART_BOARD_ITEM__IDS',
      notes.map(([id]) => id),
    );
    put(
      '_ART_BOARD__ART_BOARD_ITEM_IDS__defaultArtBoard',
      notes.map(([id]) => id),
    );
    notes.forEach(([id, extensionId, dataType, title, data], order) => {
      put(`ART_BOARD_ITEM__${id}`, {
        id,
        extensionId,
        boardId: 'defaultArtBoard',
        workspaceId: id === 'page' ? 'work' : undefined,
        colorIndex: 0,
        properties: {},
        gridPosition: { order, rows: 10, screenColumns: { Large: 3, Medium: 3, Small: 3, XSmall: 1 } },
        modifiedDate: at(order + 1),
      });
      put(`ITEM_DATA__${id}`, {
        id,
        data,
        dataType,
        empty: false,
        properties: { title },
        createdDate: at(order + 1),
        modifiedDate: at(order + 1),
      });
    });
  }, SAMPLES);
  await page.reload();
  const carousel = page.locator('ntm-notes-carousel c2-carousel');
  const slides = carousel.locator('.note');
  const next = carousel.getByRole('button', { name: 'Next note' });
  await expect(slides).toHaveCount(35);
  await expect(slides.locator('.note__title')).toHaveText(['Before the trip', 'Trip plan', 'Budget', 'People']);
  await expect(slides.nth(0).locator('.note__progress')).toHaveText('1/2');
  await expect(slides.nth(0).locator('.note__task--closed')).toHaveText('Passport');
  await expect(slides.nth(1).locator('.note__text')).toContainText('Walk by the lake');
  await expect(slides.nth(2).locator('.note__cell')).toHaveText(['Item', 'Price', 'Hotel', '120', 'Total', 'ƒ']);
  await expect(slides.nth(3).locator('.note__cell')).toHaveText(['Name', 'City', 'Linh', 'Hue']);
  await carousel.hover();
  for (const name of ['list', 'page', 'sheet', 'table', 'flow']) {
    await page.waitForTimeout(500); // the slide settles
    await carousel.screenshot({ path: `test-results/screenshots/home-slide-${name}.png` });
    if (name !== 'flow') await next.click();
  }
  await expect(slides.nth(4).locator('.note__title')).toHaveText('Untitled flow');
  await expect(slides.nth(4).locator('.note__box')).toHaveText(['Pack', 'Leave']);
  await expect(slides.locator('.note__title')).toHaveCount(8);
  // A slide not drawn yet has a name of its own, which the carousel leaves alone.
  await expect(slides.nth(20)).toHaveAttribute('aria-label', 'Note, open in Notes');
  for (const tag of ['c2-page-editor', 'c2-todo-list', 'c2-spreadsheet', 'c2-table', 'c2-flow', 'c2-notepad']) {
    expect(await page.evaluate((name) => !!customElements.get(name), tag), `${tag} on Home`).toBe(false);
  }

  // A page opens full screen, and its way back leads to its workspace; Home then shows it first.
  await page.reload();
  await carousel.hover();
  await next.click();
  await slides.nth(1).click();
  await expect(page).toHaveURL(/#\/page\/page$/);
  await page.locator('.page-bar__back').click();
  await expect(page.locator('.navbar__workspace-name')).toHaveText('Work');
  await page.locator('.navbar__logo').click();
  await expect(slides.first().locator('.note__title')).toHaveText('Trip plan');
});

test('Home with its notes switched off loads neither the carousel nor any note', async ({ page }) => {
  await openBoard(page);
  await newNote(page);
  await page.keyboard.type('Not read on Home');
  const stored = () =>
    page.evaluate(() => Object.keys(localStorage).some((key) => key.startsWith('noteme-dev:ITEM_DATA__')));
  await expect.poll(stored).toBe(true);
  await page.addInitScript(() => {
    const read = Storage.prototype.getItem;
    const reads: string[] = ((window as unknown as { reads: string[] }).reads = []);
    Storage.prototype.getItem = function (key) {
      reads.push(key);
      return read.call(this, key);
    };
  });
  const visit = async (homeNotes: string) => {
    await page.evaluate((homeNotes) => {
      localStorage.setItem('noteme-settings', JSON.stringify({ homeNotes }));
      location.hash = '#/';
    }, homeNotes);
    const scripts: string[] = [];
    const onRequest = (request: { url(): string }) => {
      if (request.url().endsWith('.js')) scripts.push(request.url());
    };
    page.on('request', onRequest);
    await page.reload();
    await expect(page.locator('.home__time')).toBeVisible();
    if (homeNotes !== 'off') await expect(page.locator('ntm-notes-carousel .note__title')).toBeVisible();
    await page.waitForTimeout(1000); // past the idle moment the carousel would load in
    page.off('request', onRequest);
    const reads = await page.evaluate(() => (window as unknown as { reads: string[] }).reads);
    return { scripts, notes: reads.filter((key) => /ART_BOARD|ITEM_DATA|WORKSPACE/.test(key)) };
  };
  const off = await visit('off');
  expect(off.notes).toEqual([]);
  expect(await page.evaluate(() => !!customElements.get('c2-carousel'))).toBe(false);
  const on = await visit('auto');
  expect(on.notes.length).toBeGreaterThan(0);
  expect(on.scripts.length).toBeGreaterThan(off.scripts.length);
});

test('a workspace left since, deleted or named by a link never leaves the board on the wrong one', async ({
  page,
  context,
}) => {
  await page.evaluate(() => {
    const now = new Date().toISOString();
    const set = (key: string, value: unknown) => localStorage.setItem(`noteme-dev:${key}`, JSON.stringify(value));
    for (const name of ['Work', 'Home']) {
      const id = name.toLowerCase();
      set(`WORKSPACE__${id}`, { id, name, icon: 'work', color: 'blue', createdDate: now, modifiedDate: now });
    }
    set('_ART_BOARD_ITEM__IDS', ['paper', 'kept']);
    set('_ART_BOARD__ART_BOARD_ITEM_IDS__defaultArtBoard', ['paper']);
    for (const id of ['paper', 'kept']) {
      set(`ART_BOARD_ITEM__${id}`, {
        id,
        extensionId: 'ntm-page',
        ...(id === 'paper' ? { boardId: 'defaultArtBoard' } : {}),
        workspaceId: 'work',
        colorIndex: 0,
        properties: {},
        gridPosition: { order: 0, rows: 10, screenColumns: { Large: 3, Medium: 3, Small: 3, XSmall: 1 } },
        modifiedDate: now,
      });
      set(`ITEM_DATA__${id}`, {
        id,
        data: 'Some text',
        dataType: 'page',
        empty: false,
        properties: { title: id, tags: ['trip'] },
        createdDate: now,
        modifiedDate: now,
      });
    }
  });
  const nameIn = (tab: Page) => tab.locator('.navbar__workspace-name');
  const name = nameIn(page);
  const visit = async (hash: string) => {
    await page.goto('about:blank');
    await page.goto(`/#${hash}`);
  };

  // Nothing selected yet, as after an update: a tab reloaded keeps the workspace of its URL.
  await visit('/main-board?workspace=work');
  await expect(name).toHaveText('Work');
  await page.evaluate(() => localStorage.removeItem('noteme-selected-workspace'));
  await page.reload();
  await expect(name).toHaveText('Work');

  // A deleted workspace: the one selected stays, in the URL too.
  await visit('/main-board?workspace=gone');
  await expect(page).toHaveURL(/workspace=work/);
  await expect(name).toHaveText('Work');

  // Tab reaches a paper's text to scroll it, and the card shows it.
  const card = page.locator('ntm-page-card .page-card');
  await expect(card.getByText('Some text')).toBeVisible();
  await card.locator('.page-card__header').focus();
  await page.keyboard.press('Tab');
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('.page-card__body'))).toBe(true);
  await expect(card).toHaveCSS('outline-style', 'solid');

  // Followed from another tab, Back skips the workspace left, and its tag, and switches no other tab.
  await page.evaluate(() => (location.hash = '#/main-board?workspace=work&tag=trip'));
  await expect(page).toHaveURL(/tag=trip/);
  await page.evaluate(() => (location.hash = '#/main-board?workspace=work&view=archive'));
  await expect(page).toHaveURL(/view=archive/);
  const other = await context.newPage();
  await other.goto('/#/main-board?workspace=home');
  await expect(nameIn(other)).toHaveText('Home');
  await expect(page).toHaveURL(/workspace=home/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/main-board\?workspace=home$/);
  await expect(name).toHaveText('Home');
  await expect(nameIn(other)).toHaveText('Home');
  await other.close();

  // A paper opened by the address bar search, then one restored from the Archive: back to their workspace.
  await visit('/page/paper?workspace=work');
  await expect(page).toHaveURL(/#\/page\/paper$/);
  await page.locator('.page-bar__back').click();
  await expect(name).toHaveText('Work');
  await visit('/main-board?workspace=home');
  await expect(name).toHaveText('Home');
  await visit('/page/kept?from=archive');
  await page.getByRole('button', { name: 'Paper actions' }).click();
  await page.locator('ntm-page-view c2-menu-item[value="restore"]').click();
  await page.keyboard.press('Escape');
  await page.locator('.page-bar__back').click();
  await expect(name).toHaveText('Work');
});

test('the board draws the papers on screen, and the others as they are scrolled to', async ({ page }) => {
  await page.evaluate(() => {
    const put = (key: string, value: unknown) => localStorage.setItem(`noteme-dev:${key}`, JSON.stringify(value));
    const now = new Date().toISOString();
    const ids = Array.from({ length: 24 }, (_, index) => `paper${index}`);
    put('_ART_BOARD_ITEM__IDS', ids);
    put('_ART_BOARD__ART_BOARD_ITEM_IDS__defaultArtBoard', ids);
    ids.forEach((id, order) => {
      put(`ART_BOARD_ITEM__${id}`, {
        id,
        boardId: 'defaultArtBoard',
        extensionId: 'ntm-page',
        colorIndex: 0,
        properties: {},
        starred: true,
        starredDate: now,
        gridPosition: { order, rows: 0, screenColumns: { Large: 3, Medium: 3, Small: 3, XSmall: 1 } },
        modifiedDate: now,
      });
      put(`ITEM_DATA__${id}`, {
        id,
        data: Array.from({ length: 20 }, (_, index) => `Line ${index}`).join('\n\n'),
        dataType: 'page',
        empty: false,
        properties: { title: `Paper ${order}` },
        createdDate: now,
        modifiedDate: now,
      });
    });
  });
  await page.reload();
  await openBoard(page);
  const cards = page.locator('ntm-page-card');
  const drawn = page.locator('ntm-page-card c2-page-editor');
  await expect(cards).toHaveCount(24);
  const last = page.locator('c2-masonry-item[item-id="paper23"]');
  await expect(page.locator('c2-masonry-item[item-id="paper0"] .ProseMirror')).toContainText('Line 0');
  await page.waitForTimeout(500);
  const first = await drawn.count();
  expect(first).toBeGreaterThan(0);
  expect(first).toBeLessThan(24);
  await expect(last.locator('c2-page-editor')).toHaveCount(0);

  const height = (await last.boundingBox())!.height;
  await last.scrollIntoViewIfNeeded();
  await expect(last.locator('.ProseMirror')).toContainText('Line 0');
  // Drawing it moves nothing on the board.
  expect((await last.boundingBox())!.height).toBe(height);
  // Scrolled away, the first ones stay drawn.
  await expect(page.locator('c2-masonry-item[item-id="paper0"] c2-page-editor')).toHaveCount(1);
});

const NEWS_IDS: string[] = NEWS.map(({ id }) => id);
const newsSign = (page: Page) => page.locator('ntm-home ntm-news-sign').getByRole('button', { name: 'What’s new' });
const newsPanel = (page: Page) => page.getByRole('dialog', { name: 'What’s new' });
/** What the dialog holds: its content is slotted, not inside its shadow root. */
const news = (page: Page) => page.locator('ntm-whats-new-panel c2-modal');
const tourPanel = (page: Page) => page.locator('c2-tour').getByRole('dialog');

/** The step shown, by its words. */
const tourStep = (page: Page, text: string) => page.locator('c2-tour-step', { hasText: text });

/** An update from a version that had all the features but `news`; from before What's new, all of them, by default. */
async function updated(page: Page, ...news: NewsId[]): Promise<void> {
  await page.evaluate(
    (seen) => (seen ? localStorage.setItem('noteme-news-seen', seen) : localStorage.removeItem('noteme-news-seen')),
    news.length > 0 ? JSON.stringify(NEWS_IDS.filter((id) => !news.includes(id as NewsId))) : null,
  );
  await page.reload();
}

/** Home has drawn what it leaves for when the browser is idle, as the sign is: one missing is not only late. */
async function homeSettled(page: Page): Promise<void> {
  await expect(page.locator('ntm-notes-carousel')).toBeAttached();
  await page.evaluate(() => new Promise((resolve) => requestIdleCallback(resolve)));
  await page.waitForLoadState('networkidle');
}

/** The tour's light is on this control, and its words are in the window. */
async function expectShown(page: Page, control: string): Promise<void> {
  const middle = async (selector: string) => {
    const box = await page.locator(selector).boundingBox();
    return box && [Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2)];
  };
  await expect(page.locator(control)).toBeVisible();
  await expect
    .poll(async () => {
      const [light, target] = [await middle('c2-tour .spotlight'), await middle(control)];
      return !!light && !!target && light.every((at, index) => Math.abs(at - target[index]) <= 2);
    })
    .toBe(true);
  await expect(tourPanel(page)).toBeInViewport({ ratio: 1 });
}

test('a new install has nothing new to be told', async ({ page }) => {
  await expect(page.locator('ntm-home .home__clock')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('noteme-news-seen') ?? 'null')))
    .toEqual(NEWS_IDS);
  await expect(newsSign(page)).toHaveCount(0);
  // Nor on the next new tab, with notes written since.
  await openBoard(page);
  await newNote(page);
  await page.keyboard.type('Milk');
  await page.goto('/');
  await homeSettled(page);
  await expect(newsSign(page)).toHaveCount(0);
});

test('an update puts a sign on Home, which opens what is new, once for every tab', async ({ page, context }) => {
  await expect(page.locator('ntm-home .home__clock')).toBeVisible();
  await updated(page);
  await expect(newsSign(page)).toBeVisible();
  await expect(page.locator('ntm-news-sign c2-indicator')).not.toHaveAttribute('invisible');
  // Quiet: nothing opens, nor takes the focus.
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await focusedTag(page)).toBe('body');
  const other = await context.newPage();
  await mockPhotoSources(other);
  await other.goto('/');
  await expect(newsSign(other)).toBeVisible();

  await page.bringToFront();
  await newsSign(page).focus();
  await page.keyboard.press('Enter');
  await expect(newsPanel(page)).toBeVisible();
  const { title, text } = NEWS_TEXTS[NEWS[0].id].en;
  await expect(news(page).getByRole('heading', { name: title })).toBeVisible();
  await expect(news(page).getByText(text)).toBeVisible();
  await expect(news(page).getByRole('listitem')).toHaveCount(Math.min(NEWS.length, NEWS_SHOWN));
  await expect(newsSign(other)).toHaveCount(0);
  await other.close();

  // Closed, the focus is back on the sign, which has nothing more to say; the next new tab has none.
  await page.keyboard.press('Escape');
  await expect(newsPanel(page)).toBeHidden();
  await expect(newsSign(page)).toBeFocused();
  await expect(page.locator('ntm-news-sign c2-indicator')).toHaveAttribute('invisible');
  await page.reload();
  await homeSettled(page);
  await expect(newsSign(page)).toHaveCount(0);
});

test('What’s new lists only what came since it was last seen, and the latest again from Settings', async ({ page }) => {
  await updated(page, 'undo-bell');
  await newsSign(page).click();
  await expect(news(page).getByRole('listitem')).toHaveCount(1);
  await expect(news(page).getByRole('heading', { name: NEWS_TEXTS['undo-bell'].en.title })).toBeVisible();
  await news(page).getByRole('button', { name: 'Close' }).click();

  await page.goto('/#/?settings=1');
  const again = page.locator('ntm-settings-panel').getByRole('button', { name: 'See what’s new' });
  await again.click();
  await expect(news(page).getByRole('listitem')).toHaveCount(Math.min(NEWS.length, NEWS_SHOWN));
  // One Escape for each: the panel, then Settings.
  await page.keyboard.press('Escape');
  await expect(newsPanel(page)).toBeHidden();
  await expect(again).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(again).toBeHidden();
});

for (const width of [390, 1280]) {
  test(`Show me takes to the bell and explains it, at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await updated(page, 'undo-bell');
    // The sign has no row of its own: it is on the search's.
    await expect(newsSign(page)).toBeVisible();
    const middle = async (selector: string) => {
      const box = (await page.locator(selector).boundingBox())!;
      return box.y + box.height / 2;
    };
    expect(Math.abs((await middle('ntm-news-sign')) - (await middle('.home__search')))).toBeLessThan(3);
    await newsSign(page).click();
    await news(page)
      .getByRole('button', { name: /^Show me/ })
      .click();
    await expect(page.locator('ntm-board')).toBeVisible();
    const [first, second] = NEWS_TEXTS['undo-bell'].en.steps;
    await expect(tourStep(page, first[1])).toBeVisible();
    await expectShown(page, '.bell__button');
    // From the keyboard, which is in the tour: N does not start a note behind it.
    await page.keyboard.press('n');
    await page.keyboard.press('Enter');
    await expect(tourStep(page, second[1])).toBeVisible();
    await expect(tourPanel(page)).toContainText('2 of 2');
    await expectShown(page, '.bell__button');
    await expect(page.locator('ntm-note-card')).toHaveCount(0);
    await page.keyboard.press('Enter');
    await expect(tourPanel(page)).toBeHidden();
    // Home, which had the focus, is gone: it is on what was shown, which opens at once.
    await expect(bell(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(notifications(page)).toBeVisible();
  });
}

test('Show me points at the More menu where it is, or at the end of the header where it would be', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await updated(page, 'more-menu');
  await newsSign(page).click();
  await news(page)
    .getByRole('button', { name: /^Show me/ })
    .click();
  await expect(tourStep(page, NEWS_TEXTS['more-menu'].en.steps[0][1])).toBeVisible();
  await expectShown(page, '.navbar__more-button');
  // The window made wide, the header has it all again.
  await page.setViewportSize({ width: 1280, height: 800 });
  await expectShown(page, '.navbar__settings');
  await page.setViewportSize({ width: 390, height: 800 });
  await expectShown(page, '.navbar__more-button');
  await page.keyboard.press('Escape');
  await expect(tourPanel(page)).toBeHidden();
});

for (const width of [390, 1280]) {
  test(`Show me from the board’s Settings closes them, and gives the focus back, at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await openBoard(page);
    const opener = page.locator(width === 390 ? '.navbar__more-button' : '.navbar__settings');
    if (width === 390) {
      await chooseMore(page, 'settings');
    } else {
      await opener.click();
    }
    await page.locator('ntm-settings-panel').getByRole('button', { name: 'See what’s new' }).click();
    await news(page)
      .getByRole('button', { name: `Show me: ${NEWS_TEXTS['undo-bell'].en.title}` })
      .click();
    await expect(page.locator('ntm-settings-panel').getByRole('dialog')).toBeHidden();
    await expectShown(page, '.bell__button');
    await page.keyboard.press('Escape');
    await expect(tourPanel(page)).toBeHidden();
    await expect(opener).toBeFocused();
    // Nothing is left of the dialogs over the board.
    await newNote(page);
  });
}

test('What’s new closes when the view behind it changes: no key pressed in it makes a note there', async ({ page }) => {
  await openBoard(page);
  await page.locator('.navbar__settings').click();
  const settings = page.locator('ntm-settings-panel');
  await settings.getByRole('button', { name: 'See what’s new' }).click();
  await expect(newsPanel(page)).toBeVisible();
  await page.goBack();
  await expect(settings.getByRole('dialog')).toBeHidden();
  await expect(newsPanel(page)).toBeHidden();
  // The board has the keyboard again.
  await newNote(page);
  await expect(page.locator('ntm-note-card')).toHaveCount(1);
});

test('What’s new stays open when another tab shows another workspace', async ({ page, context }) => {
  await page.evaluate(() => {
    const date = new Date().toISOString();
    const work = { id: 'work', name: 'Work', icon: 'work', color: 'blue', createdDate: date, modifiedDate: date };
    localStorage.setItem('noteme-dev:WORKSPACE__work', JSON.stringify(work));
  });
  await page.reload();
  await openBoard(page);
  await page.locator('.navbar__settings').click();
  await page.locator('ntm-settings-panel').getByRole('button', { name: 'See what’s new' }).click();
  await expect(newsPanel(page)).toBeVisible();
  const other = await context.newPage();
  await mockPhotoSources(other);
  await other.goto('/');
  await other.evaluate(() => localStorage.setItem('noteme-selected-workspace', 'work'));
  await expect(page).toHaveURL(/workspace=work/);
  await other.close();
  // Asked to close, it would still be fading out: what counts is whether it was.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(news(page)).toHaveJSProperty('open', true, { timeout: 1 });
  await expect(newsPanel(page)).toBeVisible();
  await expect(page).toHaveURL(/settings=1/);
});

test('a tour keeps its words until it is out of sight', async ({ page }) => {
  await updated(page, 'more-menu');
  await newsSign(page).click();
  await news(page)
    .getByRole('button', { name: /^Show me/ })
    .click();
  await expectShown(page, '.navbar__settings');
  // From the end of the tour on, what each frame shows, for longer than it takes to fade.
  const steps = await page.evaluate(async () => {
    const tour = document.querySelector('c2-tour')!;
    const ended = new Promise((resolve) => tour.addEventListener('hide', resolve, { once: true }));
    (tour as HTMLElement & { open: boolean }).open = false;
    await ended;
    const seen: number[] = [];
    const until = performance.now() + 150;
    while (performance.now() < until) {
      await new Promise(requestAnimationFrame);
      seen.push(tour.querySelectorAll('c2-tour-step').length);
    }
    return [...new Set(seen)];
  });
  expect(steps).toEqual([1]);
});

test('a tour ends when its view is left, and speaks Noteme’s language', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('noteme-settings', JSON.stringify({ language: 'fr' })));
  await updated(page, 'undo-bell');
  await page.locator('ntm-news-sign').getByRole('button', { name: 'Nouveautés' }).click();
  await page.getByRole('button', { name: /^Montrez-moi/ }).click();
  await expect(tourStep(page, NEWS_TEXTS['undo-bell'].fr.steps[0][1])).toBeVisible();
  await expect(tourPanel(page)).toContainText('1 sur 2');
  await expect(tourPanel(page).getByRole('button', { name: 'Suivant' })).toBeVisible();
  await expect(tourPanel(page).getByRole('button', { name: 'Passer' })).toBeVisible();
  await expect(tourPanel(page).getByRole('button', { name: 'Fermer la visite' })).toBeVisible();
  await page.goBack();
  await expect(page.locator('ntm-home')).toBeVisible();
  await expect(tourPanel(page)).toBeHidden();
});

const PICTURE = '0b6f7f5e-2f8e-4a4f-9d55-6f1c1a4e2b10';

/** A note of every kind, one of them with a picture and one archived, a workspace and a plan. */
const seedEveryKind = (page: Page) =>
  page.evaluate(
    async ([samples, picture]) => {
      const put = (key: string, value: unknown) => localStorage.setItem(`noteme-dev:${key}`, JSON.stringify(value));
      const at = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
      const notes: SampleNote[] = [
        ['note', 'ntm-text-note-element', 'markdown', '', `The lake\n![Lake](noteme-image:${picture})`],
        ['archived', 'ntm-text-note-element', 'markdown', '', 'An old idea'],
        ...samples,
      ];
      const ids = notes.map(([id]) => id);
      put('_ART_BOARD_ITEM__IDS', ids);
      put(
        '_ART_BOARD__ART_BOARD_ITEM_IDS__defaultArtBoard',
        ids.filter((id) => id !== 'archived'),
      );
      notes.forEach(([id, extensionId, dataType, title, data], order) => {
        put(`ART_BOARD_ITEM__${id}`, {
          id,
          extensionId,
          ...(id === 'archived' ? { archivedDate: at(5) } : { boardId: 'defaultArtBoard' }),
          ...(id === 'list' ? { starred: true, starredDate: at(5) } : {}),
          colorIndex: 0,
          properties: {},
          gridPosition: { order, rows: 10, screenColumns: { Large: 3, Medium: 3, Small: 3, XSmall: 1 } },
          modifiedDate: at(order + 1),
        });
        put(`ITEM_DATA__${id}`, {
          id,
          data,
          dataType,
          empty: false,
          properties: { title, ...(id === 'page' ? { tags: ['travel'] } : {}) },
          createdDate: at(order + 1),
          modifiedDate: at(order + 1),
        });
      });
      put('WORKSPACE__work', {
        id: 'work',
        name: 'Work',
        icon: 'work',
        color: 'blue',
        createdDate: at(1),
        modifiedDate: at(1),
      });
      put('PLAN__ITEMS', { items: [{ id: 'plan', title: 'Dentist', date: '2030-02-01' }] });
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 24;
      const blob = await new Promise<Blob>((resolve) => canvas.toBlob((made) => resolve(made!), 'image/png'));
      await new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('noteme-images', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('images', { keyPath: 'id' });
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const write = open.result.transaction('images', 'readwrite');
          write.objectStore('images').put({ id: picture, blob, created: Date.now() });
          write.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      });
    },
    [SAMPLES, PICTURE] as const,
  );

/** The records of the notes, workspaces and plans, as they are stored: what a restore may change. */
const noteRecords = (page: Page) =>
  page.evaluate(() =>
    Object.entries(localStorage)
      .filter(([key]) => /^noteme-dev:(ART_BOARD_ITEM|ITEM_DATA|_ART|WORKSPACE|PLAN)/.test(key))
      .sort()
      .map((entry) => entry.join(' ')),
  );

/** As on a computer where Noteme was just installed. */
async function emptyProfile(page: Page): Promise<void> {
  await page.goto('about:blank');
  await page.goto('/');
  await page.evaluate(async () => {
    localStorage.clear();
    await new Promise((resolve) => {
      const gone = indexedDB.deleteDatabase('noteme-images');
      gone.onsuccess = gone.onblocked = resolve;
    });
  });
  await page.reload();
}

test('a backup brings notes of every kind back on another computer, with their pictures, once', async ({ page }) => {
  await seedEveryKind(page);
  await page.evaluate(() => localStorage.setItem('noteme-settings', JSON.stringify({ theme: 'dark', sync: false })));
  await page.reload();
  /** The editor in each tile, in the board's order. */
  const editors = () =>
    tiles(page).evaluateAll((all) =>
      all.map(
        (tile) => tile.querySelector('c2-notepad, c2-todo-list, c2-spreadsheet, c2-table')?.localName ?? 'preview',
      ),
    );
  await openBoard(page);
  await expect.poll(async () => new Set(await editors()).size).toBe(5);
  const order = await editors();
  const file = await saveBackup(page);
  const panel = page.locator('ntm-backup-panel');
  await expect(panel.locator('c2-banner')).toContainText('in your downloads, with 6 notes, 1 paper, and 1 picture');

  await emptyProfile(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await pickBackup(page, file);
  await expect(panel.getByRole('heading', { name: /^Backup of / })).toBeVisible();
  await expect(panel).toContainText('The file has 6 notes, 1 paper, 1 picture, 1 plan, and 1 workspace.');
  await expect(panel).toContainText('Your settings will come back too.');
  // Nothing is written before the user says so.
  expect(await noteRecords(page)).toEqual([]);
  await panel.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(panel.locator('c2-banner')).toContainText('Restored: 6 notes, 1 paper, 1 picture, and 1 plan.');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  // Whether this computer syncs is its own choice.
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('noteme-settings')!).sync)).toBe(true);

  const restored = await noteRecords(page);
  await pickBackup(page, file);
  await expect(panel).toContainText('Nothing to restore: all of it is already here.');
  await expect(panel.getByRole('button', { name: 'Restore', exact: true })).toHaveCount(0);
  await panel.getByRole('button', { name: 'Close' }).click();
  expect(await noteRecords(page)).toEqual(restored);

  await page.keyboard.press('Escape');
  await expect(page).not.toHaveURL(/settings=1/);
  await openBoard(page);
  await expect(tiles(page)).toHaveCount(6);
  // In the same places, and the picture is drawn from the file.
  await expect.poll(editors).toEqual(order);
  await expect(page.locator('c2-notepad img')).toHaveJSProperty('naturalWidth', 24);
  for (const text of ['Trip plan', 'People']) {
    await expect(tiles(page).filter({ hasText: text })).toHaveCount(1);
  }
  await page.goto('/#/main-board?view=archive');
  await expect(archiveRows(page)).toHaveCount(1);
  await expect(archiveRows(page)).toContainText('An old idea');
});

test('what a restore changes is said before and after: a workspace, a paper, a note no longer shown', async ({
  page,
}) => {
  await seedEveryKind(page);
  // A vocabulary note of 2.x, kept though nothing shows it.
  const put = (key: string, change: object) =>
    page.evaluate(
      ([key, change]) => {
        const was = JSON.parse(localStorage.getItem(`noteme-dev:${key}`) ?? '{}');
        localStorage.setItem(`noteme-dev:${key}`, JSON.stringify({ ...was, ...change }));
      },
      [key, change] as const,
    );
  const before = '2024-01-01T00:00:00.000Z';
  await put('ART_BOARD_ITEM__vocab', { id: 'vocab', extensionId: 'vocab', properties: {}, modifiedDate: before });
  await put('ITEM_DATA__vocab', { id: 'vocab', dataType: 'json', data: { a: 1 }, empty: false, modifiedDate: before });
  await page.reload();
  const file = await saveBackup(page);
  const panel = page.locator('ntm-backup-panel');

  await put('WORKSPACE__work', { name: 'Office', modifiedDate: before });
  await put('ITEM_DATA__page', { data: 'Older words', modifiedDate: before });
  await page.evaluate(() => {
    localStorage.removeItem('noteme-dev:ART_BOARD_ITEM__vocab');
    localStorage.removeItem('noteme-dev:ITEM_DATA__vocab');
  });
  await page.reload();
  await pickBackup(page, file);
  await expect(panel.locator('.backup__plan li')).toHaveText([
    '1 note of a kind Noteme no longer shows will be kept too.',
    '1 workspace will get its newer name, icon and colour.',
    /^1 note differs here and in the file/,
    '6 notes are already here.',
  ]);
  await panel.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(panel.locator('c2-banner')).toContainText('Restored: 1 paper. 1 other version of a note is in');
  expect((await noteRecords(page)).find((record) => record.includes('WORKSPACE__work'))).toContain('"name":"Work"');
});

test('restoring over a note written in since keeps it, and its other version goes to the Archive', async ({ page }) => {
  await openBoard(page);
  await newNote(page);
  await page.keyboard.type('Milk and eggs');
  await expect
    .poll(async () => (await noteRecords(page)).some((record) => record.includes('Milk and eggs')))
    .toBe(true);
  const file = await saveBackup(page);
  const panel = page.locator('ntm-backup-panel');

  const note = await page.evaluate(() =>
    Object.keys(localStorage).find((name) => name.startsWith('noteme-dev:ITEM_DATA__'))!,
  );
  // Newer here: it stays, on the board behind Settings too.
  const write = (data: string, hours: number) =>
    page.evaluate(
      ([key, data, hours]) => {
        const modifiedDate = new Date(Date.now() + hours * 3_600_000).toISOString();
        const note = { ...JSON.parse(localStorage.getItem(key)!), data, modifiedDate };
        localStorage.setItem(key, JSON.stringify(note));
      },
      [note, data, hours] as const,
    );
  await write('Bread', 1);
  await page.reload();
  await pickBackup(page, file);
  await expect(panel).toContainText('1 note is newer here and stays as it is.');
  // The words of the file are not here: it does not say they are, and offers them.
  await expect(panel).not.toContainText('Nothing to restore');
  await expect(panel.getByRole('button', { name: 'Restore', exact: true })).toHaveCount(0);
  await panel.getByRole('switch', { name: 'Keep the older versions too' }).click();
  await expect(panel).toContainText('1 note differs here and in the file');
  await panel.getByRole('button', { name: 'Restore', exact: true }).scrollIntoViewIfNeeded();
  await shot(page, 'backup-older');
  await panel.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(panel.locator('c2-banner')).toContainText('1 other version of a note is in the Archive.');
  // Once.
  await pickBackup(page, file);
  await expect(panel).toContainText('1 note is newer here and stays as it is.');
  await expect(panel.getByRole('switch')).toHaveCount(0);

  // Older here, but not what the backup was written from as far as anyone can tell: both are kept.
  await write('Something else', -2);
  await page.reload();
  await pickBackup(page, file);
  await expect(panel).toContainText('1 note differs here and in the file');
  await panel.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(panel.locator('c2-banner')).toContainText('1 other version of a note is in the Archive.');
  await page.keyboard.press('Escape');
  await expect(page).not.toHaveURL(/settings=1/);
  await openBoard(page);
  await expect(page.locator('ntm-note-card')).toHaveCount(1);
  await expect(notepadSurface(card(page))).toHaveText('Milk and eggs');
  await page.goto('/#/main-board?view=archive');
  await expect(archiveRows(page)).toHaveCount(2);
  await expect(archiveRows(page).filter({ hasText: 'Something else' })).toHaveCount(1);
  await expect(archiveRows(page).filter({ hasText: 'Milk and eggs' })).toHaveCount(1);
});

test('a file that is damaged, cut short, newer or no backup at all says so, and changes nothing by itself', async ({
  page,
}) => {
  await seedEveryKind(page);
  await page.reload();
  const file = await saveBackup(page);
  const lines = gunzipSync(file).toString('utf8').trimEnd().split('\n');
  await emptyProfile(page);
  const refused = async (text: string | Buffer, why: string) => {
    const panel = await pickBackup(page, Buffer.from(text as string));
    await expect(panel.locator('c2-banner')).toContainText(why);
    await expect(panel.getByRole('button', { name: 'Restore', exact: true })).toHaveCount(0);
  };
  await refused('%PDF-1.7', 'It is not a Noteme backup');
  await refused(file.subarray(0, 10), 'It is not a Noteme backup');
  await refused(
    [lines[0].replace('"version":1', '"version":2'), ...lines.slice(1)].join('\n'),
    'A newer version of Noteme made it.',
  );
  expect(await noteRecords(page)).toEqual([]);

  // One bad record, and the last ones cut off: the rest can be restored.
  const damaged = lines
    .slice(0, -1)
    .map((line) => (line.includes('"id":"flow"') ? line.slice(0, 40) : line))
    .join('\n');
  const panel = await pickBackup(page, Buffer.from(damaged));
  await expect(panel.locator('c2-banner')).toContainText('The file is incomplete');
  await expect(panel.locator('c2-banner')).toContainText('A part of the file is damaged and is left out.');
  await panel.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(panel.locator('c2-banner')).toContainText('Restored: 5 notes, 1 paper, 1 picture, and 1 plan.');
});

test('a restore the storage has no room for says what is missing, and is completed later', async ({ page }) => {
  await seedEveryKind(page);
  await page.reload();
  const file = await saveBackup(page);
  await emptyProfile(page);
  // Room for three notes.
  await openBackup(page);
  await page.evaluate(() => {
    const set = Storage.prototype.setItem;
    let left = 3;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('noteme-dev:ITEM_DATA__') && left-- <= 0) {
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      }
      set.call(this, key, value);
    };
  });
  const panel = await restoreBackup(page, file);
  const banner = panel.locator('c2-banner');
  await expect(banner).toContainText('Could not be saved: 4 notes.');
  await expect(banner).toContainText('There is no room left on this computer.');
  const ids = (records: string[], prefix: string) =>
    records.flatMap((record) => new RegExp(`^noteme-dev:${prefix}__([\\w-]+) `).exec(record)?.[1] ?? []);
  const records = await noteRecords(page);
  expect(ids(records, 'ART_BOARD_ITEM')).toHaveLength(3);
  expect(ids(records, 'ITEM_DATA')).toEqual(ids(records, 'ART_BOARD_ITEM'));

  // Room again, in a new tab: the same file brings what is missing.
  await page.reload();
  await restoreBackup(page, file);
  await expect(banner).toContainText('Restored: ');
  await expect.poll(async () => ids(await noteRecords(page), 'ART_BOARD_ITEM')).toHaveLength(7);
});

test('a backup has the words that could not be saved yet', async ({ page, errors }) => {
  await openBoard(page);
  await newNote(page);
  await page.evaluate(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('noteme-dev:ITEM_DATA__')) {
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      }
      set.call(this, key, value);
    };
  });
  await page.keyboard.type('Only on screen');
  await expect.poll(() => errors.length).toBeGreaterThan(0);
  // Settings over the board: this tab is the only one that has them.
  await page.evaluate(() => (location.hash = '#/main-board?settings=1'));
  const file = await saveBackup(page);
  expect(gunzipSync(file).toString('utf8')).toContain('Only on screen');
  expect(errors.filter((error) => !error.includes('quota'))).toEqual([]);
  errors.length = 0;
});
