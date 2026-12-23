import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  CUSTOM_ELEMENTS_SCHEMA,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { MenuSelectEventDetail } from '@c2n/components/menu';
import { announce } from '@c2n/core/live-region.js';
// The c2 elements of a page, loaded with its route: the editor (ProseMirror, shiki on demand) never loads on Home.
import '@c2n/components/menu';
import '@c2n/components/menu/menu-item';
import '@c2n/components/page-editor';
import '@c2n/components/inline-edit';
import '@c2n/components/relative-time';
import '@c2n/feather-icons/icons/archive.js';
import '@c2n/feather-icons/icons/arrow-left.js';
import '@c2n/feather-icons/icons/columns.js';
import '@c2n/feather-icons/icons/hash.js';
import '@c2n/feather-icons/icons/list.js';
import '@c2n/feather-icons/icons/more-horizontal.js';
import '@c2n/feather-icons/icons/rotate-ccw.js';
import '@c2n/feather-icons/icons/trash-2.js';
import '@c2n/phosphor-icons/icons/sparkle.js';
import type { PageEditor } from '@c2n/components/page-editor';
import type { InlineEdit } from '@c2n/components/inline-edit';
import { combineLatest, EMPTY } from 'rxjs';
import { filter, map, switchMap, take, tap, timeout } from 'rxjs/operators';

import { PageAiAction, pageText, withoutSummary, withSummary } from '../ai/page-ai';
import { PageAiDialog } from '../ai/page-ai-dialog';
import { PageAi } from '../ai/page-ai.service';
import { I18n } from '../i18n/i18n.service';
import { ImageStore } from '../services/image-store';
import { DataService } from '../services/data.service';
import { INSTANCE_ID } from '../services/instance-id';
import { Toasts } from '../services/toasts';
import { pageMarkdownToText } from '../services/utils';
import { hasFeature } from '../settings/settings';
import { SettingsService } from '../settings/settings.service';
import { TagsField } from '../tags/tags-field';
import { cleanTags } from '../tags/tags';
import { selectWorkspaceOf } from '../workspace/select-workspace';
import { WorkspaceMove } from '../workspace/workspace-move';
import { ArtBoardItem, ItemData } from '../store/models';
import { DataType } from '../store/models/data-type';

/** How long "Saving…" stays after the last keystroke: the store writes 300ms after typing stops. */
const SAVING_DELAY = 700;

interface PageHeading {
  element: HTMLElement;
  label: string;
  level: number;
}

/**
 * A page, full screen: a title and a c2-page-editor. Everything saves as you type. A page left with no title and no
 * text is removed when you leave it, so "New page" never leaves empty cards behind.
 */
