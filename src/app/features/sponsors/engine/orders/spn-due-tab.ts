import { Component, computed, inject, input, output, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import type { SpnDueRow } from '@data/sponsors/models/spn.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsFitRows } from '@ui/fit-rows/fit-rows';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsCellTemplateDirective, type TableColumn } from '@ui/table/table';
import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsKpiRow, type KpiItem } from '@ui/kpi-row/kpi-row';
import { AmsPill } from '@ui/pill/pill';
import { addDays, formatDateOnly, inclusiveDayCount, todayCairo } from '@util/date';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { SpnLookupPicker, type SpnSearch } from '../spn-lookup-picker';
import { fundingVariant, httpError, options, recipientText, spnLabel } from '../spn-shared';

const keyOf = (r: SpnDueRow): string => `${r.assignmentId}|${r.day}`;

/** «متأخرة 3 أيام»: how many days a due row is past its day (0 = today). */
export function lateDaysText(days: number): string {
  if (days <= 0) return 'اليوم';
  if (days === 1) return 'متأخرة يومًا واحدًا';
  if (days === 2) return 'متأخرة يومين';
  return days <= 10 ? `متأخرة ${days} أيام` : `متأخرة ${days} يومًا`;
}

/**
 * SPN «المستحق» (`GET /api/spn/due`): what the sponsorships owe their beneficiaries in a date range, with who funds each row.
 * Picking rows of ONE sponsorship and ONE kind prepares a disbursement order (`POST /api/spn/orders`). A held row can't be picked.
 * BRD: with `now` it is the «كفالات حان صرفها» card of «المطلوب الآن» - everything due up to today, no filters, the
 * sponsorship's name opening its window (`sponsorshipPicked`); the order is prepared the same way.
 */
