import { PHOTO_THEME_IDS, PhotoChange, PhotoTheme } from '../home/background';
import { LANGUAGES, LanguageSetting } from '../i18n/language';

/**
 * What a person can set up. Stored as one small record, so it fits chrome.storage.sync and follows the profile once
 * sync is switched on.
 */
export type ThemeSetting = 'auto' | 'light' | 'dark';
/** The size of the text everywhere in Noteme: the notes, and the menus and buttons around them. */
export type TextSize = 'small' | 'default' | 'large' | 'larger';
export type ClockSetting = '24h' | '12h';
export type DateFormat = 'long' | 'short' | 'numeric';
export type WeekStart = 'monday' | 'sunday';
/**
 * Which notes the carousel on Home shows, in which order. Auto: pinned ones first (newest pin first), then the rest by
 * last edit. Pinned: pinned ones only. Edited: all of them by last edit. Off: no carousel.
 */
export type HomeNotesSetting = 'off' | 'auto' | 'pinned' | 'edited';

/** Parts of Noteme that can be switched on or off in Settings. */
export type Feature = 'plan' | 'ai';

/** The optional features, in the order Settings lists them; their names are messages (`settings.feature.<id>`). */
export const FEATURES: readonly { id: Feature }[] = [{ id: 'plan' }, { id: 'ai' }];

/** How much each text size scales Noteme's text (--ntm-text-scale in styles.scss). */
export const TEXT_SCALES: Record<TextSize, number> = { small: 0.875, default: 1, large: 1.125, larger: 1.25 };

export function hasFeature(settings: Settings, feature: Feature): boolean {
  return settings.features.includes(feature);
}

export interface Settings {
  theme: ThemeSetting;
  /** Noteme's language; Auto follows the browser. */
  language: LanguageSetting;
  textSize: TextSize;
  clock: ClockSetting;
  dateFormat: DateFormat;
  /** A photo behind Home. */
  photos: boolean;
  /** What the photos show; never empty. */
  photoThemes: PhotoTheme[];
  /** When the photo changes. */
  photoChange: PhotoChange;
  quote: boolean;
  shortcuts: boolean;
  /** Notes in a carousel on Home, under the Notes link. */
  homeNotes: HomeNotesSetting;
  weekStart: WeekStart;
  /** The optional features switched on; may be none. */
  features: Feature[];
  /**
   * Notes and settings sync through the Chrome profile (chrome.storage.sync): on unless switched off. Chosen on each
   * device: it never comes from the synced copy.
   */
  sync: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  // Follows the system until the user picks a theme.
  theme: 'auto',
  language: 'auto',
  textSize: 'default',
  clock: '24h',
  dateFormat: 'long',
  photos: true,
  photoThemes: ['nature', 'mountains', 'sea'],
  photoChange: 'day',
  quote: true,
  shortcuts: true,
  homeNotes: 'auto',
  weekStart: 'monday',
  // Plan is ready on a new install; a saved empty list still keeps it off by choice. AI is off until chosen.
  features: ['plan'],
  // Quick notes, to-do lists and settings follow the Chrome profile, until switched off in Settings.
  sync: true,
};

const CHOICES: { [K in keyof Settings]?: readonly Settings[K][] } = {
  theme: ['auto', 'light', 'dark'],
  language: ['auto', ...LANGUAGES],
  textSize: ['small', 'default', 'large', 'larger'],
  clock: ['24h', '12h'],
  dateFormat: ['long', 'short', 'numeric'],
  photoChange: ['day', 'hour'],
  homeNotes: ['off', 'auto', 'pinned', 'edited'],
  weekStart: ['monday', 'sunday'],
};

/** Read a stored record defensively: unknown keys are dropped, bad values fall back to the default. */
export function parseSettings(raw: unknown): Settings {
  const stored = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const result: Settings = { ...DEFAULT_SETTINGS };
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
    if (key === 'photoThemes' || key === 'features') {
      continue;
    }
    const value = stored[key];
    const choices = CHOICES[key] as readonly unknown[] | undefined;
    if (choices ? choices.includes(value) : typeof value === typeof DEFAULT_SETTINGS[key]) {
      (result as unknown as Record<string, unknown>)[key] = value;
    }
  }
  const themes = Array.isArray(stored['photoThemes'])
    ? PHOTO_THEME_IDS.filter((id) => (stored['photoThemes'] as unknown[]).includes(id))
    : [];
  result.photoThemes = themes.length > 0 ? themes : [...DEFAULT_SETTINGS.photoThemes];
  // Known features only, in their own order; none at all is a choice, nothing stored is the default.
  const features = stored['features'];
  result.features = Array.isArray(features)
    ? FEATURES.map((feature) => feature.id).filter((id) => features.includes(id))
    : [...DEFAULT_SETTINGS.features];
  return result;
}

export function formatTime(date: Date, clock: ClockSetting, locale?: string): string {
  return date.toLocaleTimeString(
    locale,
    clock === '12h'
      ? { hour: 'numeric', minute: '2-digit', hour12: true }
      : { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' },
  );
}

export function formatDate(date: Date, format: DateFormat, locale?: string): string {
  switch (format) {
    case 'short':
      return date.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' });
    case 'numeric':
      return date.toLocaleDateString(locale, { day: '2-digit', month: '2-digit', year: 'numeric' });
    default:
      return date.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  }
}
