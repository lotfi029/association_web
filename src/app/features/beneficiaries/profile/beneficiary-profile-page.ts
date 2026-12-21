import { FamilyFinanceCard } from './family-finance-card';
import { HttpErrorResponse } from '@angular/common/http';
import { TERMS } from '@core/terms/terms';
import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom, map } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { canOpen } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import type { FamilyLendingSummary } from '@data/inventory/models/lending.model';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { BeneficiariesApiService } from '@data/beneficiaries/beneficiaries-api.service';
import type { BeneficiarySummary, BeneficiaryUsage } from '@data/beneficiaries/models/beneficiary.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { formatDateOnly } from '@util/date';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsIcon } from '@ui/icon/icon';
import { AmsKpiRow, type KpiItem } from '@ui/kpi-row/kpi-row';
import { AmsMenuButton, type MenuItem } from '@ui/menu-button/menu-button';
import { AmsPill, priorityVariant } from '@ui/pill/pill';
import { AmsSegmented, type SegmentOption } from '@ui/segmented/segmented';
import type { TabItem } from '@ui/tabs/tabs';
import { BeneficiaryAttachments } from '../attachments/beneficiary-attachments';
import { beneficiaryUsages, usageText } from '../beneficiary-errors';
import { FamilyHousingTab } from '../case-data/housing-tab';
import { FamilyMoneyTab } from '../case-data/money-tab';
import { FamilyResearchTab } from '../case-data/research-tab';
import { FamilyExport } from '../export/family-export';
import { familyStatusLabel, familyStatusVariant } from '../family/family-status';
import { FamilyHistory } from '../history/family-history';
import { FamilyMembersTab } from '../members/members-tab';
import { FamilyNeedsTab } from '../needs/family-needs-tab';
import { FamilyDistributionsTab } from './distributions-tab';
import { FamilyGeneralTab } from './general-tab';
import { FamilyLendingsTab } from './lendings-tab';
import { FamilyInfoWizard } from './family-info-wizard';
import { FamilyStatusDialog } from './family-status-dialog';
import { PROFILE_TAB_GROUPS, PROFILE_TABS, addressText, profileTabOf, type ProfileTabId } from './profile-text';
import { FamilySponsorshipsTab } from './sponsorships-tab';
import { safeHttpResource } from '@util/safe-resource';

/**
 * RD2 (redesign v2, R5.2, P10): the household's page - `/beneficiaries/<id>/<tab>`, a real page (no drawer). Header:
 * initials, name, status, priority, `BEN_`, address, «منذ»; actions «تغيير الحالة» (M1 dialog), «تصدير ▾», «كفالة
 * جديدة» (opens the sponsorship engine's need form on this household), «⋯» (تعديل بيانات المستفيد - the M6 wizard; حذف المستفيد - inactive and
 * unlinked only, Admin). 7 KPIs from the stored totals. Tabs (a bar, a select on phones), each a URL segment; an old
 * `?section=` (the drawer's tab ids) still opens its tab. The crumb goes back to `returnUrl` (the list with its filters,
 * S3) when one is given. A household the API refuses reads «غير موجود أو خارج نطاقك».
 */