@Component({
  selector: 'ntm-page-view',
  changeDetection: ChangeDetectionStrategy.OnPush,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  imports: [PageAiDialog, WorkspaceMove, RouterLink, TagsField],
  templateUrl: './page-view.html',
  styleUrl: './page-view.scss',
})
export class PageView {
  private readonly dataService = inject(DataService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly instanceId = inject(INSTANCE_ID);
  private readonly injector = inject(Injector);
  private readonly toasts = inject(Toasts);
  private readonly settings = inject(SettingsService).settings;
  private readonly titleField = viewChild<ElementRef<InlineEdit>>('titleField');
  private readonly editor = viewChild<ElementRef<PageEditor>>('editor');
  private readonly bar = viewChild<ElementRef<HTMLElement>>('bar');
  private readonly actions = viewChild<ElementRef<HTMLElement>>('actions');
  private readonly outline = viewChild<ElementRef<HTMLElement>>('outline');
  readonly i18n = inject(I18n);
  readonly t = this.i18n.t;
  /** Draws the notes' images (and saves those pasted into an editable one). */
  readonly images = inject(ImageStore);

  private readonly ai = inject(PageAi);
  private readonly aiSwitchedOn = computed(() => hasFeature(this.settings(), 'ai'));
  /** Chrome's on-device AI: its rows are in the menu once switched on in Settings, where Chrome has a model. */
  readonly aiOn = computed(() => this.aiSwitchedOn() && this.ai.offered() === true);
  /** What it was asked about the page: its dialog is open. */
  readonly aiAction = signal<PageAiAction | null>(null);
  readonly aiText = computed(() => pageText(this.title(), this.value()));

  readonly id = toSignal(this.route.paramMap.pipe(map((params) => params.get('id') ?? '')), { initialValue: '' });
  readonly title = signal('');
  readonly value = signal('');
  readonly saving = signal(false);
  readonly pageWidth = signal<'normal' | 'wide'>('normal');
  readonly tocCollapsed = signal(false);
  readonly headings = signal<PageHeading[]>([]);
  readonly firstHeadingLevel = computed(() => Math.min(...this.headings().map((heading) => heading.level), 3));
  readonly outlineOpen = computed(() => this.headings().length > 0 && !this.tocCollapsed());
  /** Its tags, written in the bar. */
  readonly tags = signal<string[]>([]);
  readonly found = signal<boolean | null>(null);
  /** Archived: off the board, in the Archive view. */
  readonly archived = signal(false);
  /** Opened from the Archive (`?from=archive`): what the header goes by until the page is read. */
  private readonly openedFromArchive = toSignal(
    this.route.queryParamMap.pipe(map((params) => params.get('from') === 'archive')),
    { initialValue: false },
  );
  /** Whether the way back leads to the Archive and the menu offers Restore. */
  readonly inArchive = computed(() => (this.found() === null ? this.openedFromArchive() : this.archived()));
  readonly modified = signal<string | undefined>(undefined);
  private readonly createdDate = signal<string | undefined>(undefined);
  private item: ArtBoardItem | undefined;
  readonly currentItem = signal<ArtBoardItem | undefined>(undefined);
  /** The way back names no workspace: the board opens on the one selected, here or in another tab. */
  readonly boardQuery = computed(() => ({ view: this.inArchive() ? 'archive' : null }));
  /** The page shown: Angular reuses this view from one page to the next. */
  private shownId: string | undefined;
  /** Whether the shown page's stored title and text are bound: until then the view holds nothing of it. */
  private bound = false;
  /** The stored data last seen: an emission for the item alone (restored, moved) must not bind it again. */
  private boundData: ItemData | undefined;
  /** Opened by "New page": the only page removed when it is left before its data was read. */
  private isNew = false;
  /** Deleted or archived from its menu: leaving it must not remove it. */
  private deleted = false;
  private savingTimer?: ReturnType<typeof setTimeout>;
  /** An edit has been made that "Saved" has not been said for yet, and whether its write has gone through. */
  private unsaid = false;
  private written = false;

  /** Loading, saving or saved; once saved, the template adds when it was last edited, which keeps itself current. */
  readonly status = computed(() => {
    if (this.found() === null) {
      return this.t('common.loading');
    }
    return this.t(this.saving() ? 'page.saving' : 'page.saved');
  });
  readonly saved = computed(() => this.found() !== null && !this.saving());
  readonly created = computed(() => {
    const created = this.createdDate();
    return created ? new Date(created).toLocaleDateString(this.i18n.locale(), { day: 'numeric', month: 'long' }) : '';
  });

  constructor() {
    effect(() => {
      if (this.aiSwitchedOn()) {
        void this.ai.check();
      }
    });
    this.dataService.loadAllArtBoardItems();
    combineLatest([
      this.route.paramMap.pipe(map((params) => params.get('id') ?? '')),
      this.dataService.isAllArtBoardItemsLoaded().pipe(filter(Boolean), take(1)),
    ])
      .pipe(
        tap(([id]) => this.show(id)),
        switchMap(([id]) =>
          combineLatest([this.dataService.getArtBoardItemById(id), this.dataService.getItemData(id)]),
        ),
        takeUntilDestroyed(),
      )
      .subscribe(([item, data]) => {
        this.item = item;
        this.currentItem.set(item);
        this.found.set(!!item);
        this.archived.set(!!item && !item.boardId);
        this.modified.set(data.empty ? undefined : data.modifiedDate);
        this.createdDate.set(data.empty ? undefined : data.createdDate);
        // Bind the stored page once, then only changes made elsewhere: re-applying our own saves would move the caret.
        const changed = data !== this.boundData;
        this.boundData = data;
        if (!this.bound || (changed && data.sourceId !== this.instanceId)) {
          const first = !this.bound;
          this.bound = true;
          this.title.set(data.properties?.title ?? '');
          this.tags.set(cleanTags(data.properties?.tags));
          this.value.set(data.data ?? '');
          this.pageWidth.set(data.properties?.pageWidth === 'wide' ? 'wide' : 'normal');
          this.tocCollapsed.set(data.properties?.tocCollapsed === true);
          // The title field renders with the page, once it is found.
          if (first && item && this.isNew) {
            afterNextRender(() => void this.focusTitle(), { injector: this.injector });
          }
        }
      });

    // "Saved" is said once the write has gone through and the pause in typing is over, whichever comes last.
    toObservable(this.id)
      .pipe(
        switchMap((id) => (id ? this.dataService.written(id) : EMPTY)),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        this.written = true;
        this.sayIfSaved();
      });

    effect((onCleanup) => {
      const field = this.titleField()?.nativeElement;
      if (field) {
        const listener = (event: KeyboardEvent) => this.onTitleKeydown(field, event);
        field.addEventListener('keydown', listener, { capture: true });
        onCleanup(() => field.removeEventListener('keydown', listener, { capture: true }));
      }
    });

    // Read the rendered Markdown headings from the editor's open shadow root. This also handles formatting,
    // duplicate names and edits to headings, without treating fenced code as document sections.
    effect((onCleanup) => {
      const id = this.id();
      const editor = this.editor()?.nativeElement;
      if (!editor) {
        this.headings.set([]);
        return;
      }
      let disposed = false;
      const observer = new MutationObserver(() => this.readHeadings(editor));
      void editor.updateComplete.then(() => {
        if (disposed || id !== this.id()) return;
        const surface = editor.shadowRoot?.querySelector('.ProseMirror');
        if (surface) {
          observer.observe(surface, { childList: true, characterData: true, subtree: true });
          this.readHeadings(editor);
        }
      });
      onCleanup(() => {
        disposed = true;
        observer.disconnect();
      });
    });

    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.savingTimer);
      this.leave();
    });
  }

  /** Tags written in the bar, committed. */
  onTagsChange(tags: string[]): void {
    this.tags.set(tags);
    this.save({ properties: { tags } });
  }

  /** The title was committed (Enter, or leaving the field). */
  onTitleChange(event: Event): void {
    // The title sits in the editor's header slot: keep its events from reaching the editor's own listener.
    event.stopPropagation();
    const title = (event.target as InlineEdit).value;
    this.title.set(title);
    this.save({ properties: { title } });
  }

  /**
   * Enter in the open title saves it and moves on to the page, as in any document editor; so does the down arrow.
   * Listened to on the way down (capture): the inline edit closes on Enter inside its shadow root, before the key
   * would reach a listener on the element. Enter on the closed title only opens it.
   */
  private onTitleKeydown(field: InlineEdit, event: KeyboardEvent): void {
    if (!field.editing) {
      return;
    }
    // At once, so the next keys land in the page: the field, losing focus, commits (and saves) its title.
    if (event.key === 'Enter' || (event.key === 'ArrowDown' && !event.shiftKey)) {
      event.preventDefault();
      this.editor()?.nativeElement.focus();
    }
  }

  onEditorInput(event: Event): void {
    const editor = this.editor()?.nativeElement;
    if (event.target !== editor || !editor) {
      return;
    }
    const value = editor.value;
    this.value.set(value);
    this.save({ data: value });
  }

  private readHeadings(editor: PageEditor): void {
    const headings = Array.from(editor.shadowRoot?.querySelectorAll<HTMLElement>('.ProseMirror :is(h1, h2, h3)') ?? [])
      .map((element) => ({ element, label: element.textContent?.trim() ?? '', level: Number(element.tagName[1]) }))
      .filter((heading) => heading.label.length > 0);
    const previous = this.headings();
    if (
      headings.length !== previous.length ||
      headings.some((heading, index) => {
        const old = previous[index];
        return heading.element !== old.element || heading.label !== old.label || heading.level !== old.level;
      })
    ) {
      this.headings.set(headings);
    }
  }

  toggleOutline(): void {
    const tocCollapsed = !this.tocCollapsed();
    this.tocCollapsed.set(tocCollapsed);
    this.save({ properties: { tocCollapsed } });
  }

  goToHeading(heading: PageHeading): void {
    const barHeight = this.bar()?.nativeElement.offsetHeight ?? 60;
    const outlineHeight = window.matchMedia('(max-width: 860px)').matches
      ? (this.outline()?.nativeElement.offsetHeight ?? 0)
      : 0;
    window.scrollBy({
      top: heading.element.getBoundingClientRect().top - barHeight - outlineHeight - 16,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }

  onMenu(event: Event): void {
    const value = (event as CustomEvent<MenuSelectEventDetail>).detail.value;
    const item = this.item;
    if (!item) {
      return;
    }
    if (value === 'width-normal' || value === 'width-wide') {
      const pageWidth = value === 'width-wide' ? 'wide' : 'normal';
      if (pageWidth !== this.pageWidth()) {
        this.pageWidth.set(pageWidth);
        this.save({ properties: { pageWidth } });
      }
      return;
    }
    if (value === 'toggle-contents') {
      this.toggleOutline();
      return;
    }
    if (value === 'ai-summary' || value === 'ai-tags') {
      this.aiAction.set(value === 'ai-summary' ? 'summary' : 'tags');
      return;
    }
    if (value === 'restore') {
      this.dataService.restoreArtBoardItem(item);
      // Back on the board of its workspace, where the way back now leads.
      void selectWorkspaceOf(item, this.injector);
      return;
    }
    if (value !== 'delete' && value !== 'archive') {
      return;
    }
    this.deleted = true;
    // A blank page is removed rather than archived, as it would be when left.
    if (value === 'archive' && !this.blank()) {
      // Decided on what the view shows: the store may not have the last edit yet (its save is debounced).
      this.dataService.hideArtBoardItem(item, { keep: true });
    } else {
      this.dataService.removeArtBoardItem(item);
    }
    this.router.navigate(['/main-board']);
  }

  /** The AI's preview was accepted: only added to the page, whose own text and tags stay as they are. */
  onAiAccepted(items: string[]): void {
    if (this.aiAction() === 'summary') {
      const id = this.id();
      const before = this.value();
      const after = withSummary(this.t('page.ai.summary'), items, before);
      this.value.set(after);
      this.save({ data: after });
      // The editor starts a new history for a text it is given: Ctrl+Z cannot take the summary back.
      this.toasts.show(
        {
          message: this.t('page.ai.summary.added'),
          actionLabel: this.t('common.undo'),
          duration: 10_000,
          noIcon: true,
        },
        () => this.undoSummary(id, before, after),
      );
      // Where the summary went.
      window.scrollTo({ top: 0 });
    } else {
      this.onTagsChange(cleanTags([...this.tags(), ...items]));
    }
    this.onAiClosed();
  }

  /** The focus goes back to the menu's button: the row it was opened from is gone with its menu. */
  onAiClosed(): void {
    this.aiAction.set(null);
    this.actions()?.nativeElement.focus({ preventScroll: true });
  }

  /** Takes the summary back, and only it: what was written in the page since stays. */
  private undoSummary(id: string, before: string, after: string): void {
    const value = id === this.shownId ? withoutSummary(before, after, this.value()) : null;
    if (value === null) {
      this.toasts.show({ message: this.t('page.ai.summary.undoFailed'), duration: 6000, noIcon: true });
      return;
    }
    this.value.set(value);
    this.save({ data: value });
  }

  private save(changes: { data?: string; properties?: ItemData['properties'] }): void {
    this.dataService.updateDataItem({ id: this.id(), dataType: DataType.PAGE, ...changes });
    this.saving.set(true);
    this.unsaid = true;
    this.written = false;
    clearTimeout(this.savingTimer);
    this.savingTimer = setTimeout(() => {
      this.saving.set(false);
      this.sayIfSaved();
    }, SAVING_DELAY);
  }

  /**
   * Said once a save ends, not at every word: the status line is not a live region, for its "edited 5 minutes ago"
   * keeps itself current and would be read again each minute. A write that fails is never said to be saved.
   */
  private sayIfSaved(): void {
    if (this.unsaid && this.written && !this.saving()) {
      this.unsaid = false;
      announce(this.t('page.saved'));
    }
  }

  /** A new page opens with its title field open and focused, ready to type in. */
  private async focusTitle(): Promise<void> {
    const field = this.titleField()?.nativeElement;
    if (!field) {
      return;
    }
    await customElements.whenDefined('c2-inline-edit');
    field.editing = true;
    await field.updateComplete;
    field.focus();
  }

  private show(id: string): void {
    if (id === this.shownId) {
      return;
    }
    this.leave();
    this.shownId = id;
    this.isNew = this.route.snapshot.queryParamMap.has('new');
    // Nothing of the last one carries over: its "Saving…" (its save goes on regardless) or its being archived.
    clearTimeout(this.savingTimer);
    this.saving.set(false);
    this.unsaid = false;
    this.written = false;
    this.archived.set(false);
    // An answer about the last page must not be added to this one.
    this.aiAction.set(null);
    this.headings.set([]);
    this.found.set(null);
  }

  /** No title, no text and no tags: a page that holds nothing. */
  private blank(): boolean {
    return !this.title().trim() && !pageMarkdownToText(this.value()).trim() && this.tags().length === 0;
  }

  /** A page left with no title, no text and no tags is removed, as when the view is destroyed. */
  private leave(): void {
    const id = this.shownId;
    if (id && !this.deleted) {
      if (this.bound) {
        const item = this.item;
        if (item && this.blank()) {
          this.dataService.removeArtBoardItem(item);
        }
      } else if (this.isNew) {
        // Left before its data was read: decide on what is stored, which is empty unless another tab wrote to it.
        combineLatest([this.dataService.getArtBoardItemById(id), this.dataService.getItemData(id)])
          // A failed read never brings the data: give up rather than hold this view and a store selector forever.
          .pipe(take(1), timeout({ first: 10_000, with: () => EMPTY }))
          .subscribe(([item, data]) => {
            if (
              item &&
              !data.properties?.title?.trim() &&
              !pageMarkdownToText(data.data ?? '').trim() &&
              cleanTags(data.properties?.tags).length === 0
            ) {
              this.dataService.removeArtBoardItem(item);
            }
          });
      }
    }
    this.shownId = undefined;
    this.item = undefined;
    this.bound = false;
    this.boundData = undefined;
    this.deleted = false;
  }
}
