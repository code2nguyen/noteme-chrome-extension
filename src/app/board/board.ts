import {
  afterNextRender,
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  CUSTOM_ELEMENTS_SCHEMA,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { Actions, ofType } from '@ngrx/effects';
import { Store } from '@ngrx/store';
import { LiveAnnouncer } from '@c2n/core/live-region.js';
import type { Autocomplete, AutocompleteSelectEventDetail } from '@c2n/components/autocomplete';
import type { IconButton } from '@c2n/components/icon-button';
import type { MasonryLayoutChangeDetail, MasonryLayoutSnapshot } from '@c2n/components/masonry';
import type { Menu, MenuSelectEventDetail } from '@c2n/components/menu';
import type { Overlay } from '@c2n/components/overlay';
import type { SearchFieldSearchDetail } from '@c2n/components/search-field';
import { Dictionary } from '@ngrx/entity';
import { combineLatest, of, ReplaySubject } from 'rxjs';
import { distinctUntilChanged, filter, map, startWith, switchMap, take } from 'rxjs/operators';

import './board-elements';
import { ExtensionId } from '../extension-id';
import { latestNotePaper, noteDefaultProperties, notePaperFor } from '../note-config';
import { DataService } from '../services/data.service';
import { DeviceSyncService } from '../services/device-sync.service';
import { NoteDeletion } from '../services/note-deletion';
import { FULL_SCREEN, SearchSuggestion, searchShortcut, searchSuggestions } from '../services/search-results';
import { itemTags } from '../services/search-index';
import { cutShort, getCurrentDate, isNotNullOrUndefined, uuid } from '../services/utils';
import { parseSheet, sheetLines } from '../sheet/sheet-doc';
import { ArtBoardItemApiActions, ItemDataActions } from '../store/actions';
import { ArtBoardItem, DEFAULT_BOARD_ID, ItemData } from '../store/models';
import { selectIsAllLoadedItemDatas, selectItemDataEntities, selectItemDatasLoadFailed } from '../store/reducers';
import { I18n } from '../i18n/i18n.service';
import { ImageStore } from '../services/image-store';
import { ToastKind, Toasts } from '../services/toasts';
import { ImageCleanup } from '../services/image-cleanup';
import type { MessageKey } from '../i18n/messages';
import { Bell } from '../notifications/bell';
import { hasFeature } from '../settings/settings';
import { SettingsPanel } from '../settings/settings-panel';
import { SettingsService } from '../settings/settings.service';
import { ArchiveView } from './archive-view';
import { NoteCard } from './note-card';
import { FlowCard } from './flow-card';
import { Fold, foldHeader, foldsAt } from './header-fold';
import { openPanel } from './open-panel';
import { cardRows, MIN_CARD_COLUMNS, minCardRows, pageLines, storedRows } from './card-rows';
import { PageCard } from './page-card';
import { NotePreview } from './note-preview';
import { SheetCard } from './sheet-card';
import { TableCard } from './table-card';
import { parseTable } from '../table/table-doc';
import { TodoCard } from './todo-card';
import { TodayAgenda } from './today-agenda';
import { bringIntoView } from './bring-into-view';
import type { ConfirmDialog } from '@c2n/components/confirm-dialog';
import { WorkspaceEditor } from '../workspace/workspace-editor';
import { WorkspaceMove } from '../workspace/workspace-move';
import { WorkspaceSwitcher } from '../workspace/workspace-switcher';
import { WorkspaceService } from '../workspace/workspace.service';
import { DEFAULT_WORKSPACE_ID, Workspace, workspaceQuery } from '../workspace/workspace';
import { hasTag, matchingTags, tagsInUse, tagTone } from '../tags/tags';
import {
  countKinds,
  groupByMonth,
  isNoteKind,
  kindOptions,
  NoteKind,
  NoteSummary,
  rearrange,
  shortKindKey,
  splitBoard,
  summarize,
} from './older-notes';

type BoardView = 'notes' | 'archive';

/** Keys that start something new from anywhere on the board, as shown in the New menu. */
const NEW_KEYS: Record<string, ExtensionId> = {
  n: ExtensionId.TextNote,
  p: ExtensionId.Page,
  f: ExtensionId.Flow,
  t: ExtensionId.TodoList,
  s: ExtensionId.Sheet,
  b: ExtensionId.Table,
};

const TILE_LABELS: Record<ExtensionId, MessageKey> = {
  [ExtensionId.TextNote]: 'common.note',
  [ExtensionId.Page]: 'common.page',
  [ExtensionId.Flow]: 'common.flow',
  [ExtensionId.TodoList]: 'common.list',
  [ExtensionId.Sheet]: 'common.sheet',
  [ExtensionId.Table]: 'common.table',
};

/** The New menu's values. */
const NEW_KINDS: Record<string, ExtensionId> = {
  note: ExtensionId.TextNote,
  page: ExtensionId.Page,
  flow: ExtensionId.Flow,
  todo: ExtensionId.TodoList,
  sheet: ExtensionId.Sheet,
  table: ExtensionId.Table,
};

/** A tag among the search results: its row's id is this, then the tag. */
const TAG_RESULT = 'tag:';
const NO_TAGS: string[] = [];

/** The most characters of a workspace's name a message quotes beside a note's title: it keeps to two lines. */
const PLACE_LENGTH = 20;

/**
 * Every note in one place, newest first. Quick notes and to-do lists are worked on right on their card; pages and
 * flows show a card and open full screen. Notes, pages, flows and lists put away land in the Archive view (`?view=archive`); the search on the
 * Notes view covers everything, archived or not.
 */
@Component({
  selector: 'ntm-board',
  changeDetection: ChangeDetectionStrategy.OnPush,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  imports: [
    ArchiveView,
    NoteCard,
    NotePreview,
    PageCard,
    FlowCard,
    TodoCard,
    SheetCard,
    TableCard,
    TodayAgenda,
    Bell,
    SettingsPanel,
    WorkspaceEditor,
    WorkspaceMove,
    WorkspaceSwitcher,
  ],
  templateUrl: './board.html',
  styleUrls: ['./board.scss', './header-fold.scss'],
  host: {
    '(window:scroll)': 'onScroll()',
    '(document:keydown)': 'onKey($event)',
    '(document:visibilitychange)': 'onVisibilityChange()',
  },
})
export class Board {
  private readonly router = inject(Router);
  private readonly i18n = inject(I18n);
  /** The app's locale as a stream, made once here: toObservable needs the injection context. */
  private readonly locale$ = toObservable(this.i18n.locale);
  readonly t = this.i18n.t;
  /** Draws the notes' images (and saves those pasted into an editable one). */
  readonly images = inject(ImageStore);
  readonly shortKindKey = shortKindKey;
  private readonly settings = inject(SettingsService).settings;
  /** Plan is optional: its link shows only while it is switched on in Settings. */
  readonly planOn = computed(() => hasFeature(this.settings(), 'plan'));
  private readonly store = inject(Store);
  private readonly dataService = inject(DataService);
  private readonly deletion = inject(NoteDeletion);
  readonly workspaces = inject(WorkspaceService);
  private readonly workspaceList$ = toObservable(this.workspaces.workspaces);
  readonly defaultWorkspaceId = DEFAULT_WORKSPACE_ID;
  readonly editingWorkspace = signal<Workspace | 'new' | null>(null);
  readonly deletingWorkspace = signal<Workspace | null>(null);
  private readonly deleteWorkspaceDialog = viewChild<ElementRef<ConfirmDialog>>('deleteWorkspaceDialog');
  private readonly deviceSync = inject(DeviceSyncService);
  private readonly cards = viewChildren(NoteCard);
  private readonly todoCards = viewChildren(TodoCard);
  private readonly sheetCards = viewChildren(SheetCard);
  private readonly tableCards = viewChildren(TableCard);
  private readonly searchField = viewChild<ElementRef<Autocomplete>>('searchField');
  private readonly toasts = inject(Toasts);
  private readonly newMenu = viewChild<ElementRef<Menu>>('newMenu');
  /** Opens or closes the New menu a moment after the mouse arrives or leaves; either cancels the other. */
  private newMenuTimer?: ReturnType<typeof setTimeout>;
  /** The New menu was opened by the mouse resting on it, not by a click. */
  private newMenuHovered = false;
  /** New was just clicked: its menu does not open until the pointer has left it. */
  private newClickMuted = false;
  /**
   * Opened from "+ Note" on Home: the pointer rests where New appears, and resting there must not open the menu over the
   * note being written. Hovering New counts again once the pointer has moved off it.
   */
  /** Stops the wait for the New menu's toggle that is still pending, if any (afterNewMenuToggle). */
  private newMenuFocusWait?: () => void;
  private newHoverMuted = false;
  /** Removes the listener that lifts newHoverMuted, when it lifts or the board goes. */
  private newHoverWatch = new AbortController();
  private readonly route = inject(ActivatedRoute);

  readonly ExtensionId = ExtensionId;

  /**
   * Emits once the board has read its notes. Subscribed before `items` asks for them: storage may answer at once
   * (localStorage in the web build), before the constructor runs.
   */
  private readonly boardLoaded = new ReplaySubject<void>(1);
  private readonly boardLoadedSubscription = inject(Actions)
    .pipe(
      ofType(ArtBoardItemApiActions.loadArtBoardItemsSuccess, ArtBoardItemApiActions.loadArtBoardItemsFailure),
      take(1),
    )
    .subscribe(() => this.boardLoaded.next());

  /** The view is in the URL, so the way back from a page opened in the Archive leads to the Archive. */
  readonly view = toSignal(
    this.route.queryParamMap.pipe(map((params): BoardView => (params.get('view') === 'archive' ? 'archive' : 'notes'))),
    { initialValue: 'notes' as BoardView },
  );
  readonly inNotesView = computed(() => this.view() === 'notes');
  private readonly requestedWorkspace = toSignal(
    this.route.queryParamMap.pipe(map((params) => params.get('workspace'))),
    { initialValue: this.route.snapshot.queryParamMap.get('workspace') },
  );
  readonly workspaceId = computed(() => this.workspaces.resolve(this.requestedWorkspace()));
  readonly workspace = computed(() => this.workspaces.get(this.workspaceId()));
  /** The archived note the address bar picked (`?view=archive&note=<id>`): the Archive opens on it. */
  readonly archiveNote = toSignal(this.route.queryParamMap.pipe(map((params) => params.get('note'))), {
    initialValue: null,
  });
  /** The tags the board shows the notes of (`?tag=<a>&tag=<b>`), picked in the bar's list of tags. */
  readonly activeTags = toSignal(this.route.queryParamMap.pipe(map((params) => params.getAll('tag'))), {
    initialValue: NO_TAGS,
  });
  /** Settings open in a sheet over the board, as over Home (`?settings=1`), so closing it comes back here. */
  readonly settingsOpen = toSignal(this.route.queryParamMap.pipe(map((params) => params.has('settings'))), {
    initialValue: false,
  });

  /** What the search field holds, as typed (binding it back trimmed would eat a space the user just typed). */
  readonly query = signal('');
  readonly searchQuery = computed(() => this.query().trim());
  readonly raised = signal(false);
  readonly focusItemId = signal<string | null>(null);

  readonly searching = toSignal(this.dataService.selectArtBoardItemSearchLoading(), { initialValue: false });

  /** The notes of the board in their stored order: a new note goes first. */
  private readonly allBoardItems = toSignal(
    this.dataService
      .getArtBoardItems(DEFAULT_BOARD_ID)
      .pipe(map((items) => [...items].sort((a, b) => a.gridPosition.order - b.gridPosition.order))),
    { initialValue: [] as ArtBoardItem[] },
  );

  private readonly boardItems = computed(() =>
    this.allBoardItems().filter((item) => this.workspaces.resolve(item.workspaceId) === this.workspaceId()),
  );
  readonly workspaceCounts = computed(() => {
    const counts = new Map<string, number>();
    for (const item of this.allBoardItems()) {
      const id = this.workspaces.resolve(item.workspaceId);
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return counts;
  });

  /**
   * What the Archive view shows: everything archived, oldest edit first, or what matches the search; `null` while it is
   * read, so the view never says the archive is empty before it knows.
   */
  private readonly archivedItems = toSignal<ArtBoardItem[] | null>(
    combineLatest([toObservable(this.view), toObservable(this.searchQuery)]).pipe(
      // Typing on the Notes view must not reload the archive, and the archive is only read once it is opened.
      map(([view, query]) => (view === 'archive' ? query : null)),
      distinctUntilChanged(),
      switchMap((query) => {
        if (query === null) {
          return of([]);
        }
        const items = query
          ? this.dataService.getSearchResults().pipe(map((items) => items.filter((item) => !item.boardId)))
          : this.dataService
              .getArchivedArtBoardItems()
              .pipe(
                map((items) =>
                  [...items].sort((a, b) =>
                    (a.dataModifiedDate || a.modifiedDate).localeCompare(b.dataModifiedDate || b.modifiedDate),
                  ),
                ),
              );
        return items.pipe(startWith(null));
      }),
    ),
    { initialValue: null },
  );

  protected readonly itemData = toSignal(this.store.select(selectItemDataEntities), { requireSync: true });
  /** Every note's stored text is read: each one's last edit is known, and with it which notes the board shows. */
  private readonly dataLoaded = toSignal(this.store.select(selectIsAllLoadedItemDatas), { initialValue: false });
  /** Reading the notes' text failed: the board shows every note rather than staying blank. */
  private readonly dataFailed = toSignal(this.store.select(selectItemDatasLoadFailed), { initialValue: false });
  /** Notes shown on the board on purpose this session, recent or not: picked in the search, or just unpinned. */
  private readonly revealed = signal<ReadonlySet<string>>(new Set());

  /** The board's notes split: pinned and recent ones on the board, the rest in the Older notes sheet. */
  private readonly split = computed(() => splitBoard(this.boardItems(), this.itemData(), this.revealed()));

  /**
   * Whether the view has what it shows: the Notes view waits for the notes' dates, or it would show them all first (or
   * gives up waiting when they cannot be read); the Archive waits for what is archived.
   */
  readonly ready = computed(() =>
    this.inNotesView()
      ? this.workspaces.loaded() && (this.dataLoaded() || this.dataFailed())
      : this.archivedItems() !== null,
  );

  /** The notes shown under the tags picked (`key`), kept on the board while those tags stay picked. */
  private keptUnderTags: { key: string; ids: Set<string> } = { key: '', ids: new Set() };

  readonly items = computed(() => {
    if (!this.inNotesView()) {
      return this.archivedItems() ?? [];
    }
    if (!this.workspaces.loaded()) return [];
    // Tags picked: every note on the board that has one of them, older ones included. Only tags still in use count,
    // as the Tags button shows them: a tag no note has any more leaves the board whole rather than empty.
    const tags = this.pickedTags();
    if (tags.length === 0) {
      // No filter: what was kept under the last one is forgotten, so it never shows under those tags again.
      if (this.keptUnderTags.key) {
        this.keptUnderTags = { key: '', ids: new Set() };
      }
    } else {
      // A note shown under these tags stays while they are picked, even once its own change: one being written in,
      // or one just made, is never taken from under the user's hands.
      const key = this.workspaceId() + '\n' + tags.join('\n').toLowerCase();
      if (this.keptUnderTags.key !== key) {
        this.keptUnderTags = { key, ids: new Set() };
      }
      const kept = this.keptUnderTags.ids;
      return this.boardItems().filter((item) => {
        if (kept.has(item.id) || tags.some((tag) => hasTag(this.tagsOf(item), tag))) {
          kept.add(item.id);
          return true;
        }
        return false;
      });
    }
    if (this.dataLoaded()) {
      return this.split().shown;
    }
    // Without the notes' dates there is no telling recent from older: every note stays on the board.
    return this.dataFailed() ? this.boardItems() : [];
  });

  /**
   * Each note's tags: the hashtags written in its words (`#work`), or for a page or a flow those written in its bar.
   * Read again only when its data changes.
   */
  private readonly noteTags = computed(() => {
    const data = this.itemData();
    const tags = new Map<string, string[]>();
    for (const item of this.boardItems()) {
      const entry = data[item.id];
      tags.set(item.id, entry ? itemTags(entry) : []);
    }
    return tags;
  });

  tagsOf(item: ArtBoardItem): string[] {
    return this.noteTags().get(item.id) ?? NO_TAGS;
  }

  /** The tags of the notes on the board, the most used first: the filter row and the search. */
  readonly tagUses = computed(() => tagsInUse(this.noteTags().values()));
  readonly tagTone = tagTone;

  /** The tags picked, as the list names them (the URL's spelling may differ in case). */
  readonly pickedTags = computed(() =>
    this.tagUses()
      .map(({ tag }) => tag)
      .filter((tag) => hasTag(this.activeTags(), tag)),
  );

  /** The tags sheet is open: its button says so. */
  readonly tagsOpen = signal(false);

  isPicked(tag: string): boolean {
    return hasTag(this.pickedTags(), tag);
  }

  /** A tag tapped in the sheet: picked, or no longer. */
  toggleTag(tag: string): void {
    const picked = this.pickedTags();
    this.showTags(this.isPicked(tag) ? picked.filter((other) => other !== tag) : [...picked, tag]);
  }

  /** In the URL, so Back undoes it. */
  showTags(tags: readonly string[]): void {
    this.router.navigate([], { queryParams: { tag: tags.length > 0 ? tags : null }, queryParamsHandling: 'merge' });
  }

  private readonly bar = viewChild.required<ElementRef<HTMLElement>>('bar');
  private readonly moreMenu = viewChild.required<ElementRef<Menu>>('moreMenu');
  private readonly moreButton = viewChild.required<ElementRef<IconButton>>('moreButton');
  private readonly searchButton = viewChild.required<ElementRef<IconButton>>('searchButton');
  private readonly tagsPicker = viewChild<ElementRef<Overlay>>('tagsPicker');
  readonly agenda = viewChild(TodayAgenda);
  /** How much of the header is folded, for want of room on its row (header-fold.ts). */
  private readonly foldLevel = signal(0);
  readonly folded = computed<ReadonlySet<Fold>>(() => new Set(foldsAt(this.foldLevel())));
  private readonly searchOpen = signal(false);
  /** The search is in use, or holds words: its field shows where the header has room only for its button. */
  readonly searchShown = computed(() => this.searchOpen() || this.query() !== '');
  /** What is shown now that was chosen in the More menu: the Archive, or the tags picked. */
  readonly moreState = computed(() => {
    if (!this.inNotesView()) {
      return this.folded().has('archive') ? this.t('common.archive') : '';
    }
    return this.folded().has('tags') ? this.pickedTags().join(', ') : '';
  });

  readonly olderOpen = signal(false);
  private readonly olderAnnouncerRoot = viewChild.required<ElementRef<HTMLElement>>('olderAnnouncer');
  private olderAnnouncer?: LiveAnnouncer;
  /** The Older notes sheet's filters: a kind (or all of them) and words. */
  readonly olderKind = signal<'all' | NoteKind>('all');
  readonly olderQuery = signal('');
  /** The note open in the sheet. */
  readonly olderOpenId = signal<string | null>(null);
  /**
   * The notes whose detail is drawn: the open one, and one still sliding shut after another was opened. A detail
   * leaves once its own panel says it closed, at the end of the slide, so it never vanishes mid-way.
   */
  readonly olderRendered = signal<ReadonlySet<string>>(new Set());
  readonly older = computed(() => (this.workspaces.loaded() && this.dataLoaded() ? this.split().older : []));
  private readonly olderSummaries = computed(() => {
    const data = this.itemData();
    return this.older().map((item) => ({ item, ...summarize(item, data, this.t) }));
  });
  /** How many older notes there are of each kind, for the filter. */
  readonly olderCounts = computed(() => countKinds(this.olderSummaries()));
  readonly olderKindOptions = computed(() => kindOptions(this.olderCounts(), this.olderKind(), this.t));
  readonly olderGroups = computed(() => {
    const kind = this.olderKind();
    const words = this.olderQuery().trim().toLowerCase();
    return groupByMonth(
      this.olderSummaries().filter(
        (note) =>
          (kind === 'all' || note.kind === kind) &&
          (!words || `${note.label} ${note.excerpt}`.toLowerCase().includes(words)),
      ),
      this.i18n.locale(),
    );
  });

  /**
   * Search results as autocomplete rows on the Notes view: every note, archived ones included. The Archive view
   * filters its own grid instead.
   */
  readonly suggestions = toSignal(
    toObservable(this.view).pipe(
      switchMap((view) =>
        view === 'notes'
          ? combineLatest([
              this.dataService.getSearchResults(),
              this.store.select(selectItemDataEntities),
              this.dataService.selectArtBoardItemSearchLoading(),
              // In the language picked, again when it changes.
              this.locale$,
              this.workspaceList$,
            ])
          : of<[ArtBoardItem[], Dictionary<ItemData>, boolean, string, Workspace[]]>([[], {}, false, '', []]),
      ),
      // None while a search is pending: a quick pick must never open a match of the previous query.
      map(([items, data, loading, locale]) =>
        loading ? [] : searchSuggestions(items, data, this.t, locale, (item) => this.workspaces.name(item.workspaceId)),
      ),
    ),
    { initialValue: [] as SearchSuggestion[] },
  );

  /**
   * The order and spans of the tiles. c2-masonry keeps its own order once it has seen a tile and appends tiles it has
   * not seen, so without this a new note (order = min - 1, first in the DOM) would show up last.
   */
  readonly layout = computed<MasonryLayoutSnapshot>(() => ({
    version: 1,
    items: this.items().map((item) => ({
      id: item.id,
      rows: this.rowsOf(item),
      columns: {
        xs: item.gridPosition.screenColumns.XSmall,
        sm: item.gridPosition.screenColumns.Small,
        md: item.gridPosition.screenColumns.Medium,
        lg: item.gridPosition.screenColumns.Large,
      },
    })),
  }));

  /** The smallest a resize can leave a card (card-rows.ts). */
  readonly minRowsOf = minCardRows;
  readonly minCols = MIN_CARD_COLUMNS;

  /** The rows a card spans (card-rows.ts): a page or sheet card left at its default height follows its content. */
  rowsOf(item: ArtBoardItem): number {
    return cardRows(item, () => this.contentSize(item));
  }

  /**
   * What a card that follows its content measures (card-rows.ts): a page's or a sheet's lines. Bound in the
   * template, so it runs on every change detection: each note is measured again only once its data changes.
   */
  private contentSize(item: ArtBoardItem): number {
    const data = this.itemData()[item.id]?.data ?? '';
    const cached = this.contentSizes.get(item.id);
    if (cached?.data === data) {
      return cached.size;
    }
    const size =
      item.extensionId === ExtensionId.Table
        ? parseTable(data).rows.length
        : item.extensionId === ExtensionId.Sheet
          ? sheetLines(parseSheet(data))
          : pageLines(data);
    this.contentSizes.set(item.id, { data, size });
    return size;
  }
  private readonly contentSizes = new Map<string, { data: string; size: number }>();

  /** The store already searched (fuse.js); the autocomplete shows every result it is given. */
  readonly matchAll = () => true;

  /**
   * The search field's rows: the tags whose name matches first (`tag:<tag>`, picked they show the tag's notes), then
   * the notes found.
   */
  readonly searchRows = computed<SearchSuggestion[]>(() => [
    ...(this.inNotesView() ? matchingTags(this.tagUses(), this.searchQuery()) : []).map(({ tag, count }) => ({
      id: TAG_RESULT + tag,
      label: `# ${tag}`,
      description: this.t('board.tags.result', count),
    })),
    ...this.suggestions(),
  ]);
  /** The search shortcut as this keyboard writes it; onKey takes both. */
  readonly searchKey = searchShortcut();

  private readonly minOrder = computed(() => {
    const items = this.boardItems();
    return items.length > 0 ? Math.min(...items.map((item) => item.gridPosition.order ?? 0)) : 0;
  });

  constructor() {
    toObservable(this.searchQuery).subscribe((query) => this.dataService.searchArtBoardItem(query));
    // Every note's text, for when each was last edited: the board shows the recent ones.
    this.store.dispatch(ItemDataActions.getAllItemData());
    // With every note read, the images none refers to any more can go.
    inject(ImageCleanup).run();
    this.deviceSync.sync();
    this.handleHomeActions();
    this.workspaces.selectedElsewhere.pipe(takeUntilDestroyed()).subscribe((id) => this.followWorkspace(id));
    this.deletion.undone.pipe(takeUntilDestroyed()).subscribe((item) => this.showUndone(item));
    // The sheet lies over the bell: what is deleted in it can be undone for a minute once it is closed.
    toObservable(this.olderOpen).subscribe((open) => this.toasts.bellCovered(open));
    this.toasts.said.pipe(takeUntilDestroyed()).subscribe((text) => this.sayInOlder(text));
    this.deletion.backElsewhere = (item, title) => this.backElsewhere(item, title);
    this.keepHeaderOnOneRow();
    inject(DestroyRef).onDestroy(() => {
      this.boardLoadedSubscription.unsubscribe();
      clearTimeout(this.newMenuTimer);
      this.newHoverWatch.abort();
      this.toasts.bellCovered(false);
      this.olderAnnouncer?.destroy();
      this.deletion.backElsewhere = undefined;
    });
    afterNextRender(() => {
      // A click on New writes a note; resting on it opens the menu of every kind.
      this.newMenu()?.nativeElement.addEventListener('click', (event) => this.onNewClick(event), true);
    });
  }

  /**
   * Home links here with `?new=note` (write a note), `?search=1` (search) or `?show=<id>` (a note picked in its search,
   * shown as one picked here), and so does the address bar (src/worker/omnibox.ts); each runs once, then leaves the
   * URL.
   */
  private handleHomeActions(): void {
    const injector = inject(Injector);
    const destroyRef = inject(DestroyRef);
    const suggestions = toObservable(this.suggestions);
    // Followed, not read once: the address bar may point the board already open at a note or at words.
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      if (params.has('new')) {
        this.muteNewHover();
        const kind = params.get('new') === 'page' ? ExtensionId.Page : ExtensionId.TextNote;
        // The new note goes before the first one, so wait until the board has read its notes.
        this.boardLoaded.pipe(take(1)).subscribe(() => {
          void this.workspaces.ready.then(() => setTimeout(() => this.create(kind)));
        });
      }
      // The words typed in the address bar after "nm" and entered as they are (`?search=1&q=<words>`).
      const words = params.get('q');
      if (words) {
        this.query.set(words);
        // What they find opens under the field, as if they had been typed there.
        suggestions
          .pipe(
            filter((rows) => rows.length > 0),
            take(1),
            takeUntilDestroyed(destroyRef),
          )
          .subscribe(() => {
            const field = this.searchField()?.nativeElement;
            if (field && this.query() === words) {
              field.open = true;
            }
          });
      }
      if (params.has('search')) {
        afterNextRender(() => this.focusSearch(), { injector });
      }
      const show = params.get('show');
      if (show) {
        this.boardLoaded.pipe(take(1), takeUntilDestroyed(destroyRef)).subscribe(() => {
          void this.workspaces.ready.then(async () => {
            const item = this.allBoardItems().find((candidate) => candidate.id === show);
            const workspace = this.workspaces.resolve(item?.workspaceId ?? params.get('workspace'));
            this.reveal(show);
            this.workspaces.select(workspace);
            await this.router.navigate([], { queryParams: { workspace: workspaceQuery(workspace) }, replaceUrl: true });
            this.highlight(show);
          });
        });
      } else if (params.has('new') || params.has('search') || words) {
        this.router.navigate([], { queryParams: { workspace: params.get('workspace') }, replaceUrl: true });
      }
    });
  }

  openCurrentWorkspace(event: Event): void {
    // The main half is the Notes view selector; the caret owns the workspace menu.
    event.preventDefault();
    this.showView('notes');
  }

  openArchive(): void {
    this.showView('archive');
  }

  async onWorkspaceMenu(event: Event): Promise<void> {
    const value = (event as CustomEvent<MenuSelectEventDetail>).detail.value;
    if (value === 'new') {
      this.editingWorkspace.set('new');
    } else if (value === 'edit') {
      this.editingWorkspace.set(this.workspace());
    } else if (value === 'delete') {
      const workspace = this.workspace();
      if (workspace.id === DEFAULT_WORKSPACE_ID) return;
      this.deletingWorkspace.set(workspace);
      const dialog = this.deleteWorkspaceDialog()?.nativeElement;
      if (!dialog) return;
      const confirmed = await dialog.show();
      if (confirmed) {
        try {
          await this.workspaces.remove(workspace.id);
          this.selectWorkspace(DEFAULT_WORKSPACE_ID);
          this.workspaceToast('board.workspace.deleted', 'deleted');
        } catch (error) {
          console.error(error);
          this.workspaceToast('board.workspace.deleteFailed', 'failed');
        }
      }
      this.deletingWorkspace.set(null);
    } else if (value.startsWith('workspace:')) {
      this.selectWorkspace(value.slice('workspace:'.length));
    }
  }

  workspaceSaved(workspace: Workspace): void {
    const created = this.editingWorkspace() === 'new';
    this.editingWorkspace.set(null);
    if (created) this.selectWorkspace(workspace.id);
    this.workspaceToast(created ? 'board.workspace.created' : 'board.workspace.updated');
  }

  private workspaceToast(
    key:
      | 'board.workspace.created'
      | 'board.workspace.updated'
      | 'board.workspace.deleted'
      | 'board.workspace.deleteFailed',
    kind: ToastKind = 'done',
  ): void {
    this.toasts.show({ kind, message: this.t(key) });
  }

  private selectWorkspace(id: string): void {
    const workspace = this.workspaces.resolve(id);
    // Before leaving: the board's URL does not name My notes, and opens on the workspace selected.
    this.workspaces.select(workspace);
    if (
      workspace === this.workspaceId() &&
      this.inNotesView() &&
      this.requestedWorkspace() === workspaceQuery(workspace)
    )
      return;
    this.resetWorkspaceView();
    void this.router.navigate([], { queryParams: { workspace: workspaceQuery(workspace) } });
  }

  /** Another tab selected a workspace. In place in the history: Back never undoes what was done in another tab. */
  private followWorkspace(id: string): void {
    const workspace = workspaceQuery(id);
    if (this.requestedWorkspace() === workspace) return;
    // The Archive is shared by every workspace: what it shows stays.
    if (this.inNotesView()) this.resetWorkspaceView();
    void this.router.navigate([], {
      queryParams: { workspace, tag: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  private resetWorkspaceView(): void {
    this.query.set('');
    this.focusItemId.set(null);
    this.olderOpen.set(false);
    this.olderQuery.set('');
    this.olderKind.set('all');
    this.olderOpenId.set(null);
    this.olderRendered.set(new Set());
  }

  private showView(view: BoardView): void {
    if (view === this.view()) return;
    this.resetWorkspaceView();
    void this.router.navigate([], {
      queryParams: { workspace: workspaceQuery(this.workspaceId()), view: view === 'archive' ? 'archive' : null },
      replaceUrl: true,
    });
  }

  search(event: Event): void {
    this.query.set((event as CustomEvent<{ query: string }>).detail.query);
  }

  focusSearch(): void {
    this.searchOpen.set(true);
    // Shown at once where only its button was: the first letters typed are the search's.
    this.bar().nativeElement.classList.add('navbar--searching');
    this.searchField()?.nativeElement.focus();
  }

  /** The focus left the search: back to its button. In the Archive its words stay, with the notes that match them. */
  onSearchLeft(event: FocusEvent): void {
    const inside = (event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null);
    // The window lost the focus, not the field: it has it again on the way back.
    if (inside || !document.hasFocus()) {
      return;
    }
    if (this.folded().has('search') && this.inNotesView()) {
      this.query.set('');
    }
    this.closeSearch();
  }

  onSearchEscape(): void {
    if (this.folded().has('search')) {
      this.query.set('');
      this.closeSearch();
      this.searchButton().nativeElement.focus();
    }
  }

  private closeSearch(): void {
    if (this.searchOpen() && this.folded().has('search')) {
      // New comes back, perhaps under the pointer: that does not open its menu.
      this.muteNewHover();
    }
    this.searchOpen.set(false);
    // At once, as it opened.
    this.bar().nativeElement.classList.toggle('navbar--searching', this.searchShown());
  }

  selectSearchResult(event: Event): void {
    this.closeSearch();
    const { item } = (event as CustomEvent<AutocompleteSelectEventDetail>).detail;
    const id = (item as SearchSuggestion).id;
    if (id.startsWith(TAG_RESULT)) {
      this.query.set('');
      this.showTags([id.slice(TAG_RESULT.length)]);
      return;
    }
    const found = this.findSearchResult(id);
    this.query.set('');
    if (!found) {
      return;
    }
    const workspace = this.workspaces.resolve(found.workspaceId);
    if (found.boardId) {
      this.workspaces.select(workspace);
    }
    const route = FULL_SCREEN[found.extensionId];
    if (route) {
      void this.router.navigate([route, id], {
        queryParams: { from: found.boardId ? null : 'archive' },
      });
      return;
    }
    if (!found.boardId) {
      this.resetWorkspaceView();
      void this.router.navigate([], {
        queryParams: { workspace: workspaceQuery(this.workspaceId()), view: 'archive', note: id },
      });
      return;
    }
    this.resetWorkspaceView();
    this.reveal(id);
    void this.router
      .navigate([], { queryParams: { workspace: workspaceQuery(workspace) } })
      .then(() => this.highlight(id));
  }

  /**
   * Folds what the header's row has no room for, again when its width or what it holds changes. The header is measured
   * before it is painted when it is its width that changed; a change in it (a font, a count, a name) waits for the
   * next frame, as folding changes the very sizes that are watched.
   */
  private keepHeaderOnOneRow(): void {
    let frame = 0;
    const fitSoon = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => this.fitHeader());
    };
    const watch = new ResizeObserver((entries) => {
      if (entries.some(({ target }) => target === this.bar().nativeElement)) {
        this.fitHeader();
      } else {
        fitSoon();
      }
    });
    afterRenderEffect(() => {
      // What the header holds: its sizes tell the rest, but not those of what is folded.
      this.i18n.locale();
      this.planOn();
      this.inNotesView();
      this.tagUses();
      this.pickedTags();
      this.older();
      this.workspace();
      this.searchShown();
      const bar = this.bar().nativeElement;
      watch.observe(bar);
      for (const child of bar.children) {
        watch.observe(child);
      }
      fitSoon();
    });
    inject(DestroyRef).onDestroy(() => {
      watch.disconnect();
      cancelAnimationFrame(frame);
    });
  }

  private fitHeader(): void {
    const bar = this.bar().nativeElement;
    // The search in use hides its neighbours: measured with them back. The field stays drawn, to keep the focus.
    const searching = this.searchShown();
    bar.classList.toggle('navbar--measuring', searching);
    bar.classList.remove('navbar--searching');
    const level = foldHeader(bar, this.foldLevel());
    bar.classList.toggle('navbar--searching', searching);
    bar.classList.remove('navbar--measuring');
    if (level === this.foldLevel()) {
      return;
    }
    this.foldLevel.set(level);
    const more = this.moreMenu().nativeElement;
    if (level === 0 && more.open) {
      more.open = false;
    }
    // The keyboard was on a button that folded, or on More, which has gone: it stays in the header.
    const focused = document.activeElement;
    if (focused && bar.contains(focused) && !focused.checkVisibility()) {
      (level > 0 ? this.moreButton().nativeElement : bar.querySelector<HTMLElement>('.navbar__settings'))?.focus();
    }
  }

  onMoreMenu(event: Event): void {
    const value = (event as CustomEvent<MenuSelectEventDetail>).detail.value;
    this.afterMenuCloses(this.moreMenu().nativeElement, () => {
      if (value === 'older') {
        this.olderOpen.set(true);
      } else if (value === 'tags') {
        const picker = this.tagsPicker()?.nativeElement;
        if (picker) {
          openPanel(picker);
        }
      } else if (value === 'today') {
        this.agenda()?.show();
      } else if (value === 'archive') {
        this.openArchive();
      } else if (value === 'settings') {
        this.openSettings();
      }
    });
  }

  /**
   * The New menu opens with the mouse resting on New (120ms, so passing over it does not) and closes 250ms after the
   * mouse has left both New and the menu, time enough to cross the gap between them. Touch and pen keep the tap.
   */
  hoverNewMenu(event: PointerEvent, inside: boolean): void {
    const menu = this.newMenu()?.nativeElement;
    if (!inside) {
      this.newClickMuted = false;
    }
    if (!menu || event.pointerType !== 'mouse' || this.newHoverMuted || (inside && this.newClickMuted)) {
      return;
    }
    clearTimeout(this.newMenuTimer);
    if (inside) {
      this.newMenuTimer = setTimeout(() => {
        if (!menu.open) {
          this.newMenuHovered = true;
          // The menu takes the focus as it opens, for the keyboard; opened by the mouse, it never keeps it: the focus
          // goes back where it was, so typing in a note goes on into the note, or nowhere, so a note about to take it
          // (a new one, the pointer resting where New appears after "+ Note" on Home) still can.
          const focused = deepActiveElement();
          menu.open = true;
          this.afterNewMenuToggle(menu, focused);
        }
      }, 120);
    } else if (this.newMenuHovered) {
      this.newMenuTimer = setTimeout(() => {
        // Closing hands the focus to New, for the keyboard; a menu the mouse opened leaves it where it was instead.
        const focused = deepActiveElement();
        menu.open = false;
        this.newMenuHovered = false;
        this.afterNewMenuToggle(menu, focused);
      }, 250);
    }
  }

  /**
   * Put the focus back where it was (`focused`), or nowhere, once the menu has moved it for its opening or closing.
   * The menu does so when its popover says it toggled, which is a task of its own: a frame later was sometimes too
   * early, and the focus then stayed on New (or in the menu), where N no longer starts a note. Soon in any case,
   * should the popover not say so. Only a focus the menu holds is moved: one the user has put elsewhere meanwhile
   * stays there. A wait still pending (the mouse came and left at once) is dropped for the new one.
   */
  private afterNewMenuToggle(menu: HTMLElement, focused: HTMLElement | null): void {
    this.newMenuFocusWait?.();
    let done = false;
    const stop = () => {
      done = true;
      menu.removeEventListener('toggle', restore);
      clearTimeout(timer);
    };
    const restore = () => {
      if (done) {
        return;
      }
      stop();
      if (!menu.contains(document.activeElement)) {
        return;
      }
      if (focused && focused !== document.body && !menu.contains(focused) && focused.isConnected) {
        focused.focus({ preventScroll: true });
      } else {
        (document.activeElement as HTMLElement).blur();
      }
    };
    menu.addEventListener('toggle', restore);
    const timer = setTimeout(restore, 300);
    this.newMenuFocusWait = stop;
  }

  /** Ignore the pointer resting on New until it moves off it (see newHoverMuted). */
  private muteNewHover(): void {
    this.newHoverWatch.abort();
    this.newHoverWatch = new AbortController();
    this.newHoverMuted = true;
    const onMove = (event: PointerEvent) => {
      if (!(event.target as Element | null)?.closest?.('.navbar__new')) {
        this.newHoverMuted = false;
        this.newHoverWatch.abort();
      }
    };
    document.addEventListener('pointermove', onMove, { capture: true, signal: this.newHoverWatch.signal });
  }

  /**
   * A mouse click on New writes a new note at once: the other kinds are in the menu the mouse opens by resting on New.
   * A tap or the keyboard (no resting pointer) open the menu, as before. Caught on the way down, before the menu's own
   * handling toggles it.
   * c2n-workaround: c2-menu has no split-button or open-on-hover mode, so the click is stopped before the menu sees it
   * and the hover opening is timed here (hoverNewMenu).
   */
  private onNewClick(event: MouseEvent): void {
    const onTrigger = (event.target as Element).closest('[slot="trigger"]');
    if (!onTrigger || (event as PointerEvent).pointerType !== 'mouse') {
      if (onTrigger && !this.newMenuHovered) {
        // A tap opens the menu before any hover would: none is to open it again later.
        clearTimeout(this.newMenuTimer);
      }
      return;
    }
    event.stopPropagation();
    event.preventDefault();
    clearTimeout(this.newMenuTimer);
    const menu = this.newMenu()?.nativeElement;
    if (menu?.open) {
      menu.open = false;
    }
    this.newMenuHovered = false;
    // The pointer stays on New: the menu waits for it to leave and come back, not to open over the new note.
    this.newClickMuted = true;
    this.create(ExtensionId.TextNote);
  }

  onNewMenu(event: Event): void {
    // A hover still waiting would open the menu again once it closes, and take the focus back from the new note.
    clearTimeout(this.newMenuTimer);
    this.newMenuHovered = false;
    const value = (event as CustomEvent<MenuSelectEventDetail>).detail.value;
    const kind = NEW_KINDS[value] ?? ExtensionId.TextNote;
    const menu = this.newMenu()?.nativeElement;
    if (!menu?.open) {
      this.create(kind);
      return;
    }
    this.afterMenuCloses(menu, () => this.create(kind));
  }

  /**
   * Do what a menu's row says once the menu has closed (or soon, should it not say so): it hands the focus back to its
   * button as it closes, which would take it from the new note or the panel the row opens.
   */
  private afterMenuCloses(menu: Menu, run: () => void): void {
    let done = false;
    const once = () => {
      if (!done) {
        done = true;
        menu.removeEventListener('toggle', onToggle);
        run();
      }
    };
    const onToggle = (toggle: Event) => {
      if ((toggle as ToggleEvent).newState === 'closed') {
        setTimeout(once);
      }
    };
    menu.addEventListener('toggle', onToggle);
    setTimeout(once, 300);
  }

  /** N for a note, P for a page, F for a flow, T for a to-do list, S for a sheet (on the Notes view, where they land), when the keyboard is not busy in a field or an editor. */
  onKey(event: KeyboardEvent): void {
    // A sheet has the keyboard: N in it must not start a note behind it, nor the search open there.
    if (this.settingsOpen() || this.olderOpen() || this.editingWorkspace() || this.deletingWorkspace()) {
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      this.focusSearch();
      return;
    }
    const kind = NEW_KEYS[event.key.toLowerCase()];
    if (!kind || event.ctrlKey || event.metaKey || event.altKey || this.typing(event)) {
      return;
    }
    event.preventDefault();
    // A held key repeats: one press, one note.
    if (!event.repeat) {
      this.create(kind);
    }
  }

  create(kind: ExtensionId): void {
    this.showView('notes');
    const defaults = structuredClone(noteDefaultProperties[kind]);
    // A new note starts on the paper (pad, ruling and colour) last picked for a note.
    const paper = kind === ExtensionId.TextNote ? latestNotePaper(this.boardItems()) : undefined;
    if (paper) {
      defaults.colorIndex = paper.colorIndex;
      for (const key of ['pad', 'paper', 'paperIcon', 'paperColor'] as const) {
        if (paper.properties[key] !== undefined) {
          defaults.properties[key] = paper.properties[key];
        }
      }
    }
    const item: ArtBoardItem = {
      ...defaults,
      id: uuid(),
      modifiedDate: getCurrentDate(),
      boardId: DEFAULT_BOARD_ID,
      workspaceId: this.workspaceId(),
      gridPosition: { ...defaults.gridPosition, order: this.minOrder() - 1 },
    };
    // Made while tags are picked, it has none yet: it is shown all the same, to be written in.
    if (this.pickedTags().length > 0) {
      this.keptUnderTags.ids.add(item.id);
    }
    this.dataService.addArtBoardItem(item);
    const route = FULL_SCREEN[kind];
    if (route) {
      // Open it once it is stored, so its view finds it.
      this.dataService
        .getArtBoardItemById(item.id)
        .pipe(filter(Boolean), take(1))
        .subscribe(() =>
          this.router.navigate([route, item.id], {
            queryParams: { new: 1 },
          }),
        );
      return;
    }
    // It lands first on the board: lit up and brought into view, as a note picked from the search results is.
    this.focusItemId.set(item.id);
    this.highlight(item.id);
  }

  /** Deleted from its card or the Older notes; the bell can bring it back. */
  removeNote(item: ArtBoardItem): void {
    void this.deletion.delete(item);
  }

  /**
   * A deleted note is back where it was: lit up, and on the board whatever its age or its tags, as it may be an older
   * one, or not have those picked.
   */
  private showUndone(item: ArtBoardItem): void {
    if (!item.boardId) {
      return;
    }
    this.reveal(item.id);
    if (this.workspaces.resolve(item.workspaceId) !== this.workspaceId() || !this.inNotesView()) {
      return;
    }
    if (this.pickedTags().length > 0) {
      this.keptUnderTags.ids.add(item.id);
    }
    this.highlight(item.id);
  }

  /** The message for a note brought back where this board does not show it: in another workspace, or the Archive. */
  private backElsewhere(item: ArtBoardItem, title: string): string | null {
    if (!item.boardId) {
      return this.inNotesView() ? this.t('board.toast.backIn', title, this.t('common.archive')) : null;
    }
    const workspace = this.workspaces.resolve(item.workspaceId);
    return this.inNotesView() && workspace === this.workspaceId()
      ? null
      : this.t('board.toast.backIn', title, cutShort(this.workspaces.name(workspace), PLACE_LENGTH));
  }

  /** Says a message in the Older notes sheet while it is open: the page's own region (app.ts) is inert behind it. */
  private sayInOlder(text: string): void {
    if (this.olderOpen()) {
      this.olderAnnouncer ??= new LiveAnnouncer({ root: this.olderAnnouncerRoot().nativeElement });
      this.olderAnnouncer.announce(text);
    }
  }

  archive(item: ArtBoardItem): void {
    if (this.focusItemId() === item.id) {
      this.focusItemId.set(null);
    }
    this.dataService.hideArtBoardItem(item);
  }

  /** Back to the board, and shown on it this session whatever its age. */
  restore(item: ArtBoardItem): void {
    this.dataService.restoreArtBoardItem(item);
    this.reveal(item.id);
  }

  /** Notes restored from the Archive view, one or several at once. */
  restoreMany(items: ArtBoardItem[]): void {
    for (const item of items) {
      this.restore(item);
    }
    const title = items.length === 1 ? this.toasts.title(summarize(items[0], this.itemData(), this.t).label) : '';
    this.toasts.show({ kind: 'done', message: this.t('board.toast.back', items.length, title) });
  }

  /** A sheet copied as a table: where it goes, or that the clipboard refused it. */
  onSheetCopied(copied: boolean): void {
    this.toasts.show({
      kind: copied ? 'done' : 'failed',
      id: 'sheet-copied',
      message: this.t(copied ? 'board.sheet.copied' : 'board.sheet.copyFailed'),
    });
  }

  /** Notes deleted forever from the Archive view, once confirmed there: no Undo. */
  removeMany(items: ArtBoardItem[]): void {
    for (const item of items) {
      this.dataService.removeArtBoardItem(item);
    }
  }

  /** A page or a flow of the Archive, full screen; it says it is archived, and the way back leads to the Archive. */
  openArchived(item: ArtBoardItem): void {
    const route = FULL_SCREEN[item.extensionId];
    if (route) {
      this.router.navigate([route, item.id], {
        queryParams: { from: 'archive' },
      });
    }
  }

  /** An action from a tile's own menu, for a card that has no menu of its own (a page or a flow). */
  onTileMenu(item: ArtBoardItem, event: Event): void {
    const value = (event as CustomEvent<MenuSelectEventDetail>).detail.value;
    if (value === 'archive') {
      this.archive(item);
    } else if (value === 'delete') {
      this.removeNote(item);
    } else if (value === 'pin') {
      this.pin(item);
    } else if (value === 'unpin') {
      this.unpin(item);
    }
  }

  /**
   * Pin a note: it stays on the board until unpinned. On the board it stays where it is, so no other card moves. From
   * the Older notes sheet it comes back to the board first, lit up, with a message that can undo it.
   */
  pin(item: ArtBoardItem, fromOlder = false): void {
    if (!fromOlder) {
      this.dataService.updateArtBoardItem({ ...item, starred: true, starredDate: new Date().toISOString() });
      return;
    }
    const previous = item.gridPosition;
    this.dataService.updateArtBoardItem({
      ...item,
      starred: true,
      starredDate: new Date().toISOString(),
      gridPosition: { ...item.gridPosition, order: this.minOrder() - 1 },
    });
    this.olderOpen.set(false);
    this.olderOpenId.set(null);
    this.olderRendered.set(new Set());
    this.highlight(item.id);
    const title = this.toasts.title(summarize(item, this.itemData(), this.t).label);
    this.toasts.show({ kind: 'pinned', id: item.id, message: this.t('board.toast.pinned', title) }, () => {
      // As it is by then: it may have been written in or moved, and this board left for another one.
      this.dataService
        .getArtBoardItemById(item.id)
        .pipe(take(1), filter(isNotNullOrUndefined))
        .subscribe((current) =>
          this.dataService.updateArtBoardItem({
            ...current,
            starred: false,
            starredDate: undefined,
            gridPosition: { ...current.gridPosition, order: previous.order },
          }),
        );
      return { kind: 'done', message: this.t('board.toast.unpinned', title) };
    });
  }

  /** Unpin a note. It stays on the board until the next visit, if it is not among the recent ones: not gone from under the pointer. */
  unpin(item: ArtBoardItem): void {
    this.reveal(item.id);
    this.dataService.updateArtBoardItem({ ...item, starred: false, starredDate: undefined });
  }

  /** A note of the sheet opened or closed: only the open one's content is drawn. */
  onOlderToggle(note: NoteSummary, event: Event): void {
    const open = (event as ToggleEvent).newState === 'open';
    this.olderRendered.update((rendered) => {
      const next = new Set(rendered);
      if (open) {
        next.add(note.id);
      } else {
        next.delete(note.id);
      }
      return next;
    });
    if (open) {
      this.olderOpenId.set(note.id);
    } else if (this.olderOpenId() === note.id) {
      this.olderOpenId.set(null);
    }
  }

  onOlderKind(event: Event): void {
    const [value] = (event as CustomEvent<{ value: string[] }>).detail.value;
    this.olderKind.set(isNoteKind(value) ? value : 'all');
  }

  onOlderSearch(event: Event): void {
    this.olderQuery.set((event as CustomEvent<SearchFieldSearchDetail>).detail.value);
  }

  /** What a tile is called, for screen readers. */
  tileLabel(item: ArtBoardItem): string {
    return this.t(TILE_LABELS[item.extensionId] ?? 'common.note');
  }

  /** Whether a note opens full screen (a page or a flow), rather than being worked on on its card. */
  opensFullScreen(item: ArtBoardItem): boolean {
    return !!FULL_SCREEN[item.extensionId];
  }

  /** Open a page or a flow of the sheet, full screen. */
  openOlder(item: ArtBoardItem): void {
    const route = FULL_SCREEN[item.extensionId];
    if (route) {
      this.router.navigate([route, item.id]);
    }
  }

  /** "Sep 24" this year, "Sep 24, 2025" before. */
  shortDate(iso: string): string {
    const date = new Date(iso);
    return date.toLocaleDateString(this.i18n.locale(), {
      month: 'short',
      day: 'numeric',
      ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }),
    });
  }

  notePaper(item: ArtBoardItem) {
    return notePaperFor(item);
  }

  paperColor(item: ArtBoardItem): string {
    return this.notePaper(item).paperColor;
  }

  /** A note's markdown, for the sheet to show it on its paper. */
  olderText(id: string): string {
    return this.itemData()[id]?.data ?? '';
  }

  private reveal(id: string): void {
    if (!this.revealed().has(id)) {
      this.revealed.update((ids) => new Set([...ids, id]));
    }
  }

  /**
   * A card moved or resized: store the order and spans of the cards shown, so the arrangement survives a reload. They
   * take the order values they held between them (older-notes.ts), so the notes in the sheet keep their place.
   */
  onLayoutChange(event: Event): void {
    const { layout } = (event as CustomEvent<MasonryLayoutChangeDetail>).detail;
    const items = new Map(this.boardItems().map((item) => [item.id, item]));
    const orders = new Map(
      rearrange(layout.items.map((tile) => items.get(tile.id)).filter((item) => !!item)).map(({ item, order }) => [
        item.id,
        order,
      ]),
    );
    this.dataService.changeAllArtBoardItemPosition(
      layout.items
        .filter((tile) => items.has(tile.id))
        .map((tile, index) => {
          const item = items.get(tile.id);
          return {
            artBoardItemId: tile.id,
            gridPosition: {
              order: orders.get(tile.id) ?? index,
              rows: item ? storedRows(item, tile.rows, () => this.contentSize(item)) : tile.rows,
              screenColumns: {
                Large: tile.columns.lg,
                Medium: tile.columns.md,
                Small: tile.columns.sm,
                XSmall: tile.columns.xs,
              },
            },
          };
        }),
    );
  }

  onScroll(): void {
    this.raised.set(window.scrollY > 0);
  }

  /**
   * Sync runs in the background, with nothing to show for it: on opening the board, and again each time the tab comes
   * back into view, which pulls in what other devices wrote meanwhile (chrome.storage brings most of it live already).
   */
  onVisibilityChange(): void {
    if (document.visibilityState === 'visible') {
      this.deviceSync.sync();
    }
  }

  goHome(): void {
    this.router.navigate(['/']);
  }

  openSettings(): void {
    this.router.navigate([], { queryParams: { settings: 1 }, queryParamsHandling: 'merge' });
  }

  closeSettings(): void {
    this.router.navigate([], { queryParams: { settings: null }, queryParamsHandling: 'merge' });
  }

  private typing(event: KeyboardEvent): boolean {
    return event.composedPath().some(
      (target) =>
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          /^(input|textarea|select)$/i.test(target.localName) ||
          target.localName.startsWith('c2-menu') ||
          // A selected cell takes a letter as the start of its edit, with the focus on the grid, not on a field.
          target.localName === 'c2-spreadsheet' ||
          target.localName === 'c2-table'),
    );
  }

  private findSearchResult(id: string): ArtBoardItem | undefined {
    let found: ArtBoardItem | undefined;
    this.dataService
      .getSearchResults()
      .subscribe((items) => (found = items.find((item) => item.id === id)))
      .unsubscribe();
    return found;
  }

  /**
   * Light the note up once it is on the board (a restored, older or pinned note renders a moment later, later still
   * from chrome.storage): tried for up to 3s. A page or a flow is brought into view.
   */
  private highlight(id: string, attempts = 60): void {
    const card =
      this.cards().find((candidate) => candidate.item().id === id) ??
      this.todoCards().find((candidate) => candidate.item().id === id) ??
      this.sheetCards().find((candidate) => candidate.item().id === id) ??
      this.tableCards().find((candidate) => candidate.item().id === id);
    const tile = document.querySelector<HTMLElement>(`ntm-board c2-masonry-item[item-id="${CSS.escape(id)}"]`);
    if (card) {
      card.highlight();
    } else if (tile) {
      bringIntoView(tile);
    } else if (attempts > 0) {
      setTimeout(() => this.highlight(id, attempts - 1), 50);
    }
  }
}

/** The focused element, inside the shadow roots it is in (a note's editor is in its c2-notepad's). */
function deepActiveElement(): HTMLElement | null {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) {
    active = active.shadowRoot.activeElement;
  }
  return active instanceof HTMLElement ? active : null;
}
