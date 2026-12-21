// The c2 elements of a flow, loaded with its route.
import '@c2n/components/flow';
import '@c2n/components/inline-edit';
import '@c2n/components/menu';
import '@c2n/components/menu/menu-item';
import '@c2n/feather-icons/icons/archive.js';
import '@c2n/feather-icons/icons/arrow-left.js';
import '@c2n/feather-icons/icons/more-horizontal.js';
import '@c2n/feather-icons/icons/rotate-ccw.js';
import '@c2n/feather-icons/icons/trash-2.js';
// The canvas tools: a box to drop onto it, the flow laid out again, the whole flow in view.
import '@c2n/phosphor-icons/icons/plus-square.js';
import '@c2n/phosphor-icons/icons/scan.js';
import '@c2n/phosphor-icons/icons/tree-structure.js';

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
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type {
  Flow,
  FlowContextMenuContext,
  FlowEdgeAddDetail,
  FlowEdgeEditDetail,
  FlowEdgeEventDetail,
  FlowLayoutChangeDetail,
  FlowMenuSelectDetail,
  FlowNode,
  FlowNodeAddDetail,
  FlowNodeDeleteDetail,
  FlowNodeEditDetail,
  FlowRowMoveDetail,
} from '@c2n/components/flow';
import type { MenuSelectEventDetail } from '@c2n/components/menu';
import type { InlineEdit } from '@c2n/components/inline-edit';
import { combineLatest, EMPTY } from 'rxjs';
import { filter, map, switchMap, take, tap, timeout } from 'rxjs/operators';

import { I18n } from '../i18n/i18n.service';
import { DataService } from '../services/data.service';
import { INSTANCE_ID } from '../services/instance-id';
import { uuid } from '../services/utils';
import { WorkspaceService } from '../workspace/workspace.service';
import { workspaceQuery } from '../workspace/workspace';
import { WorkspaceMove } from '../workspace/workspace-move';
import { ArtBoardItem, ItemData } from '../store/models';
import { DataType } from '../store/models/data-type';
import { arrowMenu, readArrowMenuValue } from './arrow-menu';
import { boxMenu, readBoxMenuValue } from './box-menu';
import { FieldsSheet } from './fields-sheet';
import {
  addBox,
  ArrowRef,
  connect,
  deleteBox,
  disconnect,
  duplicateBox,
  EMPTY_FLOW,
  FlowDoc,
  isArrow,
  labelArrow,
  markArrow,
  moveField,
  parseFlow,
  placeBoxes,
  renameBox,
  serializeFlow,
  styleBox,
} from './flow-doc';
import { TagsField } from '../tags/tags-field';
import { cleanTags } from '../tags/tags';
import { FlowIcons, flowNodes } from './flow-nodes';

/**
 * A flow note, full screen: a title and an editable c2-flow. The flow never changes its own boxes: each of its events
 * goes through a pure edit of the document (flow-doc.ts), which is saved and handed back. A flow left with no title
 * and no box is removed when you leave it.
 */
