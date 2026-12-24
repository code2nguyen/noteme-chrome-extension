# Noteme

Noteme is a Chrome extension that replaces the new tab page with a personal notepad.

## Features

### Home

The new tab opens on Home: a clock (which opens your notes), the date, a quote of the day, your most visited sites and
a photo behind it all.

- Photos from Wikimedia Commons, one a day by default or changed automatically, by theme, and downloaded ahead so the
  tab opens at once; "Change now" moves to the next one.
- Quotes from bundled, public-domain lists in English, French and Vietnamese (proverbs, folk verse and classical
  lines), mostly in the browser's language, ordered so no two days in a row share a theme or an author.
- Your notes in a carousel under the clock, of every kind: notes, pages, to-do lists, sheets, tables and flows.

### Notes on a board

Each workspace on the board (`main-board`) holds notes as cards, laid out by `c2-masonry`. **New** (or a key on the board:
<kbd>N</kbd> a note, <kbd>P</kbd> a page, <kbd>F</kbd> a flow, <kbd>T</kbd> a to-do list, <kbd>S</kbd> a sheet,
<kbd>B</kbd> a table) adds one:

- **Note**: a quick thought on ruled paper (`c2-notepad`): bold, italic, underline, strike, inks, highlighters and
  checklists; pads, rulings and paper colours from its Paper button.
  Paste or drop an image (a screenshot, a copied picture) into a note or a page; click it to resize it from its
  handle, or with Alt+← and Alt+→.
- **Page**: a full page (`c2-page-editor`), opened on its own: headings, lists, to-dos, quotes, code blocks, dividers
  and tables with sums, formulas and cell styles; Markdown shortcuts and a `/` menu. Its card on the board shows the
  whole page as it is laid out, scrolling inside the card; click it to open the page and write. Only
  the pages on screen, or close to it, are drawn.
- **Flow**: boxes and arrows (`c2-flow`): shapes, papers, inks and icons from a box's right-click menu, labelled
  arrows, and add, tidy up and fit from a toolbar. A box can hold **fields** (a name, a type, a primary or foreign key)
  to design a data schema: arrows run between two fields, and each end shows its cardinality (one, zero or one,
  many…) from the arrow's right-click menu.
- **To-do list**: tasks checked off right on the card (`c2-todo-list`): drag to reorder, swipe to archive, a progress
  ring, renamed in its heading.
- **Sheet**: rows, columns and formulas worked on its card (`c2-spreadsheet`), with the totals of the selection;
  copied cells paste into a page as a table. Right-click a cell or header to manage rows and columns.
- **Table**: a simple, editable table (`c2-table`) with named columns, gentle horizontal dividers, and controls to
  add and remove rows and columns in its right-click menu. Click a header to rename it and double-click cells to edit them.
  The card's Style menu toggles a tinted header and alternating row backgrounds. Both sheets and tables fill their cards,
  adapt when the card is resized, and support double-clicking a column divider to fit its contents.

- **Workspaces**: My notes is the default and contains all existing notes after an upgrade. Click the workspace name to
  open its board, or its chevron to switch, create or edit workspaces with a name, icon and color. Move a note from its
  actions menu. Deleting a workspace returns its notes to My notes. The workspace selected stays selected from one view
  to the next and after a reload, and every open tab shows it: switch in one, and the others follow.
- Arrange the board: move cards by their handle, resize them by their edges, pin one so it stays in place.
- Notes you have not edited lately move to **Older notes**, filtered by kind; pin one to bring it back to the board.
- **Archive** is shared by every workspace. It keeps notes with their workspace membership, so restoring one puts it
  back in its workspace; select several to restore or delete them together from the action bar.
- **Notifications**: the bell lists what was done in the last minute. Undo brings a deleted note back where it was, as
  it was written, and unpins one pinned from the Older notes. Deleting forever from the Archive asks first instead, and
  cannot be undone.
- **Search** (<kbd>Ctrl</kbd>/<kbd>⌘</kbd> <kbd>K</kbd>) finds words anywhere: in notes, pages and their tables,
  flows, lists, sheets, tables and the archive, across workspaces. Choosing an active note opens its workspace.
