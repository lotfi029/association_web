import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AmsDate } from '@ui/date/date';
import { catchError, firstValueFrom, map, of } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions, InventoryPermissions, KitchenPermissions, SuppliersPermissions } from '@core/permissions/permissions';
import { LendingApiService } from '@data/inventory/lending-api.service';
import { TERMS } from '@core/terms/terms';
import type { SponsorshipSummary } from '@data/finance/models/sponsorship.model';
import type { SponsorLedgerLine, SponsorMonthCreditItem, SponsorMonthHousehold, SponsorPastMonth } from '@data/finance/models/sponsor-month.model';
import { SponsorMonthApiService } from '@data/finance/sponsor-month-api.service';
import { SponsorshipsApiService } from '@data/finance/sponsorships-api.service';
import { SponsorsApiService } from '@data/sponsors/sponsors-api.service';
import { addMonths, formatDateOnly, formatMonth } from '@util/date';
import { enumLabel } from '@util/enum-labels';
import { monthStatusLabel, monthStatusVariant } from '@util/sponsorship-month';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsContactLinks } from '@ui/contact-links/contact-links';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsIcon } from '@ui/icon/icon';
import { AmsKpiRow, type KpiItem } from '@ui/kpi-row/kpi-row';
import { AmsPager, type PageChange } from '@ui/pager/pager';
import { AmsPill, type PillVariant } from '@ui/pill/pill';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { AmsTabs, type TabItem } from '@ui/tabs/tabs';
import { SponsorDialog, type SponsorDraftSource } from '../form/sponsor-dialog';
import { safeRxResource } from '@util/safe-resource';

const TABS = [
  { id: 'sponsorships', label: 'الكفالات', money: true },
  { id: 'month', label: 'الشهر', money: true },
  { id: 'months', label: 'الأشهر السابقة', money: true },
  { id: 'ledger', label: 'حركة الرصيد', money: true },
  { id: 'kitchen', label: 'رعاية المطبخ', money: false },
  { id: 'lending', label: 'أجهزة معارة', money: false },
  { id: 'info', label: 'البيانات والإعدادات', money: false },
] as const;
type TabId = (typeof TABS)[number]['id'];

/** Older links (before SPM) to the replaced tabs land on their successors. */
const OLD_TABS: Readonly<Record<string, TabId>> = { dues: 'month', payments: 'months', history: 'ledger' };

const LEDGER_PAGE_SIZE = 20;

/** A Monthly sponsorship row as the API sends it (SPM S2 appended fields; the shared model gains them separately). */
type MonthlySummary = SponsorshipSummary & {
  readonly model?: number;
  readonly monthlyAmount?: number | null;
  readonly needCategoryNameAr?: string | null;
  readonly thisMonthAr?: string | null;
};

const PAYMENT_STATE: Readonly<Record<string, string>> = {
  Approved: 'معتمدة',
  Pending: 'قيد الاعتماد',
  Reversed: 'معكوسة',
  Rejected: 'مرفوضة',
  Cancelled: 'ملغاة',
};
const CREDIT_STATE: Readonly<Record<string, string>> = {
  Counted: 'محسوب',
  Pending: 'قيد الاعتماد',
  Void: 'ملغى (الدفعة لم تُعتمد)',
  Cancelled: 'ملغى',
};
const STATE_VARIANT: Readonly<Record<string, PillVariant>> = {
  Approved: 'success',
  Counted: 'success',
  Pending: 'warning',
  Reversed: 'archived',
  Rejected: 'danger',
  Cancelled: 'archived',
  Void: 'archived',
};

/**
 * RD2 (redesign v2, R6.2) + SPM (plan §4.2, review fixes F1/F2): a sponsor's page - `/sponsors/<id>/<tab>`.
 * F1: the sponsor is ONE read, `GET /api/finance/sponsors/{id}` (money null without `Finance.Sponsorships.View`) - no
 * suppliers list and no name search. Tabs: الكفالات (Finance's per-sponsor read) · الشهر (`/sponsors/{id}/month`, the
 * dashboard's details: KPIs, households, the month's credits, a month switcher) · الأشهر السابقة (`/months?take=12`) ·
 * حركة الرصيد (`/ledger`, paged, «إلغاء الحساب» per cancellable credit with Manage) · رعاية المطبخ · البيانات والإعدادات.
 * The money tabs exist only with `Finance.Sponsorships.View`. Money actions open Finance's own forms through route
 * presets (D-21: a feature never imports another).
 */
