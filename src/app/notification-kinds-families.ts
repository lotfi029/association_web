import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import type { NeedPressKind } from '@data/beneficiaries/models/need.model';
import type { NotificationKinds } from '@data/notifications/notification.model';
import { mayPress } from '@features/beneficiaries/needs/need-actions';
import { addressButtons } from './notification-opening';

const { Beneficiaries } = BeneficiariesPermissions;

/** The kinds of «الأسر» (7 to 10; association_docs#298). Call it in an injection context. */
export function familyNotificationKinds(): NotificationKinds {
  const permissions = inject(PermissionService);
  const router = inject(Router);
  const goTo = addressButtons();
  const has = (permission: string): boolean => permissions.has(permission);

  /** Opens the need on the page that shows what its execution does; nothing is made before it is confirmed there. */
  const execute = (label: string, ...presses: readonly NeedPressKind[]) =>
    goTo(label, (has) => presses.some((press) => mayPress(press, has)), '/beneficiaries/needs/execute', (ids) => ({ ids }));

  return {
    // A need that can be delivered, by an issue or a loan.
    7: { pageLabel: 'الاحتياجات', actions: [execute('تسليم', 'issue', 'lend')] },
    // A money need that can be paid.
    8: { pageLabel: 'الاحتياجات', actions: [execute('صرف', 'spend')] },
    // A need whose date is near, or late.
    9: {
      pageLabel: 'الاحتياجات',
      actions: [goTo('عرض', [Beneficiaries.View], '/beneficiaries/needs', (open) => ({ open }))],
    },
    // A family whose research is not finished; the record is the family.
    10: {
      pageLabel: 'الأسر',
      actions: [
        {
          label: 'إكمال',
          allowed: () => has(Beneficiaries.View) && has(Beneficiaries.Update),
          open: (familyId) => void router.navigate(['/beneficiaries', familyId, 'research'], { queryParams: { do: 'edit' } }),
        },
      ],
    },
  };
}
