import { Routes } from '@angular/router';
import { authGuard, permissionGuard } from '@core/permissions/permission.guard';
import { KitchenPermissions } from '@core/permissions/permissions';
import { LEGACY_ROUTES } from '@core/router/legacy-routes';
import { detailRoutes, hubRoutes } from './app.pages';
import { Shell } from '@layout/shell/shell';

// auth.routes.ts owns /login, /change-password, /not-authorized directly (mounted at '', not wrapped in a path
// segment). Everything else sits under one Shell-wrapped parent, guarded once by authGuard.
//
// D1 (design v2): the route tree is the new IA (`core/nav/ia.ts`) — «الرئيسية» plus one hub page per nav item, each
// hosting today's screens as tabs (`app.pages.ts`); every pre-v2 URL is a redirect (`LEGACY_ROUTES`, first, so an old
// path never reaches the wildcard). The three kitchen report pages keep their own URLs.

/** N2: every signed-in role lands on «الرئيسية»; a signed-out visitor goes through the Shell's `authGuard` to /login. */
const rootRedirectTarget = (): string => '/home';

export const routes: Routes = [
  // Exact-root redirect, listed first: without it the exact empty URL would be claimed by the '' prefix of
  // AUTH_ROUTES below and render a blank outlet (observed live in G1).
  {
    path: '',
    pathMatch: 'full',
    redirectTo: () => rootRedirectTarget(),
  },
  ...LEGACY_ROUTES,
  {
    path: '',
    loadChildren: () => import('@features/auth/auth.routes').then((m) => m.AUTH_ROUTES),
  },
  {
    path: 'design-system',
    loadChildren: () => import('@features/design-system/design-system.routes').then((m) => m.DESIGN_SYSTEM_ROUTES),
  },
  {
    path: '',
    component: Shell,
    canMatch: [authGuard],
    children: [
      {
        path: 'home',
        loadComponent: () => import('@features/home/home-page').then((m) => m.HomePage),
      },
      ...hubRoutes(),
      ...detailRoutes(),
      // The report pages R1 / plan / R2 (W6), reached from their drawers and the Reports hub — URLs unchanged.
      {
        path: 'kitchen/production/:orderId/report',
        canMatch: [permissionGuard(KitchenPermissions.Reports.View)],
        loadComponent: () => import('@features/kitchen/reports-production/production-report-page').then((m) => m.ProductionReportPage),
      },
      {
        path: 'kitchen/plans/:planId/report',
        canMatch: [permissionGuard(KitchenPermissions.Reports.View)],
        loadComponent: () => import('@features/kitchen/reports-production/plan-report-page').then((m) => m.PlanReportPage),
      },
      {
        path: 'kitchen/seasons/:seasonId/report',
        canMatch: [permissionGuard(KitchenPermissions.Reports.View)],
        loadComponent: () => import('@features/kitchen/reports-season/season-report-page').then((m) => m.SeasonReportPage),
      },
    ],
  },
  {
    path: '**',
    redirectTo: () => rootRedirectTarget(),
  },
];
