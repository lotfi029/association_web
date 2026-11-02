import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { authInterceptor } from '@core/http/auth.interceptor';
import { badgeInvalidationInterceptor } from '@core/nav/badge-invalidation.interceptor';
import { NAV_BADGE_SOURCES } from '@core/nav/nav-badge-source';
import { beneficiariesBadgeSources } from '@data/beneficiaries/beneficiaries-badge-sources';
import { inventoryBadgeSources } from '@data/inventory/inventory-badge-sources';
import { kitchenBadgeSources } from '@data/kitchen/kitchen-badge-sources';
import { financeBadgeSources } from '@data/finance/finance-badge-sources';

import { routes } from './app.routes';
import { leaveBadgeSource } from './features/leaves/services/leave-badge-source';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    // FetchBackend is v22's default (G3); withXhr() would be the opt-in, not used here.
    provideHttpClient(withInterceptors([authInterceptor, badgeInvalidationInterceptor])),
    // M9 F12: the one place allowed to assemble `NavBadgeSource[]` from `data/<module>` services —
    // `core/nav/nav-badge.service.ts`'s own doc comment explains why this can't live in `core`.
    {
      provide: NAV_BADGE_SOURCES,
      useFactory: () => [...inventoryBadgeSources(), ...kitchenBadgeSources(), ...financeBadgeSources(), ...beneficiariesBadgeSources(), leaveBadgeSource()],
    },
  ],
};
