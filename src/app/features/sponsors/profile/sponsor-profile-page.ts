import { SponsorBalanceCard } from './sponsor-balance-card';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AmsDate } from '@ui/date/date';
import { catchError, map, of } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions, InventoryPermissions, KitchenPermissions, SuppliersPermissions } from '@core/permissions/permissions';
import { LendingApiService } from '@data/inventory/lending-api.service';
import { TERMS } from '@core/terms/terms';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import type { SpnExportFormat, SpnNeedSummary, SpnSponsorFamily, SpnSponsorMonth, SpnSponsorshipSummary, SpnStatementPayment } from '@data/sponsors/models/spn.model';
import { SponsorsApiService } from '@data/sponsors/sponsors-api.service';
import { formatDateOnly, formatMonth } from '@util/date';
import { enumLabel } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsContactLinks } from '@ui/contact-links/contact-links';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsKpiRow, type KpiItem } from '@ui/kpi-row/kpi-row';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsOpener } from '@ui/opener/opener';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsRecordTop } from '@ui/record-top/record-top';
import { AmsPill, type PillVariant } from '@ui/pill/pill';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { AmsTabs, type TabItem } from '@ui/tabs/tabs';
import { SponsorDialog, type SponsorDraftSource } from '../form/sponsor-dialog';
import { SpnNeedForm } from '../engine/needs/spn-need-form';
import { SpnNeedWindow } from '../engine/needs/spn-need-window';
import { needStatusVariant } from '../engine/spn-shared';
import { spnTable } from '../engine/spn-table';
import { safeRxResource } from '@util/safe-resource';

const TABS = [
  { id: 'sponsorships', label: 'الكفالات', money: true },
  { id: 'statement', label: 'كشف الكفيل', money: true },
  { id: 'needs', label: 'احتياجات له', money: true },
  { id: 'kitchen', label: 'رعاية المطبخ', money: false },
  { id: 'lending', label: 'أجهزة معارة', money: false },
  { id: 'info', label: 'البيانات', money: false },
] as const;
type TabId = (typeof TABS)[number]['id'];

/** Older links to the tabs the sponsorship engine replaced land on the sponsor statement. */
const OLD_TABS: Readonly<Record<string, TabId>> = { dues: 'statement', payments: 'statement', history: 'statement', month: 'statement', months: 'statement', ledger: 'statement' };

/**
 * A sponsor's page - `/sponsors/<id>/<tab>` (SPN). The sponsor is one read, `GET /api/spn/sponsors/{id}` (money null without
 * `Beneficiaries.Sponsorships.View`). Tabs: الكفالات (the engine's sponsorships with this sponsor as a member) · كشف الكفيل
 * (`/api/spn/reports/sponsors/{id}`: months, households, dues, payments, with its exports) · رعاية المطبخ · أجهزة معارة ·
 * البيانات. Sponsorship actions open the engine's own windows on `/sponsorships` through query presets (a feature never
 * imports another).
 */
