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
import type { ContextMenuContext, ContextMenuSelectEventDetail } from '@c2n/components/context-menu';
import { CONTEXT_MENU_REQUEST_EVENT, provideContextMenuData } from '@c2n/core/context-menu-helper.js';
import type {
  Table,
  TableCellEventDetail,
  TableColumnConfig,
  TableColumnStateChangeEventDetail,
  TableRowsChangeEventDetail,
} from '@c2n/components/table';
import { filter } from 'rxjs/operators';
import { I18n } from '../i18n/i18n.service';
import { DataService } from '../services/data.service';
import { INSTANCE_ID } from '../services/instance-id';
import { uuid } from '../services/utils';
import { ArtBoardItem } from '../store/models';
import { DataType } from '../store/models/data-type';
import {
  newTable,
  fitTableWidths,
  NoteTableColumn,
  NoteTableRow,
  parseTable,
  TABLE_MIN_COLUMN_WIDTH,
  tableColumnTrack,
  tableMinWidth,
  TableStyle,
} from '../table/table-doc';
import { WorkspaceMove } from '../workspace/workspace-move';
import { bringIntoView } from './bring-into-view';

let elements: Promise<unknown> | undefined;
function loadElements(): Promise<unknown> {
  return (elements ??= Promise.all([
    import('@c2n/components/table'),
    import('@c2n/components/inline-edit'),
    import('@c2n/components/context-menu'),
  ]));
}

@Component({
  selector: 'ntm-table-card',
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  imports: [WorkspaceMove],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './table-card.html',
  styleUrl: './table-card.scss',
})
export class TableCard {
  readonly t = inject(I18n).t;
  private readonly data = inject(DataService);
  private readonly instanceId = inject(INSTANCE_ID);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly titleEdit = viewChild<ElementRef<InlineEdit>>('titleEdit');
  private readonly grid = viewChild<ElementRef<Table>>('grid');
  private readonly headers = new Map<string, InlineEdit>();

  readonly item = input.required<ArtBoardItem>();
  readonly pinned = input(false);
  readonly autofocus = input(false);
  readonly archive = output<void>();
  readonly remove = output<void>();
  readonly pin = output<void>();
  readonly unpin = output<void>();

  readonly title = signal('');
  readonly columns = signal(newTable().columns);
  readonly rows = signal(newTable().rows);
  readonly style = signal<TableStyle>(newTable().style);
  private readonly availableWidth = signal(0);
  private readonly fitColumns = signal<boolean | null>(null);
  readonly blinking = signal(false);
  readonly tableColumns = computed<TableColumnConfig[]>(() => {
    const placeholder = this.t('board.table.column');
    return this.columns().map((column, index, columns) => ({
      field: column.id,
      header: column.label || placeholder,
      width: tableColumnTrack(column, index === columns.length - 1),
      minWidth: TABLE_MIN_COLUMN_WIDTH,
      editor: 'text',
      renderHeader: () => this.headerEditor(column, placeholder),
    }));
  });
  readonly tableColumnState = computed(() => {
    const columns = this.columns();
    const widths = this.fitColumns()
      ? fitTableWidths(columns, this.availableWidth())
      : columns.map((column) => column.width);
    return columns.map((column, index) => ({ id: column.id, width: widths[index] }));
  });
  private readonly itemId = computed(() => this.item().id);

  constructor() {
    void loadElements();
    let firstBinding = true;
    effect((onCleanup) => {
      const subscription = this.data
        .getItemData(this.itemId())
        .pipe(filter((itemData) => firstBinding || itemData.sourceId !== this.instanceId))
        .subscribe((itemData) => {
          firstBinding = false;
          const table = parseTable(itemData.data);
          this.title.set(itemData.properties?.title ?? '');
          this.columns.set(table.columns);
          this.rows.set(table.rows);
          this.style.set(table.style);
          this.fitColumns.set(table.fitColumns ?? null);
        });
      onCleanup(() => subscription.unsubscribe());
    });
    effect(() => {
      if (this.autofocus()) afterNextRender(() => void this.rename(), { injector: this.injector });
    });
    // A fitted table follows its card. A table deliberately widened by a column resize stays scrollable until it fits.
    effect(() => {
      const available = this.availableWidth();
      if (!available) return;
      if (tableMinWidth(this.columns()) <= available) this.fitColumns.set(true);
      else if (this.fitColumns() === null) this.fitColumns.set(false);
    });

    const destroy = inject(DestroyRef);
    const observer = new ResizeObserver(([entry]) => this.availableWidth.set(entry.target.clientWidth));
    destroy.onDestroy(() => observer.disconnect());
    afterNextRender(async () => {
      await loadElements();
      const grid = this.grid()?.nativeElement;
      await grid?.updateComplete;
      if (!grid || destroy.destroyed) return;
      const viewport = grid.shadowRoot?.querySelector<HTMLElement>('[part="viewport"]') ?? grid;
      this.availableWidth.set(viewport.clientWidth);
      observer.observe(viewport);
    });
  }

