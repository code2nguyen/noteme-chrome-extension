import type { Page } from '@playwright/test';
import { NEWS } from '../src/app/whats-new/news.ts';

/**
 * Noteme's demo: a board of every kind of note (with tags), a week of plans and the settings to show them. The live
 * demo (showup/demo.ts) and the store screenshots and video (showup/capture.ts) both load it. Dates are relative to
 * the moment it is loaded, so the board's "recent" notes and the week's plans are always current. Edit the notes here,
 * in English only: the store's screenshots show Noteme in English.
 */

type Kind = 'note' | 'page' | 'flow' | 'todo' | 'sheet';
const extensionIds: Record<Kind, string> = {
  note: 'ntm-text-note-element',
  page: 'ntm-page',
  flow: 'ntm-flow',
  todo: 'ntm-todo-list',
  sheet: 'ntm-sheet',
};
const dataTypes: Record<Kind, string> = { note: 'markdown', page: 'page', flow: 'flow', todo: 'todo', sheet: 'sheet' };
/** How tall each kind's card starts (0: as tall as its content). */
const rowsOf: Record<Kind, number> = { note: 10, page: 0, flow: 4, todo: 10, sheet: 0 };

interface DemoNote {
  id: string;
  kind: Kind;
  data: string;
  title?: string;
  /** A page's or a flow's tags, written in its bar; the other kinds take theirs from the hashtags in their words. */
  tags?: string[];
  colorIndex?: number;
  /** How long ago it was last edited. */
  minutes: number;
}

export const DEMO_NOTES: DemoNote[] = [
  {
    id: 'groceries',
    kind: 'todo',
    title: 'Groceries #home',
    data: JSON.stringify([
      { id: 'g1', label: 'Oat milk', icon: 'milk' },
      { id: 'g2', label: 'Lemons', done: true },
      { id: 'g3', label: 'Coffee beans', note: 'The Ethiopian roast' },
      { id: 'g4', label: 'Fresh herbs for the soup #cooking' },
    ]),
    minutes: 2,
  },
  {
    id: 'laptop',
    kind: 'page',
    title: 'Setting up the new laptop',
    tags: ['work'],
    data: [
      'Everything I need to move from the old machine, in order.',
      '',
      '## Before',
      '',
      '- [x] Back up the old laptop',
      '- [ ] Sign out of iCloud and the bank app',
      '- [ ] Export browser passwords',
      '',
      '## Install',
      '',
      'The developer tools, in one go:',
      '',
      '```sh',
      'brew install node git pnpm',
      'git config --global user.name "Vinh"',
      '```',
      '',
      '> The charger in the drawer is the **65 W** one — use that.',
    ].join('\n'),
    minutes: 30,
  },
  {
    id: 'bank',
    kind: 'note',
    data: '**Call the bank** before Friday about the card. #home',
    colorIndex: 3,
    minutes: 60 * 20,
  },
  {
    id: 'budget',
    kind: 'sheet',
    title: 'Lisbon trip budget #travel',
    data: JSON.stringify({
      columns: [{ label: 'Item', width: 150 }, { label: 'Cost', format: 'number' }, { label: 'Who' }],
      data: [
        ['Flights', '240', 'Sam'],
        ['Hotel, 2 nights', '360', 'Me'],
        ['Food & coffee', '150', 'Both'],
        ['Total', '=SUM(B1:B3)', ''],
      ],
      rows: 4,
      styles: { A4: { bold: true }, B4: { bold: true } },
      formulaBar: false,
      summary: false,
    }),
    minutes: 60 * 6,
  },
  {
    id: 'offsite',
    kind: 'note',
    data: 'Ideas for the team offsite: a cooking class, the night market, **no slides**. #work',
    colorIndex: 1,
    minutes: 60 * 30,
  },
  {
    id: 'dalat',
    kind: 'page',
    title: 'Trip to Lisbon',
    tags: ['travel'],
    data: "Sam's sister knows a small hotel in Alfama. The flight leaves Friday at 18:40.\n\n- Light jacket\n- Walking shoes",
    minutes: 60 * 24 * 3,
  },
  {
    id: 'gift',
    kind: 'note',
    data: 'Gift for mum: the *blue scarf* from the market. #family',
    colorIndex: 4,
    minutes: 60 * 24 * 4,
  },
  {
    id: 'weekend',
    kind: 'flow',
    title: 'Long weekend in Lisbon?',
    tags: ['travel'],
    data: JSON.stringify({
      nodes: [
        { id: 'w1', label: 'Long weekend', position: { x: 0, y: 120 } },
        { id: 'w2', label: 'Weather ok?', position: { x: 260, y: 120 } },
        { id: 'w3', label: 'Book the flights', position: { x: 520, y: 40 } },
        { id: 'w4', label: 'Stay home, cook soup', position: { x: 520, y: 200 } },
        { id: 'w5', label: 'Pack, ask Sam', position: { x: 780, y: 40 } },
      ],
      edges: [
        { source: 'w1', target: 'w2' },
        { source: 'w2', target: 'w3', label: 'sunny' },
        { source: 'w2', target: 'w4', label: 'rain' },
        { source: 'w3', target: 'w5' },
      ],
    }),
    minutes: 60 * 24 * 2,
  },
  {
    id: 'schema',
    kind: 'flow',
    title: 'Recipe app database',
    tags: ['work'],
    // Boxes with fields are tables; an arrow from a foreign key to a primary key is a relation, with its cardinality.
    data: JSON.stringify({
      nodes: [
        {
          id: 'users',
          label: 'users',
          position: { x: 0, y: 40 },
          fields: [
            { id: 'id', name: 'id', type: 'uuid', key: 'primary' },
            { id: 'name', name: 'name', type: 'text' },
            { id: 'email', name: 'email', type: 'text' },
          ],
        },
        {
          id: 'recipes',
          label: 'recipes',
          position: { x: 340, y: 0 },
          fields: [
            { id: 'id', name: 'id', type: 'uuid', key: 'primary' },
            { id: 'user_id', name: 'user_id', type: 'uuid', key: 'foreign' },
            { id: 'title', name: 'title', type: 'text' },
            { id: 'minutes', name: 'minutes', type: 'int' },
          ],
        },
        {
          id: 'ingredients',
          label: 'ingredients',
          position: { x: 680, y: 60 },
          fields: [
            { id: 'id', name: 'id', type: 'uuid', key: 'primary' },
            { id: 'recipe_id', name: 'recipe_id', type: 'uuid', key: 'foreign' },
            { id: 'name', name: 'name', type: 'text' },
            { id: 'amount', name: 'amount', type: 'text' },
          ],
        },
      ],
      edges: [
        {
          source: 'recipes',
          target: 'users',
          sourcePort: 'user_id',
          targetPort: 'id',
          sourceMarker: 'zero-many',
          targetMarker: 'one',
        },
        {
          source: 'ingredients',
          target: 'recipes',
          sourcePort: 'recipe_id',
          targetPort: 'id',
          sourceMarker: 'one-many',
          targetMarker: 'one',
        },
      ],
    }),
    minutes: 60 * 24 * 5,
  },
  {
    id: 'pho',
    kind: 'page',
    title: 'Chicken soup, mum’s way',
    tags: ['cooking', 'family'],
    data: 'Brown the onion and garlic first. Simmer the chicken for two hours, skim often, add the herbs last.',
    minutes: 60 * 24 * 9,
  },
  {
    id: 'wifi',
    kind: 'note',
    data: 'Wifi at the café: `corner-cafe-2026` #work',
    colorIndex: 2,
    minutes: 60 * 24 * 13,
  },
];

