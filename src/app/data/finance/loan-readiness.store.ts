import { httpResource } from '@angular/common/http';
import { Injectable, computed, inject } from '@angular/core';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import type { LoanReadiness } from './models/loan.model';
import type { LoanProductLookupItem } from './models/loan-setup.model';

/** C-5: what the loan screens show before their own content. `error` never reads as "no access". */
export type LoanReadinessState = 'loading' | 'error' | 'fundInactive' | 'noAccess' | 'ok';

/**
 * LOAN-DELIVERY (W-1): the one place the loan screens learn why they may be empty — `GET /api/finance/loans/readiness`
 * (never an inference from an empty `/loans/lookups/accounts`), plus the active funding types
 * (`GET /loans/lookups/products`) whose smallest amount the «ابدأ هنا» balance line compares against (C-3).
 *
 * C-4, no timer: `refresh()` re-reads both. It is called on entry to «اللوحة» and «المستفيدون والقروض», by
 * `LoanSetupStore.reload()` and the setup page's funding-type saves, by the loan drawer after any action (payout
 * included), and by the collect dialog after a save.
 */
@Injectable({ providedIn: 'root' })
export class LoanReadinessStore {
  private readonly permissions = inject(PermissionService);
  private readonly canView = computed(() => this.permissions.has(FinancePermissions.Loans.View));

  private readonly readiness = httpResource<LoanReadiness>(() => (this.canView() ? '/api/finance/loans/readiness' : undefined));
  private readonly products = httpResource<readonly LoanProductLookupItem[]>(() => (this.canView() ? '/api/finance/loans/lookups/products' : undefined));

  /** The last readiness read, kept while a refresh is in flight (no flicker back to «جارٍ التحميل…»). */
  readonly value = computed<LoanReadiness | null>(() => (this.readiness.hasValue() ? this.readiness.value() : null));

  readonly state = computed<LoanReadinessState>(() => {
    const r = this.value();
    if (this.readiness.error() && !r) return 'error';
    if (!r) return 'loading';
    if (r.loanFundId === null) return 'fundInactive';
    if (!r.inScope) return 'noAccess';
    return 'ok';
  });

  /** The smallest active funding-type amount, or null with no active type (or before the read). */
  readonly minProductAmount = computed<number | null>(() => {
    const list = this.products.hasValue() ? this.products.value() : [];
    return list.length ? Math.min(...list.map((p) => p.amount)) : null;
  });

  refresh(): void {
    if (!this.canView()) return;
    this.readiness.reload();
    this.products.reload();
  }
}