  /** The table's header renderer lives in its shadow root; keep the editor for each stable column ID. */
  private headerEditor(column: NoteTableColumn, placeholder: string): InlineEdit {
    let editor = this.headers.get(column.id);
    if (!editor) {
      editor = document.createElement('c2-inline-edit') as InlineEdit;
      editor.addEventListener('change', () => {
        this.columns.update((columns) =>
          columns.map((entry) => (entry.id === column.id ? { ...entry, label: editor!.value.trim() } : entry)),
        );
        this.save();
      });
      editor.addEventListener(CONTEXT_MENU_REQUEST_EVENT, (event) => {
        provideContextMenuData(event, editor!, { columnId: column.id });
      });
      this.headers.set(column.id, editor);
    }
    editor.label = placeholder;
    editor.placeholder = placeholder;
    editor.value = column.label;
    return editor;
  }

  async rename(): Promise<void> {
    await loadElements();
    const field = this.titleEdit()?.nativeElement;
    if (field) field.editing = true;
  }

  onTitleChange(event: Event): void {
    this.title.set((event.target as InlineEdit).value);
    this.save();
  }

  onRowsChange(event: Event): void {
    const { rows } = (event as CustomEvent<TableRowsChangeEventDetail>).detail;
    this.rows.set(
      rows.map((row) => {
        const result: NoteTableRow = { id: typeof row['id'] === 'string' ? row['id'] : `row-${uuid()}` };
        for (const column of this.columns()) result[column.id] = String(row[column.id] ?? '');
        return result;
      }),
    );
    this.grid()?.nativeElement.acceptChanges();
    this.save();
  }

  onColumnStateChange(event: Event): void {
    const { columns: state } = (event as CustomEvent<TableColumnStateChangeEventDetail>).detail;
    const displayed = new Map(this.tableColumnState().map((column) => [column.id, column.width]));
    if (!state.some((column) => column.width !== undefined && column.width !== displayed.get(column.id))) return;
    const widths = new Map(state.map((column) => [column.id, column.width]));
    const columns = this.columns();
    const updated = columns.map((column) => {
      const width = widths.get(column.id);
      return width === undefined || width === column.width ? column : { ...column, width };
    });
    this.columns.set(updated);
    this.fitColumns.set(tableMinWidth(updated) <= this.availableWidth());
    this.save();
  }

  private addRow(index: number): void {
    const row = { id: `row-${uuid()}` };
    this.rows.update((rows) => [...rows.slice(0, index), row, ...rows.slice(index)]);
    this.save();
    afterNextRender(
      async () => {
        const grid = this.grid()?.nativeElement;
        await grid?.updateComplete;
        grid?.scrollToIndex(index);
      },
      { injector: this.injector },
    );
  }

  private removeRow(key: string): void {
    this.rows.update((rows) => rows.filter((row) => row.id !== key));
    this.save();
  }

  private addColumn(index: number): void {
    const column = { id: `column-${uuid()}`, label: '' };
    this.columns.update((columns) => [...columns.slice(0, index), column, ...columns.slice(index)]);
    this.save();
  }

  private removeColumn(value: string): void {
    if (this.columns().length <= 1 || !this.columns().some((column) => column.id === value)) return;
    this.columns.update((columns) => columns.filter((column) => column.id !== value));
    this.rows.update((rows) =>
      rows.map((row) => {
        const { [value]: _removed, ...rest } = row;
        return { ...rest, id: row.id };
      }),
    );
    this.headers.delete(value);
    this.save();
  }

