import { type BrowserContext, chromium, type Page } from '@playwright/test';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { loadDemoIntoExtension } from './demo-data.ts';

/** The repository's root, and the built extension `npm run build` writes. */
export const ROOT = resolve(import.meta.dirname, '..');
export const EXTENSION = resolve(ROOT, 'dist', 'noteme-chrome-extension');

/** Stops with a hint when there is no build to load. */
export function requireBuild(): void {
  if (!existsSync(resolve(EXTENSION, 'manifest.json'))) {
    console.error('No build in dist/noteme-chrome-extension: run `npm run build` first (the npm scripts do).');
    process.exit(1);
  }
}

/**
 * Playwright's own full Chromium with the built extension installed, in `profile` (a folder kept between runs, or a
 * new one). Chrome itself no longer loads an unpacked extension from the command line, so it is never the user's
 * Chrome: their notes and their synced profile are never touched.
 */
export async function launchWithExtension(
  profile: string,
  options: Parameters<typeof chromium.launchPersistentContext>[1] = {},
): Promise<{ context: BrowserContext; app: string }> {
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    ...options,
    args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`, ...(options.args ?? [])],
  });
  // The extension's id, from its background worker's address: chrome-extension://<id>/background.js. URL's origin is
  // "null" for this scheme, so the id is read as its host.
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  return { context, app: `chrome-extension://${new URL(worker.url()).host}/index.html` };
}

/** Where a run's pieces go: showup/result/<YYYY-MM-DD>/ (ignored by git), made if needed. */
export function resultDir(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const dir = resolve(
    ROOT,
    'showup',
    'result',
    `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
  );
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** Waits for what a step expects to see, then a moment for animations to settle. */
export async function ready(page: Page, selector: string, settle = 600): Promise<void> {
  await page.locator(selector).first().waitFor({ state: 'visible', timeout: 20_000 });
  await page.waitForTimeout(settle);
}

/**
 * Waits until Home's photo is loaded, faded in and staying: a new profile first shows a bundled photo, then may swap in
 * the one of the day as soon as it is downloaded, so the same photo has to hold for a few seconds.
 */
export async function photoSettled(page: Page): Promise<string> {
  const shown = () =>
    page.evaluate(() => {
      const img = document.querySelector<HTMLImageElement>('img.home__photo');
      return img?.classList.contains('home__photo--shown') && img.complete && img.naturalWidth > 0 ? img.src : null;
    });
  const deadline = Date.now() + 30_000;
  let last: string | null = null;
  let steady = 0;
  while (Date.now() < deadline && steady < 3) {
    const src = await shown();
    steady = src && src === last ? steady + 1 : 0;
    last = src;
    await page.waitForTimeout(1000);
  }
  if (steady < 3) {
    throw new Error("Home's photo never settled: is the network up (Wikimedia Commons)?");
  }
  return last!;
}

/** Shoots Home once its photo has settled, again if the photo changed while it was being taken. */
export async function shootHome(page: Page, path: string): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const before = await photoSettled(page);
    await page.screenshot({ path });
    if ((await photoSettled(page)) === before) {
      return;
    }
  }
  throw new Error("Home's photo kept changing while it was shot.");
}

/**
 * A new browser with the extension and the demo loaded in `theme`, in a throwaway profile. `options` sets the window
 * (viewport, scale, video).
 */
export async function openDemo(
  theme: 'light' | 'dark',
  options: Parameters<typeof chromium.launchPersistentContext>[1] = {},
): Promise<{ context: BrowserContext; page: Page; app: string; opened: number }> {
  const { context, app } = await launchWithExtension(mkdtempSync(join(tmpdir(), 'noteme-showup-')), {
    headless: true,
    colorScheme: theme,
    // Home's quotes follow the browser's language: English, as the demo is.
    locale: 'en-US',
    ...options,
  });
  const page = await context.newPage();
  // When the page, and a video recorded of it, began.
  const opened = Date.now();
  await page.goto(app);
  await loadDemoIntoExtension(page, theme);
  await page.locator(`html[data-theme="${theme}"]`).waitFor({ state: 'attached' });
  return { context, page, app, opened };
}

/** Renders HTML pieces (showup/design.ts) to PNGs at their size. */
export async function renderPieces(pieces: { html: string; path: string; width: number; height: number }[]) {
  const browser = await chromium.launch({ channel: 'chromium' });
  const work = mkdtempSync(join(tmpdir(), 'noteme-design-'));
  try {
    for (const [i, piece] of pieces.entries()) {
      const page = await browser.newPage({ viewport: { width: piece.width, height: piece.height } });
      const file = join(work, `${i}.html`);
      writeFileSync(file, piece.html);
      await page.goto(pathToFileURL(file).href);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForLoadState('networkidle');
      await page.screenshot({ path: piece.path });
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
