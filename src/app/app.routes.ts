import { inject, Injector, runInInjectionContext } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { hasFeature } from './settings/settings';
import { SettingsService } from './settings/settings.service';

/**
 * An optional feature switched off in Settings: its link or bookmark leads Home. Off in the local mirror is only
 * believed once the synced settings are read: a new profile has no mirror yet, and Plan may be on in the sync.
 */
const planOn = async () => {
  const settings = inject(SettingsService);
  const home = inject(Router).createUrlTree(['/']);
  if (hasFeature(settings.settings(), 'plan')) {
    return true;
  }
  await settings.loaded;
  return hasFeature(settings.settings(), 'plan') || home;
};

/** Loaded with the board, so the workspaces stay out of what Home starts with. */
let loadedGuard: typeof import('./workspace/board-workspace') | undefined;
const boardWorkspace: CanActivateFn = (route) => {
  // At once when it can be: a key pressed right after the way back to the board must reach the board.
  if (loadedGuard) {
    return loadedGuard.boardWorkspace(route);
  }
  const injector = inject(Injector);
  return import('./workspace/board-workspace').then((guard) => {
    loadedGuard = guard;
    return runInInjectionContext(injector, () => guard.boardWorkspace(route));
  });
};

export const routes: Routes = [
  { path: '', loadComponent: () => import('./home/home').then((m) => m.Home), pathMatch: 'full' },
  {
    path: 'main-board',
    canActivate: [boardWorkspace],
    // Also when only the query changes: the board already open can be sent to another note or workspace.
    runGuardsAndResolvers: 'paramsOrQueryParamsChange',
    loadComponent: () => import('./board/board').then((m) => m.Board),
  },
  { path: 'page/:id', loadComponent: () => import('./page/page-view').then((m) => m.PageView) },
  {
    path: 'plan',
    canMatch: [planOn],
    loadComponent: () => import('./plan/plan-view').then((m) => m.PlanViewComponent),
  },
  { path: 'flow/:id', loadComponent: () => import('./flow/flow-view').then((m) => m.FlowView) },
  // 3.0 opened on #/welcome; a bookmark or a restored tab still lands on Home.
  { path: '**', redirectTo: '' },
];
