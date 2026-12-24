import '@c2n/components/skip-link';

import {
  ChangeDetectionStrategy,
  Component,
  CUSTOM_ELEMENTS_SCHEMA,
  DestroyRef,
  inject,
  Injector,
} from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { announce } from '@c2n/core/live-region.js';
import { I18n } from './i18n/i18n.service';
import { Toast } from './notifications/toast';
import { DeviceSettingsService } from './services/device-settings.service';
import { ImageRefusedError, ImageStore } from './services/image-store';
import { Toasts } from './services/toasts';
import { WhatsNew } from './whats-new/whats-new';
import { WhatsNewPanel } from './whats-new/whats-new-panel';

@Component({
  selector: 'ntm-app',
  imports: [RouterOutlet, Toast, WhatsNewPanel],
  changeDetection: ChangeDetectionStrategy.OnPush,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  // First in the page, out of sight until a Tab reaches it: it moves the focus past the header to the view's <main>.
  // Every view's messages (Toasts) are said aloud and shown from here. Most new tabs have none, so what draws them is
  // only read once the page is idle: the first one then does not depend on a file read at that moment. If it could not
  // be read, a message is its words alone.
  template: `<c2-skip-link></c2-skip-link><router-outlet />
    @defer (when toasts.current(); prefetch on idle) {
      <ntm-toast />
    } @error {
      <p class="app__plain" aria-hidden="true">{{ toasts.current()?.message }}</p>
    }
    @defer (when whatsNew.panelOpen()) {
      <ntm-whats-new-panel />
    }`,
})
export class App {
  /** First: it tells a new install by nothing being stored yet, before any other service writes. */
  readonly whatsNew = inject(WhatsNew);
  private readonly t = inject(I18n).t;
  readonly toasts = inject(Toasts);
  private readonly injector = inject(Injector);
  /** The saves asked for with Ctrl+S, one after the other. */
  private saving: Promise<void> = Promise.resolve();

  constructor() {
    // From the first tab on, the background worker knows the language and the reminders (device-settings.ts).
    inject(DeviceSettingsService);
    const failures = inject(ImageStore).failures.subscribe((error) => {
      const reason = error instanceof ImageRefusedError ? error.reason : null;
      this.toasts.show({
        kind: 'failed',
        id: 'image-failed',
        message: this.t(
          reason === 'size'
            ? 'common.image.tooLarge'
            : reason === 'type'
              ? 'common.image.notImage'
              : 'common.image.notSaved',
        ),
      });
    });
    const said = this.toasts.said.subscribe((text) => announce(text));
    // On the way down: some editors keep their keys from the page.
    const onKey = (event: KeyboardEvent) => this.onKey(event);
    document.addEventListener('keydown', onKey, { capture: true });
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener('keydown', onKey, { capture: true });
      failures.unsubscribe();
      said.unsubscribe();
    });
  }

  /** Ctrl+S (⌘S) saves what is typed, in every view, and never opens the browser's own "Save page" window. */
  private onKey(event: KeyboardEvent): void {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 's') {
      return;
    }
    event.preventDefault();
    // A held key repeats: one press, one save.
    if (!event.repeat) {
      this.saving = this.saving
        .then(() => import('./save-shortcut/save-shortcut'))
        .then(({ saveNow }) => saveNow(this.injector))
        .catch((error: unknown) => {
          console.error('Could not save', error);
          this.toasts.show({ kind: 'failed', id: 'not-saved', message: this.t('common.notSaved') });
        });
    }
  }
}
