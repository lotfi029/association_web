import { Component, computed, effect, inject, input, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { of } from 'rxjs';
import { canOpen } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import type { FamilyIssueHistoryItem } from '@data/inventory/models/stock-entry.model';
import { StockEntriesApiService } from '@data/inventory/stock-entries-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsDate } from '@ui/date/date';
import { AmsPill, PillVariant } from '@ui/pill/pill';
import { enumLabel } from '@util/enum-labels';
import { safeRxResource } from '@util/safe-resource';

const STATUS_VARIANT: Readonly<Record<string, PillVariant>> = { Draft: 'archived', Submitted: 'success', InTransit: 'warning', Cancelled: 'danger' };

/**
 * RD2 (R5.2, DV-3): «التوزيعات والوجبات» - kept although the prototype omits it (no feature removal). INV2-S8: the
 * household's Family issues are stock entries — `GET /api/inventory/stock-entries/by-family/{familyId}` (org-wide,
 * `Inventory.StockEntries.View`, read when the tab opens); a row opens the entry. «صرف» opens the stock entry form with
 * the family filled in (`Inventory.StockEntries.Create` — the Family purpose has no kitchen side). Plus a link to the
 * kitchen meal report.
 */
@Component({
  selector: 'app-family-distributions-tab',
  imports: [AmsDate, AmsPill, RouterLink],
  template: `
    <div class="tab-dst">
      @if (canIssue()) {
        <p class="empty-note">
          <a
            routerLink="/inventory/stock-entries/new"
            [queryParams]="{ type: 'Issue', purpose: 'Family', familyId: familyId() }"
            data-testid="ben-issue-link"
          >صرف لهذا المستفيد</a>
        </p>
      }
      @if (canView()) {
        @if (history.isLoading()) {
          <div class="drawer-loading">جارٍ التحميل…</div>
        } @else if (history.error()) {
          <p class="empty-note" role="alert" data-testid="ben-issue-history-error">
            تعذّر تحميل سجل الصرف.
            <button type="button" class="linklike" (click)="history.reload()">إعادة المحاولة</button>
          </p>
        } @else {
          <div class="rows">
            @for (dst of history.value() ?? []; track dst.id) {
              <div class="row">
                <div>
                  @if (canOpenEntry(dst)) {
                    <a [routerLink]="['/inventory/stock-entries', dst.id]"><b dir="ltr">{{ dst.number }}</b></a>
                  } @else {
                    <b dir="ltr">{{ dst.number }}</b>
                  }
                  <span class="meta"><ams-date [value]="dst.postingDate" /> · المصدر: {{ sourceOf(dst) }}</span>
                </div>
                <div class="end">
                  <ams-pill [variant]="variant(dst.status)">{{ statusLabel(dst.status) }}</ams-pill>
                </div>
              </div>
            } @empty {
              <p class="empty-note">لم يُصرف لهذا المستفيد بعد.</p>
            }
          </div>
        }
      } @else {
        <p class="empty-note">لا تملك صلاحية عرض سجل الصرف.</p>
      }
      @if (canOpenMealReport()) {
        <p class="empty-note">
          الوجبات:
          <a routerLink="/reports" [queryParams]="{ m: 'kitchen', r: 'meal-distributions', 'f.familyId': familyId() }" data-testid="ben-meals-link">تقرير صرف الوجبات لهذا المستفيد</a>
        </p>
      }
    </div>
  `,
  styleUrl: './profile-tabs.scss',
})
export class FamilyDistributionsTab {
  private readonly api = inject(StockEntriesApiService);
  private readonly permissions = inject(PermissionService);
  private readonly referenceStore = inject(ReferenceStore);
  private readonly scope = inject(ScopeStore);

  readonly familyId = input.required<string>();

  protected readonly canView = computed(() => this.permissions.has(InventoryPermissions.StockEntries.View));
  protected readonly canIssue = computed(() => this.permissions.has(InventoryPermissions.StockEntries.Create));
  protected readonly canOpenMealReport = computed(() => canOpen('/reports', (p) => this.permissions.has(p), 'kitchen'));
  protected readonly history = safeRxResource({
    params: () => (this.canView() ? this.familyId() : undefined),
    stream: ({ params }) => (params ? this.api.byFamily(params) : of([] as readonly FamilyIssueHistoryItem[])),
  });
  private readonly rows = computed(() => (this.history.hasValue() ? this.history.value() : []));

  /** The warehouses the caller may open an entry in (`warehouses/mine`): the history is org-wide, the entry page is not. */
  private readonly openable = computed<ReadonlySet<string> | 'all'>(() => {
    const scope = this.scope.warehouseScope();
    return scope.hasAll ? 'all' : new Set(scope.warehouses.map((w) => w.id));
  });

  constructor() {
    effect(() => {
      if (!this.canView()) return;
      const suppliers = [...new Set(this.rows().map((r) => r.stockSourceSupplierId).filter((x): x is string => !!x))];
      untracked(() => {
        this.scope.ensureWarehouseScopeLoaded();
        if (suppliers.length) this.referenceStore.resolveSuppliers(suppliers);
      });
    });
  }

  /** A row links to its entry only when the entry's warehouse is in the caller's warehouse scope (else its page is 404). */
  protected canOpenEntry(row: FamilyIssueHistoryItem): boolean {
    const openable = this.openable();
    if (openable === 'all') return true;
    return !!row.sourceWarehouseId && openable.has(row.sourceWarehouseId);
  }

  protected variant(status: string): PillVariant {
    return STATUS_VARIANT[status] ?? 'neutral';
  }
  protected statusLabel(status: string): string {
    return enumLabel('stockEntryStatus', status);
  }

  protected sourceOf(row: FamilyIssueHistoryItem): string {
    if (row.stockSource === 'Supplier' && row.stockSourceSupplierId) return this.referenceStore.suppliers().get(row.stockSourceSupplierId)?.nameAr ?? '—';
    return row.stockSource === 'Association' ? 'مخزون الجمعية' : 'أي مصدر';
  }
}
