import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom, forkJoin, map } from 'rxjs';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import type { SpnOrderStatus, SpnOrderSummary, SpnPaymentItem } from '@data/sponsors/models/spn.model';
import { AmsButton } from '@ui/button/button';
import { AmsDate } from '@ui/date/date';
import { AmsPill } from '@ui/pill/pill';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { SpnDueTab } from './orders/spn-due-tab';
import { SpnConfirmWindow } from './payments/spn-confirm-window';
import { SpnSponsorshipForm } from './sponsorships/spn-sponsorship-form';
import { SpnSponsorshipWindow } from './sponsorships/spn-sponsorship-window';
import { orderStatusVariant, spnLabel } from './spn-shared';

/** How many rows a card shows before «عرض الكل» takes over. */
const CARD_ROWS = 10;
/** An order that still asks for something: to be executed, or its lines to be confirmed as delivered. */
const OPEN_ORDER_STATUSES: readonly SpnOrderStatus[] = ['Prepared', 'Approved', 'Executed'];

/**
 * BRD «المطلوب الآن» (the first tab of «الكفالات»): what the sponsorships ask for today, in three cards -
 * the sponsorships whose payout is due (up to today; an order is prepared from the picked rows, as on «المستحقات القادمة»),
 * the sponsors' payments waiting to be confirmed, and the disbursement orders not finished yet. Every card reads the
 * engine's own lists (`/api/spn/due`, `/payments`, `/orders`) and every action is the one its full screen has.
 */
@Component({
  selector: 'app-spn-now-tab',
  imports: [RouterLink, AmsButton, AmsDate, AmsPill, SpnConfirmWindow, SpnDueTab, SpnSponsorshipForm, SpnSponsorshipWindow],
  template: `
    <app-spn-due-tab [now]="true" (sponsorshipPicked)="openId.set($event)" />

    <section class="now-card" data-testid="spn-now-payments">
      <div class="now-card__head">
        <h2>مبالغ من الكفلاء تنتظر التأكيد</h2>
        <a class="linkbtn" routerLink="/sponsorships" [queryParams]="{ tab: 'payments' }">كل الدفعات</a>
      </div>
      @if (pending.value(); as p) {
        @if (p.items.length) {
          <div class="table-wrap">
            <table class="now-table">
              <thead><tr><th scope="col">الكفيل</th><th scope="col">الكفالة</th><th scope="col">المبلغ</th><th scope="col">دُفع في</th><th scope="col"><span class="sr-only">الإجراء</span></th></tr></thead>
              <tbody>
                @for (row of p.items; track row.id) {
                  <tr>
                    <th scope="row" class="now-who">{{ row.supplierNameAr ?? '—' }}</th>
                    <td><button type="button" class="now-name" (click)="openId.set(row.sponsorshipId)">{{ row.sponsorshipNameAr }}</button></td>
                    <td class="num">{{ money(row.amount) }}</td>
                    <td><ams-date [value]="row.paidOn" /></td>
                    <td class="actions">
                      @if (canRecord()) {
                        <ams-button variant="secondary" size="sm" (click)="confirming.set(row)" data-testid="spn-now-confirm">تأكيد الاستلام</ams-button>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          @if (p.totalCount > p.items.length) {
            <p class="muted">يظهر أول {{ p.items.length }} من {{ p.totalCount }}. <a class="linkbtn" routerLink="/sponsorships" [queryParams]="{ tab: 'payments' }">عرض الكل</a></p>
          }
        } @else {
          <p class="muted">لا مبالغ تنتظر التأكيد.</p>
        }
      } @else if (pending.error()) {
        <p class="error" role="alert">تعذّر تحميل الدفعات. <button class="linkbtn" (click)="pending.reload()">إعادة المحاولة</button></p>
      } @else {
        <p class="muted">جارٍ التحميل…</p>
      }
    </section>

    <section class="now-card" data-testid="spn-now-orders">
      <div class="now-card__head">
        <h2>أوامر صرف لم تكتمل</h2>
        <a class="linkbtn" routerLink="/sponsorships" [queryParams]="{ tab: 'orders' }">كل أوامر الصرف</a>
      </div>
      @if (orders.value(); as o) {
        @if (o.items.length) {
          <div class="table-wrap">
            <table class="now-table">
              <thead><tr><th scope="col">الأمر</th><th scope="col">الكفالة</th><th scope="col">المبلغ</th><th scope="col">الحالة</th></tr></thead>
              <tbody>
                @for (row of o.items; track row.id) {
                  <tr>
                    <th scope="row"><a class="linkbtn" routerLink="/sponsorships" [queryParams]="{ tab: 'orders', open: row.id }" dir="ltr" data-testid="spn-now-order">{{ row.number }}</a></th>
                    <td><button type="button" class="now-name" (click)="openId.set(row.sponsorshipId)">{{ row.sponsorshipNameAr }}</button></td>
                    <td class="num">{{ money(row.total) }}</td>
                    <td><ams-pill [variant]="orderVariant(row.status)">{{ label('spnOrderStatus', row.status) }}</ams-pill></td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          @if (o.totalCount > o.items.length) {
            <p class="muted">يظهر أول {{ o.items.length }} من {{ o.totalCount }}. <a class="linkbtn" routerLink="/sponsorships" [queryParams]="{ tab: 'orders' }">عرض الكل</a></p>
          }
        } @else {
          <p class="muted">لا أوامر صرف مفتوحة.</p>
        }
      } @else if (orders.error()) {
        <p class="error" role="alert">تعذّر تحميل أوامر الصرف. <button class="linkbtn" (click)="orders.reload()">إعادة المحاولة</button></p>
      } @else {
        <p class="muted">جارٍ التحميل…</p>
      }
    </section>

    <app-spn-confirm-window [paymentId]="confirming()?.id ?? null" [amount]="confirming()?.amount ?? null" [sponsorNameAr]="confirming()?.supplierNameAr ?? null" (closed)="confirming.set(null)" (confirmed)="onConfirmed()" />
    <app-spn-sponsorship-window [open]="!!openId()" (openChange)="!$event && openId.set(null)" [sponsorshipId]="openId()" (changed)="reload()" (edit)="edit($event)" />
    <app-spn-sponsorship-form [(open)]="formOpen" [sponsorshipId]="formId()" (saved)="reload()" />
  `,
  styleUrl: './spn.scss',
})
export class SpnNowTab {
  private readonly api = inject(SpnApiService);
  private readonly permissions = inject(PermissionService);
  private readonly toast = inject(ToastBus);
  protected readonly money = money;
  protected readonly label = spnLabel;
  protected readonly orderVariant = orderStatusVariant;
  protected readonly canRecord = computed(() => this.permissions.has(BeneficiariesPermissions.SponsorPayments.Record));

