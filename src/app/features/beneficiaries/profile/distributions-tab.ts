import { Component, computed, effect, inject, input, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { of } from 'rxjs';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions, KitchenPermissions } from '@core/permissions/permissions';
import { DocumentsApiService } from '@data/inventory/documents-api.service';
import type { FamilyIssueItem } from '@data/inventory/models/document.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsDate } from '@ui/date/date';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPill, PillVariant } from '@ui/pill/pill';
import { enumLabel } from '@util/enum-labels';
import { safeRxResource } from '@util/safe-resource';

const PAGE_SIZE = 50;

/** The document pages' words and colours (`documents/shared/document-rules.ts docStatusPill` - a feature can't import another). */
const status = (key: string, variant: PillVariant) => ({ variant, label: enumLabel('stockDocStatus', key) });
const STATUS_PILL: Readonly<Record<string, { readonly variant: PillVariant; readonly label: string }>> = {
  Submitted: status('Submitted', 'success'),
  InTransit: status('InTransit', 'warning'),
  Cancelled: status('Cancelled', 'danger'),
  Draft: status('Draft', 'archived'),
};

/**
 * RD2 (R5.2, DV-3): «التوزيعات والوجبات». INV3-W5: the household's stock issues and their returns are V3 documents -
 * `GET /api/inventory/families/{familyId}/issues` (AF-4: org-wide, `Inventory.StockEntries.View`, read when the tab opens,
 * the newest 50 shown with the total). A row opens the document when its warehouse is in the caller's scope (the history is
 * org-wide, the document page is not). «صرف» opens the stock issue with the family filled in (`StockEntries.Create`). Plus
 * the kitchen meal report link.
 */
@Component({
  selector: 'app-family-distributions-tab',
  imports: [AmsDate, AmsLoadError, AmsLoading, AmsPill, RouterLink],
  template: `
    <div class="tab-dst">
      @if (canIssue()) {
        <p class="empty-note">
          <a
            routerLink="/inventory/documents/new"
            [queryParams]="{ type: 'StockIssue', issueTo: 'Family', familyId: familyId() }"
            data-testid="ben-issue-link"
            >صرف لهذا المستفيد</a
          >
        </p>
      }
      @if (canView()) {
        @if (history.isLoading()) {
          <ams-loading class="state" />
        } @else if (history.error()) {
          <ams-load-error class="state" message="تعذّر تحميل سجل الصرف." (retried)="history.reload()" data-testid="ben-issue-history-error" />
        } @else {
          <div class="rows" data-testid="ben-issue-rows">
            @for (dst of rows(); track dst.id) {
              <div class="row">
                <div>
                  @if (canOpenDocument(dst)) {
                    <a [routerLink]="['/inventory/documents', dst.id]"
                      ><b><bdi dir="ltr">{{ dst.number }}</bdi></b></a
                    >
                  } @else {
                    <b><bdi dir="ltr">{{ dst.number }}</bdi></b>
                  }
                  <span class="meta"
                    ><ams-date [value]="dst.postingDate" /> · {{ warehouseName(dst.warehouseId) }} ·
                    {{ dst.lineCount }} بند · الكمية {{ qty(dst.qty) }} · القيمة
                    {{ value(dst.value) }}</span
                  >
                </div>
                <div class="end">
                  @if (dst.isReturn) {
                    <ams-pill variant="accent">مرتجع</ams-pill>
                  }
                  <ams-pill [variant]="pill(dst.status).variant">{{
                    pill(dst.status).label
                  }}</ams-pill>
                </div>
              </div>
            } @empty {
              <p class="empty-note">لم يُصرف لهذا المستفيد بعد.</p>
            }
          </div>
          @if (total() > rows().length) {
            <p class="empty-note" data-testid="ben-issue-more">
              يُعرض أحدث {{ rows().length }} من {{ total() }}.
              @if (canOpenReport()) {
                <a
                  routerLink="/reports"
                  [queryParams]="{
                    m: 'inventory',
                    r: 'issues-by-family',
                    'f.familyId': familyId(),
                  }"
                  >تقرير المصروف للأسر</a
                >
              }
            </p>
          }
        }
      } @else {
        <p class="empty-note">لا تملك صلاحية عرض سجل الصرف.</p>
      }
      @if (canOpenMealReport()) {
        <p class="empty-note">
          الوجبات:
          <a
            routerLink="/reports"
            [queryParams]="{ m: 'kitchen', r: 'meal-distributions', 'f.familyId': familyId() }"
            data-testid="ben-meals-link"
            >تقرير صرف الوجبات لهذا المستفيد</a
          >
        </p>
      }
    </div>
  `,
  styleUrl: './profile-tabs.scss',
})
export class FamilyDistributionsTab {
  private readonly api = inject(DocumentsApiService);
  private readonly permissions = inject(PermissionService);
  private readonly referenceStore = inject(ReferenceStore);
  private readonly scope = inject(ScopeStore);

  readonly familyId = input.required<string>();

  protected readonly canView = computed(() =>
    this.permissions.has(InventoryPermissions.StockEntries.View),
  );
  protected readonly canIssue = computed(() =>
    this.permissions.has(InventoryPermissions.StockEntries.Create),
  );
  protected readonly canOpenReport = computed(() =>
    this.permissions.has(InventoryPermissions.Reports.View),
  );
  protected readonly canOpenMealReport = computed(() =>
    this.permissions.has(KitchenPermissions.Reports.View),
  );
  protected readonly history = safeRxResource({
    params: () => (this.canView() ? this.familyId() : undefined),
    stream: ({ params }) =>
      params
        ? this.api.familyIssues(params, 0, PAGE_SIZE)
        : of({ items: [] as readonly FamilyIssueItem[], totalCount: 0 }),
  });
  protected readonly rows = computed(() =>
    this.history.hasValue() ? this.history.value().items : [],
  );
  protected readonly total = computed(() =>
    this.history.hasValue() ? this.history.value().totalCount : 0,
  );
  protected pill(status: string): { readonly variant: PillVariant; readonly label: string } {
    return STATUS_PILL[status] ?? STATUS_PILL['Draft'];
  }

  /** The warehouses the caller may open a document in (`warehouses/mine`): the history is org-wide, the page is not. */
  private readonly openable = computed<ReadonlySet<string> | 'all'>(() => {
    const scope = this.scope.warehouseScope();
    return scope.hasAll ? 'all' : new Set(scope.warehouses.map((w) => w.id));
  });

  constructor() {
    effect(() => {
      if (!this.canView()) return;
      const warehouses = [
        ...new Set(
          this.rows()
            .map((r) => r.warehouseId)
            .filter((x): x is string => !!x),
        ),
      ];
      untracked(() => {
        this.scope.ensureWarehouseScopeLoaded();
        if (warehouses.length) this.referenceStore.resolveWarehouses(warehouses);
      });
    });
  }

  /** A row links to its document only when the document's warehouse is in the caller's scope (else its page is 404). */
  protected canOpenDocument(row: FamilyIssueItem): boolean {
    const openable = this.openable();
    if (openable === 'all') return true;
    return !!row.warehouseId && openable.has(row.warehouseId);
  }

  protected warehouseName(id: string | null): string {
    return id ? (this.referenceStore.warehouses().get(id)?.nameAr ?? '—') : '—';
  }
  protected qty(v: number): string {
    return number(Math.abs(v));
  }
  /** «—» when the API holds the value back (association_docs#249). */
  protected value(v: number | null): string {
    return money(v === null ? null : Math.abs(v));
  }
}
