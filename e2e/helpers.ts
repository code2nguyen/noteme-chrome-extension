import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Screenshots land next to the test results, named after the step they verify. */
export async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: `test-results/screenshots/${name}.png` });
}

export function card(page: Page, index = 0): Locator {
  return page.locator('ntm-note-card').nth(index);
}

/** The ProseMirror surface inside a c2-notepad (Playwright CSS pierces open shadow roots). */
export function notepadSurface(note: Locator): Locator {
  return note.locator('c2-notepad .ProseMirror');
}

/** The ProseMirror surface of the page being edited. */
export function pageSurface(page: Page): Locator {
  return page.locator('ntm-page-view c2-page-editor .ProseMirror');
}

/** The cards on the board (notes and pages), in board order. */
export function tiles(page: Page): Locator {
  return page.locator('c2-masonry-item');
}

/** The rows of the Archive's list, in the order it shows them. */
export function archiveRows(page: Page): Locator {
  return page.locator('ntm-archive-view c2-list-item.archive__row');
}

/** The Archive's preview of the row picked. */
export function archivePreview(page: Page): Locator {
  return page.locator('ntm-archive-view .archive__preview');
}

/** The message on screen (hidden, not gone, once its time is up). */
export function toast(page: Page): Locator {
  return page.locator('ntm-toast c2-toast');
}

/** The bell of the board's header, and the messages it lists. */
export function bell(page: Page): Locator {
  return page.locator('ntm-bell').getByRole('button', { name: /^Notifications/ });
}
export function notifications(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Notifications' });
}

/** Undo the last thing done that can be, from the bell. */
export async function undo(page: Page): Promise<void> {
  await bell(page).click();
  await notifications(page).getByRole('button', { name: 'Undo' }).first().click();
}

/** Choose what a narrow window's header has folded into its More menu. */
export async function chooseMore(page: Page, value: string): Promise<void> {
  await page.locator('.navbar__more-button').click();
  await page.locator(`.navbar__more c2-menu-item[value="${value}"]`).click();
}

/** Go from Home to the board (a reload of the board stays on the board). */
export async function openBoard(page: Page): Promise<void> {
  const notes = page.locator('ntm-home .home__link', { hasText: 'Notes' });
  const board = page.locator('ntm-board');
  await expect(notes.or(board)).toBeVisible();
  if (await notes.isVisible()) {
    await notes.click();
  }
  await expect(board).toBeVisible();
}

const photo = readFileSync(join(import.meta.dirname, '..', 'src', 'assets', 'bg', 'bg-3.avif'));

/** A Commons search answer: four usable photos, and a portrait, a small and an SVG file that must be skipped. */
export const commonsSearch = JSON.parse(
  readFileSync(join(import.meta.dirname, 'fixtures', 'commons-search.json'), 'utf8'),
);
export const commonsCredits = [
  'Photo by Jane Doe · CC BY-SA 4.0',
  'Photo by Peter & Anna Smith · CC BY 3.0',
  'Wikimedia Commons · Public domain',
  'Photo by Lena Berg · CC BY-SA 4.0',
];

export interface PhotoRequests {
  searches: string[];
  images: number;
  /** The image URLs requested, in order. */
  imageUrls: string[];
}

// Commons answers both with CORS headers, which the app's fetch needs.
const cors = { 'access-control-allow-origin': '*' };

/**
 * Commons is a third-party service (and unreachable from CI sandboxes): answer its search API with a recorded answer and
 * its images with a local photo, or fail both (`offline`) to check the fallback to the bundled photos. Returns what was
 * requested.
 */
export async function mockPhotoSources(
  target: Page | BrowserContext,
  { offline = false } = {},
): Promise<PhotoRequests> {
  const requests: PhotoRequests = { searches: [], images: 0, imageUrls: [] };
  await target.route(/^https:\/\/commons\.wikimedia\.org\/w\/api\.php/, (route) => {
    requests.searches.push(new URL(route.request().url()).searchParams.get('gsrsearch') ?? '');
    return offline ? route.abort('internetdisconnected') : route.fulfill({ json: commonsSearch, headers: cors });
  });
  await target.route(/^https:\/\/upload\.wikimedia\.org\//, (route) => {
    requests.images += 1;
    requests.imageUrls.push(route.request().url());
    return offline
      ? route.abort('internetdisconnected')
      : route.fulfill({ body: photo, contentType: 'image/avif', headers: cors });
  });
  return requests;
}

