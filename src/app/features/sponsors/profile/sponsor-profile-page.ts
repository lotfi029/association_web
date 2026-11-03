import { Component, computed, inject, signal } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { catchError, forkJoin, map, of } from 'rxjs';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions, KitchenPermissions, SuppliersPermissions } from '@core/permissions/permissions';
import { TERMS } from '@core/terms/terms';
import type { SponsorshipDetail, SponsorshipSummary } from '@data/finance/models/sponsorship.model';
import { SponsorshipsApiService } from '@data/finance/sponsorships-api.service';
import { SponsorsApiService, type SponsorListItem } from '@data/sponsors/sponsors-api.service';
import { SuppliersApiService } from '@data/suppliers/suppliers-api.service';
import { formatDateOnly } from '@util/date';
import { enumLabel } from '@util/enum-labels';
import { monthStatusLabel, monthStatusVariant } from '@util/sponsorship-month';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsContactLinks } from '@ui/contact-links/contact-links';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsIcon } from '@ui/icon/icon';
import { AmsKpiRow, type KpiItem } from '@ui/kpi-row/kpi-row';
import { AmsPill } from '@ui/pill/pill';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { AmsTabs, type TabItem } from '@ui/tabs/tabs';
import { SponsorDialog, type SponsorDraftSource } from '../form/sponsor-dialog';

const TABS = [
  { id: 'sponsorships', label: 'الكفالات', money: true },
  { id: 'dues', label: 'المستحقات', money: true },
  { id: 'payments', label: 'المدفوعات', money: true },
  { id: 'kitchen', label: 'رعاية المطبخ', money: false },
  { id: 'info', label: 'البيانات والإعدادات', money: false },
  { id: 'history', label: 'السجل', money: true },
] as const;
type TabId = (typeof TABS)[number]['id'];

/** At most this many sponsorships are read in detail for «المدفوعات» / «السجل» (no per-sponsor payments read exists). */
const DETAIL_CAP = 20;

/**
 * RD2 (redesign v2, R6.2): a sponsor's page - `/sponsors/<id>/<tab>`. Header: initials, name, type, status, the contact
 * bar (tel / WhatsApp / email); actions «تعديل» (the M1 sponsor dialog) and «كفالة جديدة» (Finance's own form, the
 * sponsor preset). KPIs from the sponsors list row (fund-scoped, `Finance.Sponsorships.View` only). Tabs: الكفالات
 * (Finance's per-sponsor read, with this month's status) · المستحقات (`/sponsors/{id}/dues`) · المدفوعات (from the
 * sponsorships' own payments) · رعاية المطبخ (Kitchen's summary; each part behind its own view) · البيانات والإعدادات
 * (the supplier's fields + the grace days, `Sponsorships.Manage`) · السجل (sponsorship starts/ends and payments,
 * newest first). The money tabs exist only with `Finance.Sponsorships.View`.
 */
