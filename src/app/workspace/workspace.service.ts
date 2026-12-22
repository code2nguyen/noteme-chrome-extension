import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { I18n } from '../i18n/i18n.service';
import { withIdListsLock } from '../services/id-lists-lock';
import { STORAGE_API } from '../services/storage.api';
import { DEV_STORAGE_PREFIX, WORKSPACE_PREFIX, workspaceKey } from '../services/storage-keys';
import { uuid } from '../services/utils';
import {
  DEFAULT_WORKSPACE,
  DEFAULT_WORKSPACE_ID,
  parseWorkspace,
  resolveWorkspaceId,
  Workspace,
  WorkspaceAppearance,
  WORKSPACE_NAME_LENGTH,
  workspaceQuery,
} from './workspace';

/** The workspace selected last: in sessionStorage for this tab, in localStorage for the next tab opened. */
const SELECTED_KEY = 'noteme-selected-workspace';

@Injectable({ providedIn: 'root' })
export class WorkspaceService {
  private readonly storage = inject(STORAGE_API);
  private readonly i18n = inject(I18n);
  private readonly records = signal<Workspace[]>([DEFAULT_WORKSPACE]);
  readonly loaded = signal(false);
  readonly workspaces = computed(() =>
    this.records()
      .filter((workspace) => !workspace.deleted)
      .sort((a, b) => {
        if (a.id === DEFAULT_WORKSPACE_ID) return -1;
        if (b.id === DEFAULT_WORKSPACE_ID) return 1;
        return a.createdDate.localeCompare(b.createdDate) || a.id.localeCompare(b.id);
      }),
  );
  readonly ready: Promise<void>;
  /** As stored: it may name a workspace deleted since. */
  private readonly selectedId = signal(readSelected());
  /** The workspace the board opens on when its link names none. Another tab's choice does not change this tab's. */
  readonly selected = computed(() => this.resolve(this.selectedId()));

  constructor() {
    this.ready = this.refresh().catch((error: unknown) => {
      console.error('Could not read workspaces', error);
      this.loaded.set(true);
    });
    const destroy = inject(DestroyRef);
    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
        if (area === 'local' && Object.keys(changes).some((key) => key.startsWith(WORKSPACE_PREFIX))) {
          void this.refresh().catch(console.error);
        }
      };
      chrome.storage.onChanged.addListener(onChange);
      destroy.onDestroy(() => chrome.storage.onChanged.removeListener(onChange));
    } else if (typeof window !== 'undefined') {
      const onChange = (event: StorageEvent) => {
        if (event.key?.startsWith(DEV_STORAGE_PREFIX + WORKSPACE_PREFIX)) {
          void this.refresh().catch(console.error);
        }
      };
      window.addEventListener('storage', onChange);
      destroy.onDestroy(() => window.removeEventListener('storage', onChange));
    }
  }

  resolve(id: string | null | undefined): string {
    return resolveWorkspaceId(id, this.workspaces());
  }

  /** Remember the workspace the board shows. One that is deleted, or not on this device, leaves the choice as it was. */
  select(id: string): void {
    if (this.resolve(id) !== id) return;
    this.selectedId.set(id);
    try {
      sessionStorage.setItem(SELECTED_KEY, id);
      localStorage.setItem(SELECTED_KEY, id);
    } catch {
      // Not stored: remembered until this tab is closed or reloaded.
    }
  }

  /** The `workspace` of a full-screen note's way back: the one it was opened from, else (`null`) the selected one. */
  backQuery(openedFrom: string | null): string | null {
    return openedFrom && workspaceQuery(this.resolve(openedFrom));
  }

  get(id: string | null | undefined): Workspace {
    return this.workspaces().find((workspace) => workspace.id === this.resolve(id)) ?? DEFAULT_WORKSPACE;
  }

  name(id: string | null | undefined): string {
    return this.get(id).name || this.i18n.t('board.workspace.default');
  }

  async save(appearance: WorkspaceAppearance, id?: string): Promise<Workspace> {
    return withIdListsLock(async () => {
      await this.refresh();
      const name = appearance.name.trim().slice(0, WORKSPACE_NAME_LENGTH);
      const current = id ? this.workspaces().find((workspace) => workspace.id === id) : undefined;
      if (!name || (id && !current)) throw new Error('Invalid workspace');
      if (
        this.workspaces().some(
          (workspace) => workspace.id !== id && this.name(workspace.id).toLowerCase() === name.toLowerCase(),
        )
      ) {
        throw new DuplicateWorkspaceName();
      }
      const now = new Date().toISOString();
      const workspace: Workspace = {
        ...appearance,
        name,
        id: id ?? uuid(),
        createdDate: current?.createdDate || now,
        modifiedDate: now,
      };
      await firstValueFrom(this.storage.set(workspaceKey(workspace.id), workspace));
      this.adopt([workspace]);
      return workspace;
    });
  }

  /** A deletion is durable, including on devices that have not yet received all the workspace's notes. */
  async remove(id: string): Promise<void> {
    if (id === DEFAULT_WORKSPACE_ID) return;
    await withIdListsLock(async () => {
      await this.refresh();
      const current = this.workspaces().find((workspace) => workspace.id === id);
      if (!current) return;
      const deleted = { ...current, deleted: true, modifiedDate: new Date().toISOString() };
      await firstValueFrom(this.storage.set(workspaceKey(id), deleted));
      this.adopt([deleted]);
    });
  }

  private async refresh(): Promise<void> {
    const values = await firstValueFrom(this.storage.getByPrefix<unknown>(WORKSPACE_PREFIX));
    this.adopt(values.map(parseWorkspace).filter((workspace): workspace is Workspace => !!workspace));
    this.loaded.set(true);
  }

  /** A storage read completing late must not undo a change already received by this tab. */
  private adopt(workspaces: Workspace[]): void {
    this.records.update((records) => {
      const byId = new Map(records.map((record) => [record.id, record]));
      for (const workspace of workspaces) {
        const previous = byId.get(workspace.id);
        if (!previous || workspace.modifiedDate >= previous.modifiedDate) byId.set(workspace.id, workspace);
      }
      return [...byId.values()];
    });
  }
}

/** Storage can throw (disabled): the board then opens on My notes. */
function readSelected(): string | null {
  try {
    return sessionStorage.getItem(SELECTED_KEY) ?? localStorage.getItem(SELECTED_KEY);
  } catch {
    return null;
  }
}

export class DuplicateWorkspaceName extends Error {}
