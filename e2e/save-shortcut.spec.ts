import { expect, type Locator, type Page, test as base } from '@playwright/test';
import { bell, newNote, newPage, notepadSurface, notifications, openBoard, pageSurface, toast } from './helpers';

// Ctrl+S (⌘S) over the production build served as a web page, its storage being localStorage (DevStorageApi).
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

test.beforeEach(async ({ page }) => {
  // Last to hear each key: whether the browser would still open its "Save page" window.
  await page.addInitScript(() => {
    const presses: boolean[] = [];
    Object.assign(window, { presses });
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 's' && (event.ctrlKey || event.metaKey)) {
          setTimeout(() => presses.push(event.defaultPrevented));
        }
      },
      { capture: true },
    );
  });
  await page.goto('/');
});

/** Every note as stored: its words and its title. */
const stored = (page: Page) =>
  page.evaluate(() =>
    Object.keys(localStorage)
      .filter((key) => key.includes('ITEM_DATA__'))
      .map((key) => localStorage.getItem(key))
      .join('\n'),
  );

/** Presses Ctrl+S: Chrome's window stays away, "Saved" is on screen, and `words` are stored by then. */
async function save(page: Page, ...words: string[]): Promise<void> {
  // The message of the save before has its own time: this one's is another card.
  await page.evaluate(() => document.querySelector('ntm-toast c2-toast')?.setAttribute('data-before', ''));
  await page.keyboard.press('ControlOrMeta+s');
  await expect(page.locator('ntm-toast c2-toast:not([data-before])')).toHaveAttribute('message', 'Saved');
  await expect(toast(page)).toBeVisible();
  const all = await stored(page);
  for (const word of words) expect(all).toContain(word);
  const presses = await page.evaluate(() => (window as unknown as { presses: boolean[] }).presses);
  expect(presses.length).toBeGreaterThan(0);
  expect(presses).not.toContain(false);
}

/** Types `words` with the caret before the last one, saves, and writes on in the same place. */
async function saveInTheMiddle(page: Page, field: Locator): Promise<void> {
  await expect(field).toBeFocused();
  await page.keyboard.type('Trip Hue');
  for (let step = 0; step < 3; step++) await page.keyboard.press('ArrowLeft');
  await save(page, 'Trip Hue');
  await expect(field).toBeFocused();
  // "n", "p" and "s" make a new note when the keyboard is on no field.
  await page.keyboard.type('nps ');
  await expect(field).toHaveValue('Trip nps Hue');
  await save(page, 'Trip nps Hue');
}

test('Ctrl+S in a note', async ({ page }) => {
  await openBoard(page);
  const note = await newNote(page);
  await page.keyboard.type('Buy milk');
  await save(page, 'Buy milk');
  await page.keyboard.type(' and eggs');
  await expect(notepadSurface(note)).toHaveText('Buy milk and eggs');
  await save(page, 'Buy milk and eggs');
  // It answers a key: nothing to look at again under the bell.
  await bell(page).click();
  await expect(notifications(page).getByText('Saved')).toHaveCount(0);
});

test('Ctrl+S in a paper: its title, its tags and its text', async ({ page }) => {
  await openBoard(page);
  await newPage(page);
  await saveInTheMiddle(page, page.locator('ntm-page-view c2-page-editor c2-inline-edit').getByRole('textbox'));
  await page.keyboard.press('Enter');
  await expect(pageSurface(page)).toBeFocused();
  await page.keyboard.type('Pack the bags');
  await save(page, 'Pack the bags', 'Trip nps Hue');
  await page.locator('ntm-tags-field c2-inline-edit').click();
  await page.keyboard.type('travel');
  await save(page, '["travel"]');
  await page.keyboard.type('s');
  await save(page, '["travels"]');
});

