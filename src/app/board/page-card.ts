import { ChangeDetectionStrategy, Component, computed, CUSTOM_ELEMENTS_SCHEMA, inject, input } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { switchMap } from 'rxjs/operators';

import { I18n } from '../i18n/i18n.service';
import { DataService } from '../services/data.service';
import { pageMarkdownToText } from '../services/utils';
import { ArtBoardItem } from '../store/models';
import { PAGE_EXCERPT_LENGTH } from './card-rows';
import { TagRow } from '../tags/tag-row';

/** A page on the board: its title and first lines. The whole card opens the page. */
@Component({
  selector: 'ntm-page-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  imports: [RouterLink, TagRow],
  template: `
    <a class="page-card" [routerLink]="['/page', item().id]" [queryParams]="item().boardId ? {} : { from: 'archive' }">
      <span class="page-card__kind">
        <c2-feather-file-text aria-hidden="true"></c2-feather-file-text>
        <span>{{ t('common.page') }} · <c2-relative-time min-unit="minute" [date]="edited()"></c2-relative-time></span>
      </span>
      <span class="page-card__title" [class.page-card__title--untitled]="!title()">{{
        title() || t('board.page.untitled')
      }}</span>
      @if (tags().length > 0) {
        <ntm-tag-row class="page-card__tags" [tags]="tags()" />
      }
      <span class="page-card__excerpt">{{ excerpt() }}</span>
    </a>
  `,
  styleUrl: './page-card.scss',
})
export class PageCard {
  readonly t = inject(I18n).t;
  private readonly dataService = inject(DataService);

  readonly item = input.required<ArtBoardItem>();
  /** Its hashtags, read from its words by the board. */
  readonly tags = input<string[]>([]);

  private readonly data = toSignal(
    toObservable(computed(() => this.item().id)).pipe(switchMap((id) => this.dataService.getItemData(id))),
  );

  readonly title = computed(() => this.data()?.properties?.title?.trim() ?? '');
  readonly excerpt = computed(() => {
    const text = pageMarkdownToText(this.data()?.data ?? '')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .join(' · ');
    return text.length > PAGE_EXCERPT_LENGTH ? text.slice(0, PAGE_EXCERPT_LENGTH) + '…' : text;
  });
  readonly edited = computed(() => {
    const item = this.item();
    const data = this.data();
    // An empty placeholder (no data stored yet) carries the time it was made, not when the note was edited.
    return (data?.empty ? undefined : data?.modifiedDate) ?? item.dataModifiedDate ?? item.modifiedDate;
  });
}
