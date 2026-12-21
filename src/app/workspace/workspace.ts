/** Workspace membership is independent of board membership (which says whether a note is archived). */
export const DEFAULT_WORKSPACE_ID = 'default';

export const WORKSPACE_ICONS = ['notes', 'folder', 'work', 'heart', 'compass', 'book', 'idea', 'code'] as const;
export type WorkspaceIcon = (typeof WORKSPACE_ICONS)[number];

export const WORKSPACE_COLORS = ['teal', 'blue', 'violet', 'pink', 'green', 'orange', 'gold', 'slate'] as const;
export type WorkspaceColor = (typeof WORKSPACE_COLORS)[number];

export interface WorkspaceAppearance {
  name: string;
  icon: WorkspaceIcon;
  color: WorkspaceColor;
}

export interface Workspace extends WorkspaceAppearance {
  id: string;
  createdDate: string;
  modifiedDate: string;
  /** Keep a deletion on record, so a note from another device cannot make a deleted workspace reappear. */
  deleted?: boolean;
}

/** The default exists even when no workspace record has ever been saved. Its name is translated until renamed. */
export const DEFAULT_WORKSPACE: Workspace = {
  id: DEFAULT_WORKSPACE_ID,
  name: '',
  icon: 'notes',
  color: 'teal',
  createdDate: '',
  modifiedDate: '',
};

export const WORKSPACE_NAME_LENGTH = 60;

export function parseWorkspace(value: unknown): Workspace | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }
  const record = value as Partial<Workspace>;
  if (typeof record.id !== 'string' || !record.id || typeof record.modifiedDate !== 'string') {
    return undefined;
  }
  const name = typeof record.name === 'string' ? record.name.trim().slice(0, WORKSPACE_NAME_LENGTH) : '';
  if (!name && record.id !== DEFAULT_WORKSPACE_ID) {
    return undefined;
  }
  return {
    id: record.id,
    name,
    icon: WORKSPACE_ICONS.includes(record.icon as WorkspaceIcon) ? record.icon! : 'folder',
    color: WORKSPACE_COLORS.includes(record.color as WorkspaceColor) ? record.color! : 'teal',
    createdDate: typeof record.createdDate === 'string' ? record.createdDate : record.modifiedDate,
    modifiedDate: record.modifiedDate,
    deleted: record.id !== DEFAULT_WORKSPACE_ID && record.deleted === true,
  };
}

/** Old notes, notes whose workspace was deleted, and notes whose workspace is unavailable still have a board. */
export function resolveWorkspaceId(id: string | null | undefined, workspaces: readonly Workspace[]): string {
  return id && workspaces.some((workspace) => workspace.id === id && !workspace.deleted) ? id : DEFAULT_WORKSPACE_ID;
}

/** Choose the first least-used color, in palette order. Deleted workspaces do not occupy a color. */
export function suggestedWorkspaceColor(workspaces: readonly Workspace[]): WorkspaceColor {
  const counts = WORKSPACE_COLORS.map((color) => ({
    color,
    count: workspaces.filter((workspace) => !workspace.deleted && workspace.color === color).length,
  }));
  return counts.sort((a, b) => a.count - b.count)[0].color;
}

export function workspaceQuery(id: string | undefined): string | null {
  return !id || id === DEFAULT_WORKSPACE_ID ? null : id;
}
