import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom, forkJoin, map } from 'rxjs';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import type { SpnOrderStatus, SpnOrderSummary, SpnPaymentItem } from '@data/sponsors/models/spn.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsOpener } from '@ui/opener/opener';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable } from '@ui/table/table';
import { formatDateOnly } from '@util/date';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { SpnDueTab } from './orders/spn-due-tab';
import { SpnConfirmWindow } from './payments/spn-confirm-window';
import { SpnSponsorshipForm } from './sponsorships/spn-sponsorship-form';
import { SpnSponsorshipWindow } from './sponsorships/spn-sponsorship-window';
import { CARD_ROWS } from './spn-now';
import { orderStatusVariant, spnLabel } from './spn-shared';
import { spnTable } from './spn-table';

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
  imports: [RouterLink, AmsButton, AmsCard, AmsCellTemplateDirective, AmsLoadError, AmsLoading, AmsOpener, AmsPageFrame, AmsPill, AmsTable, SpnConfirmWindow, SpnDueTab, SpnSponsorshipForm, SpnSponsorshipWindow],
  template: `
    <ams-page-frame [sectionRows]="cardRows">
      <app-spn-due-tab [now]="true" [shownRows]="shown()" (sponsorshipPicked)="openId.set($event)" />

      <div class="ams-cards">
        <ams-card heading="مبالغ من الكفلاء تنتظر التأكيد" data-testid="spn-now-payments">
          <a amsCardActions class="now-all" routerLink="/sponsorships" [queryParams]="{ tab: 'payments' }">كل الدفعات</a>
          @if (pending.value(); as l) {
            @if (l.items.length) {
              <div class="ams-table-list" frameRows>
                <ams-table label="مبالغ من الكفلاء تنتظر التأكيد" [stack]="true" [customizable]="false" [interactiveRows]="false" [columns]="paymentTable.columns" [rows]="l.items" [rowId]="rowId" [cellText]="paymentTable.cellText">
                  <ng-template amsCellTemplate="sponsor" let-row><span class="ams-row__name" [title]="row.supplierNameAr ?? ''">{{ row.supplierNameAr ?? '—' }}</span></ng-template>
                  <ng-template amsCellTemplate="sponsorship" let-row>
                    <ams-opener look="name" [hover]="row.sponsorshipNameAr" (click)="openId.set(row.sponsorshipId)">{{ row.sponsorshipNameAr }}</ams-opener>
                  </ng-template>
                  <ng-template amsCellTemplate="actions" let-row>
                    @if (canRecord()) {
                      <ams-button variant="secondary" size="sm" (click)="confirming.set(row)" data-testid="spn-now-confirm">تأكيد الاستلام</ams-button>
                    }
                  </ng-template>
                </ams-table>
              </div>
              @if (l.totalCount > shown()) {
                <p class="muted under">يظهر أول {{ least(l.items.length, shown()) }} من {{ l.totalCount }}. <a class="now-all" routerLink="/sponsorships" [queryParams]="{ tab: 'payments' }">عرض الكل</a></p>
              }
            } @else {
              <p class="muted">لا مبالغ تنتظر التأكيد.</p>
            }
          } @else if (pending.error()) {
            <ams-load-error [compact]="true" message="تعذّر تحميل الدفعات." (retried)="pending.reload()" />
          } @else {
            <ams-loading [rows]="3" [rowHeight]="56" />
          }
        </ams-card>

        <ams-card heading="أوامر صرف لم تكتمل" data-testid="spn-now-orders">
          <a amsCardActions class="now-all" routerLink="/sponsorships" [queryParams]="{ tab: 'orders' }">كل أوامر الصرف</a>
          @if (orders.value(); as l) {
            @if (l.items.length) {
              <div class="ams-table-list" frameRows>
                <ams-table label="أوامر صرف لم تكتمل" [stack]="true" [customizable]="false" [interactiveRows]="false" [columns]="orderTable.columns" [rows]="l.items" [rowId]="rowId" [cellText]="orderTable.cellText">
                  <ng-template amsCellTemplate="number" let-row><a class="now-all" routerLink="/sponsorships" [queryParams]="{ tab: 'orders', open: row.id }" dir="ltr" data-testid="spn-now-order">{{ row.number }}</a></ng-template>
                  <ng-template amsCellTemplate="sponsorship" let-row>
                    <ams-opener look="name" [hover]="row.sponsorshipNameAr" (click)="openId.set(row.sponsorshipId)">{{ row.sponsorshipNameAr }}</ams-opener>
                  </ng-template>
                  <ng-template amsCellTemplate="status" let-row><ams-pill [variant]="orderVariant(row.status)">{{ label('spnOrderStatus', row.status) }}</ams-pill></ng-template>
                </ams-table>
              </div>
              @if (l.totalCount > shown()) {
                <p class="muted under">يظهر أول {{ least(l.items.length, shown()) }} من {{ l.totalCount }}. <a class="now-all" routerLink="/sponsorships" [queryParams]="{ tab: 'orders' }">عرض الكل</a></p>
              }
            } @else {
              <p class="muted">لا أوامر صرف مفتوحة.</p>
            }
          } @else if (orders.error()) {
            <ams-load-error [compact]="true" message="تعذّر تحميل أوامر الصرف." (retried)="orders.reload()" />
          } @else {
            <ams-loading [rows]="3" [rowHeight]="56" />
          }
        </ams-card>
      </div>
    </ams-page-frame>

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
  protected readonly cardRows = CARD_ROWS;
  protected readonly least = Math.min;
  private readonly frame = viewChild(AmsPageFrame);
  /** How many rows of each card are in sight. */
  protected readonly shown = computed(() => this.frame()?.shownRows() ?? CARD_ROWS);
  protected readonly label = spnLabel;
  protected readonly orderVariant = orderStatusVariant;
  protected readonly canRecord = computed(() => this.permissions.has(BeneficiariesPermissions.SponsorPayments.Record));

  protected readonly pending = safeRxResource({
    params: () => ({}),
    stream: () => this.api.payments({ status: 'Pending', page: 0, pageSize: CARD_ROWS }),
  });

  protected readonly rowId = (r: { readonly id: string }): string => r.id;
  protected readonly paymentTable = spnTable<SpnPaymentItem>([
    { key: 'sponsor', label: 'الكفيل', stackRole: 'main', rowHeader: true, text: (r) => r.supplierNameAr ?? '—' },
    { key: 'sponsorship', label: 'الكفالة', text: (r) => r.sponsorshipNameAr },
    { key: 'amount', label: 'المبلغ', numeric: true, stackRole: 'end', text: (r) => money(r.amount) },
    { key: 'paidOn', label: 'دُفع في', text: (r) => formatDateOnly(r.paidOn) },
    { key: 'actions', label: 'الإجراء', stackRole: 'action', text: () => '' },
  ]);
  protected readonly orderTable = spnTable<SpnOrderSummary>([
    { key: 'number', label: 'الأمر', stackRole: 'end', rowHeader: true, text: (r) => r.number },
    { key: 'sponsorship', label: 'الكفالة', stackRole: 'main', text: (r) => r.sponsorshipNameAr },
    { key: 'total', label: 'المبلغ', numeric: true, text: (r) => money(r.total) },
    { key: 'status', label: 'الحالة', text: (r) => spnLabel('spnOrderStatus', r.status) },
  ]);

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
