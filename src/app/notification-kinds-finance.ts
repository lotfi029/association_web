import { inject } from '@angular/core';
import { type Params, Router } from '@angular/router';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import type { NotificationAction, NotificationKinds } from '@data/notifications/notification.model';

const { Accounts, Funds, Loans, Reconciliation, Transactions } = FinancePermissions;

/** The kinds of «الحسابات» (29 to 33; association_docs#302). Each opens the window of its action over the page the record is on, by that
 * page's own address. Call it in an injection context. */
export function financeNotificationKinds(): NotificationKinds {
  const permissions = inject(PermissionService);
  const router = inject(Router);

  /** `needs` are all of them: the page's own permission, then those of the action. */
  const action = (label: string, needs: readonly string[], page: string, query: (id: string) => Params): NotificationAction => ({
    label,
    allowed: () => needs.every((p) => permissions.has(p)),
    open: (id) => void router.navigate([page], { queryParams: query(id) }),
  });

  return {
    // An installment near its day, or late: the record is its loan.
    29: { pageLabel: 'القرض الحسن', actions: [action('تحصيل قسط', [Loans.View, Loans.Collect], '/finance/loans', (collect) => ({ collect }))] },
    // The day to call a borrower again: the record is the loan.
    30: { pageLabel: 'القرض الحسن', actions: [action('فتح القرض', [Loans.View], '/finance/loans', (open) => ({ open }))] },
    // A document made by another page: its window has «إكمال», «ترحيل» or «مراجعة», whichever it waits for.
    31: { pageLabel: 'الحركات', actions: [action('ترحيل أو مراجعة', [Transactions.View, Transactions.Submit], '/finance/transactions', (open) => ({ open, do: 'next' }))] },
    // An account not counted or checked for long: `accountNextStep` asks for the same.
    32: {
      pageLabel: 'الخزائن والبنوك',
      actions: [action('جرد أو مطابقة', [Accounts.View, Funds.AllFunds, Reconciliation.View, Reconciliation.Prepare], '/finance/accounts', (check) => ({ check }))],
    },
    // A fund below zero: `mayMoveBetweenFunds` asks for the same.
    33: { pageLabel: 'الصناديق', actions: [action('تحويل بين الصناديق', [Funds.View, Transactions.View, Transactions.Create], '/finance/funds', (feed) => ({ feed }))] },
  };
}
