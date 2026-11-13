import { PagingQuery } from '@core/paging/paging-query';
import { Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { of } from 'rxjs';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import type { SponsorMonthRow, WaitingSponsorshipNeed } from '@data/finance/models/sponsor-month.model';
import { SponsorMonthApiService } from '@data/finance/sponsor-month-api.service';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { formatMonth } from '@util/date';
import { enumLabel } from '@util/enum-labels';
import { readJson, writeJson } from '@util/safe-storage';
import { priorityLabel, priorityTone, sponsorStatusLabel, sponsorStatusVariant } from '@util/sponsorship-month';
import { AmsButton } from '@ui/button/button';
import { AmsDate } from '@ui/date/date';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsIcon } from '@ui/icon/icon';
import { AmsPager } from '@ui/pager/pager';
import { AmsPill } from '@ui/pill/pill';
import { AmsSegmented, SegmentOption } from '@ui/segmented/segmented';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { AddHouseholdPreset, AddHouseholdWizard } from '../month/add-household-wizard';
import { ApplyBalanceDialog } from '../month/apply-balance-dialog';
import { ConvertNeedDialog, ConvertTarget } from '../month/convert-need-dialog';
import { SponsorMonthDetails, reasonTone } from '../month/sponsor-month-details';
import { SponsorPaymentDialog } from '../month/sponsor-payment-dialog';
import { shiftMonth } from '../month/spm-shared';
import { SpmKpi, SpmKpis } from '../month/spm-kpis';
import { safeRxResource } from '@util/safe-resource';

const PAGE_SIZE = 20;
const VIEW_KEY_PREFIX = 'ams.spm.view.';
/** D-21: the route presets other screens open this tab with; dropped from the URL once used. */
const PRESET_KEYS = ['addHousehold', 'sponsorId', 'familyId', 'needLineId', 'convert', 'pay', 'sponsor', 'balance'] as const;

const SPONSOR_COLUMNS: readonly TableColumn[] = [
  { key: 'sponsor', label: 'الكافل', stackRole: 'main' },
  { key: 'households', label: 'المستفيدون', numeric: true },
  { key: 'month', label: 'الشهر' },
  { key: 'required', label: 'المطلوب', numeric: true },
  { key: 'paid', label: 'المدفوع', numeric: true },
  { key: 'remaining', label: 'المتبقي', numeric: true },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
  { key: 'balance', label: 'الرصيد', numeric: true, hideAt: 'tablet' },
  { key: 'last', label: 'آخر دفعة', hideAt: 'tablet' },
];

const WAITING_COLUMNS: readonly TableColumn[] = [
  { key: 'family', label: 'المستفيد', stackRole: 'main' },
  { key: 'line', label: 'البند' },
  { key: 'need', label: 'مبلغ الاحتياج', numeric: true },
  { key: 'covered', label: 'المغطّى', numeric: true },
  { key: 'uncovered', label: 'المتبقي', numeric: true },
  { key: 'priority', label: 'الأولوية', stackRole: 'end' },
  { key: 'days', label: 'أيام الانتظار', numeric: true },
  { key: 'pick', label: 'اختيار كافل', stackRole: 'action' },
];

/**
 * SPM (UI spec §2-§4, §6; plan §4.1) «لوحة الكفالات»: what the sponsors owe for the shown month, what they paid, and who
 * waits for a sponsor. Reads `GET /api/finance/sponsorships/month` and `/month/sponsors` (`Finance.Sponsorships.View`),
 * both scoped to the header fund (`fundId`), and `/sponsorship-needs/waiting`. The shown month is the API's rule (plan §2);
 * the ‹ › switcher views another month by hand (`month`), never stored. Each sponsor row keeps its own shown month in the
 * default view. The forms («تسجيل دفعة», «خصم من الرصيد», «تحويل إلى كفالة», «إضافة مستفيد لكافل») and «التفاصيل» are
 * hosted here; other screens open them through the route presets (D-21).
 */
