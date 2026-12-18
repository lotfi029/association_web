import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { map, of, switchMap } from 'rxjs';
import { formatDateOnly, todayCairo } from '@core/date/date';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions, FinancePermissions } from '@core/permissions/permissions';
import { PartyAccountsApiService } from '@data/finance/party-accounts-api.service';
import { safeRxResource } from '@util/safe-resource';
import { AmsCard } from '@ui/card/card';

/**
 * PTY P6: the family page's «المالية» card - its party account (`by-party`): «استلم هذا العام» (the Received rows of the
 * statement since 1 January; a reader without Finance.Transactions.View gets «—»), the last movement, and «كشف الحساب»,
 * which opens the statement window on the Finance tab (same any-of gate as this card, so never a refusal).
 */
@Component({
  selector: 'app-family-finance-card',
  imports: [AmsCard, RouterLink],
  template: `
    @if (allowed()) {
      <ams-card heading="المالية" data-testid="family-finance-card">
        @if (data.isLoading() && !data.hasValue()) {
          <p class="fam-note">جارٍ التحميل…</p>
        } @else if (data.value(); as d) {
          @if (!d.id) {
            <p class="fam-note">لا توجد حركة مالية بعد.</p>
          } @else {
            <div class="fam-figs">
              <div><span class="fam-label">استلم هذا العام</span><span class="fam-value" data-money>{{ d.receivedLabel }}</span></div>
              <div><span class="fam-label">آخر حركة</span><span class="fam-value">{{ date(d.lastMovementOn) }}</span></div>
              <div><span class="fam-label">رقم الحساب</span><span class="fam-value" dir="ltr">{{ d.number }}</span></div>
            </div>
            <a class="fam-link" [routerLink]="['/finance/transactions']" [queryParams]="{ tab: 'parties', open: d.id, view: 'statement' }" data-testid="family-statement-link">كشف الحساب</a>
          }
        } @else {
          <p class="fam-note">تعذّر تحميل الحساب.</p>
        }
      </ams-card>
    }
  `,
  styles: `
    .fam-figs { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(140px, 100%), 1fr)); gap: var(--s3); }
    .fam-figs > div { display: flex; flex-direction: column; gap: var(--s1); min-width: 0; }
    .fam-label { color: var(--text-3); font-size: var(--fs-sm); }
    .fam-value { color: var(--text-strong); font-family: var(--font-num); overflow-wrap: anywhere; }
    .fam-link { display: inline-block; margin-top: var(--s3); color: var(--accent); font-weight: 600; }
    .fam-note { margin: 0; color: var(--text-3); }
  `,
})
export class FamilyFinanceCard {
  private readonly api = inject(PartyAccountsApiService);
  private readonly permissions = inject(PermissionService);
  protected readonly date = formatDateOnly;

  readonly familyId = input.required<string>();

  protected readonly allowed = computed(() =>
    this.permissions.hasAny([FinancePermissions.Transactions.View, BeneficiariesPermissions.Sponsorships.View]),
  );

  protected readonly data = safeRxResource({
    params: () => (this.allowed() ? this.familyId() : undefined),
    stream: ({ params }) =>
      this.api.byParty('Family', params).pipe(
        switchMap((head) => {
          if (!head.id) return of({ id: null, number: null, lastMovementOn: null, receivedLabel: '—' });
          const today = todayCairo();
          return this.api.statement(head.id, { from: `${today.slice(0, 4)}-01-01`, to: today }).pipe(
            map((s) => {
              const rows = s.rows.filter((r) => r.kind === 'Received' && r.direction === 'In');
              const amounts = rows.map((r) => r.in);
              const hidden = amounts.some((a) => a === null) || s.opening === null;
              return {
                id: head.id,
                number: head.number,
                lastMovementOn: head.lastMovementOn,
                receivedLabel: hidden ? '—' : money(amounts.reduce<number>((a, v) => a + (v ?? 0), 0)),
              };
            }),
          );
        }),
      ),
  });
}
