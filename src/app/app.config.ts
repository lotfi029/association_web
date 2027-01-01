import { ApplicationConfig, inject, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter, withRouterConfig } from '@angular/router';
import { RefreshCoordinator } from '@core/auth/refresh-coordinator';
import { authInterceptor } from '@core/http/auth.interceptor';
import { savesInterceptor } from '@core/http/saves.interceptor';
import { badgeInvalidationInterceptor } from '@core/nav/badge-invalidation.interceptor';
import { NAV_BADGE_SOURCES } from '@core/nav/nav-badge-source';
import { beneficiariesBadgeSources } from '@data/beneficiaries/beneficiaries-badge-sources';
import { inventoryBadgeSources } from '@data/inventory/inventory-badge-sources';
import { kitchenBadgeSources } from '@data/kitchen/kitchen-badge-sources';
import { financeBadgeSources } from '@data/finance/finance-badge-sources';
import { reportPrinter } from '@data/exports/report-print';
import { OrganizationLetterheadStore } from '@data/reference/organization-letterhead.store';
import { AMS_PRINT_LETTERHEAD } from '@ui/print-page/print-letterhead';
import { AMS_PRINT_REPORT } from '@ui/report-shell/report-print';
import { PURCHASE_ORDER_WINDOW } from '@core/kitchen/purchase-order-window';
import { CLOSE_PROGRAM } from '@core/nav/close-program';
import { RECORD_WINDOW } from '@core/nav/record-window';
import { notificationNumberInterceptor } from '@core/notifications/notification-number';
import { PushClick } from '@core/notifications/push-click';
import { NOTIFICATIONS_WINDOW } from '@core/notifications/notifications-window';

import { routes } from './app.routes';
import { purchaseOrderWindow } from './purchase-order-window';
import { closeProgram } from './close-program';
import { notificationsWindow } from './notifications-window';
import { recordWindow } from './record-window';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // 'computed': a Back that `leaveGuard` stops goes forward again; the default would overwrite the list's entry in the history.
    provideRouter(routes, withRouterConfig({ canceledNavigationResolution: 'computed' })),
    // FetchBackend is v22's default (G3); withXhr() would be the opt-in, not used here.
    provideHttpClient(withInterceptors([savesInterceptor, authInterceptor, badgeInvalidationInterceptor, notificationNumberInterceptor])),
    // A press on a push: before the first route is matched, and before the session is asked for, so that no press is missed.
    provideAppInitializer(() => void inject(PushClick)),
    // SEC-3: the access token lives in memory only - a reload or a new tab asks the HttpOnly cookie for one before the
    // first route is matched (a failure just leaves the tab signed out).
    provideAppInitializer(() => inject(RefreshCoordinator).restore()),
    // M9 F12: the one place allowed to assemble `NavBadgeSource[]` from `data/<module>` services —
    // `core/nav/nav-badge.service.ts`'s own doc comment explains why this can't live in `core`.
    {
      provide: NAV_BADGE_SOURCES,
      useFactory: () => [...inventoryBadgeSources(), ...kitchenBadgeSources(), ...financeBadgeSources(), ...beneficiariesBadgeSources()],
    },
    // LH: every printed page's letterhead is the saved one (`ui` can't reach `data`, so it is wired here).
    { provide: AMS_PRINT_LETTERHEAD, useFactory: () => inject(OrganizationLetterheadStore).print },
    // «طباعة» of a report on an iPhone or an iPad: a PDF of the server.
    { provide: AMS_PRINT_REPORT, useFactory: reportPrinter },
    // KD-N: a production request opens its PO in place; the PO window is the kitchen-store feature's (boundaries).
    { provide: PURCHASE_ORDER_WINDOW, useFactory: purchaseOrderWindow },
    // A report's row opens its record in place; the windows are other features' (boundaries).
    { provide: RECORD_WINDOW, useFactory: recordWindow },
    // The bell of the shell opens it; what a notification opens belongs to the features (boundaries).
    { provide: NOTIFICATIONS_WINDOW, useFactory: notificationsWindow },
    { provide: CLOSE_PROGRAM, useFactory: closeProgram },
  ],
};
