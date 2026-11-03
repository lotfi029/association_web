import { AmsDate } from '@ui/date/date';
import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { canOpen } from '@core/nav/ia';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import {
  BeneficiariesPermissions,
  FinancePermissions,
  InventoryPermissions,
} from '@core/permissions/permissions';
import { BeneficiariesApiService } from '@data/beneficiaries/beneficiaries-api.service';
import { BeneficiaryLookupsApiService } from '@data/beneficiaries/beneficiary-lookups-api.service';
import {
  FAMILY_STATUS_LABELS,
  type BeneficiarySummary,
  type BeneficiaryUsage,
  type FamilyStatus,
  type SocialStatusLookupItem,
} from '@data/beneficiaries/models/beneficiary.model';
import { AmsField, type FieldOption } from '@ui/field/field';
import { DistributionsApiService } from '@data/inventory/distributions-api.service';
import type { DistributionSummary } from '@data/inventory/models/distribution.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsDrawer, DrawerTab } from '@ui/drawer/drawer';
import { AmsPill, priorityVariant, type PillVariant } from '@ui/pill/pill';
import { familyStatusVariant } from '../family/family-status';
import { money } from '@core/format/format';
import { caseTypeNames } from '../family/case-type-names';
import { FamilyInfoForm } from '../family/family-info-form';
import {
  familyInfoErrors,
  familyInfoOf,
  toFamilyRequest,
  emptyFamilyInfo,
  type FamilyInfoDraft,
} from '../family/family-info-model';
import { FamilyHistory } from '../history/family-history';
import { FamilyMembersTab } from '../members/members-tab';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { BeneficiaryAttachments } from '../attachments/beneficiary-attachments';
import { beneficiaryUsages, usageText } from '../beneficiary-errors';
import { BeneficiarySponsorships } from './beneficiary-sponsorships';
import { FamilyHousingTab } from '../case-data/housing-tab';
import { FamilyMoneyTab } from '../case-data/money-tab';
import { FamilyNeedsTab } from '../needs/needs-tab';
import { FamilyResearchTab } from '../case-data/research-tab';
import { FamilyStats } from '../case-data/family-stats';
import { FamilyExport } from '../export/family-export';

const INFO_TAB: DrawerTab = { id: 'info', label: 'البيانات العامة' };
/** FAM-W1: «أفراد الأسرة» — `Inventory.Beneficiaries.View` (the drawer's own gate). */
const MEMBERS_TAB: DrawerTab = { id: 'members', label: 'أفراد الأسرة' };
/** FAM-W1: the existing reads — the family's distributions, and its meal lines through the kitchen report. */
const DST_TAB: DrawerTab = { id: 'dst', label: 'التوزيعات والوجبات' };
/** BS-W3: «المرفقات» — only with `Inventory.Beneficiaries.Attachments.View`. */
const HISTORY_TAB: DrawerTab = { id: 'hist', label: 'سجل المستفيد' };
const ATTACHMENTS_TAB: DrawerTab = { id: 'att', label: 'المرفقات' };
/** FC W2 (plan §5): the case study — income and expenses, housing, the researcher's and reviewer's opinion. */
/** FC W3: the family's needs, lines and documents. */
const NEEDS_TAB: DrawerTab = { id: 'needs', label: 'الاحتياجات' };
const MONEY_TAB: DrawerTab = { id: 'money', label: 'الدخل والمصروفات' };
const HOUSING_TAB: DrawerTab = { id: 'housing', label: 'السكن' };
const RESEARCH_TAB: DrawerTab = { id: 'research', label: 'رأي الباحث والمراجع' };
/** W10: «الكفالات» — only with `Finance.Sponsorships.View` (prototype v3.5 `ben` drawer). */
const SPONSORSHIPS_TAB: DrawerTab = { id: 'fin', label: 'الكفالات' };

