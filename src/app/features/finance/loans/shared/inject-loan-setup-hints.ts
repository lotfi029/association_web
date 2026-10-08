import { computed, inject } from '@angular/core';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { LoanReadinessStore } from '@data/finance/loan-readiness.store';
import { loanSetupHints } from './loan-setup-hints';

/** The readiness lines for the current user (an injection context: a component field or constructor). */
export function injectLoanSetupHints() {
  const readiness = inject(LoanReadinessStore);
  const permissions = inject(PermissionService);
  return computed(() =>
    loanSetupHints(
      readiness.state(),
      readiness.value(),
      readiness.minProductAmount(),
      {
        accountsView: permissions.has(FinancePermissions.Accounts.View),
        accountsManage: permissions.has(FinancePermissions.Accounts.Manage),
        transactionsCreate: permissions.has(FinancePermissions.Transactions.Create),
        loansSetup: permissions.has(FinancePermissions.Loans.Setup),
      },
      (n) => money(n),
    ),
  );
}
