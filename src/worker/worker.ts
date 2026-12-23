/**
 * Noteme's background service worker (manifest `background`), built on its own by scripts/build-worker.ts: no Angular,
 * no DOM. It answers the address bar ("nm words" searches the notes, "nm + words" adds them as a note, which the
 * toolbar button's badge confirms), shows the reminders of the plans and syncs with Google Drive (drive-sync.ts). Chrome
 * stops it when idle and starts it again
 * for an event, so it keeps nothing in memory that it cannot read again, and registers every listener right away.
 */
import type Fuse from 'fuse.js';

import { localeTag, resolveLanguage } from '../app/i18n/language';
import { message } from '../app/i18n/messages';
import { withIdListsLock } from '../app/services/id-lists-lock';
// A worker cannot wait for a language to load: every one comes with it.
import '../app/i18n/messages/all';
import { parsePlans, PlanItem } from '../app/plan/plan';
import {
  isReminderDue,
  REMINDER_PREFIX,
  reminderKey,
  reminderLead,
  reminderPlan,
  reminderText,
  upcomingReminders,
} from '../app/plan/reminders';
import { DEVICE_SETTINGS_KEY, DeviceSettings, parseDeviceSettings } from '../app/services/device-settings';
import { noteLabel } from '../app/services/search-index';
import { ART_BOARD_ITEM_PREFIX, ITEM_DATA_PREFIX, PLAN_KEY } from '../app/services/storage-keys';
import { listenForDriveSync } from './drive-sync';
import {
  escapeXml,
  newNoteRecords,
  noteToAdd,
  omniboxAddRow,
  omniboxIndex,
  OmniboxNote,
  omniboxNotes,
  omniboxSuggestions,
  omniboxTarget,
} from './omnibox';

const BASE = chrome.runtime.getURL('index.html');
const ICON = chrome.runtime.getURL('assets/icons/noteme-icon-128.png');

/** The settings as last read, for as long as Chrome keeps the worker; read again once they change. */
let cachedSettings: Promise<DeviceSettings> | undefined;

function deviceSettings(): Promise<DeviceSettings> {
  cachedSettings ??= chrome.storage.local.get(DEVICE_SETTINGS_KEY).then(
    (stored) => parseDeviceSettings(stored[DEVICE_SETTINGS_KEY]),
    (error: unknown) => {
      cachedSettings = undefined;
      throw error;
    },
  );
  return cachedSettings;
}

