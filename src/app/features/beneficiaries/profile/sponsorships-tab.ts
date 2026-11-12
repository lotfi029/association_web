import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import type { SponsorshipSummary } from '@data/finance/models/sponsorship.model';
import { monthStatusLabel, monthStatusVariant } from '@util/sponsorship-month';
import { AmsButton } from '@ui/button/button';
import { AmsPill } from '@ui/pill/pill';
import { safeHttpResource } from '@util/safe-resource';

/** A sponsorship row with the monthly fields the API appends (SPM S2); the shared model gains them separately. */
type MonthlySummary = SponsorshipSummary & {
  readonly monthlyAmount?: number | null;
  readonly needCategoryNameAr?: string | null;
  readonly thisMonthAr?: string | null;
};

/**
 * W10 + SPM (plan §4.4, UI spec §7): the household's «الكفالات» tab - `GET /api/finance/families/{id}/sponsorships`
 * (`Finance.Sponsorships.View`; the page renders the tab only then). The sponsorships are managed in Finance; here they
 * are read, and «+ اختيار كافل» (`Finance.Sponsorships.Manage`) opens Finance's «إضافة مستفيد لكافل» through its route
 * preset (D-21). Columns: الرقم · الكافل · الفرد · البند · المبلغ الشهري · شهر الكافل (month + the status pill).
 */
@Component({
  selector: 'app-beneficiary-sponsorships',
  imports: [AmsButton, AmsPill, RouterLink],
  template: `
    <div class="bs-head">
      <p class="bs-hint">تُدار من المالية · هنا للعرض والإضافة</p>
      @if (canManage()) {
        <ams-button variant="primary" size="sm" (click)="pickSponsor()" data-testid="bs-pick-sponsor">+ اختيار كافل</ams-button>
      }
    </div>
    @if (list.isLoading() && !list.hasValue()) {
      <div class="bs-loading">جارٍ التحميل…</div>
    } @else if (loadError(); as msg) {
      <p class="bs-error">{{ msg }}</p>
    } @else {
      <div class="bs-wrap">
        <table class="bs-table" data-testid="beneficiary-sponsorships">
          <thead>
            <tr>
              <th>الرقم</th>
              <th>الكافل</th>
              <th>الفرد</th>
              <th>البند</th>
              <th class="num">المبلغ الشهري</th>
              <th>شهر الكافل</th>
            </tr>
          </thead>
          <tbody>
            @for (s of rows(); track s.id) {
              <tr>
                <td><a class="bs-link" routerLink="/finance/sponsorships" [queryParams]="{ tab: 'sponsorships', open: s.id }" dir="ltr">{{ s.number }}</a></td>
                <td>{{ s.sponsorNameAr }}</td>
                <td data-testid="bs-member">
                  @if (s.member; as m) {
                    {{ m.fullNameAr }} ({{ m.relationAr }})
                    @if (m.isOrphan) {
                      <ams-pill variant="info">يتيم</ams-pill>
                    }
                  } @else {
                    كل الأسرة
                  }
                </td>
                <td>{{ s.needCategoryNameAr || 'بدون بند' }}</td>
                <td class="num">{{ money(s.monthlyAmount ?? s.amount) }}</td>
                <td>
                  @if (s.thisMonthAr) {
                    <span class="bs-month">{{ s.thisMonthAr }}</span>
                  }
                  <ams-pill [variant]="variant(s.thisMonthStatus)">{{ label(s.thisMonthStatus) }}</ams-pill>
                </td>
              </tr>
            } @empty {
              <tr>
                <td colspan="6" class="bs-empty">لا توجد كفالات.</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    }
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: var(--s3); width: 100%; min-width: 0; }
    .bs-head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: var(--s2); }
    .bs-hint { margin: 0; color: var(--text-3); font-size: var(--fs-sm); }
    .bs-wrap { overflow-x: auto; max-width: 100%; }
    .bs-table { width: 100%; border-collapse: collapse; font-size: 13px; }
    .bs-table th, .bs-table td { padding: var(--s2) var(--s3); border-bottom: 1px solid var(--border); text-align: start; }
    .bs-table th { color: var(--text-2); font-weight: 600; }
    .bs-table .num { text-align: end; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .bs-month { margin-inline-end: var(--s2); white-space: nowrap; }
    .bs-empty, .bs-loading { text-align: center; color: var(--text-3); padding: var(--s4) 0; }
    .bs-error { color: var(--danger); font-size: 13px; }
    .bs-link { color: var(--accent); text-decoration: underline; }
  `,
})
export class FamilySponsorshipsTab {
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly permissions = inject(PermissionService);
  private readonly router = inject(Router);
  protected readonly money = money;
  protected readonly label = monthStatusLabel;
  protected readonly variant = monthStatusVariant;

  readonly familyId = input.required<string>();
  /** A merged household is history: no new sponsor. */
  readonly readOnly = input(false);

  protected readonly canManage = computed(() => !this.readOnly() && this.permissions.has(FinancePermissions.Sponsorships.Manage));
  protected readonly list = safeHttpResource<readonly MonthlySummary[]>(() => `/api/finance/families/${this.familyId()}/sponsorships`);
  protected readonly rows = computed(() => (this.list.hasValue() ? this.list.value() : []));
  protected readonly loadError = computed(() => {
    const error = this.list.error();
    if (!error) return null;
    return error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.';
  });

  protected pickSponsor(): void {
    void this.router.navigate(['/finance/sponsorships'], { queryParams: { tab: 'dashboard', addHousehold: '1', familyId: this.familyId() } });
  }
}