/** M2 — the family drawer (prototype `ben` kind; rendered inline as the family profile, D5). FAM-W1 (plan §7):
 * «البيانات العامة» (family fields and income), «أفراد الأسرة», «الكفالات» (`Finance.Sponsorships.View`), «التوزيعات
 * والوجبات», «المرفقات» (`Inventory.Beneficiaries.Attachments.View`). A merged family offers no activation. */
@Component({
  selector: 'app-beneficiary-drawer',
  imports: [
    AmsDate,
    AmsField,
    AmsButton,
    AmsConfirmDialog,
    BeneficiaryAttachments,
    AmsDrawer,
    AmsPill,
    BeneficiarySponsorships,
    FamilyInfoForm,
    FamilyHistory,
    FamilyMembersTab,
    FamilyMoneyTab,
    FamilyNeedsTab,
    FamilyHousingTab,
    FamilyResearchTab,
    FamilyStats,
    FamilyExport,
    RouterLink,
  ],
  templateUrl: './beneficiary-drawer.html',
  styleUrl: './beneficiary-drawer.scss',
})
export class BeneficiaryDrawer {
  private readonly api = inject(BeneficiariesApiService);
  private readonly lookupsApi = inject(BeneficiaryLookupsApiService);
  private readonly distributionsApi = inject(DistributionsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly BeneficiariesPermissions = BeneficiariesPermissions;
  protected readonly InventoryPermissions = InventoryPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly docStatusPill = docStatusPill;

  readonly familyId = input.required<string | null>();
  readonly beneficiary = input.required<BeneficiarySummary | null>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly canSeeSponsorships = computed(() =>
    this.permissions.has(FinancePermissions.Sponsorships.View),
  );
  protected readonly canSeeAttachments = computed(() =>
    this.permissions.has(BeneficiariesPermissions.Attachments.View),
  );
  protected readonly tabs = computed<readonly DrawerTab[]>(() => [
    INFO_TAB,
    MEMBERS_TAB,
    NEEDS_TAB,
    MONEY_TAB,
    HOUSING_TAB,
    RESEARCH_TAB,
    ...(this.canSeeSponsorships() ? [SPONSORSHIPS_TAB] : []),
    DST_TAB,
    ...(this.canSeeAttachments() ? [ATTACHMENTS_TAB] : []),
    HISTORY_TAB,
  ]);
  /** V3: the meal lines are a kitchen report — a link only when the caller may open it. */
  protected readonly canOpenMealReport = computed(() =>
    canOpen('/reports', (p) => this.permissions.has(p), 'kitchen'),
  );
  protected readonly merged = computed(() => this.beneficiary()?.mergedInto ?? null);
  protected readonly activeTabId = signal('info');

  /** M9 F5/R7 (B1.2-2): the role-safe lookups — see `BeneficiariesListPage`'s identical comment. */
  protected readonly socialStatuses = rxResource<readonly SocialStatusLookupItem[], void>({
    stream: () => this.lookupsApi.socialStatusLookups(true),
  });
  protected readonly priorityVariant = priorityVariant;
  protected readonly caseTypeNames = caseTypeNames;
  /** FC W2: «المحافظة › المركز › القرية — التفاصيل» (the free text alone for a family saved before the address chain). */
  protected addressText(d: BeneficiarySummary): string {
    const a = d.standardAddress;
    const chain = [a?.governorateAr, a?.centerAr, a?.villageAr].filter((x): x is string => !!x).join(' › ');
    const detail = a?.detail ?? d.address;
    return [chain, detail].filter((x) => !!x).join(' — ') || '—';
  }

  protected yesNo(v: boolean | null): string {
    return v === null ? '—' : v ? 'نعم' : 'لا';
  }

  protected socialStatusName(id: string): string {
    return this.socialStatuses.value()?.find((s) => s.id === id)?.nameAr ?? '—';
  }
  /** FC W3: `?section=<tab id>` opens a tab (the waiting list's need-line rows open «الاحتياجات»). */
  private readonly route = inject(ActivatedRoute, { optional: true });

  constructor() {
    effect(() => {
      const id = this.familyId();
      const section = this.route?.snapshot.queryParamMap.get('section');
      if (id && section && untracked(() => this.tabs()).some((t) => t.id === section)) untracked(() => this.activeTabId.set(section));
      this.distributionsHistory.set(null);
      this.deleteError.set(null);
      this.deleteUsages.set([]);
    });
  }

  // ─── info tab ─────────────────────────────────────────────────────────────────────────────
  protected readonly editingInfo = signal(false);
  protected readonly infoForm = signal<FamilyInfoDraft>(emptyFamilyInfo());
  protected readonly savingInfo = signal(false);
  protected readonly infoError = signal<string | null>(null);
  protected readonly triedSave = signal(false);
  protected readonly togglingActive = signal(false);

  protected startEditInfo(): void {
    const d = this.beneficiary();
    if (!d) return;
    this.infoForm.set(familyInfoOf(d));
    this.infoError.set(null);
    this.triedSave.set(false);
    this.editingInfo.set(true);
  }

  /** FC W2: the address the family holds (its inactive values stay shown in the edit). */
  protected readonly heldAddress = computed(() => {
    const a = this.beneficiary()?.standardAddress;
    return a ? { governorateId: a.governorateId ?? '', centerId: a.centerId ?? '', villageId: a.villageId ?? '', detail: a.detail ?? '' } : null;
  });
  protected readonly heldAddressNames = computed(() => {
    const a = this.beneficiary()?.standardAddress;
    return a ? { governorate: a.governorateAr, center: a.centerAr, village: a.villageAr } : null;
  });
  /** FC-FIX-2 (W-M5, D4): with income lines (a total above 0) the monthly income is their total - shown, not typed. */
  protected readonly incomeFromLines = computed(() => {
    const total = this.beneficiary()?.totals?.totalIncome ?? 0;
    return total > 0 ? money(total) : null;
  });
  protected readonly held = computed(() => {
    const d = this.beneficiary();
    return {
      caseTypeIds: d?.caseTypes.map((c) => c.id) ?? [],
      priorityId: d?.priority?.id ?? null,
      incomeStatusId: d?.incomeStatus?.id ?? null,
    };
  });

  protected async saveInfo(): Promise<void> {
    const id = this.familyId();
    if (!id) return;
    this.triedSave.set(true);
    if (Object.keys(familyInfoErrors(this.infoForm())).length) return;
    this.savingInfo.set(true);
    this.infoError.set(null);
    try {
      await firstValueFrom(this.api.update(id, toFamilyRequest(this.infoForm())));
      this.toast.show('تم الحفظ.', 'success');
      this.editingInfo.set(false);
      // M9 F17/F22: invalidate `ReferenceStore`'s cache so the family's own name/status
      // changes are visible everywhere else that reads it this session.
      this.referenceStore.invalidateAll();
      this.saved.emit();
    } catch (error: unknown) {
      this.infoError.set(
        error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.',
      );
    } finally {
      this.savingInfo.set(false);
    }
  }

  // ─── FC W1 (ERD rule 12): «تغيير حالة الأسرة» — Active · Waiting · Suspended · Inactive, a reason for all but Active ───
  protected readonly statusEditing = signal(false);
  protected readonly statusDraft = signal<FamilyStatus>('Active');
  protected readonly statusReason = signal('');
  protected readonly statusError = signal<string | null>(null);
  protected readonly statusOptions: readonly FieldOption[] = (['Active', 'Waiting', 'Suspended', 'Inactive'] as const).map((s) => ({
    value: s,
    label: FAMILY_STATUS_LABELS[s],
  }));

  protected statusVariant(status: FamilyStatus): PillVariant {
    return familyStatusVariant(status);
  }

  protected startStatus(): void {
    const d = this.beneficiary();
    this.statusDraft.set(d?.status ?? 'Active');
    this.statusReason.set('');
    this.statusError.set(null);
    this.statusEditing.set(true);
  }

  protected async saveStatus(): Promise<void> {
    const id = this.familyId();
    if (!id) return;
    const status = this.statusDraft();
    const reason = this.statusReason().trim();
    if (status !== 'Active' && reason.length < 3) {
      this.statusError.set('اكتب سبب تغيير حالة المستفيد (3 أحرف على الأقل).');
      return;
    }
    this.togglingActive.set(true);
    try {
      await firstValueFrom(this.api.setStatus(id, { status, reason: status === 'Active' ? null : reason }));
      this.toast.show('تم تغيير حالة المستفيد.', 'success');
      this.statusEditing.set(false);
      this.referenceStore.invalidateAll();
      this.saved.emit();
    } catch (error: unknown) {
      this.statusError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.togglingActive.set(false);
    }
  }

  protected async toggleActive(): Promise<void> {
    const id = this.familyId();
    const d = this.beneficiary();
    if (!id || !d) return;
    this.togglingActive.set(true);
    try {
      await firstValueFrom(this.api.setActive(id, !d.isActive));
      this.toast.show(d.isActive ? 'تم إيقاف المستفيد.' : 'تم تفعيل المستفيد.', 'success');
      this.referenceStore.invalidateAll();
      this.saved.emit();
    } catch (error: unknown) {
      this.toast.show(
        error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.',
        'danger',
      );
    } finally {
      this.togglingActive.set(false);
    }
  }

  // ─── delete (BS-A4, BR-007 exception #1) ──────────────────────────────────────────────────
  private readonly router = inject(Router);
  private readonly deleteDialog = viewChild.required(AmsConfirmDialog);
  protected readonly usageText = usageText;
  /** «حذف الأسرة» exists only for an INACTIVE beneficiary and a holder of `Inventory.Beneficiaries.Delete` (Admin). */
  protected readonly canDelete = computed(() => {
    const d = this.beneficiary();
    return (
      !!d && !d.isActive && this.permissions.has(BeneficiariesPermissions.Beneficiaries.Delete)
    );
  });
  protected readonly deleting = signal(false);
  protected readonly deleteError = signal<string | null>(null);
  protected readonly deleteUsages = signal<readonly BeneficiaryUsage[]>([]);

  protected async deleteBeneficiary(): Promise<void> {
    const id = this.familyId();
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
      this.saved.emit();
      void this.router.navigate(['/beneficiaries']);
    } catch (error: unknown) {
      this.deleteDialog().close();
      // 409 `Beneficiary.InUse`: the server's sentence plus its rows; 409 `Beneficiary.Active`: its own text.
      this.deleteUsages.set(beneficiaryUsages(error));
      this.deleteError.set(
        error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.',
      );
    } finally {
      this.deleting.set(false);
    }
  }

  // ─── distributions tab (M3) ───────────────────────────────────────────────────────────────
  /** W2 (DS-W W5): the history's «المصدر» — the supplier's name or the source's Arabic label. */
  protected sourceOf(row: DistributionSummary): string {
    if (row.source === 'Supplier' && row.sourceSupplierId)
      return this.referenceStore.suppliers().get(row.sourceSupplierId)?.nameAr ?? '—';
    return row.source === 'Association' ? 'مخزون الجمعية' : 'أي مصدر';
  }
  protected readonly distributionsHistory = signal<readonly DistributionSummary[] | null>(null);
  protected readonly loadingDistributions = signal(false);

  protected loadDistributions(): void {
    const id = this.familyId();
    if (!id || this.distributionsHistory() !== null) return;
    this.loadingDistributions.set(true);
    firstValueFrom(this.distributionsApi.byBeneficiary(id)).then(
      (rows) => {
        this.distributionsHistory.set(rows);
        this.loadingDistributions.set(false);
      },
      () => this.loadingDistributions.set(false),
    );
  }

  protected onClose(): void {
    this.activeTabId.set('info');
    this.editingInfo.set(false);
    this.closed.emit();
  }
}
