import '@c2n/components/button';
import '@c2n/components/indicator';
import '@c2n/components/overlay';
import '@c2n/components/tooltip';
import '@c2n/feather-icons/icons/bell.js';

import {
  ChangeDetectionStrategy,
  Component,
  CUSTOM_ELEMENTS_SCHEMA,
  DestroyRef,
  ElementRef,
  inject,
  viewChild,
} from '@angular/core';
import type { Overlay } from '@c2n/components/overlay';
import { I18n } from '../i18n/i18n.service';
import { RecentMessage, Toasts } from '../services/toasts';
import { MessageIcon } from './message-icon';

/** The bell of the board's header: the messages of the last minute, and the Undo of those that have one. */
@Component({
  selector: 'ntm-bell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  imports: [MessageIcon],
  templateUrl: './bell.html',
  styleUrl: './bell.scss',
})
export class Bell {
  private readonly toasts = inject(Toasts);
  readonly t = inject(I18n).t;
  readonly messages = this.toasts.recent;
  readonly unseen = this.toasts.unseen;
  /** The message of the moment, drawn under the bell. */
  readonly message = this.toasts.current;
  readonly open = this.toasts.listOpen;
  private readonly panel = viewChild.required<ElementRef<Overlay>>('panel');

  constructor() {
    // Left with the panel open (the browser's Back): it goes with the board, without saying it closed.
    inject(DestroyRef).onDestroy(() => {
      if (this.open()) {
        this.toasts.listToggled(false);
      }
    });
  }

  onToggle(event: Event): void {
    this.toasts.listToggled((event as ToggleEvent).newState === 'open');
  }

  /**
   * The panel stays open for as long as there is something else to undo. The button goes once it is used: the focus it
   * had goes to its row, not to the page behind the panel.
   */
  undo(message: RecentMessage, event: Event): void {
    (event.currentTarget as HTMLElement).closest('li')?.focus({ preventScroll: true });
    this.toasts.undo(message);
    if (!this.messages().some(({ undo }) => undo)) {
      this.panel().nativeElement.open = false;
    }
  }
}
