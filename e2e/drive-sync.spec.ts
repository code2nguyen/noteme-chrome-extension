import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BrowserContext, chromium, expect, Page, test as base, Worker } from '@playwright/test';

import { archiveRows, card, mockPhotoSources, newNote, notepadSurface, openBoard } from './helpers';

// Two computers with the unpacked extension, each in a browser profile of its own, and one Google Drive.

const GOOGLE = 'https://www.googleapis.com';

/** Drive, as far as Noteme speaks to it. The background worker's requests go to it over HTTP. */
class FakeDrive {
  readonly files = new Map<string, { type: string; appProperties: Record<string, string>; content: Buffer }>();
  requests = 0;
  private readonly uploads: { id: string; type: string; appProperties: Record<string, string> }[] = [];
  private server!: Server;

  async start(): Promise<string> {
    this.server = createServer(async (request, response) => {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk as Buffer);
      const body = Buffer.concat(chunks);
      const answer = (status: number, content: unknown = '', headers: Record<string, string> = {}) => {
        response.writeHead(status, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': '*',
          'Access-Control-Allow-Headers': '*, Authorization',
          'Access-Control-Expose-Headers': 'Location, Range',
          ...headers,
        });
        response.end(Buffer.isBuffer(content) || typeof content === 'string' ? content : JSON.stringify(content));
      };
      if (request.method === 'OPTIONS') return answer(204);
      this.requests++;
      const url = new URL(request.url!, GOOGLE);
      const upload = url.searchParams.get('upload_id');
      if (upload) {
        const { id, ...file } = this.uploads[Number(upload)];
        this.files.set(id, { ...file, content: body });
        return answer(200, { id });
      }
      if (request.headers.authorization !== 'Bearer token') return answer(401);
      const id = /files\/([^/]+)$/.exec(url.pathname)?.[1];
      if (url.pathname.startsWith('/upload/')) {
        const { appProperties } = JSON.parse(body.toString()) as { appProperties: Record<string, string> };
        const type = String(request.headers['x-upload-content-type']);
        this.uploads.push({ id: id ?? `file-${this.uploads.length}`, type, appProperties });
        const session = `${GOOGLE}/upload/drive/v3/files?upload_id=${this.uploads.length - 1}`;
        return answer(200, {}, { Location: session });
      }
      if (id) {
        const file = this.files.get(id);
        if (!file) return answer(404, {});
        return url.searchParams.get('alt') === 'media'
          ? answer(200, file.content, { 'Content-Type': file.type })
          : answer(200, { ...this.describe(id), trashed: false });
      }
      const kind = /value='(\w+)'/.exec(url.searchParams.get('q')!)![1];
      return answer(200, {
        files: [...this.files]
          .filter(([, { appProperties }]) => appProperties['noteme'] === kind)
          .map(([id]) => this.describe(id)),
      });
    });
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }
  private describe(id: string): object {
    const { appProperties, content } = this.files.get(id)!;
    return { id, appProperties, sha256Checksum: createHash('sha256').update(content).digest('hex') };
  }
  stop(): void {
    this.server.closeAllConnections();
    this.server.close();
  }
}

/** A computer: its browser, Noteme's worker, and a tab. */
class Computer {
  private constructor(
    readonly context: BrowserContext,
    readonly worker: Worker,
    readonly page: Page,
  ) {}

