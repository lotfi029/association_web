import { Component, computed, effect, inject, input, untracked } from '@angular/core';
import { type Params, RouterLink } from '@angular/router';
import { canOpen } from '@core/nav/ia';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesApiService } from '@data/beneficiaries/beneficiaries-api.service';
import type { FamilyAidItem } from '@data/beneficiaries/models/family-aid.model';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsCard } from '@ui/card/card';
import { AmsDate } from '@ui/date/date';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPager } from '@ui/pager/pager';
import { safeRxResource } from '@util/safe-resource';
import { AID_KIND_LABEL, aidState, aidTitle } from '../family/family-aid';
import { documentLink } from '../needs/need-actions';

interface AidLink {
  readonly path: string;
  readonly query: Params | null;
}

/**
 * BRD (association_docs#57): «المساعدات» → «الكل», everything given to the family in one table, newest first
 * (`GET /api/families/{id}/aid`, `Inventory.Beneficiaries.View`; the API leaves out the kinds the caller may not read,
 * and the health needs with everything made for them). A row opens its need, sponsorship, document or lending
 * when the caller may open that page.
 */
@Component({
  selector: 'app-family-aid-all-tab',
  imports: [AmsCard, AmsDate, AmsEmpty, AmsLoadError, AmsLoading, AmsPager, RouterLink],
  template: `
    <ams-card heading="كل ما قُدّم للأسرة" subheading="الاحتياجات والكفالات والتوزيعات والأجهزة المعارة في سجل واحد." data-testid="aid-all">
      @if (list.isLoading() && !list.hasValue()) {
        <ams-loading />
      } @else if (list.error()) {
        <ams-load-error message="تعذّر تحميل مساعدات الأسرة." (retried)="list.reload()" />
      } @else if (!total()) {
        <ams-empty message="لم يُقدَّم لهذه الأسرة شيء بعد." />
      } @else {
        <div class="table-wrap">
          <table class="aid ams-cards-phone">
            <thead>
              <tr>
                <th scope="col">المساعدة</th>
                <th scope="col">النوع</th>
                <th scope="col">التاريخ</th>
                <th scope="col">الحالة</th>
              </tr>
            </thead>
            <tbody>
              @for (r of rows(); track r.key) {
                <tr [attr.data-testid]="'aid-' + r.item.kind" [attr.data-id]="r.item.id">
                  <th scope="row">
                    @if (r.link; as link) {
                      <a [routerLink]="link.path" [queryParams]="link.query">{{ r.title }}</a>
                    } @else {
                      {{ r.title }}
                    }
                  </th>
                  <td data-label="النوع">{{ r.kind }}</td>
                  <td data-label="التاريخ"><ams-date [value]="r.item.on" /></td>
                  <td data-label="الحالة"><strong class="state" [class]="'state--' + r.state.tone">{{ r.state.label }}</strong></td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
      <ams-pager [page]="paging.page()" [pageSize]="paging.pageSize()" [totalCount]="total()" (pageChanged)="paging.changed($event)" />
    </ams-card>
  `,
  styleUrl: './aid-all-tab.scss',
})
export class FamilyAidAllTab {
  private readonly api = inject(BeneficiariesApiService);
  private readonly permissions = inject(PermissionService);
  private readonly scope = inject(ScopeStore);

  readonly familyId = input.required<string>();

  protected readonly paging: PagingQuery = new PagingQuery(() => this.familyId(), { total: () => this.total() });
  protected readonly list = safeRxResource({
    params: () => ({ id: this.familyId(), page: this.paging.page() - 1, pageSize: this.paging.pageSize() }),
    stream: ({ params }) => this.api.aid(params.id, params.page, params.pageSize),
  });
  protected readonly total = computed(() => (this.list.hasValue() ? this.list.value().totalCount : 0));
  protected readonly rows = computed(() =>
    (this.list.hasValue() ? this.list.value().items : []).map((item) => ({
      item,
      key: `${item.kind}:${item.id}`,
      title: aidTitle(item),
      kind: AID_KIND_LABEL[item.kind],
      state: aidState(item),
      link: this.link(item),
    })),
  );

  constructor() {
    effect(() => {
      if (this.rows().some((r) => r.item.kind === 'Distribution' || r.item.kind === 'Lending')) untracked(() => this.scope.ensureWarehouseScopeLoaded());
    });
  }

  private link(item: FamilyAidItem): AidLink | null {
    const has = (p: string) => this.permissions.has(p);
    const id = encodeURIComponent(item.openId);
    switch (item.kind) {
      case 'Need':
        return { path: `/beneficiaries/needs/${id}`, query: null };
      case 'Sponsorship':
        return canOpen('/sponsorships', has, 'sponsorships') ? { path: `/sponsorships/${id}`, query: null } : null;
      case 'Lending':
        return this.inScope(item.warehouseId) ? documentLink('Lending', item.openId, has) : null;
      case 'Distribution':
        return this.inScope(item.warehouseId) ? documentLink('StockIssue', item.openId, has) : null;
    }
  }

  /** The list is org-wide, a document's or a lending's page is not: outside the caller's warehouses it is 404. */
  private inScope(warehouseId: string | null): boolean {
    const scope = this.scope.warehouseScope();
    return scope.hasAll || (!!warehouseId && scope.warehouses.some((w) => w.id === warehouseId));
  }
}
