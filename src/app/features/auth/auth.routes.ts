import { Routes } from '@angular/router';

export const AUTH_ROUTES: Routes = [
  {
    path: 'login',
    loadComponent: () => import('./login/login').then((m) => m.LoginPage),
  },
  {
    path: 'change-password',
    loadComponent: () => import('./change-password/change-password').then((m) => m.ChangePasswordPage),
  },
  {
    path: 'not-authorized',
    loadComponent: () => import('./not-authorized/not-authorized').then((m) => m.NotAuthorizedPage),
  },
];
