import { Location } from '@angular/common';
import { inject } from '@angular/core';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree } from '@angular/router';
import { DEFAULT_WORKSPACE_ID, workspaceQuery } from './workspace';
import { WorkspaceService } from './workspace.service';

/**
 * The navigation a history entry was left at, when it is visited again (Back, Forward, a reload, a tab the browser
 * restored) rather than opened by a link or a typed address: only a visited entry has the router's state.
 */
function revisitedNavigation(router: Router): number | null {
  const id = (inject(Location).getState() as { navigationId?: number } | null)?.navigationId;
  return id && (router.currentNavigation()?.trigger === 'popstate' || !router.navigated) ? id : null;
}

/**
 * The board opens on the workspace its URL names, which becomes the one selected; a link that names none (from Home,
 * Plan, the address bar, a reminder), or one deleted since, opens the one selected last. My notes has no `workspace`
 * in its URL.
 */
export function boardWorkspace(route: ActivatedRouteSnapshot): boolean | UrlTree | Promise<boolean | UrlTree> {
  const workspaces = inject(WorkspaceService);
  const router = inject(Router);
  const revisited = revisitedNavigation(router);

  const open = (): boolean | UrlTree => {
    const requested = route.queryParamMap.get('workspace');
    // From one board to another, Back goes through the workspaces visited. From elsewhere, or from before this tab
    // followed another one, the URL may name a workspace left since: it must not take every tab back there.
    const stale =
      revisited !== null &&
      workspaces.chosen() &&
      (!router.url.startsWith('/main-board') || revisited <= workspaces.followedAt);
    const known = !requested || workspaces.resolve(requested) === requested;
    // Visited without a workspace, the board showed My notes: it would have been redirected below otherwise.
    if (!stale && known && (requested || revisited !== null)) {
      workspaces.select(requested ?? DEFAULT_WORKSPACE_ID);
      return true;
    }
    const workspace = workspaceQuery(workspaces.selected());
    if (workspace === requested) {
      return true;
    }
    // A tag was picked in the workspace the URL named; a link that names none keeps its own.
    const tag = requested || revisited !== null ? { tag: null } : {};
    return router.createUrlTree(['/main-board'], { queryParams: { ...route.queryParams, ...tag, workspace } });
  };
  return workspaces.loaded() ? open() : workspaces.ready.then(open);
}

/**
 * A page or a flow opened by a link that names its workspace (the address bar search) selects it, so its way back leads
 * to a board that has it. The URL then drops it: visited again, it must not take every tab back there.
 */
export function linkedWorkspace(
  route: ActivatedRouteSnapshot,
  state: RouterStateSnapshot,
): boolean | UrlTree | Promise<UrlTree> {
  const requested = route.queryParamMap.get('workspace');
  if (!requested) {
    return true;
  }
  const workspaces = inject(WorkspaceService);
  const router = inject(Router);
  const revisited = revisitedNavigation(router);
  const open = (): UrlTree => {
    if (revisited === null || !workspaces.chosen()) {
      workspaces.select(requested);
    }
    const url = router.parseUrl(state.url);
    delete url.queryParams['workspace'];
    return url;
  };
  return workspaces.loaded() ? open() : workspaces.ready.then(open);
}