@Component({
  selector: 'ntm-flow-view',
  changeDetection: ChangeDetectionStrategy.OnPush,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  imports: [WorkspaceMove, RouterLink, FieldsSheet, TagsField],
  templateUrl: './flow-view.html',
  styleUrl: './flow-view.scss',
})
export class FlowView {
  private readonly dataService = inject(DataService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly workspaces = inject(WorkspaceService);
  private readonly instanceId = inject(INSTANCE_ID);
  private readonly injector = inject(Injector);
  private readonly titleField = viewChild<ElementRef<InlineEdit>>('titleField');
  private readonly flow = viewChild<ElementRef<Flow>>('flow');
  readonly t = inject(I18n).t;

  readonly id = toSignal(this.route.paramMap.pipe(map((params) => params.get('id') ?? '')), { initialValue: '' });
  readonly title = signal('');
  readonly doc = signal<FlowDoc>(EMPTY_FLOW);
  /** Its tags, written in the bar. */
  readonly tags = signal<string[]>([]);
  readonly found = signal<boolean | null>(null);
  /** Archived: off the board, in the Archive view. */
  readonly archived = signal(false);
  /** Opened from the Archive (`?from=archive`): what the header goes by until the flow is read. */
  private readonly openedFromArchive = toSignal(
    this.route.queryParamMap.pipe(map((params) => params.get('from') === 'archive')),
    { initialValue: false },
  );
  /** Whether the way back leads to the Archive and the menu offers Restore. */
  readonly inArchive = computed(() => (this.found() === null ? this.openedFromArchive() : this.archived()));
  private item: ArtBoardItem | undefined;
  readonly currentItem = signal<ArtBoardItem | undefined>(undefined);
  private readonly openedWorkspace = toSignal(this.route.queryParamMap.pipe(map((params) => params.get('workspace'))), {
    initialValue: null,
  });
  readonly boardQuery = computed(() => ({
    workspace: workspaceQuery(
      this.workspaces.resolve(
        this.inArchive() ? this.openedWorkspace() : (this.currentItem()?.workspaceId ?? this.openedWorkspace()),
      ),
    ),
    view: this.inArchive() ? 'archive' : null,
  }));
  /** The flow shown: Angular reuses this view from one flow to the next. */
  private shownId: string | undefined;
  /** Whether the shown flow's stored title and boxes are bound: until then the view holds nothing of it. */
  private bound = false;
  /** The stored data last seen: an emission for the item alone (restored, moved) must not bind it again. */
  private boundData: ItemData | undefined;
  /** Opened by "New flow": the only flow removed when it is left before its data was read. */
  private isNew = false;
  /** Deleted or archived from its menu: leaving it must not remove it. */
  private deleted = false;

  /** The box whose fields are open in the sheet beside the canvas, or `null`. */
  readonly fieldsOf = signal<string | null>(null);

  /** The icon elements its c2-flow draws, kept across redraws. */
  private readonly icons: FlowIcons = new Map();
  /** What c2-flow draws: the boxes as its nodes, placed where they were left, in their shape, colours and icon. */
  readonly nodes = computed<FlowNode[]>(() => flowNodes(this.doc(), this.icons));

  /**
   * A box's right-click menu: its look, its fields and Duplicate, before the flow's Rename and Delete; an arrow's: how
   * its ends are drawn, before Edit label and Delete. The canvas keeps its own. Built each time it opens, in the
   * language of the moment.
   */
  readonly renderContextMenu = ({ node, edge, defaultItems }: FlowContextMenuContext): unknown => {
    const box = node && this.doc().nodes.find((entry) => entry.id === node.id);
    if (box) {
      return [...boxMenu(box, this.t), defaultItems];
    }
    const arrow = edge && this.doc().edges.find((entry) => isArrow(entry, edge));
    return arrow ? [...arrowMenu(arrow, this.t), defaultItems] : undefined;
  };
  readonly edges = computed(() => this.doc().edges);
  readonly empty = computed(() => this.doc().nodes.length === 0);

  constructor() {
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
        // Bind the stored flow once, then only changes made elsewhere (another tab).
        const changed = data !== this.boundData;
        this.boundData = data;
        if (!this.bound || (changed && data.sourceId !== this.instanceId)) {
          const first = !this.bound;
          this.bound = true;
          this.title.set(data.properties?.title ?? '');
          this.tags.set(cleanTags(data.properties?.tags));
          this.doc.set(parseFlow(data.data));
          // The title field renders with the flow, once it is found.
          if (first && item && this.isNew) {
            afterNextRender(() => void this.focusTitle(), { injector: this.injector });
          }
        }
      });

