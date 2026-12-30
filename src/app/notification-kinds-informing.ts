import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { kitchenOrderPageLink, recordPageLink } from '@core/nav/record-pages';
import { PermissionService } from '@core/permissions/permission.service';
import type { NotificationKinds } from '@data/notifications/notification.model';

/** The kinds that only inform and belong to no button of a page: 16, a received purchase order (association_docs#297). Call it in an
 * injection context. */
export function informingNotificationKinds(): NotificationKinds {
  const permissions = inject(PermissionService);
  const router = inject(Router);

  /** The order's own page: the store's, or the kitchen's for who made it there. */
  const orderPage = (id: string): string | null => {
    const has = (permission: string) => permissions.has(permission);
    return recordPageLink('poInventory', id, has) ?? kitchenOrderPageLink(id, has);
  };

  return {
    // A purchase order this person made was received.
    16: {
      pageLabel: 'أوامر الشراء',
      actions: [],
      informs: {
        allowed: () => orderPage('any') !== null,
        open: (orderId) => void router.navigateByUrl(orderPage(orderId) ?? '/'),
      },
    },
  };
}
