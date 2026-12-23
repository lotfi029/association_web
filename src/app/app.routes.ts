import { Routes } from '@angular/router';
import { authGuard } from '@core/permissions/permission.guard';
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
    // DS: for signed-in people only; outside the Shell, so it shows the parts and not the app's frame.
    path: 'design-system',
    canMatch: [authGuard],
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
      // KW0: R1 (production order) and the plan report are gone with their records (KV2) - the line card and the season
      // planning replace them; the season report keeps its URL.
      { path: 'kitchen/production/:orderId/report', redirectTo: '/kitchen/production?tab=lines' },
      { path: 'kitchen/plans/:planId/report', redirectTo: '/kitchen/production?tab=lines' },
      // PNK: kitchens, seasons and production requests are gone - their pages land on the lines list.
      { path: 'kitchen/seasons/:seasonId/report', redirectTo: '/kitchen/production?tab=lines' },
      { path: 'kitchen/requests/:id', redirectTo: '/kitchen/production?tab=lines' },
      { path: 'kitchen/seasons', redirectTo: '/kitchen/production?tab=lines' },
    ],
  },
  {
    path: '**',
    redirectTo: () => rootRedirectTarget(),
  },
];
