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

import type { BrowserContext, Locator, Page, Worker } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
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
  act?: (page: Page, context: BrowserContext) => Promise<void>;
  /** How the scene comes in (an ffmpeg xfade transition); the first scene fades in from black. */
  enter?: string;
}

const args = process.argv.slice(2);
const theme: Theme = args[args.indexOf('--theme') + 1] === 'dark' ? 'dark' : 'light';
const voice = args.includes('--voice') ? args[args.indexOf('--voice') + 1] : 'Samantha';
requireBuild();
const work = mkdtempSync(join(tmpdir(), 'noteme-video-'));

/** Shows a title card (showup/design.ts) in the recorded tab. */
async function card(page: Page, name: string, title: string, text: string): Promise<void> {
  const file = join(work, `${name}.html`);
  writeFileSync(file, titleCard(theme, title, text));
  await page.goto(pathToFileURL(file).href);
  await page.evaluate(() => document.fonts.ready);
}

/** The app's zoom in the recorded tab: 1.5 everywhere (see the recording), 1 where it would mislead a measurement. */
const zoom = (page: Page, factor: number) =>
  page.evaluate((f) => (document.documentElement.style.zoom = String(f)), factor);

/**
 * Opens a flow and fits it. c2-flow measures the page unzoomed, so a flow shows at the zoom of 1, fitted, then zoomed
 * in on while its line is spoken.
 */
async function showFlow(page: Page, app: string, id: string): Promise<void> {
  await page.goto(`${app}#/flow/${id}`);
  await ready(page, 'c2-flow .node', 300);
  await zoom(page, 1);
  await page.waitForTimeout(200);
  await page.evaluate(() => (document.querySelector('c2-flow') as unknown as { fitView(): void }).fitView());
  await page.waitForTimeout(300);
}

async function zoomInFlow(page: Page, steps: number): Promise<void> {
  for (let i = 0; i < steps; i++) {
    await page.waitForTimeout(900);
    await page.evaluate(() => (document.querySelector('c2-flow') as unknown as { zoomIn(): void }).zoomIn());
  }
}

/** Moves the pointer to the middle of `target` the way a hand would, then clicks it. */
async function clickOn(page: Page, target: Locator): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 24 });
  await page.waitForTimeout(180);
  await page.mouse.down();
  await page.mouse.up();
}

/** Types as a person does: not too fast, and not all at one pace. */
const typeIn = (page: Page, text: string) => page.keyboard.type(text, { delay: 65 });

/**
 * A picture of Chrome's address bar over the page, typing `nm + words`. The script dispatches the extension's
 * chrome.omnibox.onInputEntered handler; a headless browser has no address bar to film.
 */
async function addressBar(page: Page, context: BrowserContext, words: string): Promise<void> {
  await page.evaluate(() => {
    const bar = document.createElement('div');
    bar.id = 'showup-omnibox';
    bar.innerHTML = `
      <div class="pill"><span class="lock">⌕</span><span class="chip">Noteme</span><span class="text"></span><span class="caret"></span></div>
      <div class="hint">Add as a note</div>`;
    const style = document.createElement('style');
    style.textContent = `
      #showup-omnibox { position: fixed; z-index: 2147483646; left: 50%; top: 18px; width: 720px; transform: translateX(-50%);
        background: #fff; border-radius: 22px; box-shadow: 0 18px 50px rgb(0 0 0 / 28%); font: 500 17px RedHatDisplay, system-ui;
        color: #202124; overflow: hidden; animation: showup-drop 380ms cubic-bezier(.2,.7,.2,1) both; }
      #showup-omnibox .pill { display: flex; align-items: center; gap: 10px; padding: 14px 18px; }
      #showup-omnibox .lock { color: #5f6368; }
      #showup-omnibox .chip { background: #e8f0fe; color: #1a56c4; border-radius: 6px; padding: 2px 8px; font-size: 14px; }
      #showup-omnibox .caret { width: 2px; height: 20px; background: #1a73e8; animation: showup-blink 1s steps(1) infinite; }
      #showup-omnibox .hint { border-top: 1px solid #eee; padding: 10px 18px 12px 46px; color: #5f6368; font-size: 15px; }
      @keyframes showup-drop { from { opacity: 0; transform: translate(-50%, -16px); } }
      @keyframes showup-blink { 50% { opacity: 0; } }`;
    bar.append(style);
    document.body.append(bar);
  });
  for (const char of `+ ${words}`) {
    await page.evaluate((c) => (document.querySelector('#showup-omnibox .text')!.textContent += c), char);
    await page.waitForTimeout(70);
  }
  await page.waitForTimeout(500);
  const worker = await backgroundWorker(context);
  await worker.evaluate((text) => {
    const event = chrome.omnibox.onInputEntered as unknown as { dispatch(text: string, disposition: string): void };
    event.dispatch(text, 'currentTab');
  }, `+ ${words}`);
  await page.evaluate(() => document.getElementById('showup-omnibox')?.remove());
}