@Component({
  selector: 'app-sponsorship-dashboard',
  imports: [
    AmsButton,
    AmsDate,
    AmsField,
    AmsIcon,
    AmsPager,
    AmsPill,
    AmsSegmented,
    AmsTable,
    AmsCellTemplateDirective,
    RouterLink,
    SpmKpis,
    SponsorMonthDetails,
    SponsorPaymentDialog,
    ApplyBalanceDialog,
    ConvertNeedDialog,
    AddHouseholdWizard,
  ],
  templateUrl: './sponsorship-dashboard.html',
  styleUrls: ['../../shared/finance.scss', './sponsorship-dashboard.scss'],
})
export class SponsorshipDashboardPage {
  private readonly api = inject(SponsorMonthApiService);
  private readonly fundScope = inject(FundScopeStore);
  private readonly permissions = inject(PermissionService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly money = money;
  protected readonly number = number;
  protected readonly formatMonth = formatMonth;
  protected readonly statusLabel = sponsorStatusLabel;
  protected readonly statusVariant = sponsorStatusVariant;
  protected readonly priorityLabel = priorityLabel;
  protected readonly priorityTone = priorityTone;
  protected readonly reasonTone = reasonTone;
  protected readonly sponsorColumns = SPONSOR_COLUMNS;
  protected readonly waitingColumns = WAITING_COLUMNS;
  protected readonly pageSize = PAGE_SIZE;

  protected readonly canPay = computed(() => this.permissions.has(FinancePermissions.Sponsorships.RecordPayment));
  protected readonly canManage = computed(() => this.permissions.has(FinancePermissions.Sponsorships.Manage));

  // ─── the month ───────────────────────────────────────────────────────────────────────────
  /** A month picked with ‹ › (`YYYY-MM-01`), or null = the API's shown month. */
  protected readonly manualMonth = signal<string | null>(null);
  private readonly fundId = computed(() => this.fundScope.fundIdParam());

  protected readonly dashboard = safeRxResource({
    params: () => (this.fundScope.ready() ? { month: this.manualMonth(), fundId: this.fundId() } : null),
    stream: ({ params }) => {
      if (!params) return of(null);
      const p: Record<string, string> = {};
      if (params.month) p['month'] = params.month;
      if (params.fundId) p['fundId'] = params.fundId;
      return this.api.dashboard(p);
    },
  });
  protected readonly d = computed(() => (this.dashboard.hasValue() ? this.dashboard.value() : null));
  protected readonly isManual = computed(() => this.manualMonth() !== null);

  protected readonly kpis = computed<readonly SpmKpi[]>(() => {
    const d = this.d();
    if (!d) return [];
    return [
      { key: 'required', label: 'المطلوب لهذا الشهر', value: money(d.required) },
      { key: 'available', label: 'المتاح', value: money(d.available), tone: 'ok', detail: `محصّل للشهر ${money(d.paid)} · أرصدة ${money(d.balances)}` },
      { key: 'remaining', label: 'المتبقي', value: money(d.remaining), tone: d.remaining > 0 ? 'danger' : null },
      // RVF: unpaid earlier months carried forward (the API's figure; never summed here).
      ...((d.arrears ?? 0) > 0
        ? [{ key: 'arrears', label: 'متأخرات شهور سابقة', value: money(d.arrears ?? 0), tone: 'danger' as const, detail: `${number(d.sponsorsWithArrears ?? 0)} كافل` }]
        : []),
      { key: 'with', label: 'مستفيدون لهم كفلاء', value: number(d.householdsWithSponsors), unit: 'مستفيد', tone: 'accent' },
      {
        key: 'without',
        label: 'مستفيدون بلا كافل',
        value: number(d.householdsWithoutSponsor),
        unit: 'مستفيد',
        tone: 'warn',
        detail: `${number(d.waitingLines)} بند بانتظار كافل`,
      },
    ];
  });

  protected prevMonth(): void {
    const d = this.d();
    if (d) this.goMonth(shiftMonth(d.month, -1));
  }

  protected nextMonth(): void {
    const d = this.d();
    if (d) this.goMonth(shiftMonth(d.month, 1));
  }

  private goMonth(month: string): void {
    const d = this.d();
    this.manualMonth.set(d && month === d.defaultMonth ? null : month);
  }

  protected backToDefault(): void {
    this.manualMonth.set(null);
  }

  // ─── sponsors ────────────────────────────────────────────────────────────────────────────
  protected readonly viewOptions: readonly SegmentOption[] = [
    { value: 'cards', label: 'بطاقات' },
    { value: 'table', label: 'جدول' },
  ];
  protected readonly statusOptions: readonly FieldOption[] = [
    { value: '', label: 'كل الحالات' },
    { value: 'Paid', label: 'مدفوع' },
    { value: 'Partial', label: 'جزئي' },
    { value: 'Unpaid', label: 'لم يدفع' },
  ];
  protected readonly sortOptions: readonly FieldOption[] = [
    { value: 'remaining', label: 'الأعلى متبقيًا' },
    { value: 'required', label: 'الأعلى مطلوبًا' },
    { value: 'name', label: 'الاسم' },
  ];
  private readonly viewKey = computed(() => {
    const id = this.permissions.employeeId();
    return id ? `${VIEW_KEY_PREFIX}${id}` : null;
  });
  protected readonly view = signal<'cards' | 'table'>('cards');
  protected readonly searchText = signal('');
  private readonly search = signal('');
  protected readonly status = signal('');
  protected readonly sort = signal('remaining');
  /** RVF-LOW (W6): the page lives in the URL (`dPage`, its own name: the sponsorships tab beside it uses `page`), so a
   *  reload or a shared link keeps it; a search, status, sort, month or fund change goes back to page 1. */
  private readonly paging = new PagingQuery(() => [this.search(), this.status(), this.sort(), this.manualMonth(), this.fundId()], {
    firstPage: 1, defaultSize: PAGE_SIZE, pageParam: 'dPage', sizeParam: 'dPageSize', ready: () => this.fundScope.ready(),
  });
  protected readonly page = this.paging.page;
  private searchTimer: ReturnType<typeof setTimeout> | null = null;

  protected readonly sponsors = safeRxResource({
    params: () =>
      this.fundScope.ready()
        ? { month: this.manualMonth(), fundId: this.fundId(), search: this.search(), status: this.status(), sort: this.sort(), page: this.page() }
        : null,
    stream: ({ params }) => {
      if (!params) return of(null);
      const p: Record<string, string | number> = { sort: params.sort, page: params.page, pageSize: PAGE_SIZE };
      if (params.month) p['month'] = params.month;
      if (params.fundId) p['fundId'] = params.fundId;
      if (params.search) p['search'] = params.search;
      if (params.status) p['status'] = params.status;
      return this.api.sponsors(p);
    },
  });
  /** The last page answered: kept while the next one loads, so the cards (and a focused card button) are not torn down on
   * every search keystroke or page change. */
  private lastPage: { readonly items: readonly SponsorMonthRow[]; readonly totalCount: number } = { items: [], totalCount: 0 };
  private readonly page_ = computed(() => {
    if (this.sponsors.hasValue() && this.sponsors.value()) this.lastPage = this.sponsors.value()!;
    return this.lastPage;
  });
  protected readonly rows = computed(() => this.page_().items);
  protected readonly total = computed(() => this.page_().totalCount);
  protected setView(v: string): void {
    const view = v === 'table' ? 'table' : 'cards';
    this.view.set(view);
    const key = this.viewKey();
    if (key) writeJson(key, view);
  }

  protected typed(text: string): void {
    this.searchText.set(text);
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => {
      this.search.set(text.trim());
    }, 300);
  }

