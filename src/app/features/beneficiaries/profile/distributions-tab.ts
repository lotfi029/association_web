import { Component, computed, effect, inject, input, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { of } from 'rxjs';
import { money, number } from '@core/format/format';
import { canOpen } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { DocumentsApiService } from '@data/inventory/documents-api.service';
import type { FamilyIssueItem } from '@data/inventory/models/document.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsDate } from '@ui/date/date';
import { AmsPill, PillVariant } from '@ui/pill/pill';
import { safeRxResource } from '@util/safe-resource';

const PAGE_SIZE = 50;

/** The document pages' words (`documents/shared/document-rules.ts docStatusPill` - a feature can't import another). */
const STATUS_PILL: Readonly<
  Record<string, { readonly variant: PillVariant; readonly label: string }>
> = {
  Submitted: { variant: 'success', label: 'معتمد' },
  InTransit: { variant: 'warning', label: 'في الطريق' },
  Cancelled: { variant: 'danger', label: 'ملغى' },
  Draft: { variant: 'archived', label: 'مسودة' },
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
  imports: [AmsDate, AmsPill, RouterLink],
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
          <div class="drawer-loading">جارٍ التحميل…</div>
        } @else if (history.error()) {
          <p class="empty-note" role="alert" data-testid="ben-issue-history-error">
            تعذّر تحميل سجل الصرف.
            <button type="button" class="linklike" (click)="history.reload()">
              إعادة المحاولة
            </button>
          </p>
        } @else {
          <div class="rows" data-testid="ben-issue-rows">
            @for (dst of rows(); track dst.id) {
              <div class="row">
                <div>
                  @if (canOpenDocument(dst)) {
                    <a [routerLink]="['/inventory/documents', dst.id]"
                      ><b dir="ltr">{{ dst.number }}</b></a
                    >
                  } @else {
                    <b dir="ltr">{{ dst.number }}</b>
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
    canOpen('/reports', (p) => this.permissions.has(p), 'kitchen'),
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
  protected value(v: number): string {
    return money(Math.abs(v));
  }
}