function parseJson(text: unknown): unknown {
  try {
    return typeof text === 'string' ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

async function plans(): Promise<PlanItem[]> {
  const stored = await chrome.storage.local.get(PLAN_KEY);
  return parsePlans(parseJson(stored[PLAN_KEY]));
}

// --- The address bar ---

/** The notes as last read, for as long as Chrome keeps the worker; read again once a note changes. */
let index: Promise<Fuse<OmniboxNote>> | undefined;

function notesIndex(): Promise<Fuse<OmniboxNote>> {
  index ??= chrome.storage.local.get(null).then(
    (stored) => omniboxIndex(omniboxNotes(stored)),
    (error: unknown) => {
      index = undefined;
      throw error;
    },
  );
  return index;
}

chrome.omnibox.onInputStarted.addListener(() => {
  // Read ahead: the first letters typed already find notes.
  void notesIndex().catch(() => undefined);
});

/** Counts what is typed: an answer found for letters typed before the latest ones is dropped. */
let typed = 0;

chrome.omnibox.onInputChanged.addListener((text, suggest) => {
  const current = ++typed;
  void (async () => {
    const [{ language: setting }, notes] = await Promise.all([deviceSettings(), notesIndex()]);
    if (current !== typed) {
      return;
    }
    const language = resolveLanguage(setting);
    const adding = noteToAdd(text);
    if (adding !== undefined) {
      // "nm + words": Enter adds them, nothing is searched.
      void chrome.omnibox.setDefaultSuggestion({
        description: adding
          ? message(language, 'omnibox.add', `<match>${escapeXml(adding)}</match>`)
          : escapeXml(message(language, 'omnibox.addEmpty')),
      });
      suggest([]);
      return;
    }
    const query = text.trim();
    // Chrome's own row: what Enter searches for, or with nothing typed yet, what "nm" does.
    void chrome.omnibox.setDefaultSuggestion({
      description: query
        ? message(language, 'omnibox.search', `<match>${escapeXml(query)}</match>`)
        : escapeXml(message(language, 'board.search')),
    });
    const add = omniboxAddRow(text, language);
    suggest([...omniboxSuggestions(notes, text, BASE, language), ...(add ? [add] : [])]);
  })().catch((error: unknown) => console.error('Noteme could not search the notes', error));
});

/** Where Enter opens what was typed: this tab, or a new one (Alt+Enter, a middle click on a row). */
type Disposition = Parameters<Parameters<typeof chrome.omnibox.onInputEntered.addListener>[0]>[1];

function open(url: string, disposition: Disposition): Promise<unknown> {
  return disposition === 'currentTab'
    ? chrome.tabs.update({ url })
    : chrome.tabs.create({ url, active: disposition === 'newForegroundTab' });
}

/** Notifications saying a note was added are named after it: `added:<id>`. */
const ADDED_PREFIX = 'added:';

/** One note added at a time: each reads the id lists the one before it wrote. */
let adding: Promise<void> = Promise.resolve();

/**
 * Adds the words as a note, first on the board, without leaving the page: Enter keeps the tab as it is, the toolbar
 * button's badge says the note is there, and so does a notification when Noteme may show them. Alt+Enter opens the
 * board on it as well.
 */
async function addNote(text: string, disposition: Disposition): Promise<void> {
  const id = crypto.randomUUID();
  // The board's id lists are read and written back whole, under the lock the tabs take to change them.
  await withIdListsLock(async () =>
    chrome.storage.local.set(newNoteRecords(await chrome.storage.local.get(null), text, id, new Date().toISOString())),
  );
  const shown = `${BASE}#/main-board?show=${encodeURIComponent(id)}`;
  if (disposition !== 'currentTab') {
    await open(shown, disposition);
    return;
  }
  // The note is saved: neither way of saying so may keep the other from saying it.
  await Promise.all([
    showAdded(id, text).catch((error: unknown) => console.error('Noteme could not show the badge', error)),
    notifyAdded(id, text).catch((error: unknown) => console.error('Noteme could not show the notification', error)),
  ]);
}

/** A notification, when Noteme may show them: a click shows the note on the board. */
async function notifyAdded(id: string, text: string): Promise<void> {
  if (!chrome.notifications) {
    return;
  }
  const { language } = await deviceSettings();
  await chrome.notifications.create(ADDED_PREFIX + id, {
    type: 'basic',
    iconUrl: ICON,
    title: message(resolveLanguage(language), 'omnibox.added'),
    message: text,
  });
}

// --- The toolbar button ---

/** How long the badge says a note was added. */
const ADDED_BADGE_MS = 5000;
/**
 * The badge's colour: a mid teal between the app's primaries (styles.scss), white text on it, so it stands out on a
 * light toolbar and on a dark one alike.
 */
const BADGE_COLOR = '#2a8a8e';

/**
 * The note the badge is about, and until when it shows: in chrome.storage.session, not in memory, so a worker Chrome
 * stopped and started again still knows it, and clears a badge whose time is over.
 */
const ADDED_KEY = 'addedBadge';

interface AddedBadge {
  id: string;
  until: number;
}

async function addedBadge(): Promise<AddedBadge | undefined> {
  const stored = (await chrome.storage.session.get(ADDED_KEY))[ADDED_KEY] as Partial<AddedBadge> | undefined;
  return typeof stored?.id === 'string' && typeof stored.until === 'number' && stored.until > Date.now()
    ? { id: stored.id, until: stored.until }
    : undefined;
}

let badgeTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * Started again by Chrome: a badge still to show gets its end back, one whose time is over goes. A note added meanwhile
 * shows its badge once this is done, so it never clears that one.
 */
const badgeChecked: Promise<void> = addedBadge()
  .then((badge) => (badge ? clearAddedAt(badge.until) : clearAdded()))
  .catch((error: unknown) => console.error('Noteme could not clear the badge', error));

function clearAddedAt(until: number): void {
  clearTimeout(badgeTimer);
  badgeTimer = setTimeout(
    () => void clearAdded().catch((error: unknown) => console.error('Noteme could not clear the badge', error)),
    Math.max(0, until - Date.now()),
  );
}

/**
 * A check on the toolbar button for a few seconds, its tooltip the note's first line: seen when Noteme is pinned to
 * the toolbar, with or without the notifications permission.
 */
async function showAdded(id: string, text: string): Promise<void> {
  const [{ language }] = await Promise.all([deviceSettings(), badgeChecked]);
  // From here on nothing waits before every write is under way, its end set with it: a click on the button meanwhile
  // cannot leave the badge up with nothing to clear it.
  const until = Date.now() + ADDED_BADGE_MS;
  clearAddedAt(until);
  await Promise.all([
    chrome.storage.session.set({ [ADDED_KEY]: { id, until } satisfies AddedBadge }),
    chrome.action.setBadgeBackgroundColor({ color: BADGE_COLOR }),
    chrome.action.setBadgeTextColor({ color: '#ffffff' }),
    chrome.action.setBadgeText({ text: '✓' }),
    chrome.action.setTitle({ title: `${message(resolveLanguage(language), 'omnibox.added')}\n${noteLabel(text)}` }),
  ]);
}

/** Back to the button as the manifest has it: no badge, Noteme's name. */
async function clearAdded(): Promise<void> {
  clearTimeout(badgeTimer);
  await Promise.all([
    chrome.storage.session.remove(ADDED_KEY),
    chrome.action.setBadgeText({ text: '' }),
    chrome.action.setTitle({ title: chrome.i18n.getMessage('appShortName') }),
  ]);
}

/** The button opens the board: on the note just added, while the badge says so. */
chrome.action.onClicked.addListener(() => {
  void (async () => {
    const badge = await addedBadge();
    const url = badge ? `${BASE}#/main-board?show=${encodeURIComponent(badge.id)}` : `${BASE}#/main-board`;
    await Promise.all([chrome.tabs.create({ url }), clearAdded()]);
  })().catch((error: unknown) => console.error('Noteme could not open the board', error));
});

chrome.omnibox.onInputEntered.addListener((text, disposition) => {
  const note = noteToAdd(text);
  if (note === undefined) {
    void open(omniboxTarget(text, BASE), disposition);
  } else if (!note) {
    // "nm +" alone: a new note to write, on the board.
    void open(`${BASE}#/main-board?new=note`, disposition);
  } else {
    adding = adding
      .then(() => addNote(note, disposition))
      .catch((error: unknown) => console.error('Noteme could not add the note', error));
  }
});

// --- Reminders ---

/**
 * One alarm per plan still to come, named after it. Run whenever the plans or the settings change, when Chrome
 * starts and after each reminder: alarms no plan asks for any more are cleared, the others set to their time.
 */
async function scheduleReminders(): Promise<void> {
  const [settings, items, alarms, announced] = await Promise.all([
    deviceSettings(),
    plans(),
    chrome.alarms.getAll(),
    reminded(),
  ]);
  const now = Date.now();
  const wanted =
    settings.plan && settings.reminders
      ? upcomingReminders(items, settings.reminderLead, now, undefined, new Set(announced))
      : [];
  const names = new Set(wanted.map((reminder) => reminder.name));
  const set = new Map(alarms.map((alarm) => [alarm.name, alarm.scheduledTime]));
  await Promise.all([
    ...alarms
      // One already due is left to go off: it decides by itself whether its plan is still worth announcing.
      .filter((alarm) => alarm.name.startsWith(REMINDER_PREFIX) && !names.has(alarm.name) && alarm.scheduledTime > now)
      .map((alarm) => chrome.alarms.clear(alarm.name)),
    ...wanted
      .filter((reminder) => set.get(reminder.name) !== reminder.when)
      .map((reminder) => chrome.alarms.create(reminder.name, { when: reminder.when })),
  ]);
}

/**
 * The plans announced, each at the time it is set for (`reminderKey`), so one announced before it starts is not
 * announced again when it does. Kept for the browser session (chrome.storage.session): the worker itself comes and
 * goes.
 */
const REMINDED_KEY = 'reminded';

async function reminded(): Promise<string[]> {
  const stored = await chrome.storage.session.get(REMINDED_KEY);
  const keys: unknown = stored[REMINDED_KEY];
  return Array.isArray(keys) ? keys.filter((key): key is string => typeof key === 'string') : [];
}

async function remind(name: string): Promise<void> {
  const [settings, items] = await Promise.all([deviceSettings(), plans()]);
  const item = reminderPlan(name, items);
  const lead = item ? reminderLead(item, settings.reminderLead) : null;
  // Switched off, deleted or moved since the alarm was set: nothing to say (a moved plan has its new alarm).
  if (
    item &&
    settings.plan &&
    settings.reminders &&
    chrome.notifications &&
    lead !== null &&
    isReminderDue(item, lead, Date.now())
  ) {
    const language = resolveLanguage(settings.language);
    await chrome.notifications.create(name, {
      type: 'basic',
      iconUrl: ICON,
      title: item.title,
      message: reminderText(item, settings.clock, localeTag(language), message(language, 'plan.allDay')),
    });
    // Keep a bounded session history, including virtual occurrences, so an already announced instance cannot return.
    const announced = [...new Set([...(await reminded()), reminderKey(item)])].slice(-1000);
    await chrome.storage.session.set({ [REMINDED_KEY]: announced });
  }
  await scheduleReminders();
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name.startsWith(REMINDER_PREFIX)) {
    void remind(alarm.name).catch((error: unknown) => console.error('Noteme could not show a reminder', error));
  }
});

