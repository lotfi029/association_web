import { Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { monthStartCairo, todayCairo } from '@core/date/date';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions, FinancePermissions } from '@core/permissions/permissions';
import { FamilyPaymentsApiService, type FamilyPaymentsPage } from '@data/finance/family-payments-api.service';
import type { FamilyPaymentItem } from '@data/finance/models/family-payment.model';
import { AmsCard } from '@ui/card/card';
import { AmsDate } from '@ui/date/date';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPager } from '@ui/pager/pager';
import { AmsPill, type PillVariant } from '@ui/pill/pill';
import { AmsSegmented, type SegmentOption } from '@ui/segmented/segmented';
import { enumLabel } from '@util/enum-labels';
import { safeRxResource } from '@util/safe-resource';

/** The card is one of many on its page, so it stays short. */
const PAGE_SIZE = 5;

const PERIODS: readonly SegmentOption[] = [
  { value: 'month', label: 'هذا الشهر' },
  { value: 'year', label: 'هذا العام' },
  { value: 'all', label: 'كل المدة' },
];

/** The period's document dates, up to today in Cairo; «كل المدة» sends none. */
function periodDates(period: string): { readonly from?: string; readonly to?: string } {
  if (period === 'all') return {};
  const to = todayCairo();
  return { from: period === 'month' ? monthStartCairo() : `${to.slice(0, 4)}-01-01`, to };
}

/** The status as the finance lists show it: a reversed document is «معكوس», whatever its status. */
function paymentPill(item: FamilyPaymentItem): { readonly variant: PillVariant; readonly label: string } {
  if (item.isReversed) return { variant: 'archived', label: 'معكوس' };
  const variant: PillVariant =
    item.status === 'Approved' ? 'success' : item.status === 'PendingApproval' ? 'warning' : item.status === 'Rejected' ? 'danger' : 'archived';
  return { variant, label: enumLabel('transactionStatus', item.status) };
}

/**
 * The family page's «المالية» card: the money the family received, from the documents that name it (its own share of an
 * order for many families). «قروض» stands alone, because a loan is paid back. A reversed document stays in the list, struck
 * through and not counted. A reader without Finance.Transactions.View sees «—» for every amount, and no links. The period and
 * the page number stay in the card: the address belongs to the lists of the family's tabs.
 */
