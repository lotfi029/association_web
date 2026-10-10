import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { SessionResets } from '@core/auth/session-resets';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { FinanceCategoriesApiService } from './finance-categories-api.service';

/**
 * Each category's rev. 2 `kind`, for the two RULES that depend on it (never a display badge — since R2W-FU3 the rows
 * show the document's own A-1 links, `features/finance/shared/transaction-links.ts`): the entry form leaves out the
 * system kinds (D-1), and the expense drawer offers «سجّل الأصل» on an `AssetPurchase` expense. Loaded once per session
 * from `GET /api/finance/categories?includeInactive=true` — only with `Finance.Categories.View` (that read's gate).
 */
@Injectable({ providedIn: 'root' })
export class CategoryKindStore {
  private readonly api = inject(FinanceCategoriesApiService);
  private readonly permissions = inject(PermissionService);
  private loading: Promise<void> | null = null;
  private generation = 0;
  readonly kinds = signal<ReadonlyMap<string, string>>(new Map());

  constructor() {
    inject(SessionResets).register(() => this.reset());
  }

  ensureLoaded(): void {
    if (this.kinds().size || this.loading || !this.permissions.has(FinancePermissions.Categories.View)) return;
    const generation = this.generation;
    this.loading = firstValueFrom(this.api.list({ includeInactive: true }))
      .then((rows) => {
        if (generation === this.generation) this.kinds.set(new Map(rows.map((c) => [c.id, c.kind ?? 'Normal'])));
      })
      .catch(() => undefined)
      .finally(() => {
        if (generation === this.generation) this.loading = null;
      });
  }

  /** WEB-5: called from `ReferenceStore.invalidateAll()` — a load in flight for the previous user is dropped. */
  reset(): void {
    this.generation++;
    this.loading = null;
    this.kinds.set(new Map());
  }

  kindOf(categoryId: string | null | undefined): string | null {
    return categoryId ? (this.kinds().get(categoryId) ?? null) : null;
  }
}