  protected setStatus(v: string | null): void {
    this.status.set(v ?? '');
  }

  protected setSort(v: string | null): void {
    this.sort.set(v || 'remaining');
  }

  protected onPage(e: { readonly page: number }): void {
    this.paging.go(e.page, PAGE_SIZE);
  }

  protected typeText(r: SponsorMonthRow): string {
    return enumLabel('supplierType', r.supplierType);
  }

  protected initial(name: string): string {
    return (name.replace(/^KPROOF-/, '').trim()[0] ?? '؟').toUpperCase();
  }

  protected readonly sponsorId = (r: SponsorMonthRow) => r.supplierId;
  protected readonly sponsorText = (r: SponsorMonthRow, key: string): string => {
    switch (key) {
      case 'sponsor':
        return r.nameAr;
      case 'households':
        return number(r.households);
      case 'month':
        return r.monthAr;
      case 'required':
        return money(r.required);
      case 'paid':
        return money(r.paid);
      case 'remaining':
        return money(r.remaining);
      case 'status':
        return sponsorStatusLabel(r.status);
      case 'balance':
        return money(r.balance);
      default:
        return '';
    }
  };

  // ─── waiting needs ───────────────────────────────────────────────────────────────────────
  private readonly waitingPaging = new PagingQuery(() => null, { firstPage: 1, defaultSize: PAGE_SIZE, pageParam: 'wPage', sizeParam: 'wPageSize' });
  protected readonly waitingPage = this.waitingPaging.page;
  protected onWaitingPage(e: { readonly page: number }): void {
    this.waitingPaging.go(e.page, PAGE_SIZE);
  }
  protected readonly waiting = safeRxResource({
    params: () => ({ page: this.waitingPage() }),
    stream: ({ params }) => this.api.waiting(params.page, PAGE_SIZE),
  });
  protected readonly waitingRows = computed(() => (this.waiting.hasValue() ? this.waiting.value().items : []));
  protected readonly waitingTotal = computed(() => (this.waiting.hasValue() ? this.waiting.value().totalCount : 0));
  protected readonly waitingId = (w: WaitingSponsorshipNeed) => w.lineId;
  protected readonly waitingText = (w: WaitingSponsorshipNeed, key: string): string => {
    switch (key) {
      case 'family':
        return `${w.familyNameAr} ${w.familyNumber}`;
      case 'line':
        return w.categoryNameAr;
      case 'need':
        return money(w.needAmount);
      case 'covered':
        return money(w.covered);
      case 'uncovered':
        return money(w.uncovered);
      case 'priority':
        return priorityLabel(w.priority);
      case 'days':
        return number(w.waitingDays);
      default:
        return '';
    }
  };

