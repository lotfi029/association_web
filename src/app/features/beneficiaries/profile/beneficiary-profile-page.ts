import { FamilyFinanceCard } from './family-finance-card';
import { HttpErrorResponse } from '@angular/common/http';
import { TERMS } from '@core/terms/terms';
import { DOCUMENT } from '@angular/common';
import { afterRenderEffect, Component, computed, inject, signal, viewChild } from '@angular/core';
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
import { countAr, formatDateOnly } from '@util/date';
import { mediaSignal, NARROW_QUERY } from '@util/media';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsCard } from '@ui/card/card';
import { AmsContactLinks } from '@ui/contact-links/contact-links';
import { AmsPill, priorityVariant } from '@ui/pill/pill';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsRecordTop } from '@ui/record-top/record-top';
import { AmsSegmented, type SegmentOption } from '@ui/segmented/segmented';
import { AmsTabs, type TabItem } from '@ui/tabs/tabs';
import { BeneficiaryAttachments } from '../attachments/beneficiary-attachments';
import { beneficiaryUsages, usageText } from '../beneficiary-errors';
import { FamilyHousingTab } from '../case-data/housing-tab';
import { FamilyMoneyTab } from '../case-data/money-tab';
import { FamilyResearchTab } from '../case-data/research-tab';
import { FamilyExport } from '../export/family-export';
import { familyPlace } from '../family/family-now';
import { familyStatusLabel, familyStatusVariant } from '../family/family-status';
import { FamilyHistory } from '../history/family-history';
import { FamilyMembersTab } from '../members/members-tab';
import { FamilyNeedsTab } from '../needs/family-needs-tab';
import { FamilyAidAllTab } from './aid-all-tab';
import { FamilyDistributionsTab } from './distributions-tab';
import { type FamilyAction, FamilyActionsWindow } from './family-actions-window';
import { FamilyGeneralTab } from './general-tab';
import { FamilyLendingsTab } from './lendings-tab';
import { FamilyInfoWizard } from './family-info-wizard';
import { FamilyStatusDialog } from './family-status-dialog';
import { AID_KINDS, PROFILE_TABS, type ProfilePlace, type ProfileSectionId, type ProfileTabId, profilePlaceOf, sectionLabel } from './profile-text';
import { FamilySponsorshipsTab } from './sponsorships-tab';
import { safeHttpResource } from '@util/safe-resource';

/**
 * The family's file - `/beneficiaries/<id>/<tab>`, a real page. BRD (the owner's design): five tabs, «الآن» first -
 * what the family waits for, the family in short and what last reached it; «الأفراد»; «المعيشة» (income and expenses,
 * housing, the researcher's opinion); «المساعدات» («الكل», then needs, sponsorships, distributions, lent devices);
 * «المستندات والسجل». The eleven old tabs are the sections of these five and each old address still opens its section
 * (`profile-text`), as does an old `?section=`. Top (`ams-record-top`): name, status, priority, where and since when, the phone;
 * «احتياج جديد», «تغيير الحالة», «تصدير ▾» and «المزيد», a side window (edit, the three restructures, a sponsorship need,
 * delete - inactive and unlinked only). The crumb goes back to `returnUrl` (the list with its filters, S3). A family
 * the API refuses reads «غير موجود أو خارج نطاقك».
 */
