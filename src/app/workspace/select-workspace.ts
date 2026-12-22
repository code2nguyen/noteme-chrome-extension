import type { Injector } from '@angular/core';

/**
 * Select the workspace of a note opened from Home or restored, so the way back from a page or a flow leads to a board that has it.
 * Loaded on demand: Home has no other use for the workspaces.
 */
export async function selectWorkspaceOf(note: { workspaceId?: string }, injector: Injector): Promise<void> {
  const { WorkspaceService } = await import('./workspace.service');
  const workspaces = injector.get(WorkspaceService);
  await workspaces.ready;
  workspaces.select(workspaces.resolve(note.workspaceId));
}
