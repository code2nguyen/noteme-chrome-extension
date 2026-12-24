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
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { InlineEdit } from '@c2n/components/inline-edit';
import type { MenuSelectEventDetail } from '@c2n/components/menu';
import type {
  Spreadsheet,
  SpreadsheetColumn,
  SpreadsheetColumnRenameEventDetail,
  SpreadsheetColumnResizeEventDetail,
} from '@c2n/components/spreadsheet';
import { filter } from 'rxjs/operators';

import { I18n } from '../i18n/i18n.service';
import { DataService } from '../services/data.service';
import { INSTANCE_ID } from '../services/instance-id';
import {
  cellText,
  parseSheet,
  serializeSheet,
  SheetDoc,
  sheetColumnWidths,
  sheetMinWidth,
  sheetToMarkdown,
} from '../sheet/sheet-doc';
import { ArtBoardItem } from '../store/models';
import { DataType } from '../store/models/data-type';
import { bringIntoView } from './bring-into-view';
import { WorkspaceMove } from '../workspace/workspace-move';

/** The sheet loads with the first sheet on the board: a board without one has no use for the spreadsheet. */
let elements: Promise<unknown> | undefined;
function loadElements(): Promise<unknown> {
  elements ??= Promise.all([
    import('@c2n/components/spreadsheet'),
    import('@c2n/components/inline-edit'),
    import('@c2n/feather-icons/icons/copy.js'),
    import('@c2n/feather-icons/icons/download.js'),
    import('@c2n/feather-icons/icons/edit-2.js'),
  ]);
  return elements;
}

/** The sheet's row numbers (sheet-card.scss). */
const ROW_HEADER_WIDTH = 36;

/** The sheet's columns, one entry each: it holds them as a count until one is named, resized or formatted. */
function columnsOf(sheet: Spreadsheet): SpreadsheetColumn[] {
  const columns = Array.isArray(sheet.columns) ? sheet.columns : Array.from({ length: sheet.columns }, () => ({}));
  const count = Math.max(columns.length, ...sheet.data.map((row) => row.length));
  return count === columns.length ? columns : Array.from({ length: count }, (_, index) => columns[index] ?? {});
}

/**
 * A sheet, worked on right on the board: a c2-spreadsheet (with its own right-click menu) whose cells, column names,
 * widths and styles are stored as they change, under a title renamed in place. Its card follows its rows' height until
 * it is resized (card-rows.ts). A new sheet opens with its title ready for writing, then its first column's name.
 * Rendered inside the c2-masonry-item that places it.
 */
@Component({
  selector: 'ntm-sheet-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  imports: [WorkspaceMove],
  templateUrl: './sheet-card.html',
  styleUrl: './sheet-card.scss',
  host: {
    class: 'sheet',
    '[class.sheet--formula-bar]': 'formulaBar()',
    '(animationend)': 'onAnimationEnd($event)',
  },
})
export class SheetCard {
  readonly t = inject(I18n).t;
  private readonly dataService = inject(DataService);
  private readonly instanceId = inject(INSTANCE_ID);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly sheet = viewChild<ElementRef<Spreadsheet>>('sheet');
  private readonly titleEdit = viewChild<ElementRef<InlineEdit>>('titleEdit');
  private readonly grid = viewChild<ElementRef<HTMLElement>>('grid');

  readonly item = input.required<ArtBoardItem>();
  /** Pinned: it stays on the board, in its place, until unpinned. */
  readonly pinned = input(false);
  /** A sheet that was just created: it asks for its title. */
  readonly autofocus = input(false);

  readonly archive = output<void>();
  readonly remove = output<void>();
  readonly pin = output<void>();
  readonly unpin = output<void>();
  /** Copied as a table: the board says where to paste it. */
  /** Copied as a table, or not (the clipboard refused it). */
  readonly copied = output<boolean>();

