import { Routes } from '@angular/router';

export const DESIGN_SYSTEM_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () => import('./design-system-page').then((m) => m.DesignSystemPage),
  },
];
