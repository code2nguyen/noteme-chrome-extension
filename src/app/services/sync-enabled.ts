import { InjectionToken } from '@angular/core';
import { readMirroredSettings } from '../settings/settings.service';

/**
 * Whether this device syncs through the Chrome profile when storage starts: on unless switched off in Settings (Sync),
 * then whatever the device chose. Read from the settings mirror, which is there before anything is written.
 */
export const SYNC_ENABLED = new InjectionToken<boolean>('Sync with the Chrome profile', {
  providedIn: 'root',
  factory: () => readMirroredSettings().sync,
});