  static async start(drive: string, errors: string[]): Promise<Computer> {
    const extension = join(import.meta.dirname, '..', 'dist', 'noteme-chrome-extension');
    const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'noteme-')), {
      executablePath: process.env['CHROMIUM_PATH'] || undefined,
      channel: process.env['CHROMIUM_PATH'] ? undefined : 'chromium',
      headless: true,
      viewport: { width: 1440, height: 900 },
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
    });
    await mockPhotoSources(context);
    // It takes the place of Chrome's sync, which is on in a new profile (Settings does that: extension.spec.ts).
    await context.addInitScript(() => {
      if (location.protocol === 'chrome-extension:' && !localStorage.getItem('noteme-settings')) {
        localStorage.setItem('noteme-settings', JSON.stringify({ sync: false }));
      }
    });
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    worker.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
    // There is no Google account to sign in with, and no way to give Google's address another place.
    await worker.evaluate(
      ([google, drive]) => {
        const getAuthToken = async () => ({ token: 'token' });
        const nothing = async () => undefined;
        Object.defineProperty(chrome, 'identity', {
          configurable: true,
          value: { getAuthToken, removeCachedAuthToken: nothing, clearAllCachedAuthTokens: nothing },
        });
        const { fetch } = globalThis;
        globalThis.fetch = (url, init) => fetch(String(url).replace(google, drive), init);
      },
      [GOOGLE, drive],
    );
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
    await page.goto('chrome://newtab');
    await openBoard(page);
    const computer = new Computer(context, worker, page);
    await expect.poll(async () => (await computer.read('DEVICE__SETTINGS'))?.['sync']).toBe(false);
    await computer.switchSync(true);
    return computer;
  }

  switchSync(on: boolean): Promise<void> {
    return this.page.evaluate((on) => chrome.storage.local.set({ DEVICE__DRIVE_SYNC: JSON.stringify({ on }) }), on);
  }

  read(key: string): Promise<Record<string, unknown> | undefined> {
    return this.page.evaluate(async (key) => {
      const raw = (await chrome.storage.local.get(key))[key];
      return typeof raw === 'string' ? JSON.parse(raw) : undefined;
    }, key);
  }

  /** What an alarm does. */
  startSync(): Promise<void> {
    return this.worker.evaluate(() => chrome.alarms.create('drive-sync:soon', { when: Date.now() }));
  }

  /** Now, rather than half a minute after the change. Words written a moment ago would wait. */
  async sync(): Promise<void> {
    await this.pause();
    const at = async () => (await this.read('DEVICE__DRIVE_SYNC_STATUS'))?.['at'];
    const before = await at();
    await this.startSync();
    await expect.poll(async () => ![undefined, before].includes((await at()) as undefined)).toBe(true);
    await expect.poll(async () => (await this.read('DEVICE__DRIVE_SYNC_STATUS'))?.['running']).toBeUndefined();
  }

  /** Type at the end of the first note's words, or in a new one, until they are saved. */
  async type(words: string, isNew = false): Promise<void> {
    if (isNew) {
      await newNote(this.page);
    } else {
      await notepadSurface(card(this.page)).click();
      await this.page.keyboard.press('ControlOrMeta+End');
    }
    await this.page.keyboard.type(words);
    await this.saved(words);
  }

  async saved(words: string): Promise<void> {
    await expect
      .poll(async () => JSON.stringify(await this.page.evaluate(() => chrome.storage.local.get(null))))
      .toContain(words);
  }

  async pause(): Promise<void> {
    await expect.poll(() => this.isWriting(), { timeout: 10_000 }).toBe(false);
  }

  private isWriting(): Promise<boolean> {
    return this.page.evaluate(async () => {
      const records = Object.entries(await chrome.storage.local.get(null)).filter(([key]) => /^ITEM_DATA__/.test(key));
      const dates = records.map(([, raw]) => Date.parse(JSON.parse(raw as string).modifiedDate));
      return dates.some((date) => Date.now() - date < 5500);
    });
  }

  alarms(): Promise<string[]> {
    return this.worker.evaluate(async () => (await chrome.alarms.getAll()).map(({ name }) => name).sort());
  }
}

const test = base.extend<{ drive: FakeDrive; computers: [Computer, Computer] }>({
  drive: async ({}, use) => {
    const drive = new FakeDrive();
    await use(drive);
  },
  computers: async ({ drive }, use) => {
    const url = await drive.start();
    const errors: string[] = [];
    const computers = await Promise.all([Computer.start(url, errors), Computer.start(url, errors)]);
    await use(computers);
    await Promise.all(computers.map(({ context }) => context.close()));
    drive.stop();
    expect(errors, 'errors in the extension').toEqual([]);
  },
});

test.setTimeout(90_000);

test('a note written on one computer is on the open board of the other, and so is what is done with it', async ({
  computers: [here, there],
}) => {
  await here.type('Milk', true);
  await here.sync();
  await there.sync();
  await expect(card(there.page)).toContainText('Milk');

  await there.type(' and bread');
  await there.sync();
  await here.sync();
  await expect(card(here.page)).toContainText('Milk and bread');

  // Deleted there: it leaves the board here, and does not come back.
  await card(there.page).getByRole('button', { name: 'Note actions' }).click();
  await card(there.page).locator('c2-menu-item[value="delete"]').click();
  await expect(there.page.locator('ntm-note-card')).toHaveCount(0);
  await there.sync();
  await here.sync();
  await expect(here.page.locator('ntm-note-card')).toHaveCount(0);
  await here.sync();
  await there.sync();
  await there.page.reload();
  await expect(there.page.locator('ntm-board')).toBeVisible();
  await expect(there.page.locator('ntm-note-card')).toHaveCount(0);
});

