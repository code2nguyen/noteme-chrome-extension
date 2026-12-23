# Review guide

What a review of a Noteme pull request looks for: `/code-review`, `/security-review` and human reviewers alike. Noteme is a
new-tab notepad. People keep their notes in it for years, so **losing or corrupting a note is the worst bug there is.**
Rank findings by that.

Report a finding with a concrete failure: the steps or state that lead to it, and what the user sees. Leave out style
nits that Prettier or ESLint already settle, and findings in generated or build output (`dist/`, `test-results/`,
`CHANGELOG.md`, which `scripts/changelog.ts` writes).

## 1. Notes are never lost or corrupted

- **Saves are debounced per note and merged** (`store/effects/item-data.effects.ts`, `item-data-updates.ts`). Check
  that an edit made inside the 300 ms window still reaches storage. Look for edits dropped by a filter, overwritten by
  a later partial update, or lost when the card or view is destroyed before the save runs.
- **A delete stays deleted.** A pending save, a sync from another device or a retry must not bring back a note the
  user removed.
- **Changes from elsewhere** (another tab, another Chrome profile through `chrome.storage.sync`) arrive with a
  different `sourceId` than this tab's `INSTANCE_ID`. A component that applies them must not overwrite edits the user
  is making in it. A component that ignores its own echoes must still apply everyone else's.
- **2.x data is migrated when read, never rewritten** (`services/migration.ts`). A note keeps its stored form until the
  user edits it. Flag any code that writes migrated data back without an edit, or that drops fields 2.x stored.
- **Stored formats are a contract.** The keys (`ART_BOARD_ITEM__<id>`, `ITEM_DATA__<id>`, the board's index lists,
  `PLAN__ITEMS`, `DEVICE__SETTINGS`, `noteme-settings`,
  `noteme-news-seen`) and the shape of each `DataType` are read by older and newer versions on other
  devices. A change to them needs a reader for the old shape, and a parser that falls back instead of throwing
  (`parseSheet` is the pattern): one malformed record must not break the board. The backup file is one too
  (`backup/backup-format.ts`, described in the README): a new kind of record, or a new place where something the user
  made is kept, has to be in it, and `BACKUP_VERSION` goes up when an older Noteme would lose it.
- **Empty versus archived.** An empty note is removed instead of archived. Check that a note with unsaved text is never
  treated as empty.

## 2. Sync through the Chrome profile

- Sync is **on unless switched off** in Settings. Nothing may read or write `chrome.storage.sync` while it is off. A
  device that never made the choice does its first exchange once (`noteme-sync-started`): what the profile holds comes
  in, then what the device holds goes up.
- How the sync is going is in `DEVICE__SYNC_STATUS` (`services/sync-status.ts`): when it last went through, and the
  refusal still standing. It holds Chrome's error text, never a note's.
- Only quick notes and to-do lists sync (`services/sync-policy.ts`). `chrome.storage.sync` allows 8 KB per item and
  about 100 KB in all. A write it refuses is marked for retry (`SYNC__RETRY__<key>`, one marker per key) and sent again
  as the record is then. Check new record types against the quota and the policy.
- **Google Drive** (`backup/drive/sync`, "Syncing with Google Drive" in the README). A change to the merge has to keep
  `replica.spec.ts` and `sync-run.spec.ts` true for any history: every computer ends with the same, and words only go when
  someone who had seen them replaced or deleted them. Missing is never deleted. A kind of thing the user makes that is
  not in `KINDS` does not sync, and `SYNC_VERSION` goes up when an older Noteme would lose it.
- Two tabs run at once. A list stored under one key and read-modify-written by both tabs loses one tab's change; prefer
  one key per record.

## 3. Extension and security

- **Permissions:** `storage`, `unlimitedStorage`, `alarms`, `contextMenus`, `activeTab` and `scripting` (none of them
  shown at install), plus optional `topSites`, `favicon`, `notifications` (asked for when reminders are switched on) and
  `identity` (asked for by Connect, in Settings › Backup › Google Drive). A new permission, host
  permission or `content_security_policy` change affects every user's install prompt and the store review. Flag it,
  and check it is requested only when the feature needs it.