@Component({
  selector: 'app-sponsor-profile-page',
  imports: [
    RouterLink,
    AmsButton,
    AmsCard,
    AmsCellTemplateDirective,
    AmsConfirmDialog,
    AmsContactLinks,
    AmsDate,
    AmsEmpty,
    AmsIcon,
    AmsKpiRow,
    AmsPager,
    AmsPill,
    AmsTable,
    AmsTabs,
    SponsorDialog,
  ],
  templateUrl: './sponsor-profile-page.html',
  styleUrl: './sponsor-profile-page.scss',
})
export class SponsorProfilePage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly sponsorsApi = inject(SponsorsApiService);
  private readonly monthApi = inject(SponsorMonthApiService);
  private readonly sponsorshipsApi = inject(SponsorshipsApiService);
  private readonly permissions = inject(PermissionService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly T = TERMS;

  protected readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id') ?? '')), { initialValue: this.route.snapshot.paramMap.get('id') ?? '' });
  private readonly tabParam = toSignal(this.route.paramMap.pipe(map((p) => p.get('tab'))), { initialValue: this.route.snapshot.paramMap.get('tab') });
  private readonly query = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });
  protected readonly returnUrl = computed(() => {
    const r = this.query().get('returnUrl');
    return r && r.startsWith('/sponsors') ? r : '/sponsors';
  });
  protected goBack(event: Event): void {
    event.preventDefault();
    void this.router.navigateByUrl(this.returnUrl());
  }

  protected readonly canMoney = computed(() => this.permissions.has(FinancePermissions.Sponsorships.View));
  protected readonly canManage = computed(() => this.permissions.has(FinancePermissions.Sponsorships.Manage));
  protected readonly canPay = computed(() => this.permissions.has(FinancePermissions.Sponsorships.RecordPayment));
  protected readonly canEdit = computed(() => this.permissions.has(SuppliersPermissions.Suppliers.Update));
  protected readonly canKitchen = computed(() =>
    [KitchenPermissions.Production.View, KitchenPermissions.Seasons.View].some((p) => this.permissions.has(p)),
  );

  // ─── the sponsor (F1: one read) ──────────────────────────────────────────────────────────────────────────────────
  private readonly reload = signal(0);
  private readonly sponsorRes = safeRxResource({ params: () => ({ id: this.id(), t: this.reload() }), stream: ({ params }) => this.sponsorsApi.get(params.id) });
  protected readonly sponsor = computed(() => (this.sponsorRes.hasValue() ? this.sponsorRes.value() : null));
  protected readonly notFound = computed(() => {
    const e = this.sponsorRes.error();
    if (e) return e instanceof HttpErrorResponse && (e.status === 404 || e.status === 400);
    return !!this.sponsor() && this.sponsor()!.supplierType === 'Vendor';
  });
  protected readonly loadFailed = computed(() => !!this.sponsorRes.error() && !this.notFound());

  protected readonly sponsorships = safeRxResource({
    params: () => (this.canMoney() ? { id: this.id(), t: this.reload() } : null),
    stream: ({ params }) => (params ? this.sponsorshipsApi.bySponsor(params.id).pipe(map((l) => l as readonly MonthlySummary[])) : of([] as readonly MonthlySummary[])),
  });
  protected readonly kitchen = safeRxResource({
    params: () => (this.canKitchen() && this.active() === 'kitchen' ? this.id() : null),
    stream: ({ params }) => (params ? this.sponsorsApi.kitchen(params).pipe(catchError(() => of(null))) : of(null)),
  });
  /** LR W3 (plan §8): the donor's lendable units - how many, on loan now, retired, how often lent, households served. */
  private readonly lendingApi = inject(LendingApiService);
  protected readonly canLending = computed(() =>
    [InventoryPermissions.Lending.View, SuppliersPermissions.Suppliers.View, FinancePermissions.Sponsorships.View].some((p) => this.permissions.has(p)),
  );
  protected readonly lending = safeRxResource({
    params: () => (this.canLending() && this.active() === 'lending' ? this.id() : null),
    stream: ({ params }) => (params ? this.lendingApi.supplierUnits(params).pipe(catchError(() => of(null))) : of(null)),
  });
  protected readonly lendingKpis = computed<readonly KpiItem[]>(() => {
    const u = this.lending.value();
    if (!u) return [];
    return [
      { key: 'units', label: 'وحدات مُتبرَّع بها', value: String(u.units) },
      { key: 'available', label: 'متاحة', value: String(u.available) },
      { key: 'onLoan', label: 'معارة الآن', value: String(u.onLoan), tone: 'accent' },
      { key: 'loans', label: 'مرات الإعارة', value: String(u.totalLoans) },
      { key: 'households', label: 'مستفيدون خدمتهم', value: String(u.householdsServed) },
      { key: 'retired', label: 'مُكهّنة', value: String(u.retired) },
    ];
  });

  protected readonly grace = safeRxResource({
    params: () => (this.canManage() && (this.active() === 'info' || this.editOpen()) ? this.id() : null),
    stream: ({ params }) => (params ? this.sponsorshipsApi.settings(params).pipe(catchError(() => of(null))) : of(null)),
  });

  // ─── «الشهر» ────────────────────────────────────────────────────────────────────────────────────────────────────
  /** null = the sponsor's own shown month (plan §2); a `YYYY-MM-01` = «عرض يدوي». */
  protected readonly month = signal<string | null>(null);
  /** The default month, kept from the last read without a month (for «العودة إلى …»). */
  private readonly defaultMonth = signal<{ month: string; monthAr: string } | null>(null);
  protected readonly monthRes = safeRxResource({
    params: () => (this.canMoney() && this.active() === 'month' ? { id: this.id(), month: this.month(), t: this.reload() } : null),
    stream: ({ params }) => (params ? this.monthApi.sponsorMonth(params.id, params.month) : of(null)),
  });
  protected readonly detail = computed(() => (this.monthRes.hasValue() ? this.monthRes.value() : null));
  private readonly keepDefault = effect(() => {
    const d = this.detail();
    if (d && untracked(() => this.month()) === null) this.defaultMonth.set({ month: d.sponsor.month, monthAr: d.sponsor.monthAr });
  });
  protected readonly isManual = computed(() => this.month() !== null && this.month() !== this.defaultMonth()?.month);
  protected readonly defaultMonthAr = computed(() => this.defaultMonth()?.monthAr ?? '');
  protected stepMonth(delta: number): void {
    const current = this.detail()?.sponsor.month ?? this.month();
    if (!current) return;
    const next = addMonths(current.slice(0, 7) + '-01', delta);
    this.month.set(next === this.defaultMonth()?.month ? null : next);
  }
  protected backToDefault(): void {
    this.month.set(null);
  }
  protected readonly monthKpis = computed<readonly KpiItem[]>(() => {
    const r = this.detail()?.sponsor;
    if (!r) return [];
    return [
      { key: 'required', label: 'المطلوب منه', value: money(r.required) },
      { key: 'households', label: 'يكفلهم', value: `${r.households} مستفيد` },
      { key: 'paid', label: 'المدفوع', value: money(r.paid) },
      { key: 'remaining', label: 'المتبقي', value: money(r.remaining), tone: r.remaining > 0 ? 'danger' : null },
      { key: 'balance', label: 'رصيد الكافل', value: money(r.balance), tone: r.balance > 0 ? 'accent' : null },
    ];
  });
  protected readonly monthDot = computed(() => (this.isManual() ? 'manual' : this.detail()?.sponsor.monthKind === 'Next' ? 'next' : 'current'));
  protected readonly pending = computed(() => {
    const r = this.detail()?.sponsor;
    return r ? r.pendingCredits : 0;
  });
  protected readonly householdColumns: readonly TableColumn[] = [
    { key: 'family', label: 'المستفيد', stackRole: 'main' },
    { key: 'person', label: 'الفرد' },
    { key: 'need', label: 'بند الاحتياج' },
    { key: 'amount', label: 'المبلغ الشهري', numeric: true, stackRole: 'end' },
    { key: 'open', label: 'فتح', stackRole: 'action' },
  ];
  protected readonly householdId = (h: SponsorMonthHousehold) => h.sponsorshipId;
  protected readonly householdText = (h: SponsorMonthHousehold, key: string): string => {
    switch (key) {
      case 'family':
        return `${h.familyNameAr} ${h.familyNumber}`;
      case 'person':
        return h.beneficiaryNameAr ?? 'كل الأسرة';
      case 'need':
        return h.needCategoryNameAr ? `${h.needCategoryNameAr} (${h.needAmount === null ? '—' : money(h.needAmount)})` : 'بدون بند';
      case 'amount':
        return money(h.monthlyAmount);
      default:
        return '';
    }
  };
  protected readonly householdFooter = computed<Readonly<Record<string, string>> | null>(() => {
    const d = this.detail();
    return d && d.households.length ? { family: 'الإجمالي', amount: money(d.sponsor.required) } : null;
  });
  protected readonly creditColumns: readonly TableColumn[] = [
    { key: 'date', label: 'التاريخ', stackRole: 'main' },
    { key: 'source', label: 'المصدر' },
    { key: 'amount', label: 'المبلغ', numeric: true, stackRole: 'end' },
  ];
  protected readonly creditId = (c: SponsorMonthCreditItem) => c.id;
  protected readonly creditText = (c: SponsorMonthCreditItem, key: string): string =>
    key === 'date' ? formatDateOnly(c.date) : key === 'source' ? this.sourceLabel(c.source) : key === 'amount' ? money(c.amount) : '';

  // ─── «الأشهر السابقة» ────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly pastRes = safeRxResource({
    params: () => (this.canMoney() && this.active() === 'months' ? { id: this.id(), t: this.reload() } : null),
    stream: ({ params }) => (params ? this.monthApi.pastMonths(params.id, 12) : of([] as readonly SponsorPastMonth[])),
  });
  protected readonly pastColumns: readonly TableColumn[] = [
    { key: 'month', label: 'الشهر', stackRole: 'main' },
    { key: 'required', label: 'المطلوب', numeric: true },
    { key: 'paid', label: 'المدفوع', numeric: true },
    { key: 'remaining', label: 'المتبقي', numeric: true },
    { key: 'status', label: 'الحالة', stackRole: 'end' },
  ];
  protected readonly pastId = (m: SponsorPastMonth) => m.month;
  protected readonly pastText = (m: SponsorPastMonth, key: string): string => {
    switch (key) {
      case 'month':
        return m.monthAr || formatMonth(m.month);
      case 'required':
        return money(m.required);
      case 'paid':
        return money(m.paid);
      case 'remaining':
        return money(m.remaining);
      case 'status':
        return m.statusAr;
      default:
        return '';
    }
  };

  // ─── «حركة الرصيد» ───────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly ledgerPage = signal(1);
  protected readonly ledgerPageSize = signal(LEDGER_PAGE_SIZE);
  protected readonly ledgerRes = safeRxResource({
    params: () => (this.canMoney() && this.active() === 'ledger' ? { id: this.id(), page: this.ledgerPage(), size: this.ledgerPageSize(), t: this.reload() } : null),
    stream: ({ params }) => (params ? this.monthApi.ledger(params.id, params.page, params.size) : of({ items: [] as readonly SponsorLedgerLine[], totalCount: 0 })),
  });
  protected readonly ledger = computed(() => (this.ledgerRes.hasValue() ? this.ledgerRes.value() : { items: [] as readonly SponsorLedgerLine[], totalCount: 0 }));
  protected onLedgerPage(e: PageChange): void {
    this.ledgerPage.set(e.page);
    this.ledgerPageSize.set(e.pageSize);
  }
  protected readonly ledgerColumns = computed<readonly TableColumn[]>(() => [
    { key: 'date', label: 'التاريخ' },
    { key: 'kind', label: 'الحركة', stackRole: 'main' },
    { key: 'source', label: 'المصدر' },
    { key: 'amount', label: 'المبلغ', numeric: true, stackRole: 'end' },
    { key: 'state', label: 'الحالة' },
    { key: 'balance', label: 'الرصيد بعدها', numeric: true },
    ...(this.canManage() ? [{ key: 'actions', label: 'إجراءات', stackRole: 'action' } as TableColumn] : []),
  ]);
  protected readonly ledgerId = (l: SponsorLedgerLine) => `${l.kind}-${l.id}`;
  protected readonly ledgerText = (l: SponsorLedgerLine, key: string): string => {
    switch (key) {
      case 'date':
        return formatDateOnly(l.date);
      case 'kind':
        return this.kindLabel(l);
      case 'source':
        return l.kind === 'Credit' ? this.sourceLabel(l.source) : '—';
      case 'amount':
        return money(l.amount);
      case 'state':
        return this.stateLabel(l);
      case 'balance':
        return money(l.balanceAfter);
      default:
        return '';
    }
  };
  protected kindLabel(l: SponsorLedgerLine): string {
    return l.kind === 'Payment' ? 'دفعة' : `حساب شهر ${formatMonth(l.month)}`;
  }
  protected sourceLabel(source: string | null): string {
    return source === 'Balance' ? 'من الرصيد' : 'دفعة';
  }
  protected stateLabel(l: SponsorLedgerLine): string {
    return (l.kind === 'Payment' ? PAYMENT_STATE[l.state] : CREDIT_STATE[l.state]) ?? '—';
  }
  protected stateVariant(state: string): PillVariant {
    return STATE_VARIANT[state] ?? 'neutral';
  }

  /** «إلغاء الحساب»: the credit goes back to the balance (Manage). */
  protected readonly cancelTarget = signal<SponsorLedgerLine | null>(null);
  protected readonly cancelBusy = signal(false);
  protected readonly cancelText = computed(() => {
    const l = this.cancelTarget();
    return l ? `إلغاء حساب ${money(l.amount)} لشهر ${formatMonth(l.month)}؟ يعود المبلغ إلى رصيد الكافل.` : '';
  });
  protected async confirmCancel(): Promise<void> {
    const l = this.cancelTarget();
    if (!l) return;
    this.cancelBusy.set(true);
    try {
      await firstValueFrom(this.monthApi.cancelCredit(l.id));
      this.toast.show(`تم إلغاء الحساب وإعادة ${money(l.amount)} إلى الرصيد.`, 'success');
      this.cancelTarget.set(null);
      this.reload.update((n) => n + 1);
    } catch (error: unknown) {
      this.toast.show(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.', 'danger');
    } finally {
      this.cancelBusy.set(false);
    }
  }

  // ─── tabs ────────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly tabs = computed<readonly TabItem[]>(() =>
    TABS.filter((t) => (!t.money || this.canMoney()) && (t.id !== 'kitchen' || this.canKitchen()) && (t.id !== 'lending' || this.canLending())).map((t) => ({ id: t.id, label: t.label, count: null })),
  );
  protected readonly active = computed<TabId>(() => {
    const raw = this.tabParam();
    const wanted = (raw && OLD_TABS[raw]) || (raw as TabId | null);
    const ids = this.tabs().map((t) => t.id);
    return (wanted && ids.includes(wanted) ? wanted : (ids[0] as TabId)) ?? 'info';
  });
  protected selectTab(id: string): void {
    void this.router.navigate(['/sponsors', this.id(), id], { queryParams: { returnUrl: this.query().get('returnUrl') ?? null }, replaceUrl: true });
  }

  // ─── header ──────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly typeLabel = (t: string) => enumLabel('supplierType', t);
  protected readonly initials = computed(() => (this.sponsor()?.nameAr ?? '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w.charAt(0)).join(' '));
  protected readonly kpis = computed<readonly KpiItem[]>(() => {
    const r = this.sponsor();
    if (!r || r.requiredThisMonth === null) return [];
    const m = (v: number | null) => (v === null ? '—' : money(v));
    return [
      { key: 'active', label: 'كفالات نشطة', value: String(r.activeSponsorships ?? 0) },
      { key: 'monthly', label: 'الالتزام الشهري', value: m(r.monthlyCommitment) },
      { key: 'balance', label: 'الرصيد', value: m(r.advance), tone: (r.advance ?? 0) > 0 ? 'accent' : null },
      { key: 'last', label: 'آخر دفعة', value: r.lastPaymentDate ? formatDateOnly(r.lastPaymentDate) : '—' },
    ];
  });

  protected readonly money = money;
  protected readonly dateOf = formatDateOnly;
  protected statusLabel(s: string): string {
    return enumLabel('sponsorshipStatus', s);
  }
  protected readonly monthVariant = monthStatusVariant;
  protected readonly monthLabel = monthStatusLabel;
  protected readonly pill = docStatusPill;
  protected monthlyOf(s: MonthlySummary): number {
    return s.monthlyAmount ?? s.amount;
  }

  // ─── actions ─────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly editOpen = signal(false);
  /** F1 leaves the page with the sponsor row only; the supplier's address, tax number and notes are not in it, and the
   *  supplier PUT replaces every field - so «تعديل» reads them once, on demand, before the dialog opens (never on load). */
  private readonly editExtras = signal<{ address: string | null; taxNumber: string | null; notes: string | null } | null>(null);
  /** RVF-LOW (W5): opening another sponsor from this page (A → B, same component) starts B fresh - its own shown month,
   *  the first ledger page, no open dialog of A's. The first run (the page's own sponsor) changes nothing. */
  private lastSponsorId: string | null = null;
  private readonly resetOnSponsorChange = effect(() => {
    const id = this.id();
    untracked(() => {
      if (this.lastSponsorId !== null && this.lastSponsorId !== id) {
        this.month.set(null);
        this.defaultMonth.set(null);
        this.ledgerPage.set(1);
        this.cancelTarget.set(null);
        this.cancelBusy.set(false);
        this.editOpen.set(false);
        this.editExtras.set(null);
      }
      this.lastSponsorId = id;
    });
  });
  protected readonly dialogSource = computed<SponsorDraftSource | null>(() => {
    const s = this.sponsor();
    const x = this.editExtras();
    return s ? { id: s.id, nameAr: s.nameAr, supplierType: s.supplierType, phone: s.phone, email: s.email, contactPerson: s.contactPerson, ...(x ?? {}) } : null;
  });
  /** F1: every field the dialog edits comes from the page's one `/api/finance/sponsors/{id}` row (address, tax number and
   * notes included) - no suppliers-list read. */
  protected openEdit(): void {
    const s = this.sponsor();
    this.editExtras.set(s ? { address: s.address ?? null, taxNumber: s.taxNumber ?? null, notes: s.notes ?? null } : null);
    this.editOpen.set(true);
  }
  protected onSaved(): void {
    this.reload.update((n) => n + 1);
    this.grace.reload();
  }
  private goDashboard(extra: Record<string, string>): void {
    void this.router.navigate(['/finance/sponsorships'], { queryParams: { tab: 'dashboard', ...extra } });
  }
  protected recordPayment(): void {
    this.goDashboard({ pay: this.id() });
  }
  protected useBalance(): void {
    this.goDashboard({ balance: this.id() });
  }
  protected addHousehold(): void {
    this.goDashboard({ addHousehold: '1', sponsorId: this.id() });
  }
  protected newSponsorship(): void {
    void this.router.navigate(['/finance/sponsorships'], { queryParams: { tab: 'sponsorships', new: '1', sponsorId: this.id() } });
  }
}