  protected readonly pending = safeRxResource({
    params: () => ({}),
    stream: () => this.api.payments({ status: 'Pending', page: 0, pageSize: CARD_ROWS }),
  });

  /** One read per open status (the list filters by one status), newest first, cut to the card's size. */
  protected readonly orders = safeRxResource({
    params: () => ({}),
    stream: () =>
      forkJoin(OPEN_ORDER_STATUSES.map((status) => this.api.orders({ status, page: 0, pageSize: CARD_ROWS }))).pipe(
        map((pages) => ({
          items: pages
            .flatMap((p): readonly SpnOrderSummary[] => p.items)
            .sort((a, b) => b.createdAtUtc.localeCompare(a.createdAtUtc))
            .slice(0, CARD_ROWS),
          totalCount: pages.reduce((sum, p) => sum + p.totalCount, 0),
        })),
      ),
  });

  /** The sponsorship opened in its window from a card (not `?open=`: that belongs to «كل الكفالات»). */
  protected readonly openId = signal<string | null>(null);
  protected readonly formOpen = signal(false);
  protected readonly formId = signal<string | null>(null);
  protected readonly confirming = signal<SpnPaymentItem | null>(null);

  protected edit(id: string): void {
    this.formId.set(id);
    this.formOpen.set(true);
  }

  private readonly dueCard = viewChild(SpnDueTab);

  /** A change made in the sponsorship window (a payment confirmed, an assignment ended) may move every card. */
  protected reload(): void {
    this.dueCard()?.reload();
    this.pending.reload();
    this.orders.reload();
  }

  /** After a confirm, re-read that payment and say whether its income was posted or waits in Finance (as «الدفعات» does). */
  protected async onConfirmed(): Promise<void> {
    const row = this.confirming();
    this.confirming.set(null);
    this.pending.reload();
    if (!row) return;
    let state: string | null | undefined;
    try {
      const page = await firstValueFrom(this.api.payments({ sponsorshipId: row.sponsorshipId, page: 0, pageSize: 500 }));
      state = page.items.find((p) => p.id === row.id)?.financeState;
    } catch {
      state = null;
    }
    this.toast.show(state === 'Posted' ? 'أُكّدت الدفعة ورُحّلت.' : 'أُكّدت الدفعة — بانتظار الترحيل في المالية.', 'success');
  }
}
