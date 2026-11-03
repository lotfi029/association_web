import { Component, computed, inject, input } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { of } from 'rxjs';
import { canOpen } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { DistributionsApiService } from '@data/inventory/distributions-api.service';
import type { DistributionSummary } from '@data/inventory/models/distribution.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsDate } from '@ui/date/date';
import { AmsPill } from '@ui/pill/pill';
import { docStatusPill } from '@ui/status-flow/status-flow';

/**
 * RD2 (R5.2, DV-3): «التوزيعات والوجبات» - kept although the prototype omits it (no feature removal). The household's
 * inventory distributions (`Inventory.Distributions.View`, read when the tab opens) and a link to the kitchen meal report.
 */
@Component({
  selector: 'app-family-distributions-tab',
  imports: [AmsDate, AmsPill, RouterLink],
  template: `
    <div class="tab-dst">
      @if (canView()) {
        @if (history.isLoading()) {
          <div class="drawer-loading">جارٍ التحميل…</div>
        } @else {
          <div class="rows">
            @for (dst of history.value() ?? []; track dst.id) {
              <div class="row">
                <div>
                  <b dir="ltr">{{ dst.distributionNumber }}</b>
                  <span class="meta"><ams-date [value]="dst.distributionDate" /> · المصدر: {{ sourceOf(dst) }}</span>
                </div>
                <div class="end">
                  <ams-pill [variant]="pill(dst.status).variant">{{ pill(dst.status).label }}</ams-pill>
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
  private readonly api = inject(DistributionsApiService);
  private readonly permissions = inject(PermissionService);
  private readonly referenceStore = inject(ReferenceStore);

  readonly familyId = input.required<string>();

  protected readonly canView = computed(() => this.permissions.has(InventoryPermissions.Distributions.View));
  protected readonly canOpenMealReport = computed(() => canOpen('/reports', (p) => this.permissions.has(p), 'kitchen'));
  protected readonly history = rxResource({
    params: () => (this.canView() ? this.familyId() : undefined),
    stream: ({ params }) => (params ? this.api.byBeneficiary(params) : of([] as readonly DistributionSummary[])),
  });
  protected readonly pill = docStatusPill;

  protected sourceOf(row: DistributionSummary): string {
    if (row.source === 'Supplier' && row.sourceSupplierId) return this.referenceStore.suppliers().get(row.sourceSupplierId)?.nameAr ?? '—';
    return row.source === 'Association' ? 'مخزون الجمعية' : 'أي مصدر';
  }
}