test('two edits made apart are both kept, the older one in the Archive', async ({ computers: [here, there] }) => {
  await here.type('Plan:', true);
  await here.sync();
  await there.sync();
  await expect(card(there.page)).toContainText('Plan:');
  await here.type(' the sea');
  await there.type(' the mountains');
  await Promise.all([here.sync(), there.sync()]);
  await here.sync();
  await there.sync();
  for (const { page } of [here, there]) {
    await expect(page.locator('ntm-note-card')).toHaveCount(1);
    await expect(card(page)).toContainText('Plan: the mountains');
    await page.locator('.navbar__views c2-button[value="archive"]').click();
    await expect(archiveRows(page)).toHaveCount(1);
    await expect(archiveRows(page)).toContainText('the sea');
  }
});

test('words being typed are not saved over what comes from the other computer', async ({
  drive,
  computers: [here, there],
}) => {
  await here.type('Plan:', true);
  await here.sync();
  await there.sync();
  await expect(card(there.page)).toContainText('Plan:');
  await here.pause();
  await there.type(' the mountains');
  await there.sync();
  // Typed without a pause: nothing of it is saved before the sync has read what is there.
  const { requests } = drive;
  await notepadSurface(card(here.page)).click();
  await here.page.keyboard.press('ControlOrMeta+End');
  await here.startSync();
  await here.page.keyboard.type(' the sea, and the islands far out', { delay: 180 });
  expect(drive.requests).toBeGreaterThan(requests);
  await here.saved('the islands far out');
  await here.sync();
  await there.sync();
  await here.sync();
  for (const { page } of [here, there]) {
    await expect(page.locator('ntm-note-card')).toHaveCount(1);
    await expect(card(page)).toContainText('Plan: the sea, and the islands far out');
    await page.locator('.navbar__views c2-button[value="archive"]').click();
    await expect(archiveRows(page)).toHaveCount(1);
    await expect(archiveRows(page)).toContainText('the mountains');
  }
});

test('a sync is set a moment after a change and every few minutes, and nothing is sent once it is off', async ({
  drive,
  computers: [here],
}) => {
  await expect.poll(() => here.alarms()).toContain('drive-sync:every');
  await here.type('Soon', true);
  await expect.poll(() => here.alarms()).toEqual(['drive-sync:every', 'drive-sync:soon']);
  // A tab that asks does not have to wait, but for a pause in the typing.
  await here.pause();
  await here.page.evaluate(() => chrome.runtime.sendMessage({ noteme: 'drive-sync' }));
  await expect.poll(() => drive.files.size).toBe(1);
  await expect.poll(async () => (await here.read('DEVICE__DRIVE_SYNC_STATUS'))?.['at']).toBeTruthy();

  await here.switchSync(false);
  await expect.poll(() => here.alarms()).toEqual([]);
  await expect.poll(() => here.read('DEVICE__DRIVE_SYNC_STATUS')).toBeUndefined();
  const { requests } = drive;
  await here.type(', not sent');
  await here.page.evaluate(() => chrome.runtime.sendMessage({ noteme: 'drive-sync' }));
  await here.page.waitForTimeout(500);
  expect(await here.alarms()).toEqual([]);
  expect(drive.requests).toBe(requests);
});

test('the pictures of a note come with it', async ({ drive, computers: [here, there] }) => {
  await here.type('Look: ', true);
  const picture = '0b6f7f5e-2f8e-4a4f-9d55-6f1c1a4e2b10';
  await here.page.evaluate(async (id) => {
    const canvas = new OffscreenCanvas(40, 30);
    canvas.getContext('2d')!.fillRect(0, 0, 40, 30);
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('noteme-images', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('images', { keyPath: 'id' });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve) => {
      const saving = db.transaction('images', 'readwrite');
      saving.objectStore('images').put({ id, blob, created: Date.now() });
      saving.oncomplete = resolve;
    });
    const [key, raw] = Object.entries(await chrome.storage.local.get(null)).find(([key]) => /^ITEM_DATA__/.test(key))!;
    const text = { ...JSON.parse(raw as string), data: `Look:\n\n![A box](noteme-image:${id})`, sourceId: 'other' };
    await chrome.storage.local.set({ [key]: JSON.stringify({ ...text, modifiedDate: new Date().toISOString() }) });
  }, picture);
  await here.sync();
  await there.sync();
  expect([...drive.files.values()].map(({ type }) => type).sort()).toEqual([
    'application/gzip',
    'application/gzip',
    'image/png',
  ]);
  await there.page.reload();
  const image = card(there.page).locator('img');
  await expect.poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBe(40);
});