    // The fields sheet closes for good with its box (deleted here, or gone in a flow saved by another tab), rather than
    // opening again by itself should that box come back.
    effect(() => {
      const id = this.fieldsOf();
      if (id && !this.doc().nodes.some((node) => node.id === id)) {
        this.fieldsOf.set(null);
      }
    });
    effect((onCleanup) => {
      const field = this.titleField()?.nativeElement;
      if (field) {
        const listener = (event: KeyboardEvent) => this.onTitleKeydown(field, event);
        field.addEventListener('keydown', listener, { capture: true });
        onCleanup(() => field.removeEventListener('keydown', listener, { capture: true }));
      }
    });

    inject(DestroyRef).onDestroy(() => this.leave());
  }

  /** Tags written in the bar, committed. */
  onTagsChange(tags: string[]): void {
    this.tags.set(tags);
    this.save({ properties: { tags } });
  }

  /** The title was committed (Enter, or leaving the field). */
  onTitleChange(event: Event): void {
    const title = (event.target as InlineEdit).value;
    this.title.set(title);
    this.save({ properties: { title } });
  }

  /**
   * Enter in the open title saves it; so does the down arrow. The canvas takes no focus of its own, so the title commits
   * itself rather than losing focus. Listened to on the way down (capture), before the inline edit's own handling of
   * the key. Enter on the closed title only opens it.
   */
  private onTitleKeydown(field: InlineEdit, event: KeyboardEvent): void {
    if (!field.editing) {
      return;
    }
    if (event.key === 'Enter' || (event.key === 'ArrowDown' && !event.shiftKey)) {
      event.preventDefault();
      field.commit();
    }
  }

  onNodeAdd(event: Event): void {
    // An arrow dropped on empty canvas makes a box, joined by the sides (or from the field) it was drawn between.
    const { position, source, ...ends } = (event as CustomEvent<FlowNodeAddDetail>).detail;
    const id = uuid();
    this.change(addBox(this.doc(), id, position, source, ends, this.t('flow.newBox')));
    // Name it straight away, as in any diagram tool: once Angular has handed the new box to c2-flow and it has drawn
    // it.
    afterNextRender(
      async () => {
        const flow = this.flow()?.nativeElement;
        if (flow) {
          await flow.updateComplete;
          await flow.editLabel(id);
        }
      },
      { injector: this.injector },
    );
  }

  onNodeEdit(event: Event): void {
    const { id, label } = (event as CustomEvent<FlowNodeEditDetail>).detail;
    this.change(renameBox(this.doc(), id, label));
  }

  onNodeDelete(event: Event): void {
    this.change(deleteBox(this.doc(), (event as CustomEvent<FlowNodeDeleteDetail>).detail.id));
  }

  onEdgeAdd(event: Event): void {
    // The sides an arrow was drawn between come with it (c2-flow's sourceSide and targetSide), or the fields it joins.
    const { source, target, ...ends } = (event as CustomEvent<FlowEdgeAddDetail>).detail;
    this.change(connect(this.doc(), source, target, ends));
  }

  onEdgeDelete(event: Event): void {
    this.change(disconnect(this.doc(), arrowRef((event as CustomEvent<FlowEdgeEventDetail>).detail)));
  }

  onEdgeEdit(event: Event): void {
    const { label, ...edge } = (event as CustomEvent<FlowEdgeEditDetail>).detail;
    this.change(labelArrow(this.doc(), arrowRef(edge), label));
  }

  /** A field dragged by its grip (or moved from the keyboard) to another place among its box's. */
  onRowMove(event: Event): void {
    const { id, from, to } = (event as CustomEvent<FlowRowMoveDetail>).detail;
    this.change(moveField(this.doc(), id, from, to));
  }

  /** An edit from the fields sheet, to the flow as it is now. */
  onFieldsChange(edit: (doc: FlowDoc) => FlowDoc): void {
    this.change(edit(this.doc()));
  }

  onLayoutChange(event: Event): void {
    this.change(placeBoxes(this.doc(), (event as CustomEvent<FlowLayoutChangeDetail>).detail.positions));
  }

  /**
   * A row of a box's menu: its look changes at once; Fields opens the sheet of its fields; Duplicate puts a copy beside
   * it. A row of an arrow's menu draws one of its ends.
   */
  onBoxMenu(event: Event): void {
    const { value, node, edge } = (event as CustomEvent<FlowMenuSelectDetail>).detail;
    const end = readArrowMenuValue(value);
    if (end && edge) {
      this.change(markArrow(this.doc(), arrowRef(edge), end.end, end.marker));
      return;
    }
    const choice = readBoxMenuValue(value);
    if (!choice || !node) {
      return;
    }
    const doc = this.doc();
    switch (choice.kind) {
      case 'shape':
        this.change(styleBox(doc, node.id, { shape: choice.shape }));
        return;
      case 'paper':
        this.change(styleBox(doc, node.id, { paper: choice.paper }));
        return;
      case 'ink':
        this.change(styleBox(doc, node.id, { ink: choice.ink }));
        return;
      case 'icon':
        this.change(styleBox(doc, node.id, { icon: choice.icon }));
        return;
      case 'fields':
        this.fieldsOf.set(node.id);
        return;
      case 'duplicate':
        this.change(duplicateBox(doc, node.id, uuid(), this.flow()?.nativeElement.getLayout()[node.id]));
        return;
    }
  }

  /** A box connected after the selected one, or in a free spot of the view; named straight away (onNodeAdd). */
  addBox(): void {
    this.flow()?.nativeElement.addNode();
  }

  /**
   * Pressing + starts dragging a new box onto the canvas, where it is dropped (and named, onNodeAdd). A press that does
   * not move is the button's click (addBox).
   */
  dragBox(event: PointerEvent): void {
    this.flow()?.nativeElement.dragNewNode(event);
  }

  /** Back to the automatic layout: the flow fires layout-change without positions, which forgets them. */
  tidy(): void {
    this.flow()?.nativeElement.resetLayout();
  }

  fit(): void {
    this.flow()?.nativeElement.fitView();
  }

  onMenu(event: Event): void {
    const value = (event as CustomEvent<MenuSelectEventDetail>).detail.value;
    const item = this.item;
    if (!item) {
      return;
    }
    if (value === 'restore') {
      this.dataService.restoreArtBoardItem(item);
      return;
    }
    if (value !== 'delete' && value !== 'archive') {
      return;
    }
    this.deleted = true;
    // A blank flow is removed rather than archived, as it would be when left.
    if (value === 'archive' && !this.blank()) {
      // Decided on what the view shows: the store may not have the last edit yet (its save is debounced).
      this.dataService.hideArtBoardItem(item, { keep: true });
    } else {
      this.dataService.removeArtBoardItem(item);
    }
    this.router.navigate(['/main-board'], {
      queryParams: {
        workspace: workspaceQuery(this.workspaces.resolve(this.currentItem()?.workspaceId ?? this.openedWorkspace())),
      },
    });
  }

  private change(doc: FlowDoc): void {
    if (doc === this.doc()) {
      return;
    }
    this.doc.set(doc);
    this.save({ data: serializeFlow(doc) });
  }

  private save(changes: { data?: string; properties?: { title?: string; tags?: string[] } }): void {
    this.dataService.updateDataItem({ id: this.id(), dataType: DataType.FLOW, ...changes });
  }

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
    // Nothing of the last one carries over: its being archived.
    this.archived.set(false);
    this.found.set(null);
    this.fieldsOf.set(null);
  }

  /** No title, no box and no tags: a flow that holds nothing. */
  private blank(): boolean {
    return !this.title().trim() && this.doc().nodes.length === 0 && this.tags().length === 0;
  }

  /** A flow left with no title, no box and no tags is removed, as when the view is destroyed. */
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
              parseFlow(data.data).nodes.length === 0 &&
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

/** Which arrow an event of c2-flow names: its boxes, and its fields when it joins fields. */
function arrowRef({ source, target, sourcePort, targetPort }: ArrowRef): ArrowRef {
  return { source, target, ...(sourcePort ? { sourcePort } : {}), ...(targetPort ? { targetPort } : {}) };
}
