// The look of Noteme's marketing pieces: store screenshots framed with a headline, the store's promo tiles and the
// video's title cards. Each is a small HTML page in Noteme's own font and logo colours, rendered by Chromium.

import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

import { ROOT } from './browser.ts';

export type Theme = 'light' | 'dark';

const asset = (path: string) => pathToFileURL(resolve(ROOT, 'src', path)).href;
const LOGO = asset('assets/icons/noteme-logo.svg');

/** The logo's four colours, and the app's teal. */
const BRAND = { blue: '#3498db', purple: '#b280c1', yellow: '#efc94c', coral: '#ff726b', teal: '#2f6f73' };

const PALETTE = {
  light: { bg: '#f4efe8', ink: '#2c2a28', soft: '#6b655e', accent: BRAND.teal, glow: 0.38, frame: '#ffffff' },
  dark: { bg: '#161514', ink: '#f4f1ec', soft: '#aaa39a', accent: '#7cc4c2', glow: 0.3, frame: '#2a2826' },
};

const escape = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** The page around every piece: the font, the background with soft blooms of the logo's colours. */
function page(theme: Theme, width: number, height: number, body: string, css = ''): string {
  const p = PALETTE[theme];
  const bloom = (color: string, x: string, y: string, size: string) =>
    `radial-gradient(${size} at ${x} ${y}, color-mix(in srgb, ${color} ${p.glow * 100}%, transparent), transparent 70%)`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    @font-face { font-family: RedHat; src: url('${asset('fonts/RedHatDisplay/RedHatDisplay-Regular.woff2')}'); font-weight: 400; }
    @font-face { font-family: RedHat; src: url('${asset('fonts/RedHatDisplay/RedHatDisplay-Medium.woff2')}'); font-weight: 500; }
    @font-face { font-family: RedHat; src: url('${asset('fonts/RedHatDisplay/RedHatDisplay-Bold.woff2')}'); font-weight: 700; }
    * { box-sizing: border-box; margin: 0; }
    html, body { width: ${width}px; height: ${height}px; overflow: hidden; }
    body {
      font-family: RedHat, system-ui, sans-serif; color: ${p.ink}; background-color: ${p.bg};
      background-image: ${bloom(BRAND.blue, '8%', '12%', '520px 420px')}, ${bloom(BRAND.coral, '92%', '10%', '520px 420px')},
        ${bloom(BRAND.yellow, '85%', '95%', '620px 460px')}, ${bloom(BRAND.purple, '10%', '92%', '620px 460px')};
      -webkit-font-smoothing: antialiased;
    }
    .logo { display: block; }
    .eyebrow { font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; color: ${p.accent}; }
    .soft { color: ${p.soft}; }
    /* A browser window around a screenshot: rounded, a slim bar, a long soft shadow. */
    .window {
      border-radius: 16px; overflow: hidden; background: ${p.frame};
      box-shadow: 0 2px 6px rgb(0 0 0 / 8%), 0 30px 80px -20px rgb(0 0 0 / ${theme === 'dark' ? 60 : 28}%);
      outline: 1px solid rgb(${theme === 'dark' ? '255 255 255 / 8%' : '0 0 0 / 6%'});
    }
    .window__bar { height: 34px; display: flex; align-items: center; gap: 8px; padding: 0 16px; }
    .window__bar i { width: 11px; height: 11px; border-radius: 50%; display: block; }
    .window img { display: block; width: 100%; }
    ${css}
  </style></head><body>${body}</body></html>`;
}

function browserWindow(image: string): string {
  return `<div class="window"><div class="window__bar"><i style="background:${BRAND.coral}"></i><i style="background:${BRAND.yellow}"></i><i style="background:#5cc17f"></i></div><img src="${pathToFileURL(image).href}"></div>`;
}

export interface Headline {
  eyebrow?: string;
  title: string;
  text: string;
}

/**
 * A store screenshot, 1280x800: the headline on top, the app in a window rising from the bottom edge. Given two images
 * (light, dark), the window shows the light one cut diagonally by the dark one.
 */
export function storeShot(theme: Theme, image: string | [string, string], h: Headline): string {
  const screen =
    typeof image === 'string'
      ? browserWindow(image)
      : `<div class="window"><div class="window__bar"><i style="background:${BRAND.coral}"></i><i style="background:${BRAND.yellow}"></i><i style="background:#5cc17f"></i></div><div class="split"><img src="${pathToFileURL(image[0]).href}"><img class="split__dark" src="${pathToFileURL(image[1]).href}"></div></div>`;
  return page(
    theme,
    1280,
    800,
    `<header>
       ${h.eyebrow ? `<p class="eyebrow">${escape(h.eyebrow)}</p>` : ''}
       <h1>${escape(h.title)}</h1>
       <p class="soft lede">${escape(h.text)}</p>
     </header>
     <div class="stage">${screen}</div>`,
    `header { text-align: center; padding-top: 58px; }
     .eyebrow { font-size: 15px; margin-bottom: 10px; }
     h1 { font-size: 54px; font-weight: 700; letter-spacing: -0.02em; }
     .lede { font-size: 23px; margin-top: 12px; }
     .stage { position: absolute; left: 50%; top: 236px; width: 1000px; transform: translateX(-50%); }
     .split { position: relative; }
     .split__dark { position: absolute; inset: 0; clip-path: polygon(62% 0, 100% 0, 100% 100%, 38% 100%); }`,
  );
}

/** The store's small promo tile, 440x280: the logo, the name and what it is. */
export function smallTile(theme: Theme): string {
  return page(
    theme,
    440,
    280,
    `<main><img class="logo" src="${LOGO}" width="76" height="76"><h1>Noteme</h1><p class="soft">Notes &amp; productivity, on every new tab</p></main>`,
    `main { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 24px; }
     h1 { font-size: 46px; font-weight: 700; letter-spacing: -0.02em; margin-top: 12px; }
     p { font-size: 17px; margin-top: 4px; }`,
  );
}

/** The store's marquee tile, 1400x560: the pitch on the left, the board on the right. */
export function marqueeTile(theme: Theme, image: string): string {
  return page(
    theme,
    1400,
    560,
    `<section class="pitch">
       <img class="logo" src="${LOGO}" width="72" height="72">
       <h1>Your notes,<br>on every new tab</h1>
       <p class="soft">Quick notes, to-dos, pages, tables and diagrams. Tags, search and a plan for your week.</p>
     </section>
     <div class="stage">${browserWindow(image)}</div>`,
    `.pitch { position: absolute; left: 80px; top: 50%; transform: translateY(-50%); width: 470px; }
     h1 { font-size: 54px; line-height: 1.05; font-weight: 700; letter-spacing: -0.025em; margin-top: 22px; }
     p { font-size: 21px; line-height: 1.45; margin-top: 18px; }
     .stage { position: absolute; left: 610px; top: 70px; width: 860px; }`,
  );
}

/** A title card for the video: 1280x720, shown zoomed 1.5x in its 1080p window, fading in. */
export function titleCard(theme: Theme, title: string, text: string): string {
  return page(
    theme,
    1280,
    720,
    `<main><img class="logo" src="${LOGO}" width="88" height="88"><h1>${escape(title)}</h1><p class="soft">${escape(text)}</p></main>`,
    `main { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; animation: rise 900ms cubic-bezier(.2,.7,.2,1) both; }
     h1 { font-size: 72px; font-weight: 700; letter-spacing: -0.03em; margin-top: 20px; }
     p { font-size: 28px; margin-top: 10px; }
     @keyframes rise { from { opacity: 0; transform: translateY(24px); } }`,
  );
}
