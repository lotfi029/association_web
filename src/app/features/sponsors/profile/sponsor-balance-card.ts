import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatDateOnly } from '@core/date/date';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions, FinancePermissions } from '@core/permissions/permissions';
import type { SponsorMoney } from '@data/finance/models/sponsor-money.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsPill } from '@ui/pill/pill';
import { safeHttpResource } from '@util/safe-resource';

/**
 * association_docs#223: the sponsor's money. «ما دفعه» is what they paid in; «ما خرج» is each program's whole spending, from the money of
 * everyone who pays into it, and says so: a program's money is not divided among its sponsors.
 * With `Finance.Transactions.View` or `Beneficiaries.Sponsorships.View`; the amounts are «—» without the first (the API sends nulls).
 */
@Component({
  selector: 'app-sponsor-balance-card',
  imports: [AmsButton, AmsCard, AmsPill, RouterLink],
  template: `
    @if (allowed()) {
      <ams-card heading="أموال الكفيل" data-testid="sponsor-balance-card">
        @if (data.isLoading() && !data.hasValue()) {
          <p class="bal-note">جارٍ التحميل…</p>
        } @else if (data.value(); as d) {
          @if (d.funds.length === 0 && !d.waiting) {
            <p class="bal-note">لم يدفع شيئًا بعد.</p>
          } @else {
            <div class="bal-figs">
              <div><span class="bal-label">ما دفعه</span><span class="bal-value" data-money data-testid="sponsor-paid-in">{{ money(d.paidIn) }}</span></div>
              <div><span class="bal-label">بانتظار الترحيل</span><span class="bal-value" data-money>{{ money(d.waiting) }}</span></div>
              <div><span class="bal-label">آخر دفعة</span><span class="bal-value">{{ d.lastPaidOn ? formatDateOnly(d.lastPaidOn) : '—' }}</span></div>
            </div>
            <ul class="bal-funds">
              @for (f of d.funds; track f.fundId) {
                <li data-testid="sponsor-fund">
                  <strong>
                    {{ f.nameAr }}
                    @if (!f.isActive) {
                      <ams-pill variant="archived">{{ f.isProgram ? 'مغلق' : 'موقوف' }}</ams-pill>
                    }
                  </strong>
                  <span><span class="bal-label">ما دفعه فيه</span> <span class="bal-num" data-money>{{ money(f.paidIn) }}</span></span>
                  @if (f.isProgram) {
                    <span data-testid="sponsor-program-spent"><span class="bal-label">ما خرج من البرنامج كله (مشترك بين كفلائه)</span> <span class="bal-num" data-money>{{ money(f.programSpent) }}</span></span>
                  }
                </li>
              }
            </ul>
            @if (canList()) {
              <a class="bal-link" [routerLink]="['/finance/transactions']" [queryParams]="{ partyType: 'Sponsor', partyId: d.supplierId }" data-testid="sponsor-documents-link">مستنداته في «الحركات»</a>
            }
          }
        } @else {
          <p class="bal-note" role="alert">تعذّر تحميل أموال الكفيل.</p>
          <ams-button size="sm" (click)="data.reload()">إعادة المحاولة</ams-button>
        }
      </ams-card>
    }
  `,
  styles: `
    .bal-figs { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(140px, 100%), 1fr)); gap: var(--s3); }
    .bal-figs > div { display: flex; flex-direction: column; gap: var(--s1); min-width: 0; }
    .bal-label { color: var(--text-3); font-size: var(--fs-sm); }
    .bal-value { color: var(--text-strong); font-family: var(--font-num); overflow-wrap: anywhere; }
    .bal-num { font-family: var(--font-num); white-space: nowrap; }
    .bal-funds { margin: var(--s3) 0 0; padding: 0; list-style: none; display: grid; gap: var(--s3); }
    .bal-funds li { display: grid; gap: var(--s1); min-width: 0; padding-block-start: var(--s3); border-block-start: 1px solid var(--border); overflow-wrap: anywhere; }
    .bal-funds li > span { display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--s1) var(--s3); }
    .bal-link { display: inline-block; margin-top: var(--s3); color: var(--accent-fg); font-weight: 600; }
    .bal-note { margin: 0; color: var(--text-3); }
  `,
})
export class SponsorBalanceCard {
  private readonly permissions = inject(PermissionService);
  protected readonly money = money;
  protected readonly formatDateOnly = formatDateOnly;

  readonly supplierId = input.required<string>();

  protected readonly allowed = computed(() => this.permissions.hasAny([FinancePermissions.Transactions.View, BeneficiariesPermissions.Sponsorships.View]));
  protected readonly canList = computed(() => this.permissions.has(FinancePermissions.Transactions.View));
  protected readonly data = safeHttpResource<SponsorMoney>(() => (this.allowed() ? `/api/finance/sponsors/${this.supplierId()}/money` : undefined));
}
