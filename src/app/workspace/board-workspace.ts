import { Location } from '@angular/common';
import { inject } from '@angular/core';
import { ActivatedRouteSnapshot, Router, UrlTree } from '@angular/router';
import { DEFAULT_WORKSPACE_ID, workspaceQuery } from './workspace';
import { WorkspaceService } from './workspace.service';

/**
 * The board opens on the workspace its URL names, which becomes the one selected; a link that names none (from Home,
 * Plan, the address bar, a reminder) opens the one selected last. My notes has no `workspace` in its URL.
 */
export function boardWorkspace(route: ActivatedRouteSnapshot): boolean | UrlTree | Promise<boolean | UrlTree> {
  const workspaces = inject(WorkspaceService);
  const router = inject(Router);
  // A board visited before (Back, Forward, a reload, a tab the browser restored), rather than a link or a typed address:
  // only a visit's history entry has the router's state.
  const state = inject(Location).getState() as { navigationId?: number } | null;
  const revisited = !!state?.navigationId && (router.currentNavigation()?.trigger === 'popstate' || !router.navigated);
  // From one board to another, Back goes through the workspaces visited. From elsewhere, the URL may name a workspace
  // left since, in this tab or another: it must not take every tab back there.
  const stale = revisited && !router.url.startsWith('/main-board');

  const open = (): boolean | UrlTree => {
    const requested = route.queryParamMap.get('workspace');
    // Visited without a workspace, the board showed My notes: it would have been redirected below otherwise.
    if (!stale && (requested || revisited)) {
      workspaces.select(requested ?? DEFAULT_WORKSPACE_ID);
      return true;
    }
    const workspace = workspaceQuery(workspaces.selected());
    return workspace !== requested
      ? router.createUrlTree(['/main-board'], { queryParams: { ...route.queryParams, workspace } })
      : true;
  };
  return workspaces.loaded() ? open() : workspaces.ready.then(open);
}
