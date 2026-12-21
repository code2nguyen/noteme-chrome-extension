import '@c2n/components/form-field';
import '@c2n/components/text-field';
import '@c2n/components/button-group';
import '@c2n/components/modal';
import {
  ChangeDetectionStrategy,
  Component,
  CUSTOM_ELEMENTS_SCHEMA,
  inject,
  input,
  OnInit,
  output,
  signal,
} from '@angular/core';
import type { TextField } from '@c2n/components/text-field';
import { I18n } from '../i18n/i18n.service';
import { DuplicateWorkspaceName, WorkspaceService } from './workspace.service';
import {
  suggestedWorkspaceColor,
  Workspace,
  WorkspaceColor,
  WorkspaceIcon as Icon,
  WORKSPACE_COLORS,
  WORKSPACE_ICONS,
  WORKSPACE_NAME_LENGTH,
} from './workspace';
import { workspaceColor, WorkspaceIcon } from './workspace-icon';

@Component({
  selector: 'ntm-workspace-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  imports: [WorkspaceIcon],
  templateUrl: './workspace-editor.html',
  styleUrl: './workspace-editor.scss',
})
export class WorkspaceEditor implements OnInit {
  private readonly service = inject(WorkspaceService);
  readonly t = inject(I18n).t;
  readonly workspace = input.required<Workspace | null>();
  readonly saved = output<Workspace>();
  readonly closed = output<void>();
  readonly name = signal('');
  readonly icon = signal<Icon>('folder');
  readonly color = signal<WorkspaceColor>('teal');
  readonly error = signal('');
  readonly saving = signal(false);
  readonly colors = WORKSPACE_COLORS;
  readonly icons = WORKSPACE_ICONS;
  readonly maxLength = WORKSPACE_NAME_LENGTH;
  readonly workspaceColor = workspaceColor;

  ngOnInit(): void {
    const workspace = this.workspace();
    this.name.set(workspace ? this.service.name(workspace.id) : '');
    this.icon.set(workspace?.icon ?? 'folder');
    this.color.set(workspace?.color ?? suggestedWorkspaceColor(this.service.workspaces()));
  }

  changeName(event: Event): void {
    this.name.set((event.target as TextField).value);
    this.error.set('');
  }

  chooseIcon(event: Event): void {
    const value = (event as CustomEvent<{ value: Icon }>).detail.value;
    if (WORKSPACE_ICONS.includes(value)) this.icon.set(value);
  }

  chooseColor(event: Event): void {
    const value = (event as CustomEvent<{ value: WorkspaceColor }>).detail.value;
    if (WORKSPACE_COLORS.includes(value)) this.color.set(value);
  }

  iconLabel(icon: Icon): string {
    return this.t(`board.workspace.icon.${icon}`);
  }
  colorLabel(color: WorkspaceColor): string {
    return this.t(`board.workspace.color.${color}`);
  }

  async save(): Promise<void> {
    if (this.saving() || !this.name().trim()) return;
    this.saving.set(true);
    this.error.set('');
    try {
      const workspace = await this.service.save(
        { name: this.name(), color: this.color(), icon: this.icon() },
        this.workspace()?.id,
      );
      this.saved.emit(workspace);
    } catch (error) {
      this.error.set(
        this.t(error instanceof DuplicateWorkspaceName ? 'board.workspace.duplicate' : 'board.workspace.saveFailed'),
      );
    } finally {
      this.saving.set(false);
    }
  }
}
