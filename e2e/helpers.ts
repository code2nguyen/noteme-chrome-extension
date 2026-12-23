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

export interface AiStub {
  availability?: 'unavailable' | 'downloadable' | 'available';
  /** The languages the model reads; all of them unless given. */
  languages?: string[];
  summary?: string;
  tags?: string[];
  /** The first answers fail, this many times. */
  failures?: number;
  /** How long an answer takes, in milliseconds. */
  delay?: number;
}

/** What the page asked of the stubbed model. */
export interface AiCalls {
  created: string[];
  prompts: string[];
  destroyed: number;
  downloadsAborted: number;
  /** How often it was asked whether it is there. */
  asked: number;
}

/**
 * Chrome's built-in AI, stubbed: the model is several GB, and Playwright's Chromium has none. The answers are given,
 * and a model to download is there once its download was asked for. Runs before the page's own code, from its next load.
 */
export async function stubAi(target: Page | BrowserContext, stub: AiStub = {}): Promise<void> {
  await target.addInitScript((stub) => {
    let availability = stub.availability ?? 'available';
    let failures = stub.failures ?? 0;
    const calls = { created: [] as string[], prompts: [] as string[], destroyed: 0, downloadsAborted: 0, asked: 0 };
    const api = (name: string, answer: () => string) => ({
      availability: (options: { outputLanguage?: string; expectedOutputs?: { languages: string[] }[] }) => {
        calls.asked += 1;
        const language = options.outputLanguage ?? options.expectedOutputs?.[0].languages[0] ?? '';
        return Promise.resolve(stub.languages?.includes(language) === false ? 'unavailable' : availability);
      },
      create: async (options: { monitor?: (target: EventTarget) => void; signal?: AbortSignal }) => {
        calls.created.push(name);
        // Aborting it may abort the download, says the specification.
        options.signal?.addEventListener('abort', () => (calls.downloadsAborted += 1));
        const monitor = new EventTarget();
        options.monitor?.(monitor);
        const loaded = (part: number) =>
          monitor.dispatchEvent(new ProgressEvent('downloadprogress', { loaded: part, total: 1 }));
        if (availability === 'downloadable') {
          loaded(0.42);
          await new Promise((resolve) => ((window as unknown as { finishDownload: unknown }).finishDownload = resolve));
          availability = 'available';
        }
        loaded(1);
        const count = (text: string) => Promise.resolve(Math.ceil(text.length / 4));
        const ask = async (text: string) => {
          calls.prompts.push(text);
          await new Promise((resolve) => setTimeout(resolve, stub.delay ?? 0));
          if (failures-- > 0) throw new Error('model crashed');
          return answer();
        };
        return {
          inputQuota: 1000,
          contextWindow: 1256,
          contextUsage: 0,
          measureInputUsage: count,
          measureContextUsage: count,
          summarize: ask,
          prompt: ask,
          destroy: () => (calls.destroyed += 1),
        };
      },
    });
    const define = (name: string, value: unknown) =>
      Object.defineProperty(window, name, { value, configurable: true, writable: true });
    define(
      'Summarizer',
      api('Summarizer', () => stub.summary ?? ''),
    );
    define(
      'LanguageModel',
      api('LanguageModel', () => JSON.stringify({ tags: stub.tags ?? [] })),
    );
    define('aiCalls', calls);
  }, stub);
}

export function aiCalls(page: Page): Promise<AiCalls> {
  return page.evaluate(() => (window as unknown as { aiCalls: AiCalls }).aiCalls);
}
