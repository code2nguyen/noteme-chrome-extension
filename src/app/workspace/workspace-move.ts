import '@c2n/components/menu';
import '@c2n/feather-icons/icons/folder.js';
import { ChangeDetectionStrategy, Component, computed, CUSTOM_ELEMENTS_SCHEMA, inject, input } from '@angular/core';
import type { MenuSelectEventDetail } from '@c2n/components/menu';
import { I18n } from '../i18n/i18n.service';
import { DataService } from '../services/data.service';
import { ArtBoardItem } from '../store/models';
import { WorkspaceIcon, workspaceColor } from './workspace-icon';
import { WorkspaceService } from './workspace.service';

/** A direct menu child, so the component's submenu participates in c2-menu's keyboard navigation. */
@Component({
  // eslint-disable-next-line @angular-eslint/component-selector -- The menu requires a direct c2-menu-item child.
  selector: 'c2-menu-item[ntmWorkspaceMove]',
  changeDetection: ChangeDetectionStrategy.OnPush,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  imports: [WorkspaceIcon],
  host: { '[attr.disabled]': 'destinations().length ? null : ""' },
  template: `
    <c2-feather-folder slot="prefix-icon"></c2-feather-folder>
    {{ t('board.workspace.move') }}
    <c2-menu slot="submenu" [attr.aria-label]="t('board.workspace.move')" (menu-select)="move($event)">
      @for (workspace of destinations(); track workspace.id) {
        <c2-menu-item [value]="workspace.id">
          <ntm-workspace-icon slot="prefix-icon" [icon]="workspace.icon" [color]="workspaceColor(workspace.color)" />
          {{ workspaces.name(workspace.id) }}
        </c2-menu-item>
      }
    </c2-menu>
  `,
})
export class WorkspaceMove {
  readonly workspaces = inject(WorkspaceService);
  private readonly data = inject(DataService);
  readonly t = inject(I18n).t;
  readonly item = input.required<ArtBoardItem>();
  readonly workspaceColor = workspaceColor;
  readonly destinations = computed(() =>
    this.workspaces
      .workspaces()
      .filter((workspace) => workspace.id !== this.workspaces.resolve(this.item().workspaceId)),
  );

  move(event: Event): void {
    const id = (event as CustomEvent<MenuSelectEventDetail>).detail.value;
    if (this.destinations().some((workspace) => workspace.id === id)) {
      this.data.moveArtBoardItem(this.item().id, id);
    }
  }
}