@Component({
  selector: 'app-sponsor-profile-page',
  imports: [
    SponsorBalanceCard,
    RouterLink,
    AmsButton,
    AmsCard,
    AmsCellTemplateDirective,
    AmsContactLinks,
    AmsDate,
    AmsEmpty,
    AmsKpiRow,
    AmsLoadError,
    AmsLoading,
    AmsOpener,
    AmsPageFrame,
    AmsPill,
    AmsRecordTop,
    AmsTable,
    AmsTabs,
    SponsorDialog,
    SpnNeedForm,
    SpnNeedWindow,
  ],
  templateUrl: './sponsor-profile-page.html',
  styleUrl: './sponsor-profile-page.scss',
})
export class SponsorProfilePage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly sponsorsApi = inject(SponsorsApiService);
  private readonly spn = inject(SpnApiService);
  private readonly permissions = inject(PermissionService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly T = TERMS;

  protected readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id') ?? '')), { initialValue: this.route.snapshot.paramMap.get('id') ?? '' });
  private readonly tabParam = toSignal(this.route.paramMap.pipe(map((p) => p.get('tab'))), { initialValue: this.route.snapshot.paramMap.get('tab') });
  private readonly query = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });
  /** The list it was opened from, with its filters. */
  protected readonly backLink = computed(() => {
    const r = this.query().get('returnUrl');
    return this.router.parseUrl(r && r.startsWith('/sponsors') ? r : '/sponsorships?tab=people');
  });

  protected readonly canMoney = computed(() => this.permissions.has(BeneficiariesPermissions.Sponsorships.View));
  protected readonly canManage = computed(() => this.permissions.has(BeneficiariesPermissions.Sponsorships.Manage));
  protected readonly canPay = computed(() => this.permissions.has(BeneficiariesPermissions.SponsorPayments.Record));
  protected readonly canEdit = computed(() => this.permissions.has(SuppliersPermissions.Suppliers.Update));
  protected readonly canKitchen = computed(() =>
    [KitchenPermissions.Production.View, KitchenPermissions.MealDistributions.View].some((p) => this.permissions.has(p)),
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
  /** There is a sponsor to act on. */
  protected readonly shown = computed(() => !!this.sponsor() && !this.notFound());
  protected readonly loadFailed = computed(() => !!this.sponsorRes.error() && !this.notFound());

  protected readonly sponsorships = safeRxResource({
    params: () => (this.canMoney() ? { id: this.id(), t: this.reload() } : null),
    stream: ({ params }) =>
      params ? this.spn.sponsorships({ supplierId: params.id, pageSize: 500, page: 0 }).pipe(map((p) => p.items)) : of([] as readonly SpnSponsorshipSummary[]),
  });
  protected readonly kitchen = safeRxResource({
    params: () => (this.canKitchen() && this.active() === 'kitchen' ? this.id() : null),
    stream: ({ params }) => (params ? this.sponsorsApi.kitchen(params) : of(null)),
  });
  /** LR W3 (plan §8): the donor's lendable units - how many, on loan now, retired, how often lent, households served. */
  private readonly lendingApi = inject(LendingApiService);
  protected readonly canLending = computed(() =>
    [InventoryPermissions.Lending.View, SuppliersPermissions.Suppliers.View, BeneficiariesPermissions.Sponsorships.View].some((p) => this.permissions.has(p)),
  );
  protected readonly lending = safeRxResource({
    params: () => (this.canLending() && this.active() === 'lending' ? this.id() : null),
    stream: ({ params }) => (params ? this.lendingApi.supplierUnits(params).pipe(catchError(() => of(null))) : of(null)),
  });
  protected readonly lendingKpis = computed<readonly KpiItem[]>(() => {
    const u = this.lending.value();
    if (!u) return [];
    return [
      { key: 'units', label: 'أجهزة مُتبرَّع بها', value: String(u.units) },
      { key: 'available', label: 'متاحة', value: String(u.available) },
      { key: 'onLoan', label: 'معارة الآن', value: String(u.onLoan), tone: 'accent' },
      { key: 'loans', label: 'مرات الإعارة', value: String(u.totalLoans) },
      { key: 'households', label: 'مستفيدون خدمتهم', value: String(u.householdsServed) },
      { key: 'retired', label: 'مُكهّنة', value: String(u.retired) },
    ];
  });

  // ─── «احتياجات له» (SPN-R: needs whose recipient is this sponsor) ─────────────────────────────────────────────────
  protected readonly needsRes = safeRxResource({
    params: () => (this.canMoney() && this.active() === 'needs' ? { id: this.id(), t: this.reload() } : null),
    stream: ({ params }) =>
      params ? this.spn.needs({ supplierId: params.id, page: 0, pageSize: 500 }).pipe(map((p) => p.items)) : of([] as readonly SpnNeedSummary[]),
  });
  protected readonly needFormOpen = signal(false);
  protected readonly needFormId = signal<string | null>(null);
  protected readonly needOpenId = signal<string | null>(null);
  protected readonly needVariant = needStatusVariant;
  protected needLabel(group: 'spnNeedStatus' | 'spnNature', value: string): string {
    return enumLabel(group, value);
  }
  protected newNeed(): void {
    this.needFormId.set(null);
    this.needFormOpen.set(true);
  }
  protected editNeed(id: string): void {
    this.needOpenId.set(null);
    this.needFormId.set(id);
    this.needFormOpen.set(true);
  }
  protected afterNeedSave(id: string): void {
    this.reload.update((n) => n + 1);
    if (!this.needFormId()) this.needOpenId.set(id);
  }

  // ─── «كشف الكفيل» (the SPN sponsor report: months, families, dues, payments) ─────────────────────────────────────
  protected readonly reportRes = safeRxResource({
    params: () => (this.canMoney() && this.active() === 'statement' ? { id: this.id(), t: this.reload() } : null),
    stream: ({ params }) => (params ? this.spn.sponsorReport(params.id, {}) : of(null)),
  });
  protected readonly report = computed(() => (this.reportRes.hasValue() ? this.reportRes.value() : null));
  protected readonly reportKpis = computed<readonly KpiItem[]>(() => {
    const r = this.report();
    if (!r) return [];
    return [
      { key: 'required', label: 'المطلوب', value: money(r.required) },
      { key: 'paid', label: 'المدفوع', value: money(r.paid) },
      { key: 'late', label: 'المتأخر', value: money(r.late), tone: r.late > 0 ? 'danger' : null },
      { key: 'advance', label: 'مدفوع مقدمًا', value: money(r.advance), tone: r.advance > 0 ? 'accent' : null },
    ];
  });
  protected readonly byId = (r: { readonly id: string }): string => r.id;
  protected readonly sponsorshipTable = spnTable<SpnSponsorshipSummary>([
    { key: 'name', label: 'الكفالة', stackRole: 'main', text: (s) => s.nameAr },
    { key: 'type', label: 'النوع', text: (s) => this.typeOf(s.type) },
    { key: 'families', label: 'الأسر', numeric: true, text: (s) => String(s.activeFamilies) },
    { key: 'needs', label: 'الاحتياجات', numeric: true, text: (s) => String(s.activeNeeds) },
    { key: 'status', label: 'الحالة', stackRole: 'end', text: (s) => this.statusLabel(s.status) },
  ]);
  protected readonly needTable = spnTable<SpnNeedSummary>([
    { key: 'title', label: 'الاحتياج', stackRole: 'main', text: (n) => n.titleAr },
    { key: 'nature', label: 'الطبيعة', text: (n) => this.needLabel('spnNature', n.nature) },
    { key: 'due', label: 'الاستحقاق', text: (n) => formatDateOnly(n.dueDate) },
    { key: 'amount', label: 'التكلفة', numeric: true, text: (n) => (n.currentAmount === null ? '—' : money(n.currentAmount)) },
    { key: 'sponsorship', label: 'الكفالة', text: (n) => n.sponsorshipNumber ?? '—' },
    { key: 'status', label: 'الحالة', stackRole: 'end', text: (n) => this.needLabel('spnNeedStatus', n.status) },
  ]);
  protected readonly monthColumns: readonly TableColumn[] = [
    { key: 'month', label: 'الشهر', stackRole: 'main' },
    { key: 'required', label: 'المطلوب', numeric: true },
    { key: 'paid', label: 'المدفوع', numeric: true },
    { key: 'late', label: 'المتأخر', numeric: true, stackRole: 'end' },
  ];
  protected readonly monthId = (m: SpnSponsorMonth) => m.month;
  protected readonly monthText = (m: SpnSponsorMonth, key: string): string =>
    key === 'month' ? formatMonth(m.month) : key === 'required' ? money(m.required) : key === 'paid' ? money(m.paid) : key === 'late' ? money(m.late) : '';
  protected readonly familyColumns: readonly TableColumn[] = [
    { key: 'family', label: TERMS.household, stackRole: 'main' },
    { key: 'sponsorship', label: 'الكفالة' },
    { key: 'needs', label: 'الاحتياجات', numeric: true },
    { key: 'due', label: 'المستحق', numeric: true, stackRole: 'end' },
  ];
  protected readonly familyId = (f: SpnSponsorFamily) => `${f.sponsorshipNumber}-${f.familyId ?? f.label}`;
  protected readonly familyText = (f: SpnSponsorFamily, key: string): string =>
    key === 'family' ? f.label : key === 'sponsorship' ? f.sponsorshipNumber : key === 'needs' ? String(f.needs) : key === 'due' ? money(f.due) : '';
  protected readonly paymentColumns: readonly TableColumn[] = [
    { key: 'number', label: 'الرقم', stackRole: 'main' },
    { key: 'date', label: 'التاريخ' },
    { key: 'amount', label: 'المبلغ', numeric: true, stackRole: 'end' },
    { key: 'status', label: 'الحالة' },
  ];
  protected readonly paymentId = (p: SpnStatementPayment) => p.id;
  protected readonly paymentText = (p: SpnStatementPayment, key: string): string =>
    key === 'number' ? p.number : key === 'date' ? formatDateOnly(p.paidOn) : key === 'amount' ? money(p.amount) : key === 'status' ? enumLabel('spnPaymentStatus', p.status) : '';
  protected paymentVariant(s: string): PillVariant {
    return s === 'Approved' ? 'success' : s === 'Pending' ? 'warning' : s === 'Rejected' ? 'danger' : 'archived';
  }
  protected readonly formats: readonly { id: SpnExportFormat; label: string }[] = [
    { id: 'pdf', label: 'بي دي إف' },
    { id: 'docx', label: 'وورد' },
    { id: 'xlsx', label: 'إكسل' },
    { id: 'csv', label: 'CSV' },
  ];
  protected readonly exporting = signal(false);
  protected async exportReport(format: SpnExportFormat): Promise<void> {
    this.exporting.set(true);
    try {
      await this.spn.export('sponsor', format, {}, this.id());
    } catch (error: unknown) {
      this.toast.show(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'تعذّر التصدير.', 'danger');
    } finally {
      this.exporting.set(false);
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
  protected readonly kpis = computed<readonly KpiItem[]>(() => {
    const r = this.sponsor();
    if (!r || r.requiredThisMonth === null) return [];
    const m = (v: number | null) => (v === null ? '—' : money(v));
    return [
      { key: 'active', label: 'كفالات نشطة', value: String(r.activeSponsorships ?? 0) },
      { key: 'monthly', label: 'الالتزام الشهري', value: m(r.monthlyCommitment) },
      { key: 'due', label: 'المستحق', value: m(r.totalDue), tone: (r.totalDue ?? 0) > 0 ? 'danger' : null },
      { key: 'advance', label: 'مدفوع مقدمًا', value: m(r.advance), tone: (r.advance ?? 0) > 0 ? 'accent' : null },
      { key: 'last', label: 'آخر دفعة', value: r.lastPaymentDate ? formatDateOnly(r.lastPaymentDate) : '—' },
    ];
  });

  protected readonly money = money;
  protected readonly dateOf = formatDateOnly;
  protected statusLabel(s: string): string {
    return enumLabel('spnSponsorshipStatus', s);
  }
  protected typeOf(s: string): string {
    return enumLabel('spnSponsorshipType', s);
  }
  protected statusVariant(s: string): PillVariant {
    return s === 'Active' ? 'success' : s === 'Suspended' ? 'warning' : s === 'Draft' ? 'neutral' : 'archived';
  }
  protected readonly pill = docStatusPill;
  protected distributionStatus(s: string): string {
    return enumLabel('mealDistributionStatus', s);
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
  /** F1: every field the dialog edits comes from the page's one `/api/spn/sponsors/{id}` row (address, tax number and
   * notes included) - no suppliers-list read. */
  protected openEdit(): void {
    const s = this.sponsor();
    this.editExtras.set(s ? { address: s.address ?? null, taxNumber: s.taxNumber ?? null, notes: s.notes ?? null } : null);
    this.editOpen.set(true);
  }
  protected onSaved(): void {
    this.reload.update((n) => n + 1);
  }
  private goEngine(tab: string, extra: Record<string, string>): void {
    void this.router.navigate(['/sponsorships'], { queryParams: { tab, ...extra } });
  }
  protected recordPayment(): void {
    this.goEngine('payments', { new: '1', supplierId: this.id() });
  }
  protected newSponsorship(): void {
    this.goEngine('sponsorships', { new: '1', sponsorId: this.id() });
  }
}
