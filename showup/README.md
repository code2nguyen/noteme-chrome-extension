# showup

What Noteme shows of itself: a demo, the Chrome Web Store images and texts, and a narrated video. Everything runs on
the extension built from this checkout, in Playwright's own Chromium with a profile of its own: your Chrome, your
notes and your synced data are never touched.

| Command                | What it makes                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------- |
| `npm run showup:demo`  | Opens Chromium with the extension and the demo loaded, to show it live                |
| `npm run showup`       | The store screenshots (1280x800), promo tiles (440x280, 1400x560), light and dark     |
| `npm run showup:video` | The narrated video for YouTube (1080p mp4) and its subtitles (.srt); macOS and ffmpeg |

What they make goes into `result/<YYYY-MM-DD>/`, ignored by git. Choose one theme and upload
`store-01-*-light.png` through `store-05-*-light.png`, or the matching `-dark.png` files, in that order: the store shows
five. The images and video need the network (Home's photo comes from Wikimedia Commons).

| File             | What to edit there                                                                 |
| ---------------- | ---------------------------------------------------------------------------------- |
| `demo-data.ts`   | The demo's notes, tags and plans, in English, dated from the moment it loads       |
| `listing.md`     | The store listing's texts (en, fr, vi) and the permission justifications           |
| `screenshots.ts` | Which screens the store images show, their headlines and captions                  |
| `video.ts`       | The video's scenes and the narrator's lines (each scene lasts as long as its line) |
| `design.ts`      | The look of the images, promo tiles and title cards                                |
| `browser.ts`     | Starting Chromium with the extension, and the shared waits                         |
| `demo.ts`        | The live demo (`-- --theme dark`, `-- --keep`)                                     |