- **Save** (<kbd>Ctrl</kbd>/<kbd>⌘</kbd> <kbd>S</kbd>): notes of every kind save themselves as you write. The shortcut saves
  at once, with the title, task or cell still open, and a message confirms it.
- **Tags**: write a hashtag anywhere in a note, a list (its title or a task), a sheet or table (its title or a cell):
  `#work`, `#vinh`. The note has that tag; erase it and the tag goes. A page or a flow has its tags in its bar instead:
  click there and write them (`#work #travel`, or `work, travel`). Tags go wherever the note goes (a quick note's
  or a list's sync with it), and each card shows its own. The **Tags** button in the bar opens the current workspace’s tags: tap some to show their notes (a note with any of them). The
  search reads hashtags too: `#work bilan report` looks for "bilan report" in the notes tagged work, here and from the
  address bar.
- **From the address bar**: type `nm`, a space, then words, in any tab. The notes that hold them are listed under the
  bar; pick one to open it, or press Enter to open the board's search on the words.
- **Add a note from the address bar**: type `nm + ` then the note (`nm + call the dentist`) and press Enter, or pick
  the "Add a note" row under the notes found. The note goes first on the board and you stay on your page. A check on
  Noteme's toolbar button says it was added (seen when Noteme is pinned; click the button while the check shows, about 5 seconds, to see the note, and after that
  it opens the board), and so
  does a notification when notifications are allowed. <kbd>Alt</kbd> <kbd>Enter</kbd> opens the
  board on it, and `nm +` alone opens a new note to write.
- **Save from any web page**: right-click selected text, a link or the page itself, then **Save to Noteme**. The note
  holds the text with its line breaks, or the link, then the page's title with its address under it. It goes first on
  the board and is confirmed like a note added from the address bar; you stay on the page. A selection longer than
  50,000 characters is cut there, and the note says so. On a Mac, a right-click on a word selects it: the word is then
  saved with the page. The item is not on images that are not links, nor on Chrome's own pages. In an Incognito window
  it is there only if you allow Noteme in Incognito in Chrome's settings; a page saved from one is a note like any
  other, kept (and synced) after the window is closed.

### Plan

An optional week and month calendar (`c2-week-planner`, `c2-month-planner`), switched on under Settings → Features:
plans for a whole day or with a start and end time.

**Reminders** (Settings → Plan, off by default) show a notification before a plan starts: when it starts, or 5
minutes to an hour before, and at 9:00 for a plan that lasts all day. Switching them on asks Chrome for the
notifications permission. A click on a reminder opens the plan's week.

### Settings

- Theme light, dark or following the system; text size from Small to Larger.
- Language: English, French or Vietnamese, the c2n components included.
- What Home shows: clock, date, quote, site shortcuts, photos and their themes.
- **Sync** with your Chrome profile (`chrome.storage.sync`), on unless you switch it off. Settings says when the notes
  were last synced, has a button to sync now, and says what went wrong when Chrome refuses a note. Quick notes, to-do lists and tables sync; pages,
  flows and sheets stay on the device, as does a note too long for Chrome sync (8 KB an item, about 100 KB in all).
  Notes refused by a full sync storage are sent again once room is freed.
- **Storage**: how much room the notes take on the computer, the images and photos kept with them, and, with sync on,
  how full Chrome sync is and how many notes wait for room in it.
