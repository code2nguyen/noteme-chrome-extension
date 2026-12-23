import '@c2n/components/overlay';
import '@c2n/components/toast';

import {
  ChangeDetectionStrategy,
  Component,
  CUSTOM_ELEMENTS_SCHEMA,
  ElementRef,
  inject,
  linkedSignal,
  viewChild,
} from '@angular/core';
import type { Overlay } from '@c2n/components/overlay';
import { Message, Toasts } from '../services/toasts';
import { MessageIcon } from './message-icon';

/** What covers the page when it opens, and fires a bubbling `open`. */
const DIALOGS = new Set(['c2-sheet', 'c2-modal', 'c2-confirm-dialog']);

/**
 * The message of the moment, on its kind's colour: under the bell, over whatever is open. It has nothing to click, and
 * lets a click through to what it covers. Read with the first message (app.ts, which also says each one aloud).
 */
@Component({
  selector: 'ntm-toast',
  changeDetection: ChangeDetectionStrategy.OnPush,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  imports: [MessageIcon],
  template: `
    <c2-overlay #overlay class="toast" popover="manual" [open]="!!toasts.current() && !toasts.listOpen()">
      @for (message of drawn(); track message) {
        <c2-toast
          managed
          class="toast__card"
          [style.--c2-toast__container--background]="'var(--ntm-toast-' + message.kind + ')'"
          [attr.message]="message.message"
        >
          <ntm-message-icon slot="icon" [kind]="message.kind" />
        </c2-toast>
      }
    </c2-overlay>
  `,
  styleUrl: './toast.scss',
  host: { '(document:open)': 'raise($event)' },
})
export class Toast {
  readonly toasts = inject(Toasts);
  /** The message, and once its time is up the same one still, while it fades. */
  readonly drawn = linkedSignal<Message | null, Message[]>({
    source: this.toasts.current,
    computation: (message, previous) => (message ? [message] : (previous?.value ?? [])),
  });
  private readonly overlay = viewChild.required<ElementRef<Overlay>>('overlay');

  /** A dialog opened after the message is drawn over it: shown again, the message is on top. */
  raise(event: Event): void {
    const overlay = this.overlay().nativeElement;
    if (DIALOGS.has((event.target as Element).localName) && overlay.matches(':popover-open')) {
      overlay.hidePopover();
      overlay.showPopover();
    }
  }
}