test('Ctrl+S in a flow: its title and a box', async ({ page }) => {
  await openBoard(page);
  await page.keyboard.press('f');
  await expect(page).toHaveURL(/#\/flow\//);
  await saveInTheMiddle(
    page,
    page
      .locator('ntm-flow-view c2-inline-edit.flow-bar__title, ntm-flow-view c2-inline-edit')
      .first()
      .getByRole('textbox'),
  );
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Add a box' }).first().click();
  const editor = page.locator('c2-flow .label-editor');
  await expect(editor).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a');
  await saveInTheMiddle(page, editor);
  await page.keyboard.press('Enter');
  await expect(page.locator('c2-flow .node')).toHaveCount(1);
});

test('Ctrl+S while naming an arrow goes on in the same one, whichever is selected', async ({ page }) => {
  await openBoard(page);
  await page.keyboard.press('f');
  await expect(page).toHaveURL(/#\/flow\//);
  // Three boxes in a row, joined by two arrows.
  for (const name of ['One', 'Two', 'Three']) {
    await page.getByRole('button', { name: 'Add a box' }).first().click();
    await expect(page.locator('c2-flow .label-editor')).toBeFocused();
    await page.keyboard.type(name);
    await page.keyboard.press('Enter');
    await expect(page.locator(`c2-flow .node[aria-label^="${name},"]`)).toBeFocused();
  }
  const arrows = page.locator('c2-flow .edge-hit');
  await expect(arrows).toHaveCount(2);
  const editor = page.locator('c2-flow .label-editor--edge');
  await arrows.nth(0).click({ force: true });
  // Its own menu opens the second arrow's name, and leaves the first one selected.
  await arrows.nth(1).click({ button: 'right', force: true });
  await page.locator('c2-flow c2-menu-item[value="flow:edit-label"]').click();
  await saveInTheMiddle(page, editor);
  await page.keyboard.press('Enter');
  await expect(page.locator('c2-flow .edge-label')).toHaveText(['Trip nps Hue']);
});

test('Ctrl+S leaves the text as it is being typed: spaces at its end, an emptied name, an open formula', async ({
  page,
}) => {
  await openBoard(page);
  await page.keyboard.press('t');
  const list = page.locator('ntm-todo-card c2-todo-list');
  await expect(list.locator('c2-inline-edit').getByRole('textbox')).toBeFocused();
  await page.keyboard.press('Enter');
  await list.getByRole('textbox', { name: 'New task' }).click();
  await page.keyboard.type('Passport');
  await page.keyboard.press('Enter');
  await list.locator('.task .mark').focus();
  await page.keyboard.press('F2');
  const task = list.locator('.label-input');
  await expect(task).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Buy milk ');
  await save(page, 'Buy milk');
  await page.keyboard.type('and eggs');
  await expect(task).toHaveValue('Buy milk and eggs');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Backspace');
  await save(page, 'Buy milk');
  await expect(task).toHaveValue('');
  await page.keyboard.type('Rice');
  await page.keyboard.press('Enter');
  await expect(list.locator('.task .label')).toHaveText('Rice');

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('s');
  const sheet = page.locator('ntm-sheet-card c2-spreadsheet');
  await sheet.locator('#cell-A1').click();
  await page.keyboard.type('2');
  await page.keyboard.press('Enter');
  await page.keyboard.type('=SUM(A1:A1');
  await save(page, '=SUM(A1:A1)');
  await page.keyboard.type(')');
  await expect(sheet.locator('#cell-A2 input')).toHaveValue('=SUM(A1:A1)');
  await page.keyboard.press('Enter');
  await expect(sheet.locator('#cell-A2')).toHaveText('2');
});

test('Ctrl+S while writing the address of a link keeps it, and the keyboard in it', async ({ page }) => {
  await openBoard(page);
  await newPage(page);
  await page.keyboard.press('Enter');
  await page.keyboard.type('Hue');
  await pageSurface(page).getByText('Hue').dblclick();
  // The bar comes out over what is selected.
  await page.locator('c2-page-editor .tool[aria-label="Link"]').click();
  const address = page.locator('c2-page-editor .link-input');
  await expect(address).toBeFocused();
  await page.keyboard.type('https://example.com');
  await save(page, 'Hue');
  await expect(address).toBeFocused();
  await expect(address).toHaveValue('https://example.com');
  await page.keyboard.press('Enter');
  await expect(pageSurface(page).locator('a')).toHaveAttribute('href', 'https://example.com');
});

test('Ctrl+S in a paper ends its "Saving…" at once', async ({ page }) => {
  await openBoard(page);
  await newPage(page);
  await page.keyboard.press('Enter');
  await page.keyboard.type('Hue');
  await expect(page.locator('.page-bar__status')).toHaveText(/Saving/);
  await save(page, 'Hue');
  expect(await page.locator('.page-bar__status').textContent()).toContain('Saved');
});

test('Ctrl+S in a to-do list: its title, a new task and a task being changed', async ({ page }) => {
  await openBoard(page);
  await page.keyboard.press('t');
  const list = page.locator('ntm-todo-card c2-todo-list');
  await saveInTheMiddle(page, list.locator('c2-inline-edit').getByRole('textbox'));
  await page.keyboard.press('Enter');
  const add = list.getByRole('textbox', { name: 'New task' });
  await add.click();
  await page.keyboard.type('Passport');
  await save(page, 'Passport');
  await expect(add).toHaveValue('');
  await expect(add).toBeFocused();
  await expect(list.locator('.task')).toHaveCount(1);

  await list.locator('.task .mark').focus();
  await page.keyboard.press('F2');
  await page.keyboard.press('ControlOrMeta+a');
  await saveInTheMiddle(page, list.locator('.label-input'));
  // Its note is the second field of the same editor.
  await list.locator('.note-input').click();
  await page.keyboard.type('In the drawer');
  await save(page, 'In the drawer');
  await expect(list.locator('.note-input')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(list.locator('.task')).toHaveCount(1);
  await expect(list.locator('.task')).toContainText('Trip nps Hue');
});

test('Ctrl+S in a sheet: its title, a column and a cell', async ({ page }) => {
  await openBoard(page);
  await page.keyboard.press('s');
  const card = page.locator('ntm-sheet-card');
  await saveInTheMiddle(page, card.getByRole('textbox', { name: 'Sheet title' }));
  // A new sheet still asks for its first column once its title is done.
  await page.keyboard.press('Enter');
  await saveInTheMiddle(page, card.getByRole('textbox', { name: 'Name of column A' }));
  await page.keyboard.press('Enter');
  await card.locator('c2-spreadsheet #cell-B2').click();
  await page.keyboard.type('Trip Hue');
  await save(page, 'Trip Hue');
  await page.keyboard.type(' nps');
  await save(page, 'Trip Hue nps');
  await expect(card.locator('c2-spreadsheet #cell-B2 input')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(card.locator('c2-spreadsheet #cell-B2')).toHaveText('Trip Hue nps');
  await expect(card).toHaveCount(1);
});

test('Ctrl+S in a table: its title, a column and a cell', async ({ page }) => {
  await openBoard(page);
  await page.keyboard.press('b');
  const card = page.locator('ntm-table-card');
  await saveInTheMiddle(page, card.getByRole('textbox', { name: 'Table title' }));
  await page.keyboard.press('Enter');
  const header = card.getByRole('columnheader').first();
  await header.locator('c2-inline-edit').click();
  await page.keyboard.press('ControlOrMeta+a');
  await saveInTheMiddle(page, header.getByRole('textbox'));
  await page.keyboard.press('Enter');
  const cell = card.locator('c2-table').getByRole('gridcell').first();
  await cell.dblclick();
  await saveInTheMiddle(page, cell.getByRole('textbox'));
  await page.keyboard.press('Enter');
  await expect(cell).toHaveText('Trip nps Hue');
});

test('Ctrl+S with nothing to save, in the search, and when the storage is full', async ({ page, errors }) => {
  await openBoard(page);
  await save(page);
  await newNote(page);
  await page.evaluate(() => {
    const set = Storage.prototype.setItem;
    Object.assign(window, { free: () => (Storage.prototype.setItem = set) });
    Storage.prototype.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
  });
  await page.keyboard.type('Last words');
  await page.keyboard.press('ControlOrMeta+s');
  await expect(toast(page)).toHaveAttribute('message', /^Couldn’t save/);
  await page.evaluate(() => (window as unknown as { free: () => void }).free());
  // Logged, and the only error of the test.
  expect(errors.splice(0)).toEqual([expect.stringContaining('QuotaExceededError')]);
  // Nothing more is typed: the words left behind are saved all the same.
  await save(page, 'Last words');
  // The bell no longer says they are not.
  await bell(page).click();
  await expect(notifications(page)).toBeVisible();
  await expect(notifications(page).getByText('Couldn’t save')).toHaveCount(0);
  await page.keyboard.press('Escape');

  await expect(toast(page)).toBeHidden({ timeout: 10_000 });
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('Last');
  await page.evaluate(() => {
    const messages: string[] = [];
    Object.assign(window, { messages });
    new MutationObserver(() => {
      const card = document.querySelector('ntm-toast c2-toast');
      if (card && !card.hasAttribute('data-seen')) {
        card.setAttribute('data-seen', '');
        messages.push(card.getAttribute('message') ?? '');
      }
    }).observe(document.body, { childList: true, subtree: true });
    document.querySelector('ntm-toast c2-toast')?.setAttribute('data-seen', '');
  });
  await page.keyboard.press('ControlOrMeta+s');
  // One save waits for the other: once this one has answered, the search's has nothing more to say.
  await notepadSurface(page.locator('ntm-note-card').first()).click();
  await page.keyboard.press('ControlOrMeta+s');
  const messages = () => page.evaluate(() => (window as unknown as { messages: string[] }).messages);
  await expect.poll(messages).not.toEqual([]);
  expect(await messages()).toEqual(['Saved']);
  const presses = await page.evaluate(() => (window as unknown as { presses: boolean[] }).presses);
  expect(presses).not.toContain(false);
});
