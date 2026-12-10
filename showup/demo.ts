// A live demo of Noteme: Chromium with the built extension installed and the demo loaded (showup/demo-data.ts), in a
// profile of its own (showup/.profile, ignored by git), so your everyday Chrome and its synced notes are never touched.
//
//   npm run showup:demo                  -> builds, opens the demo on a new tab (light theme)
//   npm run showup:demo -- --theme dark  -> the same in dark
//   npm run showup:demo -- --keep        -> opens the demo profile as you left it, without loading the demo again
//
// Close the window to end the demo.

import { resolve } from 'node:path';

import { launchWithExtension, requireBuild, ROOT } from './browser.ts';
import { loadDemoIntoExtension } from './demo-data.ts';

const args = process.argv.slice(2);
const theme = args[args.indexOf('--theme') + 1] === 'dark' ? 'dark' : 'light';
const keep = args.includes('--keep');

requireBuild();
const { context, app } = await launchWithExtension(resolve(ROOT, 'showup', '.profile'), {
  headless: false,
  // The window's own size, not a fixed viewport, so the demo can be resized and full-screened.
  viewport: null,
  args: ['--window-size=1280,860'],
});

const page = context.pages()[0] ?? (await context.newPage());
await page.goto(app);
if (keep) {
  console.log('Demo profile opened as it was left.');
} else {
  await loadDemoIntoExtension(page, theme);
  console.log(`Demo loaded (${theme}). New tabs open Noteme; "nm" in the address bar searches the notes.`);
}
console.log('Close the window to end the demo.');

await new Promise<void>((done) => context.on('close', () => done()));
