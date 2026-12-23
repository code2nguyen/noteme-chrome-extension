import '@c2n/phosphor-icons/icons/check.js';
import '@c2n/phosphor-icons/icons/push-pin.js';
import '@c2n/phosphor-icons/icons/trash.js';
import '@c2n/phosphor-icons/icons/warning.js';

import { ChangeDetectionStrategy, Component, CUSTOM_ELEMENTS_SCHEMA, input } from '@angular/core';
import type { ToastKind } from '../services/toasts';

/** The icon of a kind of message, the same on screen as under the bell. */
@Component({
  selector: 'ntm-message-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: `
    @switch (kind()) {
      @case ('deleted') {
        <c2-phosphor-trash weight="fill"></c2-phosphor-trash>
      }
      @case ('pinned') {
        <c2-phosphor-push-pin weight="fill"></c2-phosphor-push-pin>
      }
      @case ('failed') {
        <c2-phosphor-warning weight="fill"></c2-phosphor-warning>
      }
      @default {
        <c2-phosphor-check weight="bold"></c2-phosphor-check>
      }
    }
  `,
  styles: `
    :host {
      display: grid;
      place-items: center;
    }
  `,
})
export class MessageIcon {
  readonly kind = input.required<ToastKind>();
}