  readonly title = signal('');
  /** The stored sheet, as last read: the spreadsheet holds the edits since, and is only handed changes made elsewhere. */
  readonly doc = signal<SheetDoc>(parseSheet(null));
  /** The formula bar and the totals bar, toggled in the card's menu without handing the sheet its cells again. */
  readonly formulaBar = signal(false);
  readonly summary = signal(false);
  readonly blinking = signal(false);
  /** The component uses pixel widths. Keep the saved widths associated with the displayed column objects so
   * inserting or deleting columns also moves their preferred widths. */
  private readonly preferredWidths = new WeakMap<SpreadsheetColumn, number | undefined>();
  private renderedColumns: SpreadsheetColumn[] = [];
  private fitColumns: boolean | null = null;
  private savedFitColumns: boolean | undefined;
  private availableWidth = 0;
  private columnDrag?: { pointerId: number; index: number; columns: SpreadsheetColumn[]; visibleWidths: number[] };

  private readonly itemId = computed(() => this.item().id);
  /** Created a moment ago: once its title is written, its first column's name opens. */
  private fresh = false;

  constructor() {
    void loadElements();
    // Bind the stored sheet once, then only apply changes made elsewhere (another tab or device): handing the sheet its
    // own saves back would reset it under the pointer.
    let firstBinding = true;
    effect((onCleanup) => {
      const id = this.itemId();
      const subscription = this.dataService
        .getItemData(id)
        .pipe(filter((itemData) => firstBinding || itemData.sourceId !== this.instanceId))
        .subscribe((itemData) => {
          firstBinding = false;
          this.columnDrag = undefined;
          const doc = parseSheet(itemData.data);
          this.title.set(itemData.properties?.title ?? '');
          this.doc.set(doc);
          this.formulaBar.set(doc.formulaBar);
          this.summary.set(doc.summary);
          this.fitColumns = doc.fitColumns ?? null;
          this.savedFitColumns = doc.fitColumns;
          afterNextRender(
            async () => {
              await loadElements();
              await this.sheet()?.nativeElement.updateComplete;
              this.fit();
            },
            { injector: this.injector },
          );
        });
      onCleanup(() => subscription.unsubscribe());
    });

    const destroy = inject(DestroyRef);
    const listeners = new AbortController();
    const observer = new ResizeObserver(() => {
      if (this.columnDrag) return;
      const previous = this.availableWidth;
      if (this.measureWidth() === previous) return;
      const compressed = this.fit();
      // An older sheet's fit preference can be inferred while it is wide. Save it before the narrower card is reloaded.
      if (previous && compressed && this.savedFitColumns !== true) this.save();
    });
    afterNextRender(async () => {
      await loadElements();
      const sheet = this.sheet()?.nativeElement;
      await sheet?.updateComplete;
      if (!sheet || destroy.destroyed) return;
      const { signal } = listeners;
      sheet.addEventListener('pointerdown', (event) => this.startColumnDrag(event, sheet), { capture: true, signal });
      sheet.addEventListener('pointermove', (event) => this.followColumnDrag(event, sheet), { signal });
      sheet.addEventListener('pointerup', (event) => this.finishColumnDrag(event, sheet), { signal });
      sheet.addEventListener('pointercancel', (event) => this.finishColumnDrag(event, sheet), { signal });
      observer.observe(this.grid()!.nativeElement);
      const scroller = sheet.shadowRoot?.querySelector('.scroller');
      if (scroller) observer.observe(scroller);
      this.fit();
    });
    destroy.onDestroy(() => {
      listeners.abort();
      observer.disconnect();
    });

    effect(() => {
      if (this.autofocus()) {
        this.fresh = true;
        afterNextRender(() => void this.rename(), { injector: this.injector });
      }
    });
  }

  /** Scroll the sheet to the middle and light it up: a new one, or one picked from the search results or on Home. */
  highlight(): void {
    bringIntoView(this.host.nativeElement.closest('c2-masonry-item'));
    this.blinking.set(true);
  }

  onAnimationEnd(event: AnimationEvent): void {
    // By its element: Angular scopes the keyframes' names to the component.
    if ((event.target as Element).classList.contains('sheet__beam')) {
      this.blinking.set(false);
    }
  }

  private measureWidth(): number {
    const sheet = this.sheet()?.nativeElement;
    const viewport = sheet?.shadowRoot?.querySelector<HTMLElement>('.scroller') ?? this.grid()?.nativeElement;
    return Math.max(0, (viewport?.clientWidth ?? 0) - ROW_HEADER_WIDTH);
  }

  private preferredColumns(sheet: Spreadsheet): SpreadsheetColumn[] {
    return columnsOf(sheet).map((column) =>
      this.preferredWidths.has(column) ? { ...column, width: this.preferredWidths.get(column) } : column,
    );
  }

