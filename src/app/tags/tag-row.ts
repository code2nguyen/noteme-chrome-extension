import { ChangeDetectionStrategy, Component, CUSTOM_ELEMENTS_SCHEMA, inject, input } from '@angular/core';
import '@c2n/components/chip';
import '@c2n/components/chip-group';

import { I18n } from '../i18n/i18n.service';
import { tagTone } from './tags';

/**
 * A note's tags on its card: one row of soft pills, each in its tag's tone (styles.scss, .ntm-tag), those that do not
 * fit under "+N". The row is as wide as its host: the card sizes it.
 */
@Component({
  selector: 'ntm-tag-row',
  changeDetection: ChangeDetectionStrategy.OnPush,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: `
    <c2-chip-group class="tag-row" [attr.aria-label]="t('board.tags')">
      @for (tag of tags(); track tag) {
        <c2-chip [class]="'ntm-tag ntm-tag--' + tone(tag)">{{ tag }}</c2-chip>
      }
    </c2-chip-group>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }

    .tag-row {
      display: block;
      width: 100%;
    }
  `,
})
export class TagRow {
  readonly t = inject(I18n).t;
  readonly tags = input.required<string[]>();
  readonly tone = tagTone;
}