/** The background state the app keeps: the photo on screen and the ones downloaded ahead. */
export function backgroundState(page: Page): Promise<{
  current: { id: string; theme: string; url: string; bundled?: boolean } | null;
  queue: { id: string; theme: string; url: string }[];
}> {
  return page.evaluate(() => JSON.parse(localStorage.getItem('noteme-background') ?? '{"current":null,"queue":[]}'));
}

/** The tag of the element holding focus, through shadow roots' hosts. */
export function focusedTag(page: Page): Promise<string | undefined> {
  return page.evaluate(() => document.activeElement?.localName);
}

/** New, clicked, writes a note; the other kinds are in the menu that opens with the mouse resting on it. */
async function chooseNew(page: Page, value: 'note' | 'page'): Promise<void> {
  if (value === 'note') {
    await page.locator('.navbar__new-button').click();
    return;
  }
  // Away first: just after a click on New, its menu waits for the pointer to leave and come back.
  await page.mouse.move(0, 400);
  await page.locator('.navbar__new-button').hover();
  await page.locator(`.navbar__new c2-menu-item[value="${value}"]`).click();
}

export async function newNote(page: Page): Promise<Locator> {
  const before = await page.locator('ntm-note-card').count();
  await chooseNew(page, 'note');
  await expect(page.locator('ntm-note-card')).toHaveCount(before + 1);
  // New notes go first, and take focus so the user can type right away.
  const note = card(page, 0);
  await expect.poll(() => focusedTag(page)).toBe('c2-notepad');
  return note;
}

/** New → Page: the page opens full screen with its title open and focused. */
export async function newPage(page: Page): Promise<void> {
  await chooseNew(page, 'page');
  await expect(page).toHaveURL(/#\/page\/[\w-]+\?new=1$/);
  await expect.poll(() => focusedTag(page)).toBe('c2-inline-edit');
}

/** Make the photo on screen two days old, so the next tab is a new day and gets the next photo. */
export function nextDay(page: Page): Promise<void> {
  return page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('noteme-background') ?? '{}');
    localStorage.setItem('noteme-background', JSON.stringify({ ...state, shownAt: Date.now() - 2 * 86_400_000 }));
  });
}

/** Settings › Backup, opened over the page shown. */
export async function openBackup(page: Page): Promise<Locator> {
  const panel = page.locator('ntm-backup-panel');
  // By the URL: a sheet that is closing is still there for a moment.
  if (!/settings=1/.test(page.url())) {
    await page.goto(page.url().split('#')[0] + '#/?settings=1');
  }
  await expect(panel.getByRole('heading', { name: 'Backup', exact: true })).toBeVisible();
  return panel;
}

/** Save a backup from Settings, and return the file. */
export async function saveBackup(page: Page): Promise<Buffer> {
  const panel = await openBackup(page);
  const downloaded = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Save a backup' }).click();
  const download = await downloaded;
  expect(download.suggestedFilename()).toMatch(/^noteme-backup-\d{4}-\d{2}-\d{2}\.jsonl\.gz$/);
  return readFileSync(await download.path());
}

/** Choose a file to restore, in Settings › Backup. */
export async function pickBackup(page: Page, buffer: Buffer): Promise<Locator> {
  const panel = await openBackup(page);
  const asked = page.waitForEvent('filechooser');
  await panel.getByRole('button', { name: /^Restore from a backup/ }).click();
  await (await asked).setFiles({ name: 'noteme-backup.jsonl.gz', mimeType: 'application/gzip', buffer });
  return panel;
}

/** Choose a file and restore it: the answer is in the panel. */
export async function restoreBackup(page: Page, buffer: Buffer): Promise<Locator> {
  const panel = await pickBackup(page, buffer);
  await panel.getByRole('button', { name: 'Restore', exact: true }).click();
  return panel;
}