  private contextAddress(context: ContextMenuContext): { row: number; column: number } {
    const data = context.data as (Partial<TableCellEventDetail> & { columnId?: string }) | undefined;
    // c2-table supplies cell data. For a header, the inline editor supplies its column ID.
    const header = context.target.closest('[role="columnheader"]')?.querySelector('c2-inline-edit');
    const columnId =
      data?.column?.field ?? data?.columnId ?? [...this.headers].find(([, editor]) => editor === header)?.[0];
    return {
      row: this.rows().findIndex((row) => row.id === data?.key),
      column: this.columns().findIndex((column) => column.id === columnId),
    };
  }

  readonly renderContextMenu = (context: ContextMenuContext): Node[] => {
    const { row, column } = this.contextAddress(context);
    const item = (value: string, label: string, destructive = false, disabled = false) => {
      const element = document.createElement('c2-menu-item');
      element.setAttribute('value', value);
      element.textContent = label;
      if (destructive) element.setAttribute('destructive', '');
      if (disabled) element.setAttribute('disabled', '');
      return element;
    };
    return [
      ...(row >= 0
        ? [
            item('row-above', this.t('board.table.rowAbove')),
            item('row-below', this.t('board.table.rowBelow')),
            item('remove-row', this.t('board.table.removeRow'), true),
          ]
        : [item('add-row', this.t('board.sheet.addRowLabel'))]),
      document.createElement('hr'),
      ...(column >= 0
        ? [
            item('column-left', this.t('board.table.columnLeft')),
            item('column-right', this.t('board.table.columnRight')),
            item('rename-column', this.t('board.table.renameColumn')),
            item('remove-column', this.t('board.table.removeColumn'), true, this.columns().length <= 1),
          ]
        : [item('add-column', this.t('board.sheet.addColumnLabel'))]),
    ];
  };

  onContextAction(event: Event): void {
    const { value, context } = (event as CustomEvent<ContextMenuSelectEventDetail>).detail;
    const { row, column } = this.contextAddress(context);
    switch (value) {
      case 'add-row':
        this.addRow(this.rows().length);
        break;
      case 'row-above':
        if (row >= 0) this.addRow(row);
        break;
      case 'row-below':
        if (row >= 0) this.addRow(row + 1);
        break;
      case 'remove-row':
        if (row >= 0) this.removeRow(this.rows()[row].id);
        break;
      case 'add-column':
        this.addColumn(this.columns().length);
        break;
      case 'column-left':
        if (column >= 0) this.addColumn(column);
        break;
      case 'column-right':
        if (column >= 0) this.addColumn(column + 1);
        break;
      case 'remove-column':
        if (column >= 0) this.removeColumn(this.columns()[column].id);
        break;
      case 'rename-column': {
        const editor = column >= 0 ? this.headers.get(this.columns()[column].id) : undefined;
        if (editor) setTimeout(() => (editor.editing = true));
        break;
      }
    }
  }

  onMenu(event: Event): void {
    switch ((event as CustomEvent<MenuSelectEventDetail>).detail.value) {
      case 'rename':
        void this.rename();
        break;
      case 'archive':
        this.archive.emit();
        break;
      case 'delete':
        this.remove.emit();
        break;
      case 'pin':
        this.pin.emit();
        break;
      case 'unpin':
        this.unpin.emit();
        break;
    }
  }

  onStyleMenu(event: Event): void {
    const { value, checked } = (event as CustomEvent<MenuSelectEventDetail>).detail;
    if (value === 'header-background' || value === 'alternating-rows') {
      const property = value === 'header-background' ? 'headerBackground' : 'alternatingRows';
      this.style.update((style) => ({ ...style, [property]: checked }));
      this.save();
    }
  }

  highlight(): void {
    bringIntoView(this.host.nativeElement.closest('c2-masonry-item'));
    this.blinking.set(true);
  }

  private save(): void {
    this.data.updateDataItem({
      id: this.item().id,
      data: JSON.stringify({
        columns: this.columns(),
        rows: this.rows(),
        style: this.style(),
        fitColumns: this.fitColumns() ?? undefined,
      }),
      dataType: DataType.TABLE,
      properties: { title: this.title() },
    });
  }
}