@Component({
  selector: 'app-family-finance-card',
  imports: [AmsCard, AmsDate, AmsEmpty, AmsLoadError, AmsLoading, AmsPager, AmsPill, AmsSegmented, RouterLink],
  template: `
    @if (allowed()) {
      <ams-card heading="المالية" data-testid="family-finance-card">
        <ams-segmented label="الفترة" [options]="periods" [value]="period()" (valueChange)="period.set($event)" data-testid="family-finance-period" />
        @if (list.error() && !list.isLoading()) {
          <ams-load-error message="تعذّر تحميل ما استلمته الأسرة." [compact]="true" (retried)="list.reload()" />
        } @else if (shown(); as d) {
          <dl class="figs">
            <div><dt>استلمت</dt><dd data-money data-testid="family-finance-received">{{ money(d.payments.received) }}</dd></div>
            <div><dt>قروض</dt><dd data-money data-testid="family-finance-loans">{{ money(d.payments.loans) }}</dd></div>
            <div><dt>آخر حركة</dt><dd data-testid="family-finance-last"><ams-date [value]="d.payments.lastMovementOn" /></dd></div>
          </dl>
          @if (rows().length) {
            <div class="table-wrap">
              <table class="pays ams-cards-phone" [attr.aria-busy]="list.isLoading()" aria-label="المستندات التي استلمت بها الأسرة" data-testid="family-payments">
                <thead>
                  <tr>
                    <th scope="col">المستند</th>
                    <th scope="col">التاريخ</th>
                    <th scope="col">المصدر</th>
                    <th scope="col">الصندوق</th>
                    <th scope="col">المبلغ</th>
                    <th scope="col">الحالة</th>
                  </tr>
                </thead>
                <tbody>
                  @for (r of rows(); track r.item.transactionId) {
                    <tr data-testid="family-payment">
                      <th scope="row">
                        @if (canOpen()) {
                          <a [routerLink]="['/finance/transactions']" [queryParams]="{ open: r.item.transactionId }" dir="ltr" data-testid="family-payment-number">{{ r.item.number }}</a>
                        } @else {
                          <span dir="ltr" data-testid="family-payment-number">{{ r.item.number }}</span>
                        }
                      </th>
                      <td data-label="التاريخ"><ams-date [value]="r.item.date" /></td>
                      <td data-label="المصدر" data-testid="family-payment-source">{{ r.source }}</td>
                      <td data-label="الصندوق">{{ r.item.fundNameAr || '—' }}</td>
                      <td data-label="المبلغ">
                        <span class="amount">
                          <span data-money data-testid="family-payment-amount" [class.is-out]="r.out" [class.is-reversed]="r.out && r.item.isReversed">{{ money(r.item.amount) }}</span>
                          @if (r.out) {
                            <span class="sr-only" data-testid="family-payment-out">{{ r.item.isReversed ? 'معكوس، لا يُحسب في المجموع' : 'لا يُحسب في المجموع' }}</span>
                          }
                        </span>
                      </td>
                      <td data-label="الحالة" data-testid="family-payment-status"><ams-pill [variant]="r.pill.variant">{{ r.pill.label }}</ams-pill></td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <ams-empty [message]="period() === 'all' ? 'لا توجد حركة مالية بعد.' : 'لا توجد حركة مالية في هذه الفترة.'" />
          }
          <ams-pager label="صفحات ما استلمته الأسرة" [showSize]="false" [page]="page()" [pageSize]="pageSize" [totalCount]="d.totalCount" (pageChanged)="page.set($event.page)" />
        } @else {
          <ams-loading [compact]="true" />
        }
      </ams-card>
    }
  `,
  styleUrl: './family-finance-card.scss',
})
export class FamilyFinanceCard {
  private readonly api = inject(FamilyPaymentsApiService);
  private readonly permissions = inject(PermissionService);
  protected readonly money = money;
  protected readonly periods = PERIODS;
  protected readonly pageSize = PAGE_SIZE;

  readonly familyId = input.required<string>();

  /** The route's own any-of, so the card never asks for what would be refused. */
  protected readonly allowed = computed(() =>
    this.permissions.hasAny([FinancePermissions.Transactions.View, BeneficiariesPermissions.Sponsorships.View]),
  );
  protected readonly canOpen = computed(() => this.permissions.has(FinancePermissions.Transactions.View));

  protected readonly period = signal('year');
  private readonly view = computed(() => `${this.familyId()}|${this.period()}`);
  /** 1-based; another family or period starts again at the first page. */
  protected readonly page = linkedSignal<string, number>({ source: this.view, computation: () => 1 });

  protected readonly list = safeRxResource({
    params: () => (this.allowed() ? { id: this.familyId(), query: { ...periodDates(this.period()), page: this.page() - 1, pageSize: PAGE_SIZE } } : undefined),
    stream: ({ params }) => this.api.list(params.id, params.query),
  });

  /** The last page read stays on screen while the next one of the same family and period is on its way. */
  protected readonly shown = linkedSignal<{ readonly view: string; readonly now: FamilyPaymentsPage | undefined }, FamilyPaymentsPage | undefined>({
    source: () => ({ view: this.view(), now: this.list.value() }),
    computation: ({ view, now }, previous) => now ?? (previous?.source.view === view ? previous.value : undefined),
  });
  protected readonly rows = computed(() =>
    (this.shown()?.payments.items ?? []).map((item) => ({
      item,
      source: enumLabel('familyPaymentSource', item.source),
      pill: paymentPill(item),
      /** A figure that is on screen but in no total. */
      out: !item.counted && item.amount !== null,
    })),
  );
}
