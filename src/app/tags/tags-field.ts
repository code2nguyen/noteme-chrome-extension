import {
  ChangeDetectionStrategy,
  Component,
  computed,
  CUSTOM_ELEMENTS_SCHEMA,
  inject,
  input,
  output,
} from '@angular/core';
import '@c2n/components/inline-edit';
import type { InlineEdit } from '@c2n/components/inline-edit';

import { I18n } from '../i18n/i18n.service';
import { formatTags, parseTags, tagTone } from './tags';

/**
 * A page's or flow's tags, in its bar: little stickers in their tones; a click turns them into a field to write them
 * in ("#work #travel", or "work, travel"), saved on Enter or on leaving it. Empty, it offers to add some.
 */
@Component({
  selector: 'ntm-tags-field',
  changeDetection: ChangeDetectionStrategy.OnPush,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: `
    <!-- c2n-workaround: the docs say select-on-edit="false", but it is a Lit Boolean attribute, so any value reads as
         true and every tag would be selected (and replaced by the first key typed): the property is bound instead. -->
    <c2-inline-edit
      class="tags-field"
      [selectOnEdit]="false"
      [attr.label]="t('board.tags')"
      [attr.placeholder]="'# ' + t('board.tags.add')"
      [value]="text()"
      (change)="onChange($event)"
    >
      @if (tags().length > 0) {
        <span slot="preview" class="tags-field__stickers">
          @for (tag of tags(); track tag) {
            <span [class]="'tags-field__tag ntm-tag--' + tone(tag)"
              ><span class="tags-field__hash">#</span>{{ tag }}</span
            >
          }
        </span>
      }
    </c2-inline-edit>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }

    .tags-field {
      max-width: 100%;
      --c2-inline-edit--font-size: calc(13px * var(--ntm-text-scale));
      --c2-inline-edit--padding-block: 3px;
      --c2-inline-edit--padding-inline: 6px;
    }

    .tags-field__stickers {
      display: inline-flex;
      flex-wrap: wrap;
      gap: 6px;
    }

    .tags-field__tag {
      padding: 1px 10px;
      border-radius: 999px;
      background: var(--ntm-tag-soft);
      color: var(--ntm-tag-ink);
      font-size: calc(12px * var(--ntm-text-scale));
      font-weight: 500;
      line-height: 20px;
      white-space: nowrap;
    }

    .tags-field__hash {
      opacity: 0.55;
    }
  `,
})
export class TagsField {
  readonly t = inject(I18n).t;
  readonly tags = input.required<string[]>();
  /** The tags written, cleaned: each once, without their "#". */
  readonly tagsChange = output<string[]>();
  readonly text = computed(() => formatTags(this.tags()));
  readonly tone = tagTone;

  onChange(event: Event): void {
    event.stopPropagation();
    this.tagsChange.emit(parseTags((event.target as InlineEdit).value));
  }
}