/**
 * The extension's background worker, looked up when needed as the e2e tests do. Playwright stays attached to it, which
 * keeps Chrome from stopping it while idle.
 */
async function backgroundWorker(context: BrowserContext): Promise<Worker> {
  return context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker', { timeout: 10_000 }));
}

const SCENES: Scene[] = [
  {
    say: 'Meet Noteme. Your notes, on every new tab.',
    show: (page) => card(page, 'intro', 'Noteme', 'Your notes, on every new tab'),
  },
  {
    enter: 'fade',
    say: 'Every new tab opens on a calm home: a photo of the day, the time, and the note you need right now.',
    show: async (page, app) => {
      await page.goto(app);
      await ready(page, '.home__photo--shown', 500);
    },
  },
  {
    enter: 'fade',
    say: 'Click Note, and just type. Your board keeps quick notes, to-do lists, pages, tables and diagrams side by side, and a hashtag turns any word into a tag.',
    show: async () => {},
    act: async (page) => {
      await clickOn(page, page.locator('.home__glass-button', { hasText: 'Note' }));
      // The new note takes the focus once its editor is up: typing waits for it, not for the demo's other notes.
      await page.waitForFunction(() => document.activeElement?.localName === 'c2-notepad', null, { timeout: 15_000 });
      await page.waitForTimeout(400);
      await typeIn(page, 'Book a table for Friday #family');
    },
  },
  {
    enter: 'fade',
    say: 'Add a task to a list, and tick one off when it is done.',
    show: async (page) => {
      await page.keyboard.press('Escape');
      await page.locator('ntm-todo-card').first().scrollIntoViewIfNeeded();
    },
    act: async (page) => {
      const list = page.locator('ntm-todo-card').first();
      await clickOn(page, list.getByRole('textbox', { name: 'New task' }));
      await typeIn(page, 'Sunscreen');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(500);
      await clickOn(page, list.getByRole('checkbox').nth(2));
    },
  },
  {
    enter: 'smoothup',
    say: 'Busy on another site? Type N M and a plus in the address bar, and your thought lands on the board, without leaving the page.',
    show: async (page, app) => {
      await page.goto(`${app}#/main-board`);
      await page.mouse.wheel(0, -3000);
      await ready(page, 'ntm-tag-row c2-chip', 300);
    },
    act: (page, context) => addressBar(page, context, 'Call mum on Sunday'),
  },
  {
    enter: 'fade',
    say: 'Pick a tag, and only those notes stay.',
    show: async (page) => {
      await clickOn(page, page.locator('ntm-board .navbar__tags'));
      await ready(page, '#tags-picker c2-chip', 200);
    },
    act: async (page) => {
      await page.waitForTimeout(400);
      await clickOn(page, page.locator('#tags-picker c2-chip', { hasText: 'travel' }));
    },
  },
  {
    enter: 'fade',
    say: 'Search finds any note as you type. Open a page, and it fills the screen.',
    show: async (page) => {
      await page.locator('#tags-picker .tags-picker__clear').click();
      await page.keyboard.press('Escape');
    },
    act: async (page) => {
      await clickOn(page, page.locator('ntm-board .navbar__search-field'));
      await typeIn(page, 'laptop');
      await page.waitForTimeout(700);
      await clickOn(page, page.locator('ntm-board .navbar__search-field c2-list-item').first());
      await ready(page, 'ntm-page-view c2-page-editor pre', 200);
    },
  },
  {
    enter: 'fade',
    say: 'Write as in a document. A new line in a checklist is one more thing to do.',
    show: async () => {},
    act: async (page) => {
      await clickOn(page, page.locator('ntm-page-view c2-page-editor').getByText('Export browser passwords'));
      await page.keyboard.press('End');
      await page.keyboard.press('Enter');
      // The editor scrolls the caret too far under the 1.5x zoom: the page is brought back to its top.
      await page.mouse.wheel(0, -3000);
      await typeIn(page, 'Install the password manager');
      await page.mouse.wheel(0, -3000);
    },
  },
  {
    enter: 'smoothleft',
    say: 'Sheets do the math. Change a cost, and the total follows.',
    show: async (page, app) => {
      await page.goto(`${app}#/main-board`);
      await page.locator('ntm-sheet-card').first().scrollIntoViewIfNeeded();
      await page.waitForTimeout(400);
    },
    act: async (page) => {
      await clickOn(page, page.locator('ntm-sheet-card c2-spreadsheet #cell-B1'));
      await page.waitForTimeout(300);
      await typeIn(page, '320');
      await page.keyboard.press('Enter');
    },
  },
  {
    enter: 'circleopen',
    say: 'Give the boxes of a flow some fields, and it designs your database: tables, keys and relations.',
    show: (page, app) => showFlow(page, app, 'schema'),
    act: (page) => zoomInFlow(page, 2),
  },
  {
    enter: 'smoothleft',
    say: 'Click an hour of your week to plan it, and Noteme reminds you when it is time.',
    show: async (page, app) => {
      await page.goto(`${app}#/plan`);
      await zoom(page, 1.5);
      await ready(page, 'c2-week-planner', 300);
    },
    act: async (page) => {
      const planner = page.locator('c2-week-planner');
      const tuesday = (await planner.locator('.day').nth(1).boundingBox())!;
      const hour = (await planner.locator('.hour-label', { hasText: '10:00' }).boundingBox())!;
      await page.mouse.move(tuesday.x + tuesday.width / 2, hour.y + hour.height / 2 + 6, { steps: 24 });
      await page.waitForTimeout(200);
      await page.mouse.down();
      await page.mouse.up();
      await page.waitForTimeout(600);
      await typeIn(page, 'Call Sam about Lisbon');
      await page.keyboard.press('Enter');
    },
  },
  {
    enter: 'fadeblack',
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

try {
  const out = resultDir();
  console.log(`Narration (${voice})…`);
  const lines = speak();

  /** How long a transition between two scenes lasts, in seconds. */
  const BLEND = 0.7;

  console.log(`Recording, ${theme}…`);
  // A 1920x1080 window with the app zoomed 1.5x: sharp 1080p frames, and the app at a size that reads on a phone.
  const { context, page, app, opened, close } = await openDemo(theme, {
    viewport: SIZE,
    recordVideo: { dir: work, size: SIZE },
  });
  // Seconds into the recording, which began with the page.
  const clock = () => (Date.now() - opened) / 1000;
  const recording = page.video()!;
  const starts: number[] = [];
  const ends: number[] = [];
  try {
    await context.addInitScript(() =>
      addEventListener('DOMContentLoaded', () => {
        document.documentElement.style.zoom = '1.5';
        // A pointer, and a ripple where it clicks: a headless browser films neither.
        const pointer = document.createElement('div');
        pointer.innerHTML =
          '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 2l16 9.5-7 1.6 4.2 7.4-3 1.6-4.1-7.4L5 19z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
        pointer.style.cssText =
          'position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;transition:opacity .2s;opacity:0;filter:drop-shadow(0 2px 3px rgb(0 0 0 / 30%))';
        document.documentElement.append(pointer);
        const scale = () => parseFloat(document.documentElement.style.zoom || '1');
        addEventListener(
          'mousemove',
          (event) => {
            pointer.style.opacity = '1';
            pointer.style.transform = `translate(${event.clientX / scale()}px, ${event.clientY / scale()}px)`;
          },
          true,
        );
        addEventListener(
          'mousedown',
          (event) => {
            const ripple = document.createElement('div');
            ripple.style.cssText = `position:fixed;z-index:2147483646;pointer-events:none;left:${event.clientX / scale() - 22}px;top:${event.clientY / scale() - 22}px;width:44px;height:44px;border-radius:50%;background:rgb(47 111 115 / 35%);transition:transform .5s ease-out,opacity .5s ease-out`;
            document.documentElement.append(ripple);
            requestAnimationFrame(() => {
              ripple.style.transform = 'scale(1.8)';
              ripple.style.opacity = '0';
            });
            setTimeout(() => ripple.remove(), 600);
          },
          true,
        );
      }),
    );
    await page.reload();
    // Home's photo is downloaded before the first scene (that part is cut away), so Home shows it at once later.
    await photoSettled(page);
    for (const [i, scene] of SCENES.entries()) {
      await scene.show(page, app);
      starts.push(clock());
      await scene.act?.(page, context);
      // The scene holds while it blends in, for its line, and for a breath and the blend into the next one.
      const end = starts[i] + BLEND + lines[i].seconds + 0.4 + BLEND;
      await page.waitForTimeout(Math.max(0, (end - clock()) * 1000));
      ends.push(clock());
    }
  } finally {
    await close();
  }

  console.log('Mixing…');
  const raw = join(work, 'raw.webm');
  renameSync(await recording.path(), raw);
  // Each scene is cut from the recording (the loading between scenes is left out), then joined to the next by its
  // transition. A scene's place in the film: where the previous one ends, less the blend they share.
  const lengths = starts.map((start, i) => ends[i] - start);
  const at: number[] = [];
  lengths.forEach((_, i) => at.push(i === 0 ? 0 : at[i - 1] + lengths[i - 1] - BLEND));
  const total = at.at(-1)! + lengths.at(-1)!;
  // Each line starts once its scene has blended in.
  const said = at.map((t, i) => (i === 0 ? t + 0.4 : t + BLEND));
  const n = SCENES.length;
  const video = [
    `[0:v]split=${n}${starts.map((_, i) => `[s${i}]`).join('')}`,
    ...starts.map(
      (start, i) =>
        `[s${i}]trim=start=${start.toFixed(3)}:end=${ends[i].toFixed(3)},setpts=PTS-STARTPTS,fps=30,format=yuv420p,settb=AVTB[v${i}]`,
    ),
    ...starts.slice(1).map((_, k) => {
      const i = k + 1;
      const from = i === 1 ? '[v0]' : `[x${i - 1}]`;
      return `${from}[v${i}]xfade=transition=${SCENES[i].enter ?? 'fade'}:duration=${BLEND}:offset=${at[i].toFixed(3)}[x${i}]`;
    }),
    `[x${n - 1}]fade=t=in:st=0:d=0.6,fade=t=out:st=${(total - 0.8).toFixed(3)}:d=0.8[film]`,
  ];
  const audio = [
    ...said.map((t, i) => `[${i + 1}:a]aresample=48000,adelay=delays=${Math.round(t * 1000)}:all=1[a${i}]`),
    `${said.map((_, i) => `[a${i}]`).join('')}amix=inputs=${n}:normalize=0[voice]`,
  ];
  const mp4 = join(out, `noteme-video-${theme}.mp4`);
  execFileSync('ffmpeg', [
    '-y',
    '-loglevel',
    'error',
    '-i',
    raw,
    ...lines.flatMap((l) => ['-i', l.file]),
    '-filter_complex',
    [...video, ...audio].join(';'),
    '-map',
    '[film]',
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
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-t',
    total.toFixed(3),
    '-movflags',
    '+faststart',
    mp4,
  ]);
  writeFileSync(
    mp4.replace(/\.mp4$/, '.srt'),
    SCENES.map(
      (scene, i) => `${i + 1}\n${srtTime(said[i])} --> ${srtTime(said[i] + lines[i].seconds)}\n${scene.say}\n`,
    ).join('\n'),
  );
  console.log(`Done: ${relative(ROOT, mp4)} (and .srt), ${Math.round(total)} s`);
  if (total > 120) {
    console.log('  Longer than the 2 minutes aimed at: shorten a line or drop a scene in SCENES.');
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