@Component({
  selector: 'app-beneficiary-profile-page',
  imports: [
    FamilyFinanceCard,
    RouterLink,
    AmsButton,
    AmsConfirmDialog,
    AmsCard,
    AmsContactLinks,
    AmsLoadError,
    AmsLoading,
    AmsPageFrame,
    AmsPill,
    AmsRecordTop,
    AmsSegmented,
    AmsTabs,
    BeneficiaryAttachments,
    FamilyActionsWindow,
    FamilyAidAllTab,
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
  private readonly document = inject(DOCUMENT);
  protected readonly permissions = inject(PermissionService);

  protected readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id'))), { initialValue: this.route.snapshot.paramMap.get('id') });
  private readonly tabParam = toSignal(this.route.paramMap.pipe(map((p) => p.get('tab'))), { initialValue: this.route.snapshot.paramMap.get('tab') });
  private readonly query = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });
  /** S3: where the crumb goes back to - the list URL the row was opened from (only an in-app path is followed). */
  private readonly returnUrl = computed(() => {
    const r = this.query().get('returnUrl');
    return r && r.startsWith('/beneficiaries') ? r : '/beneficiaries';
  });
  /** The crumb: back to the exact list URL (its filters and page), not just the path. */
  protected readonly backLink = computed(() => this.router.parseUrl(this.returnUrl()));

  protected readonly backLabel = TERMS.households;
  /** The buttons of the phone number are icons where the top has little room. */
  protected readonly narrow = mediaSignal(NARROW_QUERY);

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
  protected readonly place = familyPlace;
  protected readonly money = money;
  protected readonly dateOf = formatDateOnly;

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
  protected readonly tabs: readonly TabItem[] = PROFILE_TABS.map((t) => ({ id: t.id, label: t.label, count: null }));
  /** A section the caller may not read is not offered, and its address opens the tab without it. */
  private allowed(id: ProfileSectionId): boolean {
    return (id !== 'sponsorships' || this.canSeeSponsorships()) && (id !== 'attachments' || this.canSeeAttachments());
  }
  /** Where the address points: a tab, and the section inside it when it names one (an old tab's address). */
  private readonly where = computed<ProfilePlace>(() => {
    const found = profilePlaceOf(this.tabParam()) ?? profilePlaceOf(this.query().get('section')) ?? { tab: 'now', section: null };
    return found.section && !this.allowed(found.section) ? { tab: found.tab, section: null } : found;
  });
  protected readonly active = computed<ProfileTabId>(() => this.where().tab);
  protected readonly section = computed(() => this.where().section);
  protected selectTab(segment: string): void {
    const queryParams = { returnUrl: this.query().get('returnUrl') ?? null };
    void this.router.navigate(['/beneficiaries', this.id(), segment], { queryParams, replaceUrl: true });
  }

  /** «الآن»: «كل البيانات» is the old «البيانات العامة», shown under the short card at `/general`. */
  protected readonly allData = computed(() => this.section() === 'general');

  /** «المساعدات»: «الكل» at `/aid`, then each kind at its old address; «الاحتياجات» carries the open needs count. */
  protected readonly aidKind = computed<ProfileSectionId | 'aid'>(() => {
    const s = this.section();
    return s && AID_KINDS.includes(s) ? s : 'aid';
  });
  protected readonly aidKinds = computed((): readonly SegmentOption[] => [
    { value: 'aid', label: 'الكل' },
    ...AID_KINDS.filter((k) => this.allowed(k)).map((k) => ({ value: k, label: sectionLabel(k), count: k === 'needs' ? (this.beneficiary()?.totals?.openNeedsCount ?? null) : null })),
  ]);

  /** An old address of a part lower on its tab («السكن», «رأي الباحث», «السجل») brings that part into view. */
  private readonly toSection = afterRenderEffect(() => {
    const s = this.section();
    if (!this.beneficiary() || (s !== 'housing' && s !== 'research' && s !== 'history')) return;
    this.document.getElementById(`family-${s}`)?.scrollIntoView({ block: 'start' });
  });

  // ─── the family in short (the stored totals) ─────────────────────────────────────────────────────────────────────
  protected readonly headline = computed(() => {
    const b = this.beneficiary();
    return b ? `${countAr(b.membersCount, 'فرد واحد', 'فردان', 'أفراد', 'فردًا')}، ${familyPlace(b)}` : '';
  });
  protected readonly brief = computed<readonly { readonly key: string; readonly label: string; readonly value: string; readonly tone?: 'danger' }[]>(() => {
    const b = this.beneficiary();
    if (!b) return [];
    const t = b.totals;
    const net = t?.netIncome ?? 0;
    const sponsorships = b.activeSponsorships ?? 0;
    const lent = b.openLendingUnits ?? 0;
    return [
      { key: 'head', label: TERMS.head, value: b.head?.fullNameAr ?? '—' },
      { key: 'members', label: 'الأفراد', value: `${b.membersCount} مسجَّلون، المعلن ${b.declaredHouseholdSize ?? '—'}` },
      { key: 'income', label: 'الدخل', value: `${money(t?.totalIncome ?? 0)} شهريًا` },
      { key: 'expenses', label: 'المصروفات', value: `${money(t?.totalExpenses ?? 0)} شهريًا` },
      net < 0 ? { key: 'net', label: 'العجز', value: `${money(-net)} شهريًا`, tone: 'danger' as const } : { key: 'net', label: 'الفائض', value: `${money(net)} شهريًا` },
      { key: 'perCapita', label: 'نصيب الفرد', value: t?.incomePerCapita === null || t?.incomePerCapita === undefined ? '—' : money(t.incomePerCapita) },
      { key: 'openNeeds', label: 'احتياجات مفتوحة', value: t ? String(t.openNeedsCount) : '—' },
      // NWF (Q3): «—», never 0, without Finance.Transactions.View (the server sends null).
      { key: 'openFinance', label: 'مبالغ مالية مفتوحة', value: money(t?.openFinanceAmount ?? null) },
      { key: 'sponsorships', label: 'الكفالة', value: sponsorships ? countAr(sponsorships, 'كفالة نشطة واحدة', 'كفالتان نشطتان', 'كفالات نشطة', 'كفالة نشطة') : 'لا توجد كفالة نشطة' },
      ...(lent ? [{ key: 'lent', label: 'أجهزة معارة', value: countAr(lent, 'جهاز واحد لديها', 'جهازان لديها', 'أجهزة لديها', 'جهازًا لديها') }] : []),
    ];
  });

  // ─── actions ─────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly statusOpen = signal(false);
  protected readonly editOpen = signal(false);
  /** «احتياج جديد»: the need window opens where the needs are - here on «الآن» or «الاحتياجات», else on «الآن». */
  protected addNeed(): void {
    const here = this.active() === 'now' || (this.active() === 'aid' && this.aidKind() === 'needs');
    const queryParams = { returnUrl: this.query().get('returnUrl') ?? null, new: 'need' };
    void this.router.navigate(['/beneficiaries', this.id(), here ? (this.tabParam() ?? 'now') : 'now'], { queryParams, replaceUrl: true });
  }
  private readonly canRestructure = computed(() => this.has(BeneficiariesPermissions.Beneficiaries.Restructure) && !this.merged());
  protected readonly moreOpen = signal(false);
  protected readonly moreActions = computed<readonly FamilyAction[]>(() => [
    ...(this.canEdit() ? [{ id: 'edit', label: TERMS.editHousehold, detail: 'الاسم والعنوان والهاتف' }] : []),
    ...(this.canRestructure() ? [{ id: 'head', label: 'تغيير رب الأسرة' }, { id: 'move', label: 'نقل فرد إلى أسرة أخرى' }, { id: 'merge', label: 'دمج مع أسرة أخرى' }] : []),
    ...(this.canSponsor() ? [{ id: 'sponsor', label: 'احتياج كفالة' }] : []),
    ...(this.canDelete() ? [{ id: 'delete', label: TERMS.deleteHousehold, detail: 'غير النشط وغير المرتبط بأي سجل فقط', danger: true }] : []),
  ]);
  protected onMore(id: string): void {
    if (id === 'edit') this.editOpen.set(true);
    else if (id === 'sponsor') this.openSponsor();
    else if (id === 'delete') void this.deleteBeneficiary();
    else this.restructure(id);
  }
  /** The three restructure windows belong to «الأفراد», which opens the one `?restructure=` names. */
  private restructure(what: string): void {
    const queryParams = { returnUrl: this.query().get('returnUrl') ?? null, restructure: what };
    void this.router.navigate(['/beneficiaries', this.id(), 'members'], { queryParams });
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
