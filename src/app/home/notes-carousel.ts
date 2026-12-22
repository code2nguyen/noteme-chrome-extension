import {
  ChangeDetectionStrategy,
  Component,
  computed,
  CUSTOM_ELEMENTS_SCHEMA,
  inject,
  Injector,
  input,
  signal,
} from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Store } from '@ngrx/store';
import { combineLatest, of } from 'rxjs';
import { map, startWith, switchMap } from 'rxjs/operators';

// Loaded with this component, once Home is up: the carousel is not part of what a new tab paints first.
import '@c2n/components/carousel';
import '@c2n/components/relative-time';
import '@c2n/feather-icons/icons/clock.js';
import '@c2n/phosphor-icons/icons/check-square.js';
import '@c2n/phosphor-icons/icons/dots-nine.js';
import '@c2n/phosphor-icons/icons/list-dashes.js';
import '@c2n/phosphor-icons/icons/push-pin.js';
import '@c2n/phosphor-icons/icons/scroll.js';
import '@c2n/phosphor-icons/icons/share-network.js';
import type { SlideChangeEventDetail } from '@c2n/components/carousel';

import { I18n } from '../i18n/i18n.service';
import { kindKey, untitledKey } from '../i18n/kinds';
import { DataService } from '../services/data.service';
import type { HomeNotesSetting } from '../settings/settings';
import { ItemDataActions } from '../store/actions';
import { DEFAULT_BOARD_ID, ItemData } from '../store/models';
import { selectIsAllLoadedItemDatas, selectItemDataEntities } from '../store/reducers';
import { selectWorkspaceOf } from '../workspace/select-workspace';
import { HomeNote, homeNotes } from './home-notes';
import { HomePreview, homePreview } from './home-preview';

/** The note last opened from Home, per device: it comes first when Home is opened again. */
const OPENED_KEY = 'noteme-home-opened-note';

/** How many slides past the one shown are drawn, so the next ones are there before they are swiped to. */
const DRAWN_AHEAD = 3;

/**
 * The board's notes on Home, of every kind, one at a time, in the order the setting picks, the one last opened from
 * here first. Only the slides reached and the next few are read and drawn, however many notes there are.
 * A page or a flow opens full screen, any other note opens the board on it; previous and next show only while the pointer is over the carousel.
 */
@Component({
  selector: 'ntm-notes-carousel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  imports: [RouterLink],
  templateUrl: './notes-carousel.html',
  styleUrl: './notes-carousel.scss',
})
export class NotesCarousel {
  private readonly store = inject(Store);
  private readonly dataService = inject(DataService);
  private readonly i18n = inject(I18n);
  readonly t = this.i18n.t;
  /** The relative times say "3 hours ago" in Noteme's language. */
  readonly locale = this.i18n.locale;

  readonly setting = input.required<HomeNotesSetting>();
  /** Read as Home opens; opening a note leaves Home, so it never changes while the carousel is up. */
  private readonly opened = readOpened();

  private readonly injector = inject(Injector);
  private readonly itemData = this.store.selectSignal(selectItemDataEntities);
  /** The furthest slide shown. A slide drawn stays drawn. */
  private readonly reached = signal(0);
  /** What each note's stored data draws, read once. */
  private readonly previews = new WeakMap<ItemData, HomePreview>();

  /** The notes in order; `null` until their text is read, so Pinned never says there are none too early. */
  private readonly notes = toSignal(
    toObservable(this.setting).pipe(
      switchMap((setting) => {
        if (setting === 'off') {
          return of([] as HomeNote[]);
        }
        this.store.dispatch(ItemDataActions.getAllItemData());
        return combineLatest([
          this.dataService.getArtBoardItems(DEFAULT_BOARD_ID),
          this.store.select(selectItemDataEntities),
          this.store.select(selectIsAllLoadedItemDatas),
        ]).pipe(
          map(([items, data, loaded]) => (loaded ? homeNotes(items, data, setting, this.opened) : null)),
          startWith(null),
        );
      }),
    ),
    { initialValue: null },
  );

  readonly slides = computed(() => {
    const drawn = this.reached() + DRAWN_AHEAD;
    return (
      this.notes()?.map((note, index) => {
        const preview = index <= drawn ? this.preview(note) : null;
        return { note, preview, title: preview && (preview.title || this.t(untitledKey(note.kind))) };
      }) ?? null
    );
  });

  onSlideChange(event: Event): void {
    const { index } = (event as CustomEvent<SlideChangeEventDetail>).detail;
    this.reached.update((reached) => Math.max(reached, index));
  }

  /**
   * The kind is said with the title, but for a quick note: its icon is not read. A slide not drawn yet says its kind
   * alone; without a name of its own, c2-carousel would number it, and again over the title given later.
   */
  label(note: HomeNote, title: string | null): string {
    const kind = this.t(kindKey(note.kind));
    return this.t('home.notes.open', title === null ? kind : note.kind === 'Note' ? title : `${kind} ${title}`);
  }

  route(note: HomeNote): string[] {
    return note.kind === 'Page' ? ['/page', note.id] : note.kind === 'Flow' ? ['/flow', note.id] : ['/main-board'];
  }

  query(note: HomeNote): { show?: string } {
    return note.kind === 'Page' || note.kind === 'Flow' ? {} : { show: note.id };
  }

  /** Remembered as it opens, so it is the one Home shows when the person comes back. */
  open(note: HomeNote): void {
    try {
      localStorage.setItem(OPENED_KEY, note.id);
    } catch {
      // Not stored: Home keeps its usual order.
    }
    void selectWorkspaceOf(note, this.injector);
  }

  private preview(note: HomeNote): HomePreview | null {
    const data = this.itemData()[note.id];
    if (!data) {
      return null;
    }
    let preview = this.previews.get(data);
    if (!preview) {
      preview = homePreview(note.kind, data);
      this.previews.set(data, preview);
    }
    return preview;
  }
}

/** localStorage can throw (storage disabled): Home then keeps its usual order. */
function readOpened(): string | null {
  try {
    return localStorage.getItem(OPENED_KEY);
  } catch {
    return null;
  }
}
