// Noteme's narrated video for YouTube, from the built extension with the demo (showup/demo-data.ts), into
// showup/result/<YYYY-MM-DD>/:
//
//   noteme-video-<theme>.mp4   1920x1080, H.264 with AAC, the narration mixed in
//   noteme-video-<theme>.srt   its subtitles, to upload beside it on YouTube
//
//   npm run showup:video                            -> builds, then the video in light
//   npm run showup:video -- --theme dark            -> in dark
//   npm run showup:video -- --voice "Ava (Premium)" -> another voice (macOS: `say -v '?'` lists them)
//
// The narration is spoken by macOS's `say` and mixed by ffmpeg (brew install ffmpeg). Each scene lasts as long as its
// line: edit the words in SCENES and the video follows. A Premium or Enhanced voice (System Settings, Accessibility,
// Spoken Content, Manage Voices) sounds far more natural than the default.

import type { Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

import { openDemo, photoSettled, ready, requireBuild, resultDir, ROOT } from './browser.ts';
import { type Theme, titleCard } from './design.ts';

const SIZE = { width: 1920, height: 1080 };

interface Scene {
  /** What the voice says while the scene is on screen. */
  say: string;
  /** Brings the scene on screen, before its line starts. */
  show: (page: Page, app: string) => Promise<void>;
  /** What happens on screen while the line is spoken. */
  act?: (page: Page) => Promise<void>;
}

const args = process.argv.slice(2);
const theme: Theme = args[args.indexOf('--theme') + 1] === 'dark' ? 'dark' : 'light';
const voice = args.includes('--voice') ? args[args.indexOf('--voice') + 1] : 'Samantha';
const work = mkdtempSync(join(tmpdir(), 'noteme-video-'));

/** Shows a title card (showup/design.ts) in the recorded tab. */
async function card(page: Page, name: string, title: string, text: string): Promise<void> {
  const file = join(work, `${name}.html`);
  writeFileSync(file, titleCard(theme, title, text));
  await page.goto(pathToFileURL(file).href);
  await page.evaluate(() => document.fonts.ready);
}

const SCENES: Scene[] = [
  {
    say: 'Meet Noteme. Your notes, on every new tab.',
    show: (page) => card(page, 'intro', 'Noteme', 'Your notes, on every new tab'),
  },
  {
    say: 'Every new tab opens on a calm home: a photo of the day, the time, and the note you need right now.',
    show: async (page, app) => {
      await page.goto(app);
      await ready(page, '.home__photo--shown', 500);
    },
  },
  {
    say: 'Open your notes, and everything is on one board. Quick notes, to-do lists, pages, tables and diagrams, side by side.',
    show: async (page, app) => {
      await page.goto(`${app}#/main-board`);
      await ready(page, 'ntm-tag-row c2-chip', 300);
    },
    act: (page) => page.mouse.wheel(0, 260),
  },
  {
    say: 'Write a hashtag in any note, and it becomes a tag. Pick one, and only those notes stay.',
    show: async (page) => {
      await page.mouse.wheel(0, -2000);
      await page.locator('ntm-board .navbar__tags').click();
      await ready(page, '#tags-picker c2-chip', 300);
    },
    act: async (page) => {
      await page.waitForTimeout(1800);
      await page.locator('#tags-picker c2-chip', { hasText: 'travel' }).click();
    },
  },
  {
    say: 'Search finds any note as you type.',
    show: async (page) => {
      await page.locator('#tags-picker .tags-picker__clear').click();
      await page.keyboard.press('Escape');
      await page.locator('ntm-board .navbar__search-field').click();
    },
    act: (page) => page.keyboard.type('Lisbon', { delay: 140 }),
  },
  {
    say: 'Pages give your longer thoughts room, with headings, checklists, and code.',
    show: async (page, app) => {
      await page.keyboard.press('Escape');
      await page.goto(`${app}#/page/laptop`);
      await ready(page, 'ntm-page-view c2-page-editor pre', 300);
    },
  },
  {
    say: 'Flows turn a decision into a diagram you can drag into shape.',
    show: async (page, app) => {
      await page.goto(`${app}#/flow/weekend`);
      await ready(page, 'c2-flow .node', 300);
    },
  },
  {
    say: 'And the plan puts your week on a calendar, right next to your notes.',
    show: async (page, app) => {
      await page.goto(`${app}#/plan`);
      await ready(page, 'c2-week-planner', 300);
    },
  },
  {
    say: 'Your quick notes and to-do lists follow you to every computer you use. Get Noteme from the Chrome Web Store.',
    show: (page) => card(page, 'outro', 'Noteme', 'Find it on the Chrome Web Store'),
  },
];

/** Speaks each line into an audio file, and measures it. */
function speak(): { file: string; seconds: number }[] {
  return SCENES.map((scene, i) => {
    const file = join(work, `line-${i}.aiff`);
    execFileSync('say', ['-v', voice, '-r', '172', '-o', file, scene.say]);
    const seconds = Number(
      execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], {
        encoding: 'utf8',
      }),
    );
    return { file, seconds };
  });
}

