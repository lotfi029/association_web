import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import type { SpnDueList, SpnDueRow } from '@data/sponsors/models/spn.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsListFrame } from '@ui/list-frame/list-frame';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsOpener } from '@ui/opener/opener';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsKpiRow, type KpiItem } from '@ui/kpi-row/kpi-row';
import { AmsPill } from '@ui/pill/pill';
import { formatDateOnly, inclusiveDayCount, todayCairo } from '@util/date';
import { checkedOf } from '@util/dom';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { SpnLookupPicker, type SpnSearch } from '../spn-lookup-picker';
import { CARD_ROWS } from '../spn-now';
import { fundingVariant, httpError, options, recipientText, spnLabel } from '../spn-shared';
import { SpnRecipientName } from '../spn-recipient-name';

const keyOf = (r: SpnDueRow): string => `${r.assignmentId}|${r.day}`;

/** «متأخرة 3 أيام»: how many days a due row is past its day (0 = today). */
export function lateDaysText(days: number): string {
  if (days <= 0) return 'اليوم';
  if (days === 1) return 'متأخرة يومًا واحدًا';
  if (days === 2) return 'متأخرة يومين';
  return days <= 10 ? `متأخرة ${days} أيام` : `متأخرة ${days} يومًا`;
}

/**
 * «إجمالي المستحق»: the money of every due row - cash, held and in-kind (an in-kind row's amount is its value). `cashTotal` leaves
 * out held and in-kind rows, so the API sends `dueTotal`. An older one does not: the rows are added up here, and when the server cut
 * the list (10,000 rows) no sum is shown.
 */
function totalDueKpi(d: SpnDueList): KpiItem {
  const sum = (rows: readonly SpnDueRow[]): number => rows.reduce((s, r) => s + r.amount, 0);
  const cut = d.rows.length < d.total;
  const total = d.dueTotal ?? (cut ? null : sum(d.rows));
  const goods = d.rows.filter((r) => r.kind === 'Goods');
  return {
    key: 'total',
    label: 'إجمالي المستحق',
    value: money(total),
    detail: total === null ? 'البنود أكثر من أن تُجمع هنا - ضيّق الفترة' : goods.length && !cut ? `منه قيمة العيني: ${money(sum(goods))}` : null,
  };
}

/**
 * SPN «المستحق» (`GET /api/spn/due`): what the sponsorships owe their beneficiaries in a date range, with who funds each row.
 * Picking rows of ONE sponsorship and ONE kind prepares a disbursement order (`POST /api/spn/orders`), held rows
 * included: what the pocket lacks is asked for when the order is executed.
 * association_docs#138: nothing here says what the fund has - its check needs a saved order, whose window opens next and says it.
 * BRD: with `now` it is the «كفالات حان صرفها» card of «المطلوب الآن» - everything due up to today, no filters, the
 * sponsorship's name opening its window (`sponsorshipPicked`); the order is prepared the same way. The card holds the first
 * rows (`shownRows`: how many the page has room for), and «عرض الكل» opens the whole list here.
 */
