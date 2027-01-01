import { Component, computed, inject, signal } from '@angular/core';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import type { LendingDashboard, LendingSummary } from '@data/inventory/models/lending.model';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsButton } from '@ui/button/button';
import { AmsFigureRow, type RowFigure } from '@ui/figure-row/figure-row';
import { AmsListFrame } from '@ui/list-frame/list-frame';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPager } from '@ui/pager/pager';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { todayCairo } from '@util/date';
import { telHref, waHref } from '@util/phone';
import { safeHttpResource } from '@util/safe-resource';
import { totalCount } from '@util/server-paging';
import { lendingAddress } from './lending-address';
import { deviceLines, devicesText, dueText, rowSteps, type RowStep } from './lending-now';
import { LendingReconcile } from './lending-reconcile';
import { warehouseSettled } from './lending-shared';
import { LendingSteps } from './lending-steps';
import { LendingWindow } from './lending-window';

const COLUMNS: readonly TableColumn[] = [
  { key: 'family', label: 'الأسرة', stackRole: 'main' },
  { key: 'devices', label: 'الأجهزة', stackRole: 'wide', drops: 1 },
  { key: 'due', label: 'الموعد' },
  { key: 'receiver', label: 'المستلم' },
  { key: 'action', label: 'الإجراء', stackRole: 'action' },
];

/**
 * «المطلوب الآن» of lending (association_docs#243, tab `dash`): one list of the loans that ask for something, the most urgent first - late,
 * due soon, open for long. `GET /api/inventory/lendings?due=now` (`Inventory.Lending.View`) says which, orders and pages them; the seven figures above
 * are `GET …/lendings/dashboard`. A row opens the loan (`?open=`), calls its receiver, and has the two forms a call ends with, for
 * `Inventory.Lending.Manage`.
 */
@Component({
  selector: 'app-lending-now',
  imports: [AmsButton, AmsCellTemplateDirective, AmsFigureRow, AmsListFrame, AmsPageFrame, AmsPager, AmsTable, LendingReconcile, LendingSteps, LendingWindow],
  template: `
    <ams-page-frame>
      <ams-list-frame
        heading="المطلوب الآن"
        testId="lnd-now"
        [figuresLast]="true"
        [loading]="!settled() || !paging.sizeReady() || loans.isLoading()"
        [failed]="!!loans.error()"
        [rowCount]="rows().length"
        errorMessage="تعذّر تحميل الإعارات المطلوبة."
        emptyTitle="لا إعارة متأخرة ولا قريبة الموعد ولا مفتوحة منذ مدة طويلة."
        (retried)="loans.reload()"
        (fitRows)="paging.fitTo($event)"
      >
        @if (canReconcile()) {
          <ams-button listActions (click)="reconcileOpen.set(true)" data-testid="lnd-reconcile-open">مطابقة الأرصدة</ams-button>
        }
        <ams-figure-row listFigures label="أرقام الإعارة" [figures]="figures()" data-testid="lnd-figures" />
        <ams-table label="المطلوب الآن" [asList]="true" [stack]="true" [customizable]="false" [columns]="columns" [rows]="rows()" [rowId]="rowId" [cellText]="cellText" (rowClicked)="open.show($event.id)">
          <ng-template amsCellTemplate="family" let-row>
            <strong class="ams-row__name" [title]="row.familyNameAr ?? '—'">{{ row.familyNameAr ?? '—' }}</strong>
            <span class="ams-row__sub">
              @if (row.memberNameAr) {
                {{ row.memberNameAr }} ·
              }
              <bdi dir="ltr">{{ row.number }}</bdi>
            </span>
          </ng-template>
          <ng-template amsCellTemplate="devices" let-row>
            @let devices = deviceLines(row);
            <span class="ams-cell" [title]="devicesText(row)">{{ devices.names }}</span>
            @if (devices.count) {
              <span class="ams-row__sub">{{ devices.count }}</span>
            }
          </ng-template>
          <ng-template amsCellTemplate="due" let-row>
            <span class="due" [class.due--late]="row.isOverdue">{{ dueText(row, today) }}</span>
          </ng-template>
          <ng-template amsCellTemplate="receiver" let-row>
            <span class="ams-cell" [title]="row.receiverName">{{ row.receiverName }}</span>
            @if (phoneOf(row); as phone) {
              <span class="ams-row__sub ams-row__sub--whole">
                {{ phone.family ? 'هاتف الأسرة ' : '' }}<a class="tel" dir="ltr" [href]="telHref(phone.number)" [attr.aria-label]="'اتصال ' + phone.number">{{ phone.number }}</a>
                @if (waHref(phone.number); as wa) {
                  <a class="tel wa" [href]="wa" target="_blank" rel="noopener">واتساب</a>
                }
              </span>
            } @else {
              <span class="ams-row__sub">لا يوجد رقم</span>
            }
          </ng-template>
          <ng-template amsCellTemplate="action" let-row>
            @for (s of steps(row); track s.step) {
              <ams-button size="sm" (click)="forms.start(s.step, row.id)" [attr.data-testid]="'lnd-now-' + s.step">{{ s.label }}</ams-button>
            }
          </ng-template>
        </ams-table>
        <ams-pager listPager [page]="paging.page()" [pageSize]="paging.pageSize()" [totalCount]="total()" [fitSize]="paging.fitSize()" [fitting]="paging.fitting()" (pageChanged)="paging.changed($event)" />
      </ams-list-frame>
    </ams-page-frame>
    <app-lending-window [lendingId]="open.id()" [tab]="open.tab()" [step]="open.step()" (stepOpened)="open.stepOpened()" (tabChange)="open.moveTo($event)" (closed)="open.close()" (changed)="reload()" />
    <app-lending-steps #forms (done)="reload()" />
    <app-lending-reconcile [(open)]="reconcileOpen" />
  `,
  styleUrl: './lending-list.scss',
})
export class LendingNowTab {
  private readonly scope = inject(ScopeStore);
  private readonly permissions = inject(PermissionService);
  /** The loan open in its window, in the address. */
  protected readonly open = lendingAddress();
  protected readonly canReconcile = computed(() => this.permissions.has(InventoryPermissions.Stock.View));
  protected readonly reconcileOpen = signal(false);
  protected readonly columns = COLUMNS;
  protected readonly deviceLines = deviceLines;
  protected readonly devicesText = devicesText;
  protected readonly dueText = dueText;
  protected readonly telHref = telHref;
  protected readonly waHref = waHref;
  protected readonly today = todayCairo();