const srtTime = (s: number) => {
  const ms = Math.round(s * 1000);
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
};

requireBuild();
const out = resultDir();
console.log(`Narration (${voice})…`);
const lines = speak();

console.log(`Recording, ${theme}…`);
// A 1280x720 window at 1.5x: 1080p frames, with the app at a size that reads on a phone.
const { context, page, app } = await openDemo(theme, {
  viewport: { width: 1280, height: 720 },
  deviceScaleFactor: 1.5,
  recordVideo: { dir: work, size: SIZE },
});
// The recording starts with the page: times below are counted from here.
const t0 = Date.now() - 150;
const recording = page.video()!;
const starts: number[] = [];
try {
  // Home's photo is downloaded before the first scene (that part is cut away), so Home shows it at once later.
  await photoSettled(page);
  for (const [i, scene] of SCENES.entries()) {
    await scene.show(page, app);
    const start = (Date.now() - t0) / 1000;
    starts.push(start);
    await scene.act?.(page);
    // The scene holds for its line, and a breath after it.
    const end = start + lines[i].seconds + 0.7;
    await page.waitForTimeout(Math.max(0, (end - (Date.now() - t0) / 1000) * 1000));
  }
  await page.waitForTimeout(1200);
} finally {
  await context.close();
}

console.log('Mixing…');
const raw = join(work, 'raw.webm');
renameSync(await recording.path(), raw);
// The loading before the first scene is cut away.
const trim = Math.max(0, starts[0] - 0.4);
const mp4 = join(out, `noteme-video-${theme}.mp4`);
const delays = starts.map((s) => Math.round((s - trim) * 1000));
execFileSync('ffmpeg', [
  '-y',
  '-loglevel',
  'error',
  '-ss',
  String(trim),
  '-i',
  raw,
  ...lines.flatMap((l) => ['-i', l.file]),
  '-filter_complex',
  [
    ...delays.map((d, i) => `[${i + 1}:a]aresample=48000,adelay=delays=${d}:all=1[a${i}]`),
    `${delays.map((_, i) => `[a${i}]`).join('')}amix=inputs=${delays.length}:normalize=0[voice]`,
  ].join(';'),
  '-map',
  '0:v',
  '-map',
  '[voice]',
  '-c:v',
  'libx264',
  '-preset',
  'slow',
  '-crf',
  '18',
  '-pix_fmt',
  'yuv420p',
  '-r',
  '30',
  '-c:a',
  'aac',
  '-b:a',
  '192k',
  '-movflags',
  '+faststart',
  mp4,
]);
writeFileSync(
  mp4.replace(/\.mp4$/, '.srt'),
  SCENES.map((scene, i) => {
    const from = starts[i] - trim;
    return `${i + 1}\n${srtTime(from)} --> ${srtTime(from + lines[i].seconds)}\n${scene.say}\n`;
  }).join('\n'),
);
console.log(`Done: ${relative(ROOT, mp4)} (and .srt)`);