/** A day `offset` days from `now`, as plans store it (YYYY-MM-DD, local time). */
function day(now: Date, offset: number): string {
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/**
 * The records the demo stores, by key, each a value to JSON-encode: the same keys in chrome.storage.local (the
 * extension) and, prefixed, in localStorage (the web build).
 */
export function demoRecords(now = new Date()): Record<string, unknown> {
  const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();
  const ids = DEMO_NOTES.map((note) => note.id);
  const records: Record<string, unknown> = {
    _ART_BOARD_ITEM__IDS: ids,
    _ART_BOARD__ART_BOARD_ITEM_IDS__defaultArtBoard: ids,
    PLAN__ITEMS: {
      items: [
        { id: 'p1', title: 'Standup', date: day(now, 0), start: '09:30', end: '10:00' },
        { id: 'p7', title: 'Lunch with the team', date: day(now, 0), start: '12:00', end: '13:00' },
        { id: 'p2', title: 'Dentist', date: day(now, 1), start: '11:00', end: '12:00' },
        { id: 'p3', title: 'Dinner with Sam', date: day(now, 1), start: '19:00', end: '21:00' },
        { id: 'p8', title: 'Yoga', date: day(now, 2), start: '07:00', end: '08:00' },
        { id: 'p4', title: 'Pack for Lisbon', date: day(now, 2) },
        { id: 'p5', title: 'Lisbon', date: day(now, 3), endDate: day(now, 5) },
        { id: 'p6', title: 'Gym', date: day(now, -1), start: '07:30', end: '08:30' },
      ],
    },
  };
  DEMO_NOTES.forEach((note, index) => {
    const date = ago(note.minutes);
    records[`ART_BOARD_ITEM__${note.id}`] = {
      id: note.id,
      boardId: 'defaultArtBoard',
      extensionId: extensionIds[note.kind],
      colorIndex: note.colorIndex ?? 0,
      gridPosition: {
        order: index,
        rows: rowsOf[note.kind],
        screenColumns: { Large: 3, Medium: 3, Small: 3, XSmall: 1 },
      },
      properties: {},
      modifiedDate: date,
    };
    records[`ITEM_DATA__${note.id}`] = {
      id: note.id,
      dataType: dataTypes[note.kind],
      empty: false,
      data: note.data,
      properties: { ...(note.title ? { title: note.title } : {}), ...(note.tags ? { tags: note.tags } : {}) },
      createdDate: date,
      modifiedDate: date,
    };
  });
  return records;
}

/**
 * The demo's settings: English, the calendar switched on, in the theme asked for. Home's site shortcuts are off: they
 * would ask for the most visited sites first, a prompt with nothing behind it in a profile kept for demos.
 */
export function demoSettings(theme: 'light' | 'dark') {
  return { theme, language: 'en', features: ['plan'], shortcuts: false };
}

/**
 * Replaces whatever the extension holds with the demo, from one of its own pages (`page`, on the extension's origin),
 * then reloads it. Every note, plan and setting there before is gone: use it only in a profile kept for demos.
 */
export async function loadDemoIntoExtension(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await page.evaluate(
    async ({ records, settings, news }) => {
      await chrome.storage.local.clear();
      await chrome.storage.sync.clear();
      await chrome.storage.local.set(
        Object.fromEntries(Object.entries(records).map(([key, value]) => [key, JSON.stringify(value)])),
      );
      localStorage.clear();
      localStorage.setItem('noteme-settings', JSON.stringify(settings));
      // The pictures are of Noteme as it is every day, not after an update.
      localStorage.setItem('noteme-news-seen', JSON.stringify(news));
    },
    { records: demoRecords(), settings: demoSettings(theme), news: NEWS.map(({ id }) => id) },
  );
  await page.reload();
}