  /** Follow the card's width until the user deliberately widens the sheet. Keep the preferred widths for later. */
  private fit(): boolean {
    const sheet = this.sheet()?.nativeElement;
    const available = this.measureWidth();
    if (!sheet || !available) return false;
    this.availableWidth = available;
    const columns = this.preferredColumns(sheet);
    const preferred = sheetMinWidth(columns);
    if (preferred <= available) this.fitColumns = true;
    else if (this.fitColumns === null) this.fitColumns = false;
    this.renderWidths(sheet, columns, available, this.fitColumns);
    return this.fitColumns && preferred > available;
  }

  private renderWidths(sheet: Spreadsheet, columns: SpreadsheetColumn[], available: number, fit: boolean): void {
    const widths = sheetColumnWidths(columns, available, fit);
    const actual = columnsOf(sheet);
    const rendered = columns.map((column, index) => {
      const entry = actual[index].width === widths[index] ? actual[index] : { ...column, width: widths[index] };
      this.preferredWidths.set(entry, column.width);
      return entry;
    });
    this.renderedColumns = rendered;
    if (
      !Array.isArray(sheet.columns) ||
      sheet.columns.length !== rendered.length ||
      rendered.some((column, index) => column !== actual[index])
    ) {
      sheet.columns = rendered;
    }
  }

  private startColumnDrag(event: PointerEvent, sheet: Spreadsheet): void {
    if (event.button !== 0) return;
    const grip = event.composedPath().find((node) => node instanceof HTMLElement && node.part.contains('resizer'));
    if (!(grip instanceof HTMLElement)) return;
    const header = grip.closest('[role="columnheader"]');
    if (!header) return;
    const headers = Array.from(sheet.shadowRoot?.querySelectorAll('[role="columnheader"]') ?? []);
    // The first header belongs to the row numbers.
    const index = headers.indexOf(header) - 1;
    if (index < 0) return;
    this.columnDrag = {
      pointerId: event.pointerId,
      index,
      columns: this.preferredColumns(sheet),
      visibleWidths: columnsOf(sheet).map((column) => column.width ?? 0),
    };
  }

  /** Rebalance the spare space after the spreadsheet writes its live drag width. */
  private followColumnDrag(event: PointerEvent, sheet: Spreadsheet): void {
    const drag = this.columnDrag;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const width = columnsOf(sheet)[drag.index]?.width;
    if (width === undefined) return;
    const columns = drag.columns.map((column, index) => {
      if (index === drag.index) return { ...column, width };
      if (this.fitColumns && column.width !== undefined) {
        return { ...column, width: Math.min(column.width, drag.visibleWidths[index]) };
      }
      return column;
    });
    this.renderWidths(sheet, columns, this.measureWidth(), false);
  }

  /** A drag ending at its starting point emits no resize event. Restore the original width preferences. */
  private finishColumnDrag(event: PointerEvent, sheet: Spreadsheet): void {
    const drag = this.columnDrag;
    if (!drag || drag.pointerId !== event.pointerId) return;
    this.columnDrag = undefined;
    this.renderWidths(sheet, drag.columns, this.measureWidth(), this.fitColumns === true);
    this.fit();
  }

  onColumnRename(event: Event): void {
    const { index } = (event as CustomEvent<SpreadsheetColumnRenameEventDetail>).detail;
    const column = this.renderedColumns[index];
    const sheet = this.sheet()?.nativeElement;
    if (sheet && column && this.preferredWidths.has(column)) {
      this.preferredWidths.set(columnsOf(sheet)[index], this.preferredWidths.get(column));
    }
    this.save();
  }

  onColumnResize(event: Event): void {
    const { index, width } = (event as CustomEvent<SpreadsheetColumnResizeEventDetail>).detail;
    const sheet = this.sheet()?.nativeElement;
    if (!sheet) return;
    this.columnDrag = undefined;
    const columns = columnsOf(sheet);
    // A user resize starts from what is visible. Retain the other preferred widths unless they had been compressed.
    if (this.fitColumns) {
      columns.forEach((column, other) => {
        const preferred = this.preferredWidths.get(column);
        if (other !== index && preferred !== undefined && column.width !== undefined && column.width < preferred) {
          this.preferredWidths.set(column, column.width);
        }
      });
    }
    this.preferredWidths.set(columns[index], width);
    this.fitColumns = sheetMinWidth(this.preferredColumns(sheet)) <= this.measureWidth();
    this.save();
  }

