import '@c2n/components/split-button';
import '@c2n/feather-icons/icons/edit-2.js';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  CUSTOM_ELEMENTS_SCHEMA,
  inject,
  input,
  output,
} from '@angular/core';
import { I18n } from '../i18n/i18n.service';
import { DEFAULT_WORKSPACE_ID } from './workspace';
import { WorkspaceIcon, workspaceColor } from './workspace-icon';
import { WorkspaceService } from './workspace.service';
import type { Button } from '@c2n/components/button';

@Component({
  selector: 'ntm-workspace-switcher',
  changeDetection: ChangeDetectionStrategy.OnPush,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  imports: [WorkspaceIcon],
  host: { role: 'group', '[attr.aria-label]': 't("board.views")' },
  templateUrl: './workspace-switcher.html',
  styleUrl: './workspace-switcher.scss',
})
export class WorkspaceSwitcher {
  readonly workspaces = inject(WorkspaceService);
  readonly t = inject(I18n).t;
  readonly workspaceId = input.required<string>();
  readonly archive = input.required<boolean>();
  readonly counts = input.required<ReadonlyMap<string, number>>();
  readonly workspace = computed(() => this.workspaces.get(this.workspaceId()));
  readonly defaultWorkspaceId = DEFAULT_WORKSPACE_ID;
  readonly workspaceColor = workspaceColor;
  readonly workspaceSelected = output<Event>();
  readonly archiveSelected = output<void>();
  readonly menuSelected = output<Event>();

  openWorkspace(event: Event): void {
    this.workspaceSelected.emit(event);
  }

  openArchive(event: Event): void {
    if (this.archive()) (event.currentTarget as Button).selected = true;
    this.archiveSelected.emit();
  }
}
