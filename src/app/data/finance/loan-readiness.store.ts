import { Injectable, computed, inject, signal } from '@angular/core';
import { SessionResets } from '@core/auth/session-resets';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import type { LoanReadiness } from './models/loan.model';
import type { LoanProductLookupItem } from './models/loan-setup.model';
import { safeHttpResource } from '@util/safe-resource';

/** C-5: what the loan screens show before their own content. `error` never reads as "no access". */
export type LoanReadinessState = 'loading' | 'error' | 'fundInactive' | 'noAccess' | 'ok';

/**
 * LOAN-DELIVERY (W-1): the one place the loan screens learn why they may be empty — `GET /api/finance/loans/readiness`
 * (never an inference from an empty `/loans/lookups/accounts`), plus the active funding types
 * (`GET /loans/lookups/products`) whose smallest amount the «ابدأ هنا» balance line compares against (C-3).
 *
 * C-4, no timer: `refresh()` re-reads both. It is called on entry to «المطلوب الآن» and «القروض», by
 * `LoanSetupStore.reload()` and the setup page's funding-type saves, by the loan drawer after any action (payout
 * included), and by the collect dialog after a save.
 */
@Injectable({ providedIn: 'root' })
export class LoanReadinessStore {
  private readonly permissions = inject(PermissionService);
  private readonly canView = computed(() => this.permissions.has(FinancePermissions.Loans.View));

  /** WEB-5 / LW-3: bumped by `reset()` (every session change). A new request object makes both resources start over
   * in the `loading` state, which shows no value — so the next user never sees the previous user's readiness. */
  private readonly generation = signal(0);

  private readonly readiness = safeHttpResource<LoanReadiness>(() => this.request('/api/finance/loans/readiness'));
  private readonly products = safeHttpResource<readonly LoanProductLookupItem[]>(() => this.request('/api/finance/loans/lookups/products'));

  /** The last readiness read, kept while a refresh is in flight (no flicker back to «جارٍ التحميل…»); none while a
   * new session's first read is loading. */
  readonly value = computed<LoanReadiness | null>(() =>
    this.readiness.status() !== 'loading' && this.readiness.hasValue() ? this.readiness.value() : null,
  );

  readonly state = computed<LoanReadinessState>(() => {
    const r = this.value();
    if (this.readiness.error() && !r) return 'error';
    if (!r) return 'loading';
    if (r.loanFundId === null) return 'fundInactive';
    if (!r.inScope) return 'noAccess';
    return 'ok';
  });

  /** A read is under way, the first or a refresh. `state` says the last answer meanwhile, a failed one too: what acts once on it waits. */
  readonly reading = computed<boolean>(() => this.readiness.isLoading());

  /** The smallest active funding-type amount, or null with no active type (or before the read). */
  readonly minProductAmount = computed<number | null>(() => {
    const list = this.products.status() !== 'loading' && this.products.hasValue() ? this.products.value() : [];
    return list.length ? Math.min(...list.map((p) => p.amount)) : null;
  });

  constructor() {
    inject(SessionResets).register(() => this.reset());
  }

  refresh(): void {
    if (!this.canView()) return;
    this.readiness.reload();
    this.products.reload();
  }

  /** Called from `ReferenceStore.invalidateAll()`. Fetches nothing without `Loans.View` (C-7): the request is
   * re-evaluated, and without the permission it is `undefined` (idle). */
  reset(): void {
    this.generation.update((g) => g + 1);
  }

  private request(url: string): { url: string } | undefined {
    this.generation();
    return this.canView() ? { url } : undefined;
  }
}
