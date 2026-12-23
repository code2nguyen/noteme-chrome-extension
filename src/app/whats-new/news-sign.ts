import '@c2n/components/button';
import '@c2n/components/indicator';
import '@c2n/phosphor-icons/icons/sparkle.js';

import { ChangeDetectionStrategy, Component, CUSTOM_ELEMENTS_SCHEMA, inject, output } from '@angular/core';
import { I18n } from '../i18n/i18n.service';
import { WhatsNew } from './whats-new';

/** On Home after an update: a pill in the bar with a dot, which opens What's new. The dot goes once it was opened. */
@Component({
  selector: 'ntm-news-sign',
  changeDetection: ChangeDetectionStrategy.OnPush,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: `<c2-indicator class="sign" tone="primary" [invisible]="!unseen()">
    <c2-button class="sign__button" aria-haspopup="dialog" [attr.aria-label]="t('news.title')" (click)="open()">
      <c2-phosphor-sparkle slot="prefix-icon"></c2-phosphor-sparkle>
      <span class="sign__label">{{ t('news.title') }}</span>
    </c2-button>
  </c2-indicator>`,
  styleUrl: './news-sign.scss',
})
export class NewsSign {
  private readonly whatsNew = inject(WhatsNew);
  readonly t = inject(I18n).t;
  readonly unseen = this.whatsNew.unseen;
  readonly opened = output<void>();

  open(): void {
    this.opened.emit();
    this.whatsNew.openPanel();
  }
}