- **Backup**: save everything you made in one file, and restore from it, here or on another computer. Before anything is
  written, Settings says what the file holds and what restoring will do. It adds and never deletes (see
  [The backup file](#the-backup-file)).
- **Google Drive**: the same backup, saved in the user's own Drive and restored from it on another computer, once they
  connect it (see [Google Drive](#google-drive)).
- **See what's new** opens the list of the latest features again (below).

After an update with something worth telling, Home shows a **What's new** button with a dot. Nothing opens by itself.
It lists the features that came since the last ones seen, 6 at most, and **Show me** takes to the notes and points at
the control. Opened in one tab, it is seen in all of them; a new install is told of nothing.

Everything else is kept on the device in `chrome.storage.local`. Images pasted or dropped into a note or a page are
kept on the device too, in IndexedDB (`noteme-images`), and never sync: a note holds only `noteme-image:<id>`, so a
synced note shows a placeholder for its images on another computer. An image pasted from a web page is copied there
too, so it is not fetched from its site again; one whose site does not let other pages read it (no CORS) keeps its
web address and loads from that site. Images no note refers to any more are deleted after a week.

## Stack

Angular 22 (standalone, zoneless, signals) with NgRx 22 for the store, and the [c2n web components](https://code2nguyen.github.io/web-components/)
1.0.43 (`@c2n/components`, `@c2n/core`, `@c2n/feather-icons`, `@c2n/phosphor-icons`, `@c2n/symbols`) for every piece
of UI: `c2-masonry` for the board; `c2-notepad`, `c2-page-editor`, `c2-flow`, `c2-todo-list`, `c2-spreadsheet` and `c2-table` for
the notes; `c2-week-planner` and `c2-month-planner` for Plan; `c2-split-panel` and `c2-action-bar` for the archive;
`c2-carousel` on Home; `c2-skip-link`, `c2-modal`, `c2-sheet`, `c2-menu`, `c2-search-field`, `c2-select`,
`c2-toast` and the rest of the controls. The theme is c2n's: its tokens (`@c2n/components/tokens.css`),
which `src/styles.scss` maps the Noteme palette onto, and the base theme of the components Noteme uses
(`src/c2n-theme.generated.css`). The whole base theme covers 144 components and is four times the size; `npm run
theme` writes the part Noteme needs, and CI fails when it is out of date: run it after adding a c2 component or
upgrading c2n.

Translations are Noteme's own (`src/app/i18n`): typed message keys in English, French and Vietnamese, and the c2n
components' French and Vietnamese registered with `addTranslations` (`src/app/i18n/components`). English ships with
the app; French and Vietnamese are files of their own, read before the app starts when Noteme speaks one of them.

A new tab loads only what Home draws: each route and the settings sheet bring their own elements, and the search
library and the toasts are read the first time they are used. The build's budgets (`angular.json`) sit just above
today's sizes, so a change that makes the first load heavier fails the build.

The page is the whole app but for a small background service worker (`src/worker`, built into `background.js` by
`scripts/build-worker.ts` with esbuild): it answers the address bar, saves what is right-clicked on a web page, syncs
with Google Drive and shows the reminders, with one `chrome.alarms` alarm per plan to come. What only it says is in
`src/worker/texts.ts`, not in the app's messages, which weigh on every new tab. It shares the app's framework-free code
(search, plans, texts) and can import nothing that needs a document: Angular, NgRx or a c2 element in its imports fails
the build. What it needs from the settings, which
live in `localStorage` where it cannot read, the app copies to `DEVICE__SETTINGS` in `chrome.storage.local`. A note
added from the address bar or a web page is written by the worker to `chrome.storage.local` only, with a `SYNC__RETRY__` marker per
record: an open Noteme tab (or the next one opened) sends it to `chrome.storage.sync`.

### Permissions

None of those the extension is installed with shows a warning, or asks anything again on an update:

- `storage`, `unlimitedStorage`: the notes, on the device and in the Chrome profile.
- `alarms`: the reminders, and the sync with Google Drive.
- `contextMenus`: "Save to Noteme" in the menu of a right-click.
- `activeTab` and `scripting`: read the page's title, and the selection with its line breaks, which Chrome's menu does
  not give. Chrome opens a tab to Noteme only once the user uses Noteme in it, and until the tab leaves the page;
  Noteme reads it only when "Save to Noteme" is chosen. Where Chrome refuses (its store, a frame of another site, a PDF), the menu's own text is saved.

Asked for when they are first needed: `topSites` and `favicon` (site shortcuts), `notifications` (reminders) and
`identity` (Google Drive). There is no host permission and no content script.

`AGENTS.md` and `CLAUDE.md` hold the rules for coding agents (use a `c2-*` element for every control, check its API
with the c2n MCP server, validate the markup); `npx c2n-skill install` refreshes the c2n skill and MCP configuration.

## The backup file

`noteme-backup-<date>.jsonl.gz` is gzip-compressed text (UTF-8) with one JSON record a line, so it can be read without
Noteme. It is not encrypted. The code is in `src/app/backup`: `backup-format.ts` writes and reads the file,
`backup-merge.ts` works out what a restore changes, `backup-restore.ts` reads the device and carries it out. None of
them knows Angular or where the file is kept.

The first line is the header, then come the records, and the last line counts them:

```json
{ "format": "noteme-backup", "version": 1, "created": "2026-12-23T12:00:00.000Z", "app": "3.0.10" }
{ "type": "settings", "settings": { "theme": "dark" } }
{ "type": "workspace", "workspace": { "id": "…", "name": "Work", "icon": "work", "color": "blue", "createdDate": "…", "modifiedDate": "…" } }
{ "type": "plan", "plan": { "id": "…", "title": "Dentist", "date": "2027-01-05" } }
{ "type": "note", "card": { "id": "…", "boardId": "defaultArtBoard" }, "text": { "id": "…", "dataType": "markdown", "data": "…" } }
{ "type": "image", "id": "…", "mime": "image/png", "data": "<base64>" }
{ "type": "end", "records": 5 }
```

- **What is in it.** Notes of every kind, archived ones included, as they are stored (`ART_BOARD_ITEM__<id>` and
  `ITEM_DATA__<id>`): one from Noteme 2.x is in its own form, also of a kind Noteme no longer shows. Words typed and not
  saved yet are there. So are the workspaces, the plans, the settings and the images the notes show.
- **What is not.** What belongs to the device or the tab: `sourceId`, `trust` and `silent`, the `SYNC__` and `DEVICE__`
  records, the photos of Home, whether the device syncs. Nor notes nothing was written in, deleted workspaces, and
  images this device does not have.
- **Version.** `version` goes up with any change an older Noteme would lose something by not knowing. A newer file is
  refused; every older one is still read.
- **Reading.** The file is not trusted: a record that is damaged, or is not what it says, is left out and counted, and a
  field the app could not use is dropped. A file cut short gives what comes before the cut.

Restoring compares notes by id, and by the ids a note had before (`replaces`):

- A note that is not here comes back under a new id, as with Undo: it may have been deleted, and a deleted id is never
  used again. Its card notes where it came from (`restoredFrom`: the id and date of the version restored), so the same
  file restored twice adds nothing.
- A note that is here keeps the newer version. The older one is only let go when nothing in it can be lost: it is in the
  file, or `restoredFrom` shows it was not written in since both sides had it. Otherwise it goes to the Archive as a note
  of its own. When the file has older versions, Settings offers to put them in the Archive too, for words lost since the
  backup. A note's place, colour, pin and workspace stay as they are here.
- A workspace takes the newer name, icon and colour, but never a name another one has here.
- Plans have no date to compare: missing ones are added, the others are left alone. The settings come back only where
  none were changed yet.
- Each note is written whole or not at all, its words before its card. What could not be saved is said, and restoring the
  file again completes it. The writes go through the same storage as any other, so sync, its quota and its 8 KB limit
  work as usual.

## Google Drive

The code is in `src/app/backup/drive`: `drive-client.ts` speaks to Drive's REST API and knows neither Angular nor
Chrome, `drive-auth.ts` has the token from Chrome, `drive.service.ts` ties them to Settings.

- **Access.** The scope is `drive.file`: Google shows Noteme only the files it made, none of the user's others. Chrome
  keeps the account and its tokens; Noteme stores none. `identity` is an optional permission, without a warning, asked
  for by the click on Connect. Nothing is sent to Google before that, nor without a click after it unless the sync is
  switched on (below).
- **What is saved.** The backup file, readable by whoever can open the user's Drive. Its private properties
  (`appProperties`) say which computer saved it, when, on which system and how much
  of each kind it holds.
- **One file for each computer.** Saving again takes the place of the backup of that computer alone, so a new, empty
  Noteme never takes the place of a full one. Nor does one that lost something: with less than half of what
  the last one held of any kind (notes, papers, pictures, plans), a backup is saved next to it. Google Drive keeps
  earlier versions of a file for a time.
- **Finding it.** By a property, not by its name or folder: the user can rename it and move it. One in the bin is left.
- **What fails.** Google asks the user only when they click, and that wait can be left. A connection lost while sending
  goes on from where it was. A refused token is asked for again once. What
  may pass is tried again, 5 times in all; the rest is said at once.
- **Disconnect** forgets the account on this computer only. Taking the access back for every computer is done in the
  Google account (Security > Third-party connections).

### Syncing with Google Drive

Switched on in Settings › Backup, it keeps the notes of every kind, their pictures, the Archive, the plans and the
workspaces the same on every computer connected to the same Drive. The settings stay each computer's own. The code is in
`src/app/backup/drive/sync`, and the background worker runs it (`src/worker/drive-sync.ts`): half a minute after a change,
every 5 minutes, and when a Noteme tab is opened or looked at again.

- **One file for each computer.** Drive cannot refuse a write made without knowing of another, so no file has two
  writers: each computer says all it has in its own file, and reads those of the others. A file is only read again once it
  was saved again, and only saved when what it says has changed.
- **Who had seen what.** Beside a note's words, its card, its place on the board, each plan and each workspace, the file says which change of each computer it
  includes (a version vector, `replica.ts`). A version written by someone who had seen the other takes its place. Two
  written apart are told from that: the newer one stays, and a note's other words go to the Archive as a note of their
  own, the same one on every computer. Dates only choose between those two, so a computer whose clock is wrong loses
  nothing.
- **Deleting.** What is missing from a file is not taken for deleted: a deletion is a record. A note written in elsewhere
  before its deletion was known there comes back, one that only moved does not. When more than half of the notes, and at
  least 5, are gone from a computer at once, nothing syncs until Settings has asked whether they were deleted.
- **Old copies.** A computer that joins may have the notes as they were long ago, from Chrome's sync. Each note and plan
  remembers the versions it had before (`past`: the first 4 and the last 16, by the start of their hash): one of those is
  an old copy, not another version. It goes to no Archive, and brings no deleted note back. A deleted plan does come back: only a restored backup brings one.
- **While someone writes.** A note changed in the last 5 seconds waits for the next sync. A tab holds a Web Lock for as
  long as it has words it has not saved (`services/writing-lock.ts`), and the worker writes in no note meanwhile: the tab
  would save them over what came from Drive. Whatever is left for the next sync is remembered as it was, as if there had
  been none, and nothing is sent until nothing is left.
- **Not next to Chrome's sync.** That one keeps the newer of two notes by their dates, whoever had seen what, so each would
  undo what the other does. Switching one on in Settings switches the other off on that computer, and the worker does not
  run while Chrome's is on.
- **Another account, a copied profile.** A computer knows its file by the last 10 savings of it. One whose file is no longer there starts as a new one, and takes nothing
  for deleted. One that finds that another saved its file takes a name of its own.
- **Changed by someone else.** Another program that may write to the Drive could put anything in a file. Its private
  properties, which only Noteme can write, have the SHA-256 of its content: one that does not match is not read, and its
  computer saves it again.
- **Pictures** are files of their own, sent once, and looked for again once a day. Those no note shows any more are not deleted from Drive.

The file is gzip-compressed text with one JSON record a line, not encrypted, and is read as carefully as a backup:

```json
{ "format": "noteme-sync", "version": 1 }
{ "type": "note", "card": { "id": "…" }, "text": { "id": "…" }, "marks": { "card": { "clock": { "<computer>": 1798027200000 }, "at": 1798027200000 }, "place": { "clock": {}, "at": 0 }, "text": { "clock": {}, "at": 0, "past": ["<hash>"] } } }
{ "type": "plan", "plan": { "id": "…" }, "clock": {}, "at": 0 }
{ "type": "workspace", "workspace": { "id": "…" }, "clock": {}, "at": 0 }
{ "type": "deleted", "kind": "text", "id": "…", "past": ["<hash>"], "clock": {}, "at": 0 }
{ "type": "end", "records": 4 }
```

What a computer remembers between two syncs is in `DEVICE__DRIVE_LEDGER`, how the last one went in
`DEVICE__DRIVE_SYNC_STATUS`, and whether it is on in `DEVICE__DRIVE_SYNC`.

### The OAuth client

It is in `src/manifest.json` (`oauth2`) and only lets the store's ID sign in. To try it with a build:

```sh
npm run build && npm run google:key
```

then load `dist/noteme-chrome-extension` unpacked, **in a Chrome profile kept for tests**: where Noteme is installed from
the store, a build with the same ID takes its place and works on its notes. While the Google Cloud project is in
"Testing", only its test users can connect, for 7 days at a time.

## Develop

Requires Node.js 22.22.2+ or 24.15+.

```sh
npm install
npm start          # http://localhost:4200, notes are kept in localStorage instead of chrome.storage
npm run watch      # rebuild dist/ on change, for loading as an unpacked extension
npm run watch:worker  # next to it, once its first build is done: rebuild the background worker on change
npm run build      # production build in dist/noteme-chrome-extension: the page, then the background worker
npm test           # unit tests (vitest)
npm run e2e        # build, then Playwright: the web build and the unpacked extension (real chrome.storage)
npm run lint
npm run type-check
npm run format:check
npm run theme        # rewrite src/c2n-theme.generated.css (after adding a c2 component or upgrading c2n)
```

The Playwright suites (`e2e/`) write screenshots of every verified state to `test-results/screenshots/`. Set
`CHROMIUM_PATH` to use an installed Chromium instead of Playwright's download (`npx playwright install chromium`).

Load the extension: `chrome://extensions` → Developer mode → **Load unpacked** → `dist/noteme-chrome-extension`.

### Demo, store images and video

`showup/` holds what Noteme shows of itself: the demo data, the store listing's texts and the scripts that make the
store images and the video, into `showup/result/<date>/`. See `showup/README.md`, or ask Claude Code for the
`showup` (images) or `showup-video` (narrated video) skill.

- `npm run showup:demo` opens Chromium with the extension and the demo, in a profile of its own.
- `npm run showup` makes the store screenshots and promo tiles.
- `npm run showup:video` makes the narrated video for YouTube (macOS and ffmpeg).

### Local c2n components

To try changes to the c2n components before they are published, link a checkout of the web-components repo next to
this one (`C2N_REPO` points elsewhere). package.json and the lockfile keep the published versions.

```sh
# in ../web-components: npm install first (the umbrella package is generated from the installed components), then after each change
npm run build -w packages/umbrella && npm run build -w packages/icons/feather-icons && npm run build -w packages/tools/theme

# back in this repository
npm run c2n:link     # node_modules/@c2n/components, core, feather-icons and theme -> ../web-components
npm run c2n:unlink   # back to the published packages
```

`npm install` also puts the published packages back; run `npm run c2n:link` again after it.

## Release

Two branches: `develop`, the default, takes the pull requests; `main` holds the released versions only, and only the
release workflow moves it: the "main: releases only" ruleset rejects every other push to `main`, and the workflow
pushes with a deploy key (write access, its private key in the `RELEASE_DEPLOY_KEY` secret) that the ruleset lets
through.

CI (`.github/workflows/ci.yml`) runs lint, format, type-check, the unit tests, the changelog check, the production
build and both Playwright suites (Chromium only) on every pull request and push to `develop` or `main`, and keeps the packaged zip as the `extension` artifact.

Releasing takes two runs from the Actions tab (**Run workflow**), so a version can wait on GitHub before it goes to
the store:

1. **Release a new version** (`.github/workflows/release.yml`), on `develop`, with a choice of patch, minor or major.
   It runs the same checks, then `npm version <bump>`: package.json and `src/manifest.json` get the new version and
   `CHANGELOG.md` the commits since the last release, committed as `<version>` and tagged `v<version>`. It pushes both
   to `develop`, fast-forwards `main` to it, then creates a GitHub release with `noteme-<version>.zip` and that version's notes. Nothing to edit by
   hand, the changelog included; `git pull` afterwards.
2. **Publish to the Chrome Web Store** (`.github/workflows/publish.yml`) sends a release's zip, the one built and
   tested in step 1, to the store: the latest release, or the tag you type (`v3.0.1`). Then submit for review, staged
   (approved, then published from the dashboard) or upload only. Its summary has the store's "What's new" text.

The store refuses a version it already has, so each upload needs a new version from step 1.

`npm run package` zips with the system's `zip` command, which Linux, macOS and the workflow's Ubuntu runners have; on
Windows, run it from WSL or install a `zip` on the PATH.

### Changelog

`CHANGELOG.md` and the release notes are generated from the commit history (`scripts/changelog.ts`), so write commit
subjects as [Conventional Commits](https://www.conventionalcommits.org) with the area as scope, in words a user
understands: `feat(plan): drag an event to another day`. `feat`, `fix` and `perf` commits and breaking changes
(`feat!:`) are listed; `chore`, `ci`, `test`, `docs`, `refactor` and the like are not. A `Changelog: <text>` line in
the commit body words the entry differently, and `Changelog: skip` leaves the commit out.

- `npm version` files the commits since the last release under the new version and commits `CHANGELOG.md` with it;
  CI fails when the file is stale.
- **Release a new version** puts that version's notes in the GitHub release. **Publish to the Chrome Web Store** writes, in its
  summary, a plain-text "What's new" of that release and the ones before it, the last 10 releases at most rather than
  the whole history, ready to paste (the store's API takes no release notes).
- Preview a release's notes, by version: `npm run changelog -- --notes 3.1.0` (markdown, as in the GitHub release)
  or `npm run changelog -- --store 3.1.0` (the store text; `--releases 5` for fewer). An unreleased version gets the
  commits since the last release.

### What's new

The features Noteme tells its users about are not the changelog: they are chosen, and written by hand in English,
French and Vietnamese, in `src/app/whats-new`:

- `news.ts`: the list, newest first. Add yours at the top: `{ id: 'undo-bell', version: 'next' }`.
- `news-texts.ts`: its title, its line and the words of each step of its tour, in the three languages.
- `tours.ts`: the view and the controls "Show me" points at, in one to three steps, or `null` for none.

The type check fails while one of the three is missing, and the unit tests while a text is empty. `'next'` is the
version until the release: `npm version` (so **Release a new version** too) runs `scripts/whats-new.ts`, which writes
the new number in its place, in the commit of the release. A release with no entry shows no sign.

A device remembers the ids it has shown (`noteme-news-seen`, in `localStorage`), not a version: never change or reuse
an `id`. An old entry can be taken out of the three files once the list is long.

### One-time setup

The publish workflow signs in as a Google Cloud service account that the store lets publish.

1. In a Google Cloud project, enable the **Chrome Web Store API** and create a service account (no roles needed).
2. In the [developer dashboard](https://chrome.google.com/webstore/devconsole), **Account** → service accounts:
   add the service account's email. Note the **publisher ID** shown there and the extension's **item ID**.
3. On GitHub, **Settings → Environments → New environment** `chrome-web-store`, with:
   - variables `CWS_PUBLISHER_ID` and `CWS_ITEM_ID`;
   - either a JSON key of the service account as the secret `CWS_SERVICE_ACCOUNT_KEY`,
   - or, keyless, a Workload Identity Federation provider for this repository as the variable
     `GCP_WORKLOAD_IDENTITY_PROVIDER` (`projects/<number>/locations/global/workloadIdentityPools/<pool>/providers/<provider>`)
     and the service account's email as `CWS_SERVICE_ACCOUNT`. Grant the pool's principal for this repository
     _Service Account Token Creator_ on the service account, and enable the IAM Service Account Credentials API.
   - Optionally, required reviewers, so each release waits for a click before anything reaches the store.

Check an item by hand with the same script:
`CWS_ACCESS_TOKEN=$(gcloud auth print-access-token --scopes=https://www.googleapis.com/auth/chromewebstore) CWS_PUBLISHER_ID=… CWS_ITEM_ID=… node scripts/chrome-web-store.ts status`.

## Upgrading from 2.x

Version 3 is a Manifest V3 extension and reads the data 2.x stored, unchanged:

- Text notes were Quill documents. They open converted to the notepad's markdown: bold, italic, underline, strike
  and checklists are kept, headings become bold lines, bullet and numbered lists keep a textual marker, links keep
  their URL in parentheses; colours, fonts, sizes and images are dropped. A note is only rewritten in the new
  format when you edit it.
- Vocabulary notes are gone; existing ones open as JSON code notes.
- The 13 note colours map onto the notepad's six paper colours.

## License

Noteme is licensed under the [MIT License](LICENSE).