@Component({
  selector: 'app-sponsor-profile-page',
  imports: [RouterLink, AmsButton, AmsCard, AmsContactLinks, AmsEmpty, AmsIcon, AmsKpiRow, AmsPill, AmsTabs, SponsorDialog],
  templateUrl: './sponsor-profile-page.html',
  styleUrl: './sponsor-profile-page.scss',
})
export class SponsorProfilePage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly suppliersApi = inject(SuppliersApiService);
  private readonly sponsorsApi = inject(SponsorsApiService);
  private readonly sponsorshipsApi = inject(SponsorshipsApiService);
  private readonly permissions = inject(PermissionService);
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
  protected readonly canEdit = computed(() => this.permissions.has(SuppliersPermissions.Suppliers.Update));
  protected readonly canKitchen = computed(() =>
    [KitchenPermissions.Meals.View, KitchenPermissions.Production.View, KitchenPermissions.Seasons.View].some((p) => this.permissions.has(p)),
  );

  // ─── data ────────────────────────────────────────────────────────────────────────────────────────────────────────
  private readonly reload = signal(0);
  private readonly supplierRes = rxResource({ params: () => ({ id: this.id(), t: this.reload() }), stream: () => this.suppliersApi.list(true) });
  protected readonly supplier = computed(() => (this.supplierRes.hasValue() ? (this.supplierRes.value().find((s) => s.id === this.id()) ?? null) : null));
  protected readonly notFound = computed(() => this.supplierRes.hasValue() && (!this.supplier() || this.supplier()!.supplierType === 'Vendor'));
  /** The list row (KPIs): the sponsors read, searched by name, this id picked. */
  private readonly rowRes = rxResource({
    params: () => ({ name: this.supplier()?.nameAr ?? null, t: this.reload() }),
    stream: ({ params }) => (params.name ? this.sponsorsApi.page({ search: params.name, pageSize: 50 }).pipe(map((p) => p.items)) : of([] as readonly SponsorListItem[])),
  });
  protected readonly row = computed(() => (this.rowRes.hasValue() ? (this.rowRes.value().find((r) => r.id === this.id()) ?? null) : null));
  protected readonly sponsorships = rxResource({
    params: () => (this.canMoney() ? this.id() : null),
    stream: ({ params }) => (params ? this.sponsorshipsApi.bySponsor(params) : of([] as readonly SponsorshipSummary[])),
  });
  protected readonly dues = rxResource({
    params: () => (this.canMoney() && this.active() === 'dues' ? this.id() : null),
    stream: ({ params }) => (params ? this.sponsorsApi.dues(params) : of(null)),
  });
  protected readonly kitchen = rxResource({
    params: () => (this.canKitchen() && this.active() === 'kitchen' ? this.id() : null),
    stream: ({ params }) => (params ? this.sponsorsApi.kitchen(params).pipe(catchError(() => of(null))) : of(null)),
  });
  protected readonly grace = rxResource({
    params: () => (this.canManage() && (this.active() === 'info' || this.editOpen()) ? this.id() : null),
    stream: ({ params }) => (params ? this.sponsorshipsApi.settings(params).pipe(catchError(() => of(null))) : of(null)),
  });
  /** «المدفوعات» / «السجل»: the first 20 sponsorships in detail (their payments). */
  private readonly details = rxResource({
    params: () => (this.canMoney() && (this.active() === 'payments' || this.active() === 'history') ? (this.sponsorships.value() ?? []).slice(0, DETAIL_CAP).map((s) => s.id) : null),
    stream: ({ params }) =>
      params && params.length ? forkJoin(params.map((id) => this.sponsorshipsApi.get(id).pipe(catchError(() => of(null))))) : of([] as (SponsorshipDetail | null)[]),
  });
  protected readonly capped = computed(() => (this.sponsorships.value()?.length ?? 0) > DETAIL_CAP);
  protected readonly payments = computed(() =>
    (this.details.value() ?? [])
      .filter((d): d is SponsorshipDetail => !!d)
      .flatMap((d) => d.payments.map((p) => ({ ...p, sponsorshipNumber: d.number, familyNameAr: d.familyNameAr, sponsorshipId: d.id })))
      .sort((a, b) => b.date.localeCompare(a.date)),
  );
  protected readonly history = computed(() => {
    const events: { date: string; text: string; kind: string }[] = [];
    for (const s of this.sponsorships.value() ?? []) {
      events.push({ date: s.startDate, text: `بدء الكفالة ${s.number} — ${s.familyNameAr}`, kind: 'start' });
      if (s.endDate && s.status !== 'Active') events.push({ date: s.endDate, text: `نهاية الكفالة ${s.number} (${enumLabel('sponsorshipStatus', s.status)})`, kind: 'end' });
    }
    for (const p of this.payments()) events.push({ date: p.date, text: `دفعة ${p.number} على ${p.sponsorshipNumber} — ${money(p.amount)}`, kind: 'payment' });
    return events.sort((a, b) => b.date.localeCompare(a.date));
  });

  // ─── tabs ────────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly tabs = computed<readonly TabItem[]>(() =>
    TABS.filter((t) => (!t.money || this.canMoney()) && (t.id !== 'kitchen' || this.canKitchen())).map((t) => ({ id: t.id, label: t.label, count: null })),
  );
  protected readonly active = computed<TabId>(() => {
    const wanted = this.tabParam() as TabId | null;
    const ids = this.tabs().map((t) => t.id);
    return (wanted && ids.includes(wanted) ? wanted : (ids[0] as TabId)) ?? 'info';
  });
  protected selectTab(id: string): void {
    void this.router.navigate(['/sponsors', this.id(), id], { queryParams: { returnUrl: this.query().get('returnUrl') ?? null }, replaceUrl: true });
  }

  // ─── header ──────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly typeLabel = (t: string) => enumLabel('supplierType', t);
  protected readonly initials = computed(() => (this.supplier()?.nameAr ?? '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w.charAt(0)).join(' '));
  protected readonly kpis = computed<readonly KpiItem[]>(() => {
    const r = this.row();
    if (!r || r.totalDue === null) return [];
    const m = (v: number | null) => (v === null ? '—' : money(v));
    return [
      { key: 'active', label: 'كفالات نشطة', value: String(r.activeSponsorships ?? 0) },
      { key: 'monthly', label: 'الالتزام الشهري', value: m(r.monthlyCommitment) },
      { key: 'required', label: 'مطلوب هذا الشهر', value: m(r.requiredThisMonth) },
      { key: 'paid', label: 'مدفوع هذا الشهر', value: m(r.paidThisMonth) },
      { key: 'late', label: 'متأخرات سابقة', value: m(r.lateEarlierMonths), tone: (r.lateEarlierMonths ?? 0) > 0 ? 'danger' : null },
      { key: 'total', label: 'إجمالي المستحق', value: m(r.totalDue), tone: r.isLate ? 'danger' : null },
      { key: 'advance', label: 'مدفوع مقدمًا', value: m(r.advance), tone: 'accent' },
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

  // ─── actions ─────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly editOpen = signal(false);
  protected readonly dialogSource = computed<SponsorDraftSource | null>(() => {
    const s = this.supplier();
    return s ? { ...s, id: s.id } : null;
  });
  protected onSaved(): void {
    this.reload.update((n) => n + 1);
    this.grace.reload();
  }
  protected newSponsorship(): void {
    void this.router.navigate(['/finance/sponsorships'], { queryParams: { tab: 'sponsorships', new: '1', sponsorId: this.id() } });
  }
}
