import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { canOpen } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import type { NotificationKind, NotificationKinds } from '@data/notifications/notification.model';
import { openIfThere } from './notification-opening';

/** The kinds of the kitchen's production lines (21 to 24; association_docs#300). Call it in an injection context. */
export function kitchenLineNotificationKinds(): NotificationKinds {
  const router = inject(Router);
  const permissions = inject(PermissionService);
  const production = inject(KitchenProductionApiService);
  const ifThere = openIfThere();
  const has = (p: string) => permissions.has(p);
  /** The line opens on «الآن», which holds the step it waits for: `label` is that step's main button, and is pressed there. */
  const line = (label: string, permission: string): NotificationKind => ({
    pageLabel: 'بنود الإنتاج',
    actions: [
      {
        label,
        allowed: () => has(permission) && canOpen('/kitchen/production', has, 'lines'),
        open: (id, changed) => void ifThere(production.line(id), changed, () => router.navigate(['/kitchen/production'], { queryParams: { tab: 'lines', open: id } })),
      },
    ],
  });
  const { MaterialRequests, Production } = KitchenPermissions;
  return {
    21: line('شراء المواد', MaterialRequests.Submit),
    22: line('بدء الإنتاج', Production.Produce),
    23: line('إنهاء الإنتاج', Production.Produce),
    24: line('إرجاع للمخزن', Production.Produce),
  };
}
