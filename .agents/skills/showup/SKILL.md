---
name: showup
description: Make Noteme's Chrome Web Store images (the five store screenshots, spares, the promo tiles) from the built extension with the demo data, into showup/result/<date>/. Use when asked for store screenshots, marketing images, promo tiles, or to refresh the store listing's pictures or texts.
---

# showup: the store images

Everything lives in `showup/` (see `showup/README.md`). The images come from the extension built from this checkout, in
Playwright's own Chromium with a throwaway profile and the demo (`showup/demo-data.ts`): never from the user's Chrome.

1. Run `npm run showup` (it builds first; about two minutes). It needs the network: Home's photo comes from Wikimedia
   Commons. If it fails on a selector, check the step in `showup/browser.ts` or `showup/screenshots.ts`.
2. Look at every `store-*.png` and `promo-*.png` in the newest `showup/result/<date>/` with the Read tool before
   reporting. Check: Home has a photo, no text is cut, no menu is half open, the demo text is English, light and dark
   both look right. Fix and run again rather than hand over a broken image.
3. Report the folder, and which files to upload: `store-01` to `store-05` (the store shows five, in that order) in the
   theme the user prefers, `promo-small-*` (440x280) and `promo-marquee-*` (1400x560). `store-06` and later are
   spares.

To change what the images say, edit `SHOTS` in `showup/screenshots.ts` (headline and caption per screen); to change
their look, `showup/design.ts`; to change the notes shown, `showup/demo-data.ts` (English only). Keep every claim
true of the app: check the README's Features before writing one.

The listing's texts (name, short and long description, in English, French and Vietnamese) are in
`showup/listing.md`. When a release changes what Noteme does, update it there with the images, and remind the user to
paste the long description into the store dashboard by hand.

For a listing-text-only request, edit `showup/listing.md`; update the `appDescription` locale messages when changing a
short description. Check each claim against the README's Features and each permission against `src/manifest.json`.
Report the copy that changed and remind the user to paste the long description into the store dashboard by hand.
