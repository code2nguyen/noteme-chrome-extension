import '@c2n/components/flow';

import { ChangeDetectionStrategy, Component, computed, CUSTOM_ELEMENTS_SCHEMA, inject, input } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { switchMap } from 'rxjs/operators';

import { parseFlow } from '../flow/flow-doc';
import { FlowIcons, flowNodes } from '../flow/flow-nodes';
import { I18n } from '../i18n/i18n.service';
import { DataService } from '../services/data.service';
import { ArtBoardItem } from '../store/models';
import { TagRow } from '../tags/tag-row';

/**
 * A flow on the board: its title over the flow itself, drawn small and still (fitted to the card, its boxes in their
 * shapes and colours). It is never drawn smaller than 50%, where its labels can still be read: a flow too big for the
 * card at that size shows its first steps. The flow is inert, so the whole card is one link that opens it.
 */
@Component({
  selector: 'ntm-flow-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  imports: [RouterLink, TagRow],
  template: `
    <a class="flow-card" [routerLink]="['/flow', item().id]" [queryParams]="item().boardId ? {} : { from: 'archive' }">
      <span class="flow-card__kind">
        <c2-feather-share-2 aria-hidden="true"></c2-feather-share-2>
        <span>{{ t('common.flow') }} · <c2-relative-time min-unit="minute" [date]="edited()"></c2-relative-time></span>
      </span>
      <span class="flow-card__title" [class.flow-card__title--untitled]="!title()">{{
        title() || t('common.untitled.flow')
      }}</span>
      @if (tags().length > 0) {
        <ntm-tag-row class="flow-card__tags" [tags]="tags()" />
      }
      @if (nodes().length > 0) {
        <c2-flow
          class="flow-card__flow"
          inert
          locked
          no-card
          no-context-menu
          fit-min-zoom="0.5"
          [nodes]="nodes()"
          [edges]="edges()"
        ></c2-flow>
      }
    </a>
  `,
  styleUrl: './flow-card.scss',
})
export class FlowCard {
  readonly t = inject(I18n).t;
  private readonly dataService = inject(DataService);

  readonly item = input.required<ArtBoardItem>();
  /** Its hashtags, read from its words by the board. */
  readonly tags = input<string[]>([]);

  private readonly data = toSignal(
    toObservable(computed(() => this.item().id)).pipe(switchMap((id) => this.dataService.getItemData(id))),
  );

  readonly title = computed(() => this.data()?.properties?.title?.trim() ?? '');
  private readonly doc = computed(() => parseFlow(this.data()?.data));
  /** The icon elements its c2-flow draws, kept across redraws. */
  private readonly icons: FlowIcons = new Map();
  readonly nodes = computed(() => flowNodes(this.doc(), this.icons));
  readonly edges = computed(() => this.doc().edges);
  readonly edited = computed(() => {
    const item = this.item();
    const data = this.data();
    // An empty placeholder (no data stored yet) carries the time it was made, not when the note was edited.
    return (data?.empty ? undefined : data?.modifiedDate) ?? item.dataModifiedDate ?? item.modifiedDate;
  });
}