  protected readonly settled = warehouseSettled();
  protected readonly paging: PagingQuery = new PagingQuery(() => this.scope.selectedWarehouseId(), { ready: this.settled, total: () => this.total(), fit: true });
  private readonly warehouse = computed((): Record<string, string> => {
    const warehouseId = this.scope.selectedWarehouseId();
    return warehouseId ? { warehouseId } : {};
  });
  protected readonly loans = safeHttpResource<readonly LendingSummary[]>(() =>
    this.settled() && this.paging.sizeReady() ? { url: '/api/inventory/lendings', params: { due: 'now', ...this.warehouse(), ...this.paging.params() } } : undefined,
  );
  protected readonly rows = computed(() => this.loans.value() ?? []);
  protected readonly total = computed<number>(() => totalCount(this.loans.headers(), this.rows().length));

  private readonly dashboard = safeHttpResource<LendingDashboard>(() => (this.settled() ? { url: '/api/inventory/lendings/dashboard', params: this.warehouse() } : undefined));
  /** The first three count the loans of the list; the others devices, and requests. */
  protected readonly figures = computed((): readonly RowFigure[] => {
    const d = this.dashboard.value();
    return [
      { key: 'late', label: 'متأخرة', value: d?.overdueLoans ?? null, tone: 'danger' },
      { key: 'soon', label: 'قرب الموعد', value: d?.dueSoonLoans ?? null, tone: 'warning' },
      { key: 'long', label: 'مفتوحة منذ مدة طويلة', value: d?.openFollowUpLoans ?? null, tone: 'warning' },
      { key: 'out', label: 'لدى الأسر', value: d?.onLoan ?? null },
      { key: 'available', label: 'متاحة', value: d?.available ?? null },
      { key: 'maintenance', label: 'في الصيانة', value: d?.underMaintenance ?? null },
      { key: 'retirement', label: 'طلبات تكهين', value: d?.pendingRetirementRequests ?? null },
    ];
  });

  private readonly canManage = computed(() => this.permissions.has(InventoryPermissions.Lending.Manage));
  protected steps(row: LendingSummary): readonly RowStep[] {
    return rowSteps(row, this.canManage());
  }
  protected reload(): void {
    this.loans.reload();
    this.dashboard.reload();
  }

  /** Who to call: the receiver, or the family when the receiver left no number that can be dialled. */
  protected phoneOf(row: LendingSummary): { readonly number: string; readonly family: boolean } | null {
    if (row.receiverPhone && telHref(row.receiverPhone)) return { number: row.receiverPhone, family: false };
    return row.familyPhone && telHref(row.familyPhone) ? { number: row.familyPhone, family: true } : null;
  }

  protected readonly rowId = (row: LendingSummary): string => row.id;
  protected readonly cellText = (): string => ''; // every column has its own template
}