@Component({
  selector: 'app-spn-due-tab',
  imports: [RouterLink, AmsButton, AmsCard, AmsCellTemplateDirective, AmsDateRange, AmsDialog, AmsField, AmsKpiRow, AmsListFrame, AmsLoadError, AmsLoading, AmsOpener, AmsPageFrame, AmsPagedTable, AmsPill, AmsTable, SpnLookupPicker, SpnRecipientName],
  template: `
    @if (now()) {
      <ams-card heading="كفالات حان صرفها" data-testid="spn-now-due">
        <a amsCardActions class="now-all" routerLink="/sponsorships" [queryParams]="{ tab: 'due' }">عرض الكل</a>
        @if (due.value(); as d) {
          @if (d.rows.length) {
            <div class="ams-table-list" frameRows>
              <ams-table data-testid="spn-due" label="كفالات حان صرفها" [stack]="true" [customizable]="false" [interactiveRows]="false" [columns]="nowColumns()" [rows]="nowRows()" [rowId]="keyOf" [cellText]="cellText">
                <ng-template amsCellTemplate="pick" let-row>
                  <label class="pick"><input type="checkbox" class="ams-checkbox" [checked]="selected().has(keyOf(row))" [disabled]="!pickable(row)" (change)="toggle(row, checkedOf($event))" [attr.aria-label]="'اختيار ' + row.needNumber" /></label>
                </ng-template>
                <ng-template amsCellTemplate="name" let-row>
                  <ams-opener look="name" [hover]="row.sponsorshipNameAr" (click)="sponsorshipPicked.emit(row.sponsorshipId)" testId="spn-now-open">{{ row.sponsorshipNameAr }}</ams-opener>
                </ng-template>
                <ng-template amsCellTemplate="family" let-row><span class="ams-cell" [title]="cellText(row, 'family')"><app-spn-recipient-name [of]="row.recipient" /></span></ng-template>
                <ng-template amsCellTemplate="when" let-row>
                  <span class="ams-cell" [class.late-value]="lateDays(row) > 0">{{ whenText(row) }}</span>
                </ng-template>
                <ng-template amsCellTemplate="funding" let-row><ams-pill [variant]="fundingVariant(row.funding)">{{ label('spnFunding', row.funding) }}</ams-pill></ng-template>
              </ams-table>
            </div>
            @if (d.rows.length > shownRows()) {
              <p class="muted under">يظهر أول {{ shownRows() }} من {{ d.rows.length }}.</p>
            }
            @if (canPrepare()) {
              <div class="btnrow card-foot">
                <ams-button variant="primary" [disabled]="!selected().size" (click)="openOrder()" data-testid="spn-due-order">إعداد أمر صرف</ams-button>
                <span class="muted" data-testid="spn-due-selected">المحدد: {{ selected().size }} — {{ money(selectedTotal()) }}</span>
              </div>
            }
          } @else {
            <p class="muted">لا كفالات حان صرفها.</p>
          }
        } @else if (due.error()) {
          <ams-load-error [compact]="true" message="تعذّر تحميل المستحق." (retried)="due.reload()" />
        } @else {
          <ams-loading [rows]="3" [rowHeight]="56" />
        }
      </ams-card>
    } @else {
      <ams-page-frame>
      <ams-list-frame
        heading="المستحقات القادمة"
        testId="spn-due"
        [hasFilters]="true"
        [filtersChosen]="filtersChosen()"
        [loading]="due.isLoading()"
        [failed]="!!due.error()"
        [rowCount]="page().rows.length"
        errorMessage="تعذّر تحميل المستحق."
        emptyTitle="لا مستحقات في هذه الفترة."
        (filtersOpened)="filtersOpen.set(true)"
        (retried)="due.reload()"
        (fitRows)="paging.fitTo($event)"
      >
        @if (canPrepare()) {
          <span listSummary data-testid="spn-due-selected">المحدد: {{ selected().size }} — {{ money(selectedTotal()) }}</span>
        }
        @if (canPrepare()) {
          <ams-button listCreate variant="primary" [disabled]="!selected().size" (click)="openOrder()" data-testid="spn-due-order">إعداد أمر صرف</ams-button>
        }
        <ams-kpi-row listFigures class="figures" [items]="kpis()" label="ملخص المستحق" />
        <ams-paged-table
          data-testid="spn-due"
          label="المستحق"
          [asList]="true"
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
            <label class="pick"><input type="checkbox" class="ams-checkbox" [checked]="selected().has(keyOf(row))" [disabled]="!pickable(row)" (change)="toggle(row, checkedOf($event))" [attr.aria-label]="'اختيار ' + row.needNumber" /></label>
          </ng-template>
          <ng-template amsCellTemplate="sponsorship" let-row><bdi dir="ltr">{{ row.sponsorshipNumber }}</bdi></ng-template>
          <ng-template amsCellTemplate="need" let-row>
            <span class="ams-row__name" [title]="row.titleAr">{{ row.titleAr }}</span>
            <span class="ams-row__sub"><bdi dir="ltr">{{ row.needNumber }}</bdi></span>
          </ng-template>
          <ng-template amsCellTemplate="family" let-row>
            <span class="ams-cell" [title]="cellText(row, 'family')"><app-spn-recipient-name [of]="row.recipient" /></span>
            @if (row.beneficiaryNameAr) { <span class="ams-row__sub" [title]="row.beneficiaryNameAr">{{ row.beneficiaryNameAr }}</span> }
          </ng-template>
          <ng-template amsCellTemplate="amount" let-row>
            <span class="ams-cell--whole">{{ cellText(row, 'amount') }}</span>
            <span class="ams-row__sub ams-row__sub--whole">{{ label('spnNature', row.kind) }}@if (row.isCashAlternative) { (بديل نقدي)}</span>
          </ng-template>
          <ng-template amsCellTemplate="funding" let-row><ams-pill [variant]="fundingVariant(row.funding)">{{ label('spnFunding', row.funding) }}</ams-pill></ng-template>
        </ams-paged-table>
      </ams-list-frame>
      </ams-page-frame>

      <ams-dialog [(open)]="filtersOpen" title="تصفية" [showSave]="false" testId="spn-due-filters">
        <div class="grid2">
          <app-spn-lookup-picker class="full" label="الكفالة" [search]="sponsorshipSearch" [(value)]="sponsorshipId" [(selectedLabel)]="sponsorshipLabel" />
          <ams-date-range class="full" fromLabel="من تاريخ" toLabel="إلى تاريخ" [(from)]="from" [(to)]="to" />
          <ams-field kind="select" label="النوع" [options]="kindOptions" [(value)]="kind" />
        </div>
      </ams-dialog>
    }

    <ams-dialog [(open)]="orderOpen" title="إعداد أمر صرف" size="sm" saveLabel="إعداد" [busy]="busy()" (saved)="createOrder()" testId="spn-order-create">
      <p>{{ selected().size }} بندًا من كفالة <span dir="ltr">{{ pickedSponsorship() }}</span> — {{ money(selectedTotal()) }}</p>
      <ams-field kind="textarea" label="ملاحظات (اختياري)" [(value)]="notes" />
      <p class="muted">بعد الإعداد يُنفّذ الأمر من نافذته، ويُصرف من جيب البرنامج.</p>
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
  /** `now`: how many of its rows are in sight. */
  readonly shownRows = input(CARD_ROWS);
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

  protected readonly sponsorshipId = signal<string | null>(null);
  protected readonly sponsorshipLabel = signal<string | null>(null);
  /** Opens on everything due up to today: overdue rows count, and the API answers none after today. */
  protected readonly from = signal('');
  protected readonly to = signal(this.today);
  protected readonly kind = signal<string | null>('');

  protected readonly sponsorshipSearch: SpnSearch = async (text) => {
    const page = await firstValueFrom(this.api.sponsorships({ search: text || null, status: 'Active', page: 0, pageSize: 20 }));
    return page.items.map((s) => ({ id: s.id, label: `${s.number} — ${s.nameAr}` }));
  };

  protected readonly due = safeRxResource({
    params: () =>
      this.now()
        ? { sponsorshipId: null, from: null, to: this.today, kind: null }
        : { sponsorshipId: this.sponsorshipId(), from: this.from() || null, to: this.to() || null, kind: this.kind() || null },
    stream: ({ params }) => {
      this.selected.set(new Map());
      return this.api.due(params);
    },
  });

  protected readonly selected = signal<ReadonlyMap<string, SpnDueRow>>(new Map());
  protected readonly selectedTotal = computed(() => [...this.selected().values()].reduce((s, r) => s + (r.amount ?? 0), 0));
  protected readonly first = computed(() => this.selected().values().next().value ?? null);
  protected readonly pickedSponsorship = computed(() => this.first()?.sponsorshipNumber ?? '');

  protected readonly checkedOf = checkedOf;
  protected readonly filtersOpen = signal(false);
  /** Up to today is how it opens, so that is no filter. */
  protected readonly filtersChosen = computed(() => [this.sponsorshipId(), this.kind(), this.from() || this.to() !== this.today].filter(Boolean).length);
  protected readonly rows = computed(() => this.due.value()?.rows ?? []);
  protected readonly paging: PagingQuery = new PagingQuery(
    () => [this.sponsorshipId(), this.from(), this.to(), this.kind()],
    { total: (): number => (this.now() ? 0 : this.rows().length), fit: true },
  );
  protected readonly nowRows = computed(() => this.rows().slice(0, CARD_ROWS));
  protected readonly page = computed(() => clientPage(this.rows(), this.paging.page(), this.paging.pageSize()));

  protected readonly nowColumns = computed<readonly TableColumn[]>(() => [
    ...(this.canPrepare() ? [{ key: 'pick', label: 'اختيار', stackRole: 'action' } as TableColumn] : []),
    { key: 'name', label: 'الكفالة', stackRole: 'main' },
    { key: 'family', label: 'لمن' },
    { key: 'amount', label: 'المستحق', numeric: true, stackRole: 'end' },
    { key: 'when', label: 'الموعد' },
    { key: 'funding', label: 'التمويل', hideAt: 'tablet' },
  ]);
  protected readonly columns = computed<readonly TableColumn[]>(() => [
    ...(this.canPrepare() ? [{ key: 'pick', label: 'اختيار', stackRole: 'action' } as TableColumn] : []),
    { key: 'sponsorship', label: 'الكفالة', hideAt: 'phone', drops: 2 },
    { key: 'need', label: 'الاحتياج', stackRole: 'main' },
    { key: 'family', label: 'المستفيد' },
    { key: 'day', label: 'التاريخ' },
    { key: 'amount', label: 'المبلغ / الكمية', numeric: true, stackRole: 'end' },
    { key: 'member', label: 'الكفيل', hideAt: 'tablet', drops: 1 },
    { key: 'funding', label: 'التمويل' },
  ]);

  protected readonly cellText = (row: SpnDueRow, key: string): string => {
    switch (key) {
      case 'sponsorship': return row.sponsorshipNumber;
      case 'name': return row.sponsorshipNameAr;
      case 'when': return this.whenText(row);
      case 'need': return `${row.needNumber ?? ''} ${row.titleAr}`.trim();
      case 'family': return recipientText(row.recipient);
      case 'day': return formatDateOnly(row.day);
      case 'amount': return row.kind === 'Goods' && row.quantity !== null ? String(row.quantity) : money(row.amount);
      case 'member': return row.memberNameAr ?? '—';
      case 'funding': return spnLabel('spnFunding', row.funding);
      default: return '';
    }
  };

  /** `?order=<sponsorship>` opens the order of all that is due for it, ready to be made and not sent (a notification does,
   * association_docs#299); then the address no longer asks for it, so a reload does not open it again. */
  private readonly route = inject(ActivatedRoute);
  private readonly address = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });
  private readonly ordering = computed(() => (this.now() ? null : this.address().get('order')));

  constructor() {
    effect(() => {
      const id = this.ordering();
      if (!id) return;
      untracked(() => {
        this.sponsorshipId.set(id);
        this.sponsorshipLabel.set(null);
        this.from.set('');
        this.to.set(this.today);
        this.kind.set('');
      });
    });
    effect(() => {
      const id = this.ordering();
      if (!id || this.sponsorshipId() !== id || this.due.isLoading()) return;
      const rows = this.due.value()?.rows;
      if (rows || this.due.error()) untracked(() => this.orderAll(rows ?? null));
    });
  }

  /** `null`: the list was not read, and the page says so. */
  private orderAll(rows: readonly SpnDueRow[] | null): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { order: null }, queryParamsHandling: 'merge', replaceUrl: true });
    if (!rows || !this.canPrepare()) return;
    const [first] = rows;
    if (!first) {
      this.toast.show('لا مستحق لهذه الكفالة بلا أمر صرف الآن.');
      return;
    }
    this.sponsorshipLabel.set(`${first.sponsorshipNumber} — ${first.sponsorshipNameAr}`);
    // One order is of one kind; what is left keeps its place in the list.
    this.selected.set(new Map(rows.filter((r) => r.kind === first.kind).map((r) => [keyOf(r), r])));
    this.openOrder();
  }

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

  protected openOrder(): void {
    this.error.set('');
    this.orderOpen.set(true);
  }

  protected readonly kpis = computed<readonly KpiItem[]>(() => {
    const d = this.due.value();
    if (!d) return [];
    return [
      totalDueKpi(d),
      { key: 'cash', label: 'منه نقدي', value: money(d.cashTotal) },
      { key: 'held', label: 'معلّق (بلا تمويل)', value: money(d.heldTotal), tone: d.heldTotal > 0 ? 'warn' : null },
      { key: 'rows', label: 'البنود', value: String(d.rows.length) },
    ];
  });

  protected readonly orderOpen = signal(false);
  protected readonly notes = signal<string | null>('');
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  /** Only rows of the first picked row's sponsorship and kind can join it (one order = one sponsorship, one kind). */
  protected pickable(r: SpnDueRow): boolean {
    const f = this.first();
    if (!this.canPrepare()) return false;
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
