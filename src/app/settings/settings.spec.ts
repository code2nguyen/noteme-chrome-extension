import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, formatDate, formatTime, parseSettings } from './settings';
import { startupSettingsAction } from './settings.service';

describe('parseSettings', () => {
  it('gives the defaults for nothing stored', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings(null).features).toEqual(['plan']);
    expect(parseSettings('garbage')).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps the chosen photo themes, known ones only, and never none', () => {
    expect(parseSettings({ photoThemes: ['space', 'bogus', 'birds'] }).photoThemes).toEqual(['birds', 'space']);
    expect(parseSettings({ photoThemes: [] }).photoThemes).toEqual(DEFAULT_SETTINGS.photoThemes);
    expect(parseSettings({ photoChange: 'hour' }).photoChange).toBe('hour');
    expect(parseSettings({ photoChange: 'weekly' }).photoChange).toBe(DEFAULT_SETTINGS.photoChange);
  });

  it('keeps the features switched on, known ones only, none included', () => {
    expect(parseSettings({}).features).toEqual(['plan']);
    expect(parseSettings({ features: [] }).features).toEqual([]);
    expect(parseSettings({ features: ['plan', 'teleport'] }).features).toEqual(['plan']);
    expect(parseSettings({ features: 'plan' }).features).toEqual(['plan']);
    // AI is only ever on by choice.
    expect(parseSettings({ features: ['ai', 'plan'] }).features).toEqual(['plan', 'ai']);
  });

  it('keeps a known text size only', () => {
    expect(parseSettings(null).textSize).toBe('default');
    expect(parseSettings({ textSize: 'larger' }).textSize).toBe('larger');
    expect(parseSettings({ textSize: 'huge' }).textSize).toBe('default');
  });

  it('shows notes on Home by default, in a known order only', () => {
    expect(parseSettings(null).homeNotes).toBe('auto');
    expect(parseSettings({ homeNotes: 'pinned' }).homeNotes).toBe('pinned');
    expect(parseSettings({ homeNotes: 'off' }).homeNotes).toBe('off');
    expect(parseSettings({ homeNotes: 'random' }).homeNotes).toBe('auto');
  });

  it('syncs unless switched off', () => {
    expect(parseSettings(null).sync).toBe(true);
    expect(parseSettings({ sync: false }).sync).toBe(false);
    expect(parseSettings({ sync: true }).sync).toBe(true);
    // Not a choice: the default.
    expect(parseSettings({ sync: 'no' }).sync).toBe(true);
  });

  it('keeps valid values and drops bad or unknown ones', () => {
    const parsed = parseSettings({ theme: 'dark', clock: '13h', quote: false, shortcuts: 'yes', extra: 1 });
    expect(parsed).toEqual({ ...DEFAULT_SETTINGS, theme: 'dark', quote: false });
    // A language Noteme speaks, or Auto; anything else falls back to Auto.
    expect(parseSettings({ language: 'vi' }).language).toBe('vi');
    expect(parseSettings({ language: 'de' }).language).toBe('auto');
    expect(parsed).not.toHaveProperty('extra');
  });
});

describe('formatTime', () => {
  const evening = new Date(2026, 9, 3, 21, 5);

  it('uses a 24-hour clock', () => {
    expect(formatTime(evening, '24h', 'en-GB')).toBe('21:05');
    expect(formatTime(new Date(2026, 9, 3, 0, 7), '24h', 'en-US')).toBe('00:07');
  });

  it('uses a 12-hour clock', () => {
    expect(formatTime(evening, '12h', 'en-US')).toMatch(/^9:05\sPM$/);
  });
});

describe('formatDate', () => {
  const day = new Date(2026, 9, 3);

  it('formats each style', () => {
    expect(formatDate(day, 'long', 'en-GB')).toBe('Saturday, 3 October 2026');
    expect(formatDate(day, 'short', 'en-GB')).toBe('Sat 3 Oct');
    expect(formatDate(day, 'numeric', 'en-GB')).toBe('03/10/2026');
  });
});

describe('startupSettingsAction', () => {
  it('adopts the synced settings, if any', () => {
    expect(startupSettingsAction('{"theme":"dark"}', false)).toBe('adopt');
    expect(startupSettingsAction(undefined, false)).toBe('keep');
  });

  it('pushes the mirror when its last change never reached the sync', () => {
    expect(startupSettingsAction('{"theme":"dark"}', true)).toBe('push');
    expect(startupSettingsAction(undefined, true)).toBe('push');
  });
});
