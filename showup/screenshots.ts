// Noteme's Chrome Web Store images, from the built extension with the demo (showup/demo-data.ts), into
// showup/result/<YYYY-MM-DD>/:
//
//   store-<n>-<screen>-<theme>.png   1280x800, the screen in a window under a headline: upload 01 to 05
//   promo-small-<theme>.png          440x280, the small promo tile
//   promo-marquee-<theme>.png        1400x560, the marquee promo tile
//   raw/<screen>-<theme>.png         the bare screens, at twice the size (2560x1600), for anything else
//
//   npm run showup                   -> builds, then everything in light and dark
//
// Home's photo comes live from Wikimedia Commons: this needs the network. Headlines are in SHOTS below.

import { mkdirSync } from 'node:fs';
import { join, relative } from 'node:path';

import { openDemo, ready, shootHome, renderPieces, requireBuild, resultDir, ROOT } from './browser.ts';
import { type Headline, marqueeTile, smallTile, storeShot, type Theme } from './design.ts';

/**
 * The store screenshots, in the order to upload them: the store shows five, the first one first. Each says one thing
 * Noteme does that a plain new-tab page does not. `screen` names a bare screen; 'split' shows light and dark together.
 * The rest are spares, to swap in.
 */
const SHOTS: (Headline & { screen: string })[] = [
  { screen: 'home', title: 'Your workspace, every new tab', text: 'Your personal workspace, always one tab away.' },
  { screen: 'board', title: 'Five kinds of notes', text: 'Notes, pages, tasks, diagrams and spreadsheets.' },
  { screen: 'search', title: 'Search everything', text: 'Find any information instantly.' },
  { screen: 'plan-week', title: 'Plan your week', text: 'Your notes, tasks and reminders together.' },
  {
    screen: 'split',
    title: 'Your private workspace',
    text: 'Your information stays under your control, in light or dark.',
  },
  // Spares.
  { screen: 'tags', title: 'Find it with #tags', text: 'Write #travel in any note, then show just those.' },
  { screen: 'page', title: 'Room for longer thoughts', text: 'Headings, checklists, quotes and code.' },
  { screen: 'schema', title: 'Design your database', text: 'Tables, keys and relations, drawn as a flow.' },
  { screen: 'flow', title: 'Think it through', text: 'Diagrams you drag into shape, for plans and decisions.' },
];

const themes: Theme[] = ['light', 'dark'];

/** Takes the bare screens, at twice 1280x800 so they stay sharp inside the frames. */
async function captureScreens(theme: Theme, dir: string): Promise<void> {
  const { page, app, close } = await openDemo(theme, {
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
  });
  const shoot = (screen: string) => page.screenshot({ path: join(dir, `${screen}-${theme}.png`) });
  try {
    await shootHome(page, join(dir, `home-${theme}.png`));

    await page.goto(`${app}#/main-board`);
    await ready(page, 'ntm-board .navbar__search-field', 1500);
    await shoot('board');

    await page.goto(`${app}#/main-board?tag=travel`);
    await ready(page, 'c2-masonry-item');
    await page.locator('ntm-board .navbar__tags').click();
    await ready(page, '#tags-picker c2-chip');
    await shoot('tags');
    await page.keyboard.press('Escape');

    await page.goto(`${app}#/main-board`);
    await page.locator('ntm-board .navbar__search-field').click();
    await page.keyboard.type('Lisbon');
    await ready(page, 'ntm-board .navbar__search-field c2-list-item', 400);
    await shoot('search');
    await page.keyboard.press('Escape');

    await page.goto(`${app}#/page/laptop`);
    await ready(page, 'ntm-page-view c2-page-editor pre', 1000);
    await shoot('page');

    await page.goto(`${app}#/flow/weekend`);
    await ready(page, 'c2-flow .node', 800);
    await shoot('flow');

    await page.goto(`${app}#/flow/schema`);
    await ready(page, 'c2-flow .node', 800);
    await shoot('schema');

    await page.goto(`${app}#/plan`);
    await ready(page, 'c2-week-planner');
    await shoot('plan-week');
    await page.goto(`${app}#/plan?view=month`);
    await ready(page, 'c2-month-planner');
    await shoot('plan-month');

    await page.goto(`${app}#/?settings=1`);
    await ready(page, 'ntm-settings-panel c2-sheet', 800);
    await shoot('settings');
  } finally {
    await close();
  }
}

requireBuild();
const out = resultDir();
const raw = join(out, 'raw');
mkdirSync(raw, { recursive: true });
// Both themes' screens first: the 'split' shot needs them both.
for (const theme of themes) {
  console.log(`Screens, ${theme}…`);
  await captureScreens(theme, raw);
}
const screen = (name: string, theme: Theme) => join(raw, `${name}-${theme}.png`);
console.log('Store images…');
await renderPieces(
  themes.flatMap((theme) => [
    ...SHOTS.map((shot, i) => ({
      html: storeShot(
        theme,
        shot.screen === 'split' ? [screen('board', 'light'), screen('board', 'dark')] : screen(shot.screen, theme),
        shot,
      ),
      path: join(out, `store-${String(i + 1).padStart(2, '0')}-${shot.screen}-${theme}.png`),
      width: 1280,
      height: 800,
    })),
    { html: smallTile(theme), path: join(out, `promo-small-${theme}.png`), width: 440, height: 280 },
    {
      html: marqueeTile(theme, screen('board', theme)),
      path: join(out, `promo-marquee-${theme}.png`),
      width: 1400,
      height: 560,
    },
  ]),
);
console.log(`Done: ${relative(ROOT, out)}/`);