/** A click on a reminder opens the plan's week. */
async function openPlan(name: string): Promise<void> {
  const item = reminderPlan(name, await plans());
  await chrome.tabs.create({ url: `${BASE}#/plan?view=week${item ? `&date=${item.date}` : ''}` });
  await chrome.notifications.clear(name);
}

let listeningToNotifications = false;

/**
 * chrome.notifications is only there once its permission is granted (Settings › Plan › Reminders): reminders, and the
 * notes added from the address bar.
 */
function listenToNotifications(): void {
  if (listeningToNotifications || !chrome.notifications) {
    return;
  }
  listeningToNotifications = true;
  chrome.notifications.onClicked.addListener((name) => {
    if (name.startsWith(REMINDER_PREFIX)) {
      void openPlan(name).catch((error: unknown) => console.error('Noteme could not open the plan', error));
    } else if (name.startsWith(ADDED_PREFIX)) {
      // A note added from the address bar: shown on the board.
      const id = encodeURIComponent(name.slice(ADDED_PREFIX.length));
      void Promise.all([
        chrome.tabs.create({ url: `${BASE}#/main-board?show=${id}` }),
        chrome.notifications.clear(name),
      ]).catch((error: unknown) => console.error('Noteme could not show the note', error));
    }
  });
}

listenForDriveSync();

listenToNotifications();
chrome.permissions.onAdded.addListener(listenToNotifications);

const reschedule = () =>
  void scheduleReminders().catch((error: unknown) => console.error('Noteme could not set the reminders', error));

chrome.runtime.onInstalled.addListener(reschedule);
chrome.runtime.onStartup.addListener(reschedule);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') {
    return;
  }
  const keys = Object.keys(changes);
  if (keys.includes(DEVICE_SETTINGS_KEY)) {
    cachedSettings = undefined;
  }
  if (keys.includes(PLAN_KEY) || keys.includes(DEVICE_SETTINGS_KEY)) {
    reschedule();
  }
  if (keys.some((key) => key.startsWith(ITEM_DATA_PREFIX) || key.startsWith(ART_BOARD_ITEM_PREFIX))) {
    index = undefined;
  }
});
