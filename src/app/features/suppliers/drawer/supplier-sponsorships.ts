import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import type { SpnSponsorshipSummary } from '@data/sponsors/models/spn.model';
import { enumLabel } from '@util/enum-labels';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPill, type PillVariant } from '@ui/pill/pill';
import { AmsTableCards } from '@ui/table/table-cards';
import { safeRxResource } from '@util/safe-resource';

/**
 * The supplier drawer's «الكفالات» tab, for a donor (a vendor is never a sponsor): the sponsorship engine's sponsorships
 * this supplier is a member of (`GET /api/spn/sponsorships?supplierId=`, `Beneficiaries.Sponsorships.View` - the drawer
 * renders the tab only then). A row opens the sponsorship's window on `/sponsorships`. The grace days are an engine
 * setting now («إعدادات الكفالات»), not a per-sponsor one.
 */
@Component({
  selector: 'app-supplier-sponsorships',
  imports: [AmsLoadError, AmsLoading, AmsTableCards, AmsPill, RouterLink],
  template: `
    @if (list.isLoading() && !list.hasValue()) {
      <ams-loading />
    } @else if (listError(); as msg) {
      <ams-load-error [message]="msg" (retried)="list.reload()" />
    } @else {
      <div class="ss-wrap">
        <table amsCards class="ss-table" data-testid="supplier-sponsorships">
          <thead>
            <tr>
              <th>الرقم</th>
              <th>الكفالة</th>
              <th>النوع</th>
              <th class="num">الأسر</th>
              <th class="num">الاحتياجات</th>
              <th>الحالة</th>
            </tr>
          </thead>
          <tbody>
            @for (s of rows(); track s.id) {
              <tr>
                <td><a class="ss-link" routerLink="/sponsorships" [queryParams]="{ tab: 'sponsorships', open: s.id }" dir="ltr">{{ s.number }}</a></td>
                <td>{{ s.nameAr }}</td>
                <td>{{ enumLabel('spnSponsorshipType', s.type) }}</td>
                <td class="num">{{ s.activeFamilies }}</td>
                <td class="num">{{ s.activeNeeds }}</td>
                <td><ams-pill [variant]="variant(s.status)">{{ enumLabel('spnSponsorshipStatus', s.status) }}</ams-pill></td>
              </tr>
            } @empty {
              <tr>
                <td colspan="6" class="ss-empty">لا كفالات لهذا الكفيل.</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    }
  `,
  styles: `
    :host { display: block; width: 100%; min-width: 0; }
    .ss-wrap { overflow-x: auto; max-width: 100%; }
    .ss-table { width: 100%; border-collapse: collapse; font-size: var(--fs-sm); }
    .ss-table th, .ss-table td { padding: var(--s2) var(--s3); border-bottom: 1px solid var(--border); text-align: start; }
    .ss-table th { color: var(--text-2); font-weight: 500; }
    .ss-table .num { text-align: end; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .ss-empty { text-align: center; color: var(--text-3); padding: var(--s4) 0; }
    .ss-link { color: var(--accent); text-decoration: underline; }
  `,
})
export class SupplierSponsorships {
  private readonly spn = inject(SpnApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  protected readonly enumLabel = enumLabel;

  readonly supplierId = input.required<string>();

  protected readonly list = safeRxResource({
    params: () => this.supplierId(),
    stream: ({ params }) => this.spn.sponsorships({ supplierId: params, page: 0, pageSize: 500 }).pipe(map((p) => p.items)),
  });
  protected readonly rows = computed<readonly SpnSponsorshipSummary[]>(() => (this.list.hasValue() ? this.list.value() : []));
  protected readonly listError = computed(() => {
    const error = this.list.error();
    if (!error) return null;
    return error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.';
  });

  protected variant(status: string): PillVariant {
    return status === 'Active' ? 'success' : status === 'Suspended' ? 'warning' : status === 'Draft' ? 'neutral' : 'archived';
  }
}
