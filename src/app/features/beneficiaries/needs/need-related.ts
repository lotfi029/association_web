import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { money, qty } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import type { NeedDto, NeedTurn } from '@data/beneficiaries/models/need.model';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import { AccountsApiService } from '@data/finance/accounts-api.service';
import { AmsPill } from '@ui/pill/pill';
import { safeRxResource } from '@util/safe-resource';
import { needState } from './need-rules';

const SHOWN = 6;
const ORDER: readonly NeedTurn[] = ['Now', 'Step', 'Other', 'Done'];

/**
 * The side of a need's page: the account balances of a money need still to be paid (`Finance.Accounts.View`), and the
 * family's other needs, what can be done now first, each a link to its own page.
 */
@Component({
  selector: 'app-need-related',
  imports: [AmsPill, RouterLink],
  template: `
    @if (balances().length) {
      <section aria-label="الأرصدة" data-testid="need-balances">
        <h2 class="need-h">الأرصدة</h2>
        @for (a of balances(); track a.id) {
          <p class="line">
            <span>{{ a.nameAr }}</span> <bdi>{{ amount(a.balance) }}</bdi>
          </p>
        }
      </section>
    }
    @if (showsFamily()) {
      <section aria-label="احتياجات الأسرة الأخرى" data-testid="need-siblings">
        <h2 class="need-h">احتياجات الأسرة الأخرى</h2>
        @if (family.error()) {
          <p class="muted" role="alert">تعذّر تحميل احتياجات الأسرة.</p>
        } @else if (family.hasValue()) {
          @for (n of others(); track n.id) {
            <p class="line">
              <a [routerLink]="['/beneficiaries/needs', n.id]">{{ what(n) }}</a>
              @let state = stateOf(n);
              <ams-pill [variant]="state.tone">{{ state.label }}</ams-pill>
            </p>
          } @empty {
            <p class="muted">لا توجد.</p>
          }
        }
        <a [routerLink]="['/beneficiaries', need().familyId, 'needs']" data-testid="need-family-file">فتح ملف الأسرة</a>
      </section>
    }
  `,
  styleUrl: './needs.scss',
  styles: `
    .line {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: var(--s2);
      margin: 0;
      padding: var(--s2) 0;
      border-bottom: 1px solid var(--border);

      /* The name keeps the most of the line; a long state is cut in its pill. */
      > a {
        flex: 1;
        min-width: 60%;
        overflow-wrap: anywhere;
      }
    }
  `,
})
export class NeedRelated {
  private readonly api = inject(NeedsApiService);
  private readonly accountsApi = inject(AccountsApiService);
  private readonly permissions = inject(PermissionService);

  readonly need = input.required<NeedDto>();
  readonly showsFamily = input(false);

  protected readonly family = safeRxResource({
    params: () => (this.showsFamily() ? this.need().familyId : undefined),
    stream: ({ params }) => this.api.familyNeeds(params),
  });
  protected readonly others = computed(() =>
    (this.family.hasValue() ? this.family.value() : [])
      .filter((n) => n.id !== this.need().id)
      .sort((a, b) => ORDER.indexOf(a.turn) - ORDER.indexOf(b.turn))
      .slice(0, SHOWN),
  );

  private readonly accounts = safeRxResource({
    params: () => (this.need().kind === 'Finance' && this.need().status === 'Draft' && this.permissions.has(FinancePermissions.Accounts.View) ? true : undefined),
    stream: () => this.accountsApi.list({ activeOnly: true }),
  });
  /** The need's own account first, then the fullest. */
  protected readonly balances = computed(() => {
    const own = this.need().accountId;
    return [...(this.accounts.hasValue() ? this.accounts.value() : [])].sort((a, b) => Number(b.id === own) - Number(a.id === own) || b.balance - a.balance).slice(0, SHOWN);
  });

  protected readonly stateOf = needState;
  protected amount(v: number): string {
    return money(v);
  }
  protected what(n: NeedDto): string {
    return n.kind === 'Finance' ? `${n.categoryAr} · ${money(n.amount)}` : `${n.itemNameAr ?? n.categoryAr} · ${qty(n.quantity, n.unitNameAr)}`;
  }
}