@Component({
  selector: 'app-spn-due-tab',
  imports: [AmsButton, AmsCard, AmsCellTemplateDirective, AmsDateRange, AmsDialog, AmsEmpty, AmsField, AmsFitRows, AmsKpiRow, AmsPagedTable, AmsPill, SpnLookupPicker],
  template: `
    @if (!now() && due.value()) {
      <ams-kpi-row [items]="kpis()" label="ملخص المستحق" />
    }
    <ams-card class="board" [flush]="true" [heading]="now() ? 'كفالات حان صرفها' : ''" [attr.data-testid]="now() ? 'spn-now-due' : null">
      @if (!now()) {
      <div class="toolbar">
        <app-spn-lookup-picker label="الكفالة" [search]="sponsorshipSearch" [(value)]="sponsorshipId" [(selectedLabel)]="sponsorshipLabel" />
        <ams-field kind="select" label="الصندوق" [options]="fundOptions()" [(value)]="fundId" />
        <ams-date-range fromLabel="من تاريخ" toLabel="إلى تاريخ" [(from)]="from" [(to)]="to" />
        <ams-field kind="select" label="النوع" [options]="kindOptions" [(value)]="kind" />
      </div>
      }
      @if (canPrepare() && (due.value()?.rows?.length ?? 0) > 0) {
        <div class="toolbar">
          <span class="muted" data-testid="spn-due-selected">المحدد: {{ selected().size }} — {{ money(selectedTotal()) }}</span>
          <span class="spacer"></span>
          <ams-button variant="primary" [disabled]="!selected().size" (click)="openOrder()" data-testid="spn-due-order">إعداد أمر صرف</ams-button>
        </div>
      }

      <div class="rows" amsFitRows [rowHeight]="56" [reserve]="210" (fitRows)="fitSize.set($event)">
        @if (due.value(); as d) {
          @if (d.rows.length) {
            <ams-paged-table
              data-testid="spn-due"
              label="المستحق"
              [stack]="true"
              [customizable]="false"
              [interactiveRows]="false"
              [columns]="columns()"
              [rows]="page().rows"
              [page]="paging.page()"
              [pageSize]="paging.pageSize()"
              [fitSize]="paging.fitSize()"
              [fitting]="paging.fitting()"
              [totalCount]="page().totalCount"
              (pageChanged)="paging.changed($event)"
              [rowId]="keyOf"
              [cellText]="cellText"
            >
              <ng-template amsCellTemplate="pick" let-row>
                @if (row.funding !== 'Held') {
                  <input type="checkbox" class="ams-checkbox" [checked]="selected().has(keyOf(row))" [disabled]="!pickable(row)" (change)="toggle(row, $any($event.target).checked)" [attr.aria-label]="'اختيار ' + row.needNumber" />
                }
              </ng-template>
              <ng-template amsCellTemplate="sponsorship" let-row><span dir="ltr">{{ row.sponsorshipNumber }}</span></ng-template>
              <ng-template amsCellTemplate="name" let-row>
                <button type="button" class="now-name" (click)="sponsorshipPicked.emit(row.sponsorshipId)" data-testid="spn-now-open">{{ row.sponsorshipNameAr }}</button>
              </ng-template>
              <ng-template amsCellTemplate="when" let-row>
                <span [class.late-value]="lateDays(row) > 0">{{ whenText(row) }}</span>
              </ng-template>
              <ng-template amsCellTemplate="need" let-row><span dir="ltr">{{ row.needNumber }}</span> {{ row.titleAr }}</ng-template>
              <ng-template amsCellTemplate="kind" let-row>{{ label('spnNature', row.kind) }}@if (row.isCashAlternative) { <span class="muted"> (بديل نقدي)</span> }</ng-template>
              <ng-template amsCellTemplate="funding" let-row><ams-pill [variant]="fundingVariant(row.funding)">{{ label('spnFunding', row.funding) }}</ams-pill></ng-template>
            </ams-paged-table>
          } @else {
            <ams-empty [message]="now() ? 'لا كفالات حان صرفها.' : 'لا مستحقات في هذه الفترة.'" />
          }
        } @else if (due.error()) {
          <p class="error" role="alert">تعذّر تحميل المستحق. <button class="linkbtn" (click)="due.reload()">إعادة المحاولة</button></p>
        } @else {
          <p class="loading">جارٍ التحميل…</p>
        }
      </div>
    </ams-card>

    <ams-dialog [(open)]="orderOpen" title="إعداد أمر صرف" size="sm" saveLabel="إعداد" [busy]="busy()" (saved)="createOrder()" testId="spn-order-create">
      <p>{{ selected().size }} بندًا من كفالة <span dir="ltr">{{ pickedSponsorship() }}</span> — {{ money(selectedTotal()) }}</p>
      @if (pickedFund(); as fm) {
        <p class="muted" data-testid="spn-order-fund">
          رصيد صندوق «{{ fm.fundNameAr }}» الآن: {{ money(fm.balance) }}
          @if (first()?.kind === 'Cash' && fm.balance < selectedTotal()) {
            <span class="late-value"> — لا يكفي لهذا الأمر الآن، ويُرفض التنفيذ إن بقي كذلك.</span>
          }
        </p>
      }
      <ams-field kind="textarea" label="ملاحظات (اختياري)" [(value)]="notes" />
      <p class="muted">يُعتمد الأمر من شخص آخر، ثم يُنفّذ بعد التحقق من رصيد الصندوق.</p>
      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      }
    </ams-dialog>
  `,
  styleUrl: '../spn.scss',
})
export class SpnDueTab {
  /** BRD: the «المطلوب الآن» card - due up to today, no filters. */
  readonly now = input(false);
  /** BRD (`now`): the sponsorship whose name was pressed. */
  readonly sponsorshipPicked = output<string>();
  private readonly today = todayCairo();
  private readonly api = inject(SpnApiService);
  private readonly permissions = inject(PermissionService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly money = money;
  protected readonly label = spnLabel;
  protected readonly fundingVariant = fundingVariant;
  protected readonly keyOf = keyOf;
  private readonly router = inject(Router);

  protected readonly canPrepare = computed(() => this.permissions.has(BeneficiariesPermissions.SponsorOrders.Prepare));
  protected readonly kindOptions: readonly FieldOption[] = [{ value: '', label: 'الكل' }, ...options('spnNature', ['Cash', 'Goods'])];
  private readonly funds = safeRxResource({ params: () => ({}), stream: () => this.api.funds(false) });
  protected readonly fundOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الصناديق' },
    ...(this.funds.value() ?? []).map((f) => ({ value: f.id, label: f.nameAr })),
  ]);

  protected readonly sponsorshipId = signal<string | null>(null);
  protected readonly sponsorshipLabel = signal<string | null>(null);
  protected readonly fundId = signal<string | null>('');
  protected readonly from = signal(todayCairo());
  protected readonly to = signal(addDays(todayCairo(), 30));
  protected readonly kind = signal<string | null>('');

  protected readonly sponsorshipSearch: SpnSearch = async (text) => {
    const page = await firstValueFrom(this.api.sponsorships({ search: text || null, status: 'Active', page: 0, pageSize: 20 }));
    return page.items.map((s) => ({ id: s.id, label: `${s.number} — ${s.nameAr}` }));
  };

  protected readonly due = safeRxResource({
    params: () =>
      this.now()
        ? { sponsorshipId: null, fundId: null, from: null, to: this.today, kind: null }
        : { sponsorshipId: this.sponsorshipId(), fundId: this.fundId() || null, from: this.from() || null, to: this.to() || null, kind: this.kind() || null },
    stream: ({ params }) => {
      this.selected.set(new Map());
      return this.api.due(params);
    },
  });

  protected readonly selected = signal<ReadonlyMap<string, SpnDueRow>>(new Map());
  protected readonly selectedTotal = computed(() => [...this.selected().values()].reduce((s, r) => s + (r.amount ?? 0), 0));
  protected readonly first = computed(() => this.selected().values().next().value ?? null);
  protected readonly pickedSponsorship = computed(() => this.first()?.sponsorshipNumber ?? '');


  protected readonly fitSize = signal<number | null>(null);
  private readonly rows = computed(() => this.due.value()?.rows ?? []);
  protected readonly paging: PagingQuery = new PagingQuery(
    () => [this.sponsorshipId(), this.fundId(), this.from(), this.to(), this.kind()],
    // The card of «المطلوب الآن» shares its page with other cards: a fixed 10 rows, not what fits the screen.
    { total: (): number => this.rows().length, fit: () => (this.now() ? 10 : this.fitSize()) },
  );
  protected readonly page = computed(() => clientPage(this.rows(), this.paging.page(), this.paging.pageSize()));

  protected readonly columns = computed<readonly TableColumn[]>(() => this.now() ? this.nowColumns() : this.fullColumns());
  private readonly nowColumns = computed<readonly TableColumn[]>(() => [
    ...(this.canPrepare() ? [{ key: 'pick', label: 'اختيار', stackRole: 'action' } as TableColumn] : []),
    { key: 'name', label: 'الكفالة', stackRole: 'main' },
    { key: 'family', label: 'لمن' },
    { key: 'amount', label: 'المستحق', numeric: true, stackRole: 'end' },
    { key: 'when', label: 'الموعد' },
    { key: 'funding', label: 'التمويل', hideAt: 'tablet' },
  ]);
  private readonly fullColumns = computed<readonly TableColumn[]>(() => [
    ...(this.canPrepare() ? [{ key: 'pick', label: 'اختيار', stackRole: 'action' } as TableColumn] : []),
    { key: 'sponsorship', label: 'الكفالة', hideAt: 'phone' },
    { key: 'need', label: 'الاحتياج', stackRole: 'main' },
    { key: 'family', label: 'المستفيد' },
    { key: 'person', label: 'الفرد', hideAt: 'tablet' },
    { key: 'day', label: 'التاريخ' },
    { key: 'kind', label: 'النوع', hideAt: 'tablet' },
    { key: 'amount', label: 'المبلغ / الكمية', numeric: true, stackRole: 'end' },
    { key: 'member', label: 'الكفيل', hideAt: 'tablet' },
    { key: 'funding', label: 'التمويل' },
  ]);

  protected readonly cellText = (row: SpnDueRow, key: string): string => {
    switch (key) {
      case 'sponsorship': return row.sponsorshipNumber;
      case 'name': return row.sponsorshipNameAr;
      case 'when': return this.whenText(row);
      case 'need': return `${row.needNumber ?? ''} ${row.titleAr}`.trim();
      case 'family': return recipientText(row.recipient);
      case 'person': return row.beneficiaryNameAr ?? '—';
      case 'day': return formatDateOnly(row.day);
      case 'kind': return spnLabel('spnNature', row.kind);
      case 'amount': return row.kind === 'Goods' && row.quantity !== null ? String(row.quantity) : money(row.amount);
      case 'member': return row.memberNameAr ?? '—';
      case 'funding': return spnLabel('spnFunding', row.funding);
      default: return '';
    }
  };

  /** Re-reads the due list (the host calls it after a change made elsewhere on its page). */
  reload(): void {
    this.due.reload();
  }

  protected lateDays(row: SpnDueRow): number {
    return row.day < this.today ? inclusiveDayCount(row.day, this.today) - 1 : 0;
  }

  protected whenText(row: SpnDueRow): string {
    return row.day > this.today ? formatDateOnly(row.day) : lateDaysText(this.lateDays(row));
  }

  /** «رصيد الصندوق»: the chosen fund's balance now (`GET /api/spn/funds/{id}/money`). */
  private readonly fundMoney = safeRxResource({
    params: () => (this.fundId() ? { id: this.fundId() as string } : undefined),
    stream: ({ params }) => this.api.fundMoney(params.id),
  });
  /** The fund of the picked rows, read when the order window opens. */
  private readonly orderFundId = signal<string | null>(null);
  private readonly orderFund = safeRxResource({
    params: () => (this.orderFundId() ? { id: this.orderFundId() as string } : undefined),
    stream: ({ params }) => this.api.fundMoney(params.id),
  });
  protected readonly pickedFund = computed(() => (this.orderFundId() ? this.orderFund.value() : undefined));

  protected openOrder(): void {
    const id = this.first()?.fundId ?? null;
    if (id && id === this.orderFundId()) this.orderFund.reload();
    else this.orderFundId.set(id);
    this.error.set('');
    this.orderOpen.set(true);
  }

  protected readonly kpis = computed<readonly KpiItem[]>(() => {
    const d = this.due.value();
    if (!d) return [];
    const fm = this.fundMoney.value();
    return [
      { key: 'total', label: 'إجمالي المستحق', value: money(d.total) },
      { key: 'cash', label: 'منه نقدي', value: money(d.cashTotal) },
      { key: 'held', label: 'معلّق (بلا تمويل)', value: money(d.heldTotal), tone: d.heldTotal > 0 ? 'warn' : null },
      { key: 'rows', label: 'البنود', value: String(d.rows.length) },
      ...(fm ? [{ key: 'fund', label: 'رصيد الصندوق', value: money(fm.balance) }] : []),
    ];
  });

  protected readonly orderOpen = signal(false);
  protected readonly notes = signal<string | null>('');
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  /** Only rows of the first picked row's sponsorship and kind can join it (one order = one sponsorship, one kind). */
  protected pickable(r: SpnDueRow): boolean {
    const f = this.first();
    if (!this.canPrepare() || r.funding === 'Held') return false;
    return !f || (f.sponsorshipId === r.sponsorshipId && f.kind === r.kind);
  }

  protected toggle(r: SpnDueRow, on: boolean): void {
    const next = new Map(this.selected());
    if (on) next.set(keyOf(r), r);
    else next.delete(keyOf(r));
    this.selected.set(next);
  }

  protected createOrder(): void {
    const rows = [...this.selected().values()];
    const f = rows[0];
    if (!f) return;
    this.error.set('');
    this.busy.set(true);
    firstValueFrom(
      this.api.createOrder({
        sponsorshipId: f.sponsorshipId,
        kind: f.kind,
        rows: rows.map((r) => ({ assignmentId: r.assignmentId, day: r.day })),
        notes: (this.notes() ?? '').trim() || null,
      }),
    )
      .then((r) => {
        this.toast.show('أُعدّ أمر الصرف - نفّذه من نافذته.', 'success');
        this.orderOpen.set(false);
        this.notes.set('');
        this.due.reload();
        void this.router.navigate([], { queryParams: { tab: 'orders', open: r.id }, queryParamsHandling: 'merge' });
      })
      .catch((e: unknown) => {
        const http = httpError(e);
        this.error.set(http ? this.errors.messageFor(http) : 'تعذّر إعداد الأمر.');
      })
      .finally(() => this.busy.set(false));
  }
}