@Component({
  selector: 'app-beneficiary-profile-page',
  imports: [
    FamilyFinanceCard,
    RouterLink,
    AmsButton,
    AmsConfirmDialog,
    AmsIcon,
    AmsKpiRow,
    AmsMenuButton,
    AmsPill,
    AmsSegmented,
    BeneficiaryAttachments,
    FamilyDistributionsTab,
    FamilyExport,
    FamilyGeneralTab,
    FamilyLendingsTab,
    FamilyHistory,
    FamilyHousingTab,
    FamilyInfoWizard,
    FamilyMembersTab,
    FamilyMoneyTab,
    FamilyNeedsTab,
    FamilyResearchTab,
    FamilySponsorshipsTab,
    FamilyStatusDialog,
  ],
  templateUrl: './beneficiary-profile-page.html',
  styleUrls: ['./beneficiary-profile-page.scss', '../family-shared.scss'],
})
export class BeneficiaryProfilePage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(BeneficiariesApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly referenceStore = inject(ReferenceStore);
  protected readonly permissions = inject(PermissionService);

  protected readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id'))), { initialValue: this.route.snapshot.paramMap.get('id') });
  private readonly tabParam = toSignal(this.route.paramMap.pipe(map((p) => p.get('tab'))), { initialValue: this.route.snapshot.paramMap.get('tab') });
  private readonly query = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });
  /** S3: where the crumb goes back to - the list URL the row was opened from (only an in-app path is followed). */
  protected readonly returnUrl = computed(() => {
    const r = this.query().get('returnUrl');
    return r && r.startsWith('/beneficiaries') ? r : '/beneficiaries';
  });

  /** The crumb: back to the exact list URL (its filters and page), not just the path. */
  protected goBack(event: Event): void {
    event.preventDefault();
    void this.router.navigateByUrl(this.returnUrl());
  }

  protected readonly backLabel = computed(() => (this.returnUrl().startsWith('/beneficiaries/waiting') ? TERMS.waitingList : TERMS.households));

  protected readonly detail = safeHttpResource<BeneficiarySummary>(() => {
    const id = this.id();
    return id ? `/api/families/${id}` : undefined;
  });
  protected readonly beneficiary = computed(() => (this.detail.hasValue() ? this.detail.value() : null));
  /** LR W4: the header chips «لديه N جهاز معار» / «متأخر N» (plan §7.3). */
  private readonly lendingSummaryRes = safeHttpResource<FamilyLendingSummary>(() => {
    const id = this.id();
    return id ? `/api/families/${id}/lendings/summary` : undefined;
  });
  protected readonly lendingSummary = computed(() => (this.lendingSummaryRes.hasValue() ? this.lendingSummaryRes.value() : null));
  protected readonly merged = computed(() => this.beneficiary()?.mergedInto ?? null);
  protected readonly notFound = computed(() => {
    const e = this.detail.error() as { status?: number } | undefined;
    return !!e && (e.status === 404 || e.status === 403);
  });

  protected readonly priorityVariant = priorityVariant;
  protected readonly statusVariant = familyStatusVariant;
  protected readonly statusLabel = familyStatusLabel;
  protected readonly address = addressText;
  protected readonly dateOf = formatDateOnly;
  protected readonly initials = computed(() =>
    (this.beneficiary()?.nameAr ?? '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w: string) => w.charAt(0))
      .join(' '),
  );

  // ─── permissions ─────────────────────────────────────────────────────────────────────────────────────────────────
  private has(p: string): boolean {
    return this.permissions.has(p);
  }
  protected readonly canChangeStatus = computed(() => this.has(BeneficiariesPermissions.Beneficiaries.ChangeStatus) && !this.merged());
  protected readonly canEdit = computed(() => this.has(BeneficiariesPermissions.Beneficiaries.Update) && !this.merged());
  protected readonly canDelete = computed(() => {
    const d = this.beneficiary();
    return !!d && !d.isActive && !this.merged() && this.has(BeneficiariesPermissions.Beneficiaries.Delete);
  });
  protected readonly canSponsor = computed(() => this.has(BeneficiariesPermissions.Sponsorships.Manage) && !this.merged());
  protected readonly canSeeSponsorships = computed(() => this.has(BeneficiariesPermissions.Sponsorships.View));
  protected readonly canSeeAttachments = computed(() => this.has(BeneficiariesPermissions.Attachments.View));
  /** V3: the «مدمج في» link only when the caller may open a household. */
  protected readonly canOpenFamily = computed(() => canOpen('/beneficiaries', (p) => this.has(p)));

  // ─── tabs ────────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly tabs = computed<readonly TabItem[]>(() =>
    PROFILE_TABS.filter((t) => (t.id !== 'sponsorships' || this.canSeeSponsorships()) && (t.id !== 'attachments' || this.canSeeAttachments())).map((t) => ({
      id: t.id,
      label: t.label,
      count: null,
    })),
  );
  /** NWF (D21): the three labelled bars; «الاحتياجات» carries the open needs count. */
  protected readonly tabGroups = computed(() =>
    PROFILE_TAB_GROUPS.map((g) => ({
      label: g.label,
      ids: g.ids as readonly string[],
      options: this.tabs()
        .filter((t) => (g.ids as readonly string[]).includes(t.id))
        .map((t): SegmentOption => ({ value: t.id, label: t.label, count: t.id === 'needs' ? (this.beneficiary()?.totals?.openNeedsCount ?? null) : null })),
    })).filter((g) => g.options.length > 0),
  );
  protected readonly active = computed<ProfileTabId>(() => {
    const wanted = profileTabOf(this.tabParam()) ?? profileTabOf(this.query().get('section')) ?? 'general';
    return this.tabs().some((t) => t.id === wanted) ? wanted : 'general';
  });
  protected selectTab(id: string): void {
    const queryParams = { returnUrl: this.query().get('returnUrl') ?? null };
    void this.router.navigate(['/beneficiaries', this.id(), id], { queryParams, replaceUrl: true });
  }

  // ─── KPIs (the stored totals) ────────────────────────────────────────────────────────────────────────────────────
  protected readonly kpis = computed<readonly KpiItem[]>(() => {
    const b = this.beneficiary();
    if (!b) return [];
    const t = b.totals;
    return [
      { key: 'members', label: 'الأفراد', value: String(b.membersCount), detail: `المعلن ${b.declaredHouseholdSize ?? '—'}` },
      { key: 'net', label: 'صافي الدخل الشهري', value: money(t?.netIncome ?? 0), tone: (t?.netIncome ?? 0) < 0 ? 'danger' : null },
      { key: 'perCapita', label: 'نصيب الفرد', value: t?.incomePerCapita === null || t?.incomePerCapita === undefined ? '—' : money(t.incomePerCapita) },
      { key: 'openNeeds', label: 'احتياجات مفتوحة', value: t ? String(t.openNeedsCount) : '—' },
      // NWF (Q3): «—», never 0, without Finance.Transactions.View (the server sends null).
      { key: 'openFinance', label: 'مبالغ مالية مفتوحة', value: money(t?.openFinanceAmount ?? null) },
      { key: 'sponsorships', label: 'كفالات نشطة', value: String(b.activeSponsorships ?? 0), tone: 'accent' },
    ];
  });

  // ─── actions ─────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly statusOpen = signal(false);
  protected readonly editOpen = signal(false);
  protected readonly moreItems = computed<readonly MenuItem[]>(() => [
    ...(this.canEdit() ? [{ id: 'edit', label: TERMS.editHousehold, path: null, query: null }] : []),
    ...(this.canDelete() ? [{ id: 'delete', label: TERMS.deleteHousehold, detail: 'غير النشط وغير المرتبط بأي سجل فقط', path: null, query: null }] : []),
  ]);
  protected onMore(id: string): void {
    if (id === 'edit') this.editOpen.set(true);
    else if (id === 'delete') void this.deleteBeneficiary();
  }
  /** SPN: opens «احتياج كفالة» on «الكفالات» with this household preset (`?new=1&familyId=`). */
  protected openSponsor(): void {
    void this.router.navigate(['/sponsorships'], { queryParams: { tab: 'needs', new: '1', familyId: this.id() } });
  }

  protected onSaved(): void {
    this.referenceStore.invalidateAll();
    this.detail.reload();
    this.lendingSummaryRes.reload();
  }

  // ─── delete (BS-A4, BR-007 exception #1) ─────────────────────────────────────────────────────────────────────────
  private readonly deleteDialog = viewChild.required(AmsConfirmDialog);
  protected readonly usageText = usageText;
  protected readonly deleting = signal(false);
  protected readonly deleteError = signal<string | null>(null);
  protected readonly deleteUsages = signal<readonly BeneficiaryUsage[]>([]);

  protected async deleteBeneficiary(): Promise<void> {
    const id = this.id();
    if (!id || !this.canDelete()) return;
    this.deleteError.set(null);
    this.deleteUsages.set([]);
    if (!(await this.deleteDialog().request())) return;
    this.deleting.set(true);
    try {
      await firstValueFrom(this.api.delete(id));
      this.deleteDialog().close();
      this.toast.show('تم حذف المستفيد.', 'success');
      this.referenceStore.invalidateAll();
      void this.router.navigate(['/beneficiaries']);
    } catch (error: unknown) {
      this.deleteDialog().close();
      // 409 `Beneficiary.InUse`: the server's sentence plus its rows; 409 `Beneficiary.Active`: its own text.
      this.deleteUsages.set(beneficiaryUsages(error));
      this.deleteError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.deleting.set(false);
    }
  }
}