- **The background worker** (`src/worker`, `background.js`) answers the address bar ("nm words" searches, "nm + words"
  adds a note), saves what is right-clicked on a web page ("Save to Noteme") and shows the plans' reminders. Apart from its own state in `chrome.storage.session` (the reminders
  already shown, the badge's note), the one thing it writes is a note added from the address bar
  or from a web page (`newNoteRecords`): in `chrome.storage.local` only, in one `set`, with the board's id lists changed under the Web
  Lock the tabs take for them (`id-lists-lock.ts`) and a `SYNC__RETRY__` marker per record for a tab to send. With the
  Google Drive sync on, it also writes notes, workspaces and plans (`backup/drive/sync`), under that lock and the plans'
  (`plan/plans-lock.ts`), and in no note while a tab has words it has not saved (`services/writing-lock.ts`): whatever
  saves a note's words has to go through `DataService.updateDataItem`, which holds that lock. It never writes in
  chrome.storage.sync, and does not sync with Drive while Chrome's sync is on. It also owns the toolbar button (manifest `action`, no popup):
  a check badge for a few seconds after a note is added, and a click opens the board. Chrome stops it when idle: it must keep nothing in
  memory that it cannot read again, and register its listeners at start. It opens only this extension's own pages;
  a note's text in an address-bar row is escaped (`escapeXml`), since Chrome reads the row as XML. Its record
  (`DEVICE__SETTINGS`) is this device's and never syncs.
- **What comes from a web page is untrusted** (`src/worker/save-page.ts`): its title, addresses and selected text go
  through `asWords`, so the notepad reads them as words, never as markdown or HTML, and only `http` and `https`
  addresses are kept (`webAddress`). `readSelection` is the only code Noteme runs in a page: after a click on its item,
  in the extension's own world, to read the selection and change nothing. Flag anything that reads more of a page, runs
  without that click, or needs a host permission or a content script in the manifest.
- **Manifest V3:** no remote code, `eval`, `new Function` or scripts loaded from a URL.
- **Network:** the only outside calls are Wikimedia Commons (`home/background*.ts`: the search API and the photos it
  returns) and, once the user has connected it, on their click or with the sync they switched on, their own Google Drive
  (`backup/drive`: `www.googleapis.com`, scope `drive.file`). A new host or scope is a privacy question as much as a code one. Commons answers are untrusted: credits are stripped
  to plain text and rendered by interpolation. Flag `innerHTML`, `bypassSecurityTrust*` or `[innerHTML]` fed with
  anything but a constant (`flow/box-menu.ts` uses a constant glyph table).
- **Note content is untrusted too.** It can come from another device, from 2.x data or from a backup file. Markdown, page HTML, flow
  labels and sheet cells must not run script or load remote content when rendered. A sheet formula must not reach
  outside its sheet.
- Never log note text, and never send it anywhere but where the user asked: Chrome sync, a file, their Google Drive.

## 4. Angular (zoneless, signals) and lifetimes

- Every `subscribe`, `addEventListener`, `ResizeObserver`, `setTimeout`/`setInterval` and `requestAnimationFrame` loop
  that can outlive its component is undone in `DestroyRef.onDestroy` or an `effect` cleanup. A document-level listener
  removed only "when the pointer moves" leaks on touch and keyboard.
- Template bindings that call methods run on every change detection. Flag parsing, `JSON.parse` or loops over note data
  there; use a `computed` instead.
- An `effect` that writes signals it reads, or that subscribes without cleaning up when its inputs change.

## 5. UI

- UI is built from c2n `c2-*` elements, styled only through their documented `--c2-*` variables. `CLAUDE.md` has the
  rules. Flag native controls without a `c2n-ignore` comment, box styles (`border`, `padding`, `background`, `color`,
  size) on a `c2-*` host, and shadow-DOM reach-ins. `npx -y @c2n/mcp validate src` must pass.
- **Text size:** Settings scales text with `--ntm-text-scale`. A size computed in TypeScript in pixels (card heights,
  row counts, menu positions) must follow it, or the layout breaks at Larger.
- Light and dark themes both, and the phone width the board supports.

## 6. Text and languages

- All user-facing text goes through `t('…')`, with the same keys in English, French and Vietnamese
  (`src/app/i18n/messages`, checked by `language.spec.ts`). The store listing and manifest strings are in
  `src/_locales/{en,fr,vi}`.
- Text inside c2n components is translated through `addTranslations` in `src/app/i18n/components`, not by patching the
  component.
- Dates and numbers are formatted through `Intl` with the app's locale, never by hand.

## 7. Tests

- A behaviour change comes with a Playwright test in `e2e/web.spec.ts`, or in `e2e/extension.spec.ts` when it depends on
  real `chrome.storage` (sync, two tabs, quota). A bug fix's test fails without the fix.
- Logic without UI (migration, parsers, sync policy, search) gets a Vitest spec next to it.
- Tests wait on a state (`expect.poll`, `toBeVisible`), not on fixed timeouts, unless the wait is the behaviour itself
  (a debounce).

## 8. Commits

Subjects are Conventional Commits with the area as scope, written for a user (`fix(sheet): …`). They become the
changelog and the store's "What's new", so flag an internal or vague subject on a `feat` or `fix` commit.
