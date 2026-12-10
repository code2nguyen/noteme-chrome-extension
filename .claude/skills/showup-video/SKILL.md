---
name: showup-video
description: Make Noteme's narrated product video for YouTube (1080p mp4 with a spoken English voice-over, and .srt subtitles) from the built extension with the demo data, into showup/result/<date>/. Use when asked for a demo video, a promo or YouTube video, or a walkthrough with voice.
---

# showup-video: the narrated video

Everything lives in `showup/` (see `showup/README.md`). The video is filmed from the extension built from this
checkout, in Playwright's own Chromium with a throwaway profile and the demo (`showup/demo-data.ts`): never from the
user's Chrome. The voice is macOS's `say`; ffmpeg mixes it in (`brew install ffmpeg` if missing).

1. Run `npm run showup:video` (it builds first; about two minutes). `-- --theme dark` films it in dark;
   `-- --voice "Ava (Premium)"` uses another voice (`say -v '?'` lists those installed; Premium and Enhanced voices,
   from System Settings, Accessibility, Spoken Content, sound far more natural than the default Samantha).
2. Check the result before reporting: pull a frame from each scene with
   `ffmpeg -ss <seconds> -i <mp4> -frames:v 1 <png>` (the .srt gives each scene's start) and look at them with the Read
   tool. Each frame should show what its line says, with no blank or half-loaded screen.
3. Report the .mp4 and the .srt (upload it to YouTube as the subtitles), the length, and the voice used.

The video shows Noteme being used, not a series of screens: a note typed from Home, a task added and ticked, a note
sent from the address bar, a tag picked, a search that opens a page, a checklist line, a sheet total that follows a
cost, a database flow and a plan added on the week. A drawn pointer shows each click, and the scenes are joined by
transitions. Headless Chromium has no address bar, so that one is drawn over the page, while the note itself reaches
the extension as Chrome hands it over. Keep the video under two minutes: the script prints its length.

The scenes are `SCENES` in `showup/video.ts`: each scene lasts as long as its line, so editing the
words is enough. Keep every claim true of the app (check the README's Features), and never say the extension is free
unless the user confirms it.