  /** The sheet as it is now: what the spreadsheet holds, since it holds every edit. */
  private current(): SheetDoc | undefined {
    const sheet = this.sheet()?.nativeElement;
    if (!sheet) {
      return undefined;
    }
    const columns = this.preferredColumns(sheet);
    return {
      columns,
      data: (sheet.data ?? []).map((row) => (Array.isArray(row) ? row.map(cellText) : [])),
      rows: sheet.rows,
      styles: sheet.styles ?? {},
      formulaBar: sheet.formulaBar,
      summary: sheet.summary,
      fitColumns: this.fitColumns ?? undefined,
    };
  }

  /** Store the sheet: every edit, paste, style, column name or width, and every change from its menus. */
  save(): void {
    const doc = this.current();
    if (!doc) {
      return;
    }
    // A column added, removed or resized: the others share what is left.
    this.fit();
    doc.fitColumns = this.fitColumns ?? undefined;
    this.savedFitColumns = doc.fitColumns;
    // With the title: a new sheet's data is a placeholder until then, and the search reads it by its type.
    this.dataService.updateDataItem({
      id: this.item().id,
      data: serializeSheet(doc),
      dataType: DataType.SHEET,
      properties: { title: this.title() },
    });
  }

  onTitleChange(event: Event): void {
    this.title.set((event.target as InlineEdit).value);
    this.save();
    if (this.fresh) {
      this.fresh = false;
      // Once the title field has closed and handed the focus back to its text.
      setTimeout(() => {
        // Saved with Ctrl+S, the title is still being written.
        if (this.titleEdit()?.nativeElement.editing) {
          this.fresh = true;
          return;
        }
        this.sheet()?.nativeElement.renameColumn(0);
      });
    }
  }

  /** Enter closes a new sheet's title already saved with Ctrl+S, without a `change`: on to its first column too. */
  onTitleEnter(): void {
    if (this.fresh && this.title() && !this.titleEdit()?.nativeElement.editing) {
      this.fresh = false;
      setTimeout(() => this.sheet()?.nativeElement.renameColumn(0));
    }
  }

  /**
   * The new sheet's title closed without a name (Escape, or left as it was): its first column is not named after all.
   * Later, so a commit on the way out still opens it.
   */
  endFresh(): void {
    setTimeout(() => (this.fresh = false));
  }

  /** Open the title for writing, once the field is defined (a new sheet renders before its module has loaded). */
  async rename(): Promise<void> {
    await loadElements();
    const field = this.titleEdit()?.nativeElement;
    if (field) {
      field.editing = true;
    }
  }

  onMenu(event: Event): void {
    const value = (event as CustomEvent<MenuSelectEventDetail>).detail.value;
    const sheet = this.sheet()?.nativeElement;
    if (value === 'rename') {
      void this.rename();
    } else if (value === 'formula-bar') {
      this.formulaBar.update((shown) => !shown);
      afterNextRender(() => this.save(), { injector: this.injector });
    } else if (value === 'totals') {
      this.summary.update((shown) => !shown);
      afterNextRender(() => this.save(), { injector: this.injector });
    } else if (value === 'copy-table') {
      const doc = this.current();
      if (doc) {
        // Refused when the page has lost the focus or the browser blocks the clipboard: said rather than silent.
        navigator.clipboard.writeText(sheetToMarkdown(doc)).then(
          () => this.copied.emit(true),
          () => this.copied.emit(false),
        );
      }
    } else if (value === 'download-csv' && sheet) {
      this.download(sheet.toCSV());
    } else if (value === 'archive') {
      this.archive.emit();
    } else if (value === 'delete') {
      this.remove.emit();
    } else if (value === 'pin') {
      this.pin.emit();
    } else if (value === 'unpin') {
      this.unpin.emit();
    }
  }

  private download(csv: string): void {
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${(this.title().trim() || this.t('common.untitled.sheet')).replace(/[\\/:*?"<>|]+/g, '-')}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url));
  }
}
