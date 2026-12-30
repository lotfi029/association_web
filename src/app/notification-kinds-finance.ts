import { FinancePermissions } from '@core/permissions/permissions';
import type { NotificationKinds } from '@data/notifications/notification.model';
import { mayMoveBetweenFunds, mayStartCheck } from '@features/finance/shared/next-step';
import { addressButtons } from './notification-opening';

const { Accounts, Funds, Loans, Transactions } = FinancePermissions;

/** The kinds of «الحسابات» (29 to 33; association_docs#302). Each opens the window of its action over the page the record is on, by that
 * page's own address. Call it in an injection context. */
export function financeNotificationKinds(): NotificationKinds {
  const goTo = addressButtons();

  return {
    // An installment near its day, or late: the record is its loan.
    29: { pageLabel: 'القرض الحسن', actions: [goTo('تحصيل قسط', [Loans.View, Loans.Collect], '/finance/loans', (collect) => ({ collect }))] },
    // The day to call a borrower again: the record is the loan.
    30: { pageLabel: 'القرض الحسن', actions: [goTo('فتح القرض', [Loans.View], '/finance/loans', (open) => ({ open }))] },
    // A document made by another page: its window has «إكمال», «ترحيل» or «مراجعة», whichever it waits for.
    31: { pageLabel: 'الحركات', actions: [goTo('ترحيل أو مراجعة', [Transactions.View, Transactions.Submit], '/finance/transactions', (open) => ({ open, do: 'next' }))] },
    // An account not counted or checked for long.
    32: {
      pageLabel: 'الخزائن والبنوك',
      actions: [goTo('جرد أو مطابقة', (has) => has(Accounts.View) && mayStartCheck(has), '/finance/accounts', (check) => ({ check }))],
    },
    // A fund below zero.
    33: { pageLabel: 'الصناديق', actions: [goTo('تحويل بين الصناديق', (has) => has(Funds.View) && mayMoveBetweenFunds(has), '/finance/funds', (feed) => ({ feed }))] },
  };
}