  // ─── dialogs ─────────────────────────────────────────────────────────────────────────────
  protected readonly detailsOpen = signal(false);
  protected readonly detailsId = signal<string | null>(null);
  protected readonly paymentOpen = signal(false);
  protected readonly paymentSponsor = signal<SponsorMonthRow | null>(null);
  /** «تسجيل دفعة» from the details: the details reopen after the save (spec §4). */
  private reopenDetailsAfterPayment = false;
  protected readonly balanceOpen = signal(false);
  protected readonly balanceSponsor = signal<SponsorMonthRow | null>(null);
  protected readonly convertOpen = signal(false);
  protected readonly convertTarget = signal<ConvertTarget | null>(null);
  protected readonly wizardOpen = signal(false);
  protected readonly wizardPreset = signal<AddHouseholdPreset | null>(null);

  protected openDetails(r: SponsorMonthRow | string): void {
    this.detailsId.set(typeof r === 'string' ? r : r.supplierId);
    this.detailsOpen.set(true);
  }

  protected openPayment(r: SponsorMonthRow | null, fromDetails = false): void {
    if (!this.canPay()) return;
    this.reopenDetailsAfterPayment = fromDetails;
    if (fromDetails) this.detailsOpen.set(false);
    this.paymentSponsor.set(r);
    this.paymentOpen.set(true);
  }

  protected openBalance(r: SponsorMonthRow, fromDetails = false): void {
    if (!this.canManage()) return;
    if (fromDetails) this.detailsOpen.set(false);
    this.balanceSponsor.set(r);
    this.balanceOpen.set(true);
  }

  protected openConvert(target: ConvertTarget): void {
    if (!this.canManage()) return;
    this.convertTarget.set(target);
    this.convertOpen.set(true);
  }

  protected openWizard(preset: AddHouseholdPreset | null, fromDetails = false): void {
    if (!this.canManage()) return;
    if (fromDetails) this.detailsOpen.set(false);
    this.wizardPreset.set(preset);
    this.wizardOpen.set(true);
  }

  /** Any money or sponsorship change: re-read the month, the cards and the waiting list. */
  protected refresh(): void {
    this.clearPresets();
    this.dashboard.reload();
    this.sponsors.reload();
    this.waiting.reload();
  }

  protected afterPayment(): void {
    this.refresh();
    if (this.reopenDetailsAfterPayment && this.paymentSponsor()) {
      this.reopenDetailsAfterPayment = false;
      this.openDetails(this.paymentSponsor()!);
    }
  }

  /** A dialog closed: drop the route presets that opened it (`replaceUrl`). */
  protected clearPresets(): void {
    const q = this.route.snapshot.queryParamMap;
    if (!PRESET_KEYS.some((k) => q.has(k))) return;
    const drop = Object.fromEntries(PRESET_KEYS.map((k) => [k, null]));
    void this.router.navigate([], { relativeTo: this.route, queryParams: drop, queryParamsHandling: 'merge', replaceUrl: true });
  }

  constructor() {
    this.fundScope.ensureLoaded();
    // The remembered view (per employee; no id → nothing read).
    effect(() => {
      const key = this.viewKey();
      untracked(() => {
        if (key) this.view.set(readJson<string>(key, 'cards') === 'table' ? 'table' : 'cards');
      });
    });
    this.applyPresets();
    inject(DestroyRef).onDestroy(() => {
      if (this.searchTimer) clearTimeout(this.searchTimer);
    });
  }

  /** D-21: `?addHousehold=1&sponsorId=&familyId=&needLineId=` · `?convert=<lineId>&familyId=` · `?pay=` · `?sponsor=` · `?balance=`. */
  private applyPresets(): void {
    const q = this.route.snapshot.queryParamMap;
    const guid = (v: string | null) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : null);
    if (q.get('addHousehold') === '1') {
      this.openWizard({ sponsorId: guid(q.get('sponsorId')), familyId: guid(q.get('familyId')), needLineId: guid(q.get('needLineId')) });
      return;
    }
    const convert = guid(q.get('convert'));
    const familyId = guid(q.get('familyId'));
    if (convert && familyId) {
      this.openConvert({ lineId: convert, familyId });
      return;
    }
    const sponsor = guid(q.get('sponsor'));
    if (sponsor) {
      this.openDetails(sponsor);
      return;
    }
    const pay = guid(q.get('pay'));
    const balance = guid(q.get('balance'));
    if (pay || balance) {
      // These forms need the sponsor's month row first.
      this.api.sponsorMonth((pay ?? balance)!).subscribe({
        next: (detail) => (pay ? this.openPayment(detail.sponsor) : this.openBalance(detail.sponsor)),
        error: () => this.clearPresets(),
      });
    }
  }
}
