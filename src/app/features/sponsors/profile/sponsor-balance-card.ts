import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { map, of, switchMap } from 'rxjs';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions, FinancePermissions } from '@core/permissions/permissions';
import type { PartyPocket } from '@data/finance/models/party-account.model';
import { PartyAccountsApiService } from '@data/finance/party-accounts-api.service';
import { safeRxResource } from '@util/safe-resource';
import { AmsCard } from '@ui/card/card';

/**
 * PTY P6: the sponsor page's balance card - his party account by party (`GET /api/finance/party-accounts/by-party`) and
 * its pockets: total, waiting, each pocket, and «كشف الحساب», which opens the statement window on the Finance tab
 * (`/finance/transactions?tab=parties&open=<accountId>&view=statement`; that tab has the same any-of gate, so the link
 * never lands on a refusal). Shown only with Finance.Transactions.View OR Beneficiaries.Sponsorships.View; amounts are
 * «—» without the first (the API sends nulls).
 */
@Component({
  selector: 'app-sponsor-balance-card',
  imports: [AmsCard, RouterLink],
  template: `
    @if (allowed()) {
      <ams-card heading="حساب الكفيل" data-testid="sponsor-balance-card">
        @if (data.isLoading() && !data.hasValue()) {
          <p class="bal-note">جارٍ التحميل…</p>
        } @else if (data.value(); as d) {
          @if (!d.head.id) {
            <p class="bal-note">لا توجد حركة مالية بعد.</p>
          } @else {
            <div class="bal-figs">
              <div><span class="bal-label">الرصيد</span><span class="bal-value" data-money>{{ money(d.head.balance) }}</span></div>
              <div><span class="bal-label">بانتظار الترحيل</span><span class="bal-value" data-money>{{ money(d.head.waiting) }}</span></div>
              <div><span class="bal-label">رقم الحساب</span><span class="bal-value" dir="ltr">{{ d.head.number }}</span></div>
            </div>
            @if (d.pockets.length > 0) {
              <ul class="bal-pockets">
                @for (p of d.pockets; track p.fundId + (p.sponsorshipId ?? '')) {
                  <li><span>{{ p.fundNameAr }} — {{ pocketName(p) }}</span><span data-money>{{ money(p.balance) }}</span></li>
                }
              </ul>
            }
            <a class="bal-link" [routerLink]="['/finance/transactions']" [queryParams]="{ tab: 'parties', open: d.head.id, view: 'statement' }" data-testid="sponsor-statement-link">كشف الحساب</a>
          }
        } @else {
          <p class="bal-note">تعذّر تحميل حساب الكفيل.</p>
        }
      </ams-card>
    }
  `,
  styles: `
    .bal-figs { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(140px, 100%), 1fr)); gap: var(--s3); }
    .bal-figs > div { display: flex; flex-direction: column; gap: var(--s1); min-width: 0; }
    .bal-label { color: var(--text-3); font-size: var(--fs-sm); }
    .bal-value { color: var(--text-strong); font-family: var(--font-num); overflow-wrap: anywhere; }
    .bal-pockets { margin: var(--s3) 0 0; padding: 0; list-style: none; display: grid; gap: var(--s1); }
    .bal-pockets li { display: flex; justify-content: space-between; gap: var(--s3); min-width: 0; }
    .bal-pockets li span:first-child { overflow-wrap: anywhere; }
    .bal-pockets li span:last-child { font-family: var(--font-num); white-space: nowrap; }
    .bal-link { display: inline-block; margin-top: var(--s3); color: var(--accent); font-weight: 600; }
    .bal-note { margin: 0; color: var(--text-3); }
  `,
})
export class SponsorBalanceCard {
  private readonly api = inject(PartyAccountsApiService);
  private readonly permissions = inject(PermissionService);
  protected readonly money = money;

  readonly supplierId = input.required<string>();

  protected readonly allowed = computed(() =>
    this.permissions.hasAny([FinancePermissions.Transactions.View, BeneficiariesPermissions.Sponsorships.View]),
  );

  protected readonly data = safeRxResource({
    params: () => (this.allowed() ? this.supplierId() : undefined),
    stream: ({ params }) =>
      this.api.byParty('Sponsor', params).pipe(
        switchMap((head) =>
          (head.id ? this.api.pockets(head.id) : of([] as PartyPocket[])).pipe(map((pockets) => ({ head, pockets }))),
        ),
      ),
  });

  protected pocketName(p: PartyPocket): string {
    return p.sponsorshipId ? [p.sponsorshipNumber, p.sponsorshipNameAr].filter(Boolean).join(' — ') || '—' : 'رصيد حر';
  }

}
