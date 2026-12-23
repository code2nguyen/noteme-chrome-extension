import '@c2n/components/skip-link';

import { ChangeDetectionStrategy, Component, CUSTOM_ELEMENTS_SCHEMA, DestroyRef, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { I18n } from './i18n/i18n.service';
import { Toast } from './notifications/toast';
import { DeviceSettingsService } from './services/device-settings.service';
import { ImageRefusedError, ImageStore } from './services/image-store';
import { Toasts } from './services/toasts';

@Component({
  selector: 'ntm-app',
  imports: [RouterOutlet, Toast],
  changeDetection: ChangeDetectionStrategy.OnPush,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  // First in the page, out of sight until a Tab reaches it: it moves the focus past the header to the view's <main>.
  // Every view's messages (Toasts) are said aloud and shown from here. Most new tabs have none, so what draws them is
  // only read once the page is idle: the first one then does not depend on a file read at that moment.
  template: `<c2-skip-link></c2-skip-link><router-outlet />
    <p class="app__said" role="status">{{ toasts.current()?.message }}</p>
    @defer (when toasts.current(); prefetch on idle) {
      <ntm-toast />
    }`,
})
export class App {
  private readonly t = inject(I18n).t;
  readonly toasts = inject(Toasts);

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
    inject(DestroyRef).onDestroy(() => failures.unsubscribe());
  }
}
