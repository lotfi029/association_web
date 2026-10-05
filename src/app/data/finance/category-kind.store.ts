import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { FinanceCategoriesApiService } from './finance-categories-api.service';

/**
 * R2W5 (A-1 fallback, `r2-baseline.ts`): each category's rev. 2 `kind`, so a transaction row can say «قرض» / «تسوية» /
 * «رواتب» / «شراء أصل» without the A-1 links the API doesn't send yet. Loaded once per session from
 * `GET /api/finance/categories?includeInactive=true` — only with `Finance.Categories.View` (that read's gate); a role
 * without it simply gets no badge (never an id).
 */
@Injectable({ providedIn: 'root' })
export class CategoryKindStore {
  private readonly api = inject(FinanceCategoriesApiService);
  private readonly permissions = inject(PermissionService);
  private loading: Promise<void> | null = null;
  readonly kinds = signal<ReadonlyMap<string, string>>(new Map());

  ensureLoaded(): void {
    if (this.kinds().size || this.loading || !this.permissions.has(FinancePermissions.Categories.View)) return;
    this.loading = firstValueFrom(this.api.list({ includeInactive: true }))
      .then((rows) => this.kinds.set(new Map(rows.map((c) => [c.id, c.kind ?? 'Normal']))))
      .catch(() => undefined)
      .finally(() => (this.loading = null));
  }

  kindOf(categoryId: string | null | undefined): string | null {
    return categoryId ? (this.kinds().get(categoryId) ?? null) : null;
  }

  /** The row badge of a document by its category kind, or null for an ordinary one. */
  badgeOf(categoryId: string | null | undefined): string | null {
    switch (this.kindOf(categoryId)) {
      case 'LoanPayout':
      case 'LoanRepayment':
        return 'قرض';
      case 'Settlement':
        return 'تسوية';
      case 'Payroll':
        return 'رواتب';
      case 'AssetPurchase':
        return 'شراء أصل';
      default:
        return null;
    }
  }
}
