import {
  ChangeDetectionStrategy,
  Component,
  computed,
  CUSTOM_ELEMENTS_SCHEMA,
  ElementRef,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { switchMap } from 'rxjs/operators';

import { I18n } from '../i18n/i18n.service';
import { DataService } from '../services/data.service';
import { ImageStore } from '../services/image-store';
import { ArtBoardItem } from '../store/models';

/** How far the pointer may move between press and release and still click, in pixels: further, it selects text. */
const CLICK_DISTANCE = 4;

/**
 * A page on the board, read right on its card: its title, then the whole page as it is laid out, read-only, scrolling
 * inside the card. The title is the link that opens it to write; a click anywhere on its text does the same.
 */
@Component({
  selector: 'ntm-page-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  imports: [RouterLink],
  // The keyboard opens it with the title's link.
  host: { '(pointerdown)': 'onPress($event)', '(click)': 'onClick($event)' },
  template: `
    <div class="page-card">
      <a
        #link
        class="page-card__header"
        [routerLink]="['/page', item().id]"
        [queryParams]="item().boardId ? {} : { from: 'archive' }"
      >
        <span class="page-card__kind" role="img" [attr.aria-label]="t('common.page')">
          <c2-phosphor-scroll aria-hidden="true"></c2-phosphor-scroll>
        </span>
        <span class="page-card__title" [class.page-card__title--untitled]="!title()">{{
          title() || t('board.page.untitled')
        }}</span>
      </a>
      <div class="page-card__body">
        @if (text()) {
          <c2-page-editor
            class="page-card__text"
            readonly
            [attr.label]="title() || t('board.page.untitled')"
            [imageResolver]="images.resolve"
            [value]="text()"
          ></c2-page-editor>
        }
      </div>
    </div>
  `,
  styleUrl: './page-card.scss',
})
export class PageCard {
  readonly t = inject(I18n).t;
  private readonly dataService = inject(DataService);
  readonly images = inject(ImageStore);

  readonly item = input.required<ArtBoardItem>();
  private readonly link = viewChild.required<ElementRef<HTMLAnchorElement>>('link');

  private readonly data = toSignal(
    toObservable(computed(() => this.item().id)).pipe(switchMap((id) => this.dataService.getItemData(id))),
  );

  readonly title = computed(() => this.data()?.properties?.title?.trim() ?? '');
  readonly text = computed(() => this.data()?.data ?? '');

  constructor() {
    // Loaded with the first page shown: a board without one has no use for it.
    void import('@c2n/components/page-editor');
  }

  private pressed = { x: 0, y: 0 };

  onPress(event: PointerEvent): void {
    this.pressed = { x: event.clientX, y: event.clientY };
  }

  /** Opens the page as its link would (Ctrl or ⌘: in a new tab), unless the click was on that link or a control. */
  onClick(event: MouseEvent): void {
    const dragged = Math.hypot(event.clientX - this.pressed.x, event.clientY - this.pressed.y) > CLICK_DISTANCE;
    const onControl = event
      .composedPath()
      .some((target) => target instanceof Element && target.matches('a[href], button, input'));
    if (dragged || onControl || event.defaultPrevented) {
      return;
    }
    const { ctrlKey, metaKey, shiftKey } = event;
    this.link().nativeElement.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey, metaKey, shiftKey }),
    );
  }
}
