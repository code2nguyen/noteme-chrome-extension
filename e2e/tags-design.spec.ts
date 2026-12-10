import { type BrowserContext, chromium, type Page, test as base } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mockPhotoSources } from './helpers';

const OUT = process.env['SHOTS'] ?? 'test-results/tags-design';

const test = base.extend<{ context: BrowserContext }>({
  context: async ({}, use) => {
    const extension = join(import.meta.dirname, '..', 'dist', 'noteme-chrome-extension');
    const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'noteme-')), {
      channel: 'chromium',
      headless: true,
      viewport: { width: 1440, height: 900 },
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
    });
    await mockPhotoSources(context);
    await use(context);
    await context.close();
  },
});

const now = new Date().toISOString();
const grid = (order: number, rows = 10, Large = 3) => ({
  order,
  rows,
  screenColumns: { Large, Medium: Large, Small: Large, XSmall: 1 },
});
interface Seed {
  id: string;
  kind: string;
  dataType: string;
  data: string;
  color?: number;
  pad?: string;
  rows?: number;
  cols?: number;
  title?: string;
  /** A page's or flow's tags, written in its bar. */
  tags?: string[];
}
const json = (value: unknown) => JSON.stringify(value);
const notes: Seed[] = [
  {
    id: 'n1',
    kind: 'ntm-text-note-element',
    dataType: 'markdown',
    data: 'Q1 planning #work #planning\n- [ ] Draft the roadmap\n- [ ] Review hiring plan\n- [x] Budget sync',
    pad: 'notebook',
    rows: 11,
  },
  {
    id: 'p1',
    kind: 'ntm-page',
    dataType: 'page',
    title: 'Lisbon trip',
    tags: ['travel', 'ideas'],
    data: '# Lisbon trip\nDay 1: Alfama, Tram 28, sunset at Graça.\nDay 2: Belém, pastéis, LX Factory.',
    rows: 9,
  },
  {
    id: 'l1',
    kind: 'ntm-todo-list',
    dataType: 'todo',
    title: 'Groceries',
    data: json([
      { id: 't1', label: 'Oat milk #groceries' },
      { id: 't2', label: 'Eggs', done: true },
      { id: 't3', label: 'Coriander #recipes' },
    ]),
    rows: 11,
  },
  {
    id: 'f1',
    kind: 'ntm-flow',
    dataType: 'flow',
    title: 'Hiring process',
    tags: ['work', 'hr'],
    data: json({
      nodes: [
        { id: 'a', label: 'Apply' },
        { id: 'b', label: 'Interview' },
        { id: 'c', label: 'Offer' },
      ],
      edges: [
        { source: 'a', target: 'b' },
        { source: 'b', target: 'c' },
      ],
    }),
    rows: 11,
  },
  {
    id: 'n2',
    kind: 'ntm-text-note-element',
    dataType: 'markdown',
    data: 'Pho broth: charred onion, ginger, star anise, 6h simmer #recipes',
    color: 1,
    pad: 'sticky',
  },
  {
    id: 's1',
    kind: 'ntm-sheet',
    dataType: 'sheet',
    title: 'Trip budget',
    data: json({
      columns: [{ label: 'Item' }, { label: 'EUR' }, {}],
      data: [
        ['Flights', '240'],
        ['Hotel', '380'],
        ['Food', '150'],
        ['#travel', '#money'],
      ],
      rows: 4,
      styles: {},
      formulaBar: false,
      summary: false,
    }),
    rows: 10,
    cols: 3,
  },
  {
    id: 'n3',
    kind: 'ntm-text-note-element',
    dataType: 'markdown',
    data: 'Read: "The Design of Everyday Things", ch. 3–5 #reading #ideas #work',
    pad: 'notebook',
  },
  {
    id: 'n4',
    kind: 'ntm-text-note-element',
    dataType: 'markdown',
    data: 'Call the dentist before Friday #personal',
    color: 2,
    pad: 'sticky',
  },
];

async function seed(page: Page): Promise<void> {
  const records: Record<string, string> = {
    _ART_BOARD__ART_BOARD_ITEM_IDS__defaultArtBoard: json(notes.map((n) => n.id)),
    _ART_BOARD_ITEM__IDS: json(notes.map((n) => n.id)),
  };
  notes.forEach((n, i) => {
    records[`ART_BOARD_ITEM__${n.id}`] = json({
      id: n.id,
      boardId: 'defaultArtBoard',
      extensionId: n.kind,
      colorIndex: n.color ?? 0,
      gridPosition: grid(i, n.rows ?? 10, n.cols ?? 3),
      properties: { pad: n.pad, paper: 'lined' },
      modifiedDate: now,
    });
    records[`ITEM_DATA__${n.id}`] = json({
      id: n.id,
      dataType: n.dataType,
      empty: false,
      data: n.data,
      ...(n.title ? { properties: { title: n.title, ...(n.tags ? { tags: n.tags } : {}) } } : {}),
      createdDate: now,
      modifiedDate: now,
    });
  });
  await page.evaluate((r) => chrome.storage.local.set(r), records);
}

async function board(context: BrowserContext, theme: 'light' | 'dark', query = ''): Promise<Page> {
  const page = await context.newPage();
  await page.goto('chrome://newtab');
  await seed(page);
  await page.goto(page.url().split('#')[0] + '#/main-board' + query);
  await page.evaluate((t) => (document.documentElement.dataset['theme'] = t), theme);
  await page.locator('c2-masonry-item').first().waitFor();
  await page.waitForTimeout(800);
  return page;
}

test('tags design', async ({ context }) => {
  const page = await board(context, 'light');
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/1-board-all-kinds.png` });

  // A hashtag typed in a note: its chip comes as it is written.
  const note = page.locator('ntm-note-card').nth(3);
  await note.locator('c2-notepad .ProseMirror').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' #health');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/2-typing-hashtag.png` });
  await page.keyboard.press('Escape');

  // The search offers the tags whose name matches.
  await page.locator('ntm-board .navbar__search-field').click();
  await page.keyboard.type('#travel lisbon');
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${OUT}/3b-search-tag-and-words.png` });
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('tra');
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${OUT}/3-search-tag.png` });

  await page.keyboard.press('Escape');
  await page.locator('ntm-board .navbar__tags').click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/4a-tags-picker.png` });
  await page.locator('#tags-picker c2-chip', { hasText: 'work' }).first().click();
  await page.locator('#tags-picker c2-chip', { hasText: 'travel' }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/4b-tags-picked.png` });

  const filtered = await board(context, 'light', '?tag=travel&tag=work');
  await filtered.waitForTimeout(800);
  await filtered.screenshot({ path: `${OUT}/4-filtered-travel.png` });

  // A page and a flow open full screen: their hashtags in the bar, each leading back to the board on that tag.
  const pageView = await board(context, 'light');
  await pageView.goto(pageView.url().split('#')[0] + '#/page/p1');
  await pageView.waitForTimeout(900);
  await pageView.screenshot({ path: `${OUT}/6-page-view.png` });
  await pageView.goto(pageView.url().split('#')[0] + '#/flow/f1');
  await pageView.waitForTimeout(900);
  await pageView.screenshot({ path: `${OUT}/7-flow-view.png` });

  const dark = await board(context, 'dark', '?tag=travel');
  await dark.waitForTimeout(800);
  await dark.locator('ntm-board .navbar__tags').click();
  await dark.waitForTimeout(400);
  await dark.screenshot({ path: `${OUT}/5-board-dark.png` });
});
