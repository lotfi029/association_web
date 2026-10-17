import { AmsDate } from '@ui/date/date';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions, FinancePermissions, InventoryPermissions } from '@core/permissions/permissions';
import { BeneficiariesApiService } from '@data/beneficiaries/beneficiaries-api.service';
import { BeneficiaryLookupsApiService } from '@data/beneficiaries/beneficiary-lookups-api.service';
import type {
  BeneficiarySummary,
  CaseTypeLookupItem,
  PriorityLookupItem,
  SocialStatusLookupItem,
  BeneficiaryUsage,
  UpdateBeneficiaryRequest,
} from '@data/beneficiaries/models/beneficiary.model';
import { DistributionsApiService } from '@data/inventory/distributions-api.service';
import type { DistributionSummary } from '@data/inventory/models/distribution.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsDrawer, DrawerTab } from '@ui/drawer/drawer';
import { AmsCheckList, CheckListOption } from '@ui/check-list/check-list';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill, priorityVariant } from '@ui/pill/pill';
import { CASE_TYPES_MAX, CASE_TYPES_MIN, caseTypeNames } from '../list/beneficiaries-list';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { BeneficiaryAttachments } from '../attachments/beneficiary-attachments';
import { beneficiaryUsages, usageText } from '../beneficiary-errors';
import { BeneficiarySponsorships } from './beneficiary-sponsorships';

const TABS: readonly DrawerTab[] = [
  { id: 'info', label: 'البيانات' },
  { id: 'dst', label: 'ما صُرف له' },
];
/** BS-W3: «المرفقات» — only with `Inventory.Beneficiaries.Attachments.View`. */
const ATTACHMENTS_TAB: DrawerTab = { id: 'att', label: 'المرفقات' };
/** W10: «الكفالات» — only with `Finance.Sponsorships.View` (prototype v3.5 `ben` drawer). */
const SPONSORSHIPS_TAB: DrawerTab = { id: 'fin', label: 'الكفالات' };

interface InfoFormModel {
  fullNameAr: string;
  nationalId: string;
  phone: string;
  socialStatusId: string;
  caseTypeIds: readonly string[];
  priorityId: string;
  householdSize: number | null;
  address: string;
  dateOfBirth: string;
  notes: string;
}

/** M2 — the beneficiary drawer (prototype `ben` kind): «البيانات», «ما صُرف له» and, with `Finance.Sponsorships.View`,
 * «الكفالات». BS-W1: the needs tab is gone with the API's Needs (BS-A1). BS-W3: «المرفقات» with
 * `Inventory.Beneficiaries.Attachments.View`. */
@Component({
  selector: 'app-beneficiary-drawer',
  imports: [AmsDate, AmsButton, AmsConfirmDialog, BeneficiaryAttachments, AmsCheckList, AmsDrawer, AmsField, AmsPill, BeneficiarySponsorships],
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

  readonly beneficiaryId = input.required<string | null>();
  readonly beneficiary = input.required<BeneficiarySummary | null>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly canSeeSponsorships = computed(() => this.permissions.has(FinancePermissions.Sponsorships.View));
  protected readonly canSeeAttachments = computed(() => this.permissions.has(BeneficiariesPermissions.Attachments.View));
  protected readonly tabs = computed<readonly DrawerTab[]>(() => [
    TABS[0],
    ...(this.canSeeAttachments() ? [ATTACHMENTS_TAB] : []),
    ...TABS.slice(1),
    ...(this.canSeeSponsorships() ? [SPONSORSHIPS_TAB] : []),
  ]);
  protected readonly activeTabId = signal('info');

  /** M9 F5/R7 (B1.2-2): the role-safe lookups — see `BeneficiariesListPage`'s identical comment. */
  protected readonly socialStatuses = rxResource<readonly SocialStatusLookupItem[], void>({
    stream: () => this.lookupsApi.socialStatusLookups(true),
  });
  protected readonly caseTypes = rxResource<readonly CaseTypeLookupItem[], void>({
    stream: () => this.lookupsApi.caseTypeLookups(true),
  });
  protected readonly priorities = rxResource<readonly PriorityLookupItem[], void>({
    stream: () => this.lookupsApi.priorityLookups(true),
  });
  protected readonly priorityVariant = priorityVariant;
  protected readonly caseTypeNames = caseTypeNames;
  protected readonly caseTypesMin = CASE_TYPES_MIN;
  protected readonly caseTypesMax = CASE_TYPES_MAX;
  protected readonly socialStatusOptions = computed<readonly FieldOption[]>(() =>
    (this.socialStatuses.value() ?? []).filter((s) => s.isActive).map((s) => ({ value: s.id, label: s.nameAr })),
  );
  /** BS-A2 (A2.3): active case types, plus the ones this beneficiary already holds even if since deactivated (they may
   * stay; a new pick must be active). A held inactive one is marked and can be unticked, never re-ticked once removed. */
  protected readonly caseTypeOptions = computed<readonly CheckListOption[]>(() => {
    const held = new Set((this.beneficiary()?.caseTypes ?? []).map((c) => c.id));
    return (this.caseTypes.value() ?? [])
      .filter((c) => c.isActive || held.has(c.id))
      .map((c) => ({ value: c.id, label: c.isActive ? c.nameAr : `${c.nameAr} (غير مفعّل)`, disabled: !c.isActive }));
  });
  /** Same rule for the priority: active ones by rank, plus the held one when it was deactivated. */
  protected readonly priorityOptions = computed<readonly FieldOption[]>(() => {
    const heldId = this.beneficiary()?.priority?.id;
    return [...(this.priorities.value() ?? [])]
      .filter((p) => p.isActive || p.id === heldId)
      .sort((a, b) => a.rank - b.rank)
      .map((p) => ({ value: p.id, label: p.isActive ? p.nameAr : `${p.nameAr} (غير مفعّلة)` }));
  });
  protected socialStatusName(id: string): string {
    return this.socialStatuses.value()?.find((s) => s.id === id)?.nameAr ?? '—';
  }
  constructor() {
    effect(() => {
      this.beneficiaryId();
      this.distributionsHistory.set(null);
      this.deleteError.set(null);
      this.deleteUsages.set([]);
    });
  }

  // ─── info tab ─────────────────────────────────────────────────────────────────────────────
  protected readonly editingInfo = signal(false);
  protected readonly infoForm = signal<InfoFormModel>({
    fullNameAr: '',
    nationalId: '',
    phone: '',
    socialStatusId: '',
    caseTypeIds: [],
    priorityId: '',
    householdSize: null,
    address: '',
    dateOfBirth: '',
    notes: '',
  });
  protected readonly savingInfo = signal(false);
  protected readonly infoError = signal<string | null>(null);
  protected readonly triedSave = signal(false);
  protected readonly togglingActive = signal(false);


  protected startEditInfo(): void {
    const d = this.beneficiary();
    if (!d) return;
    this.infoForm.set({
      fullNameAr: d.fullNameAr,
      nationalId: d.nationalId ?? '',
      phone: d.phone ?? '',
      socialStatusId: d.socialStatusId,
      caseTypeIds: d.caseTypes.map((c) => c.id),
      priorityId: d.priority?.id ?? '',
      householdSize: d.householdSize,
      address: d.address ?? '',
      dateOfBirth: d.dateOfBirth ?? '',
      notes: d.notes ?? '',
    });
    this.infoError.set(null);
    this.triedSave.set(false);
    this.editingInfo.set(true);
  }

  protected updateInfoField<K extends keyof InfoFormModel>(key: K, value: InfoFormModel[K]): void {
    this.infoForm.set({ ...this.infoForm(), [key]: value });
  }

  protected async saveInfo(): Promise<void> {
    const id = this.beneficiaryId();
    if (!id) return;
    const f = this.infoForm();
    this.triedSave.set(true);
    if (!f.fullNameAr.trim() || !f.socialStatusId || f.caseTypeIds.length < CASE_TYPES_MIN) {
      this.infoError.set('الاسم بالعربية والحالة الاجتماعية ونوع حالة واحد على الأقل حقول مطلوبة.');
      return;
    }
    if (f.caseTypeIds.length > CASE_TYPES_MAX) {
      this.infoError.set(`أنواع الحالة ${CASE_TYPES_MAX} على الأكثر.`);
      return;
    }
    const request: UpdateBeneficiaryRequest = {
      fullNameAr: f.fullNameAr.trim(),
      nationalId: f.nationalId.trim() || null,
      phone: f.phone.trim() || null,
      socialStatusId: f.socialStatusId,
      caseTypeIds: f.caseTypeIds,
      priorityId: f.priorityId || null,
      householdSize: f.householdSize,
      address: f.address.trim() || null,
      // M9 F4/R5: the server sets `DateOfBirth = dateOfBirth` unconditionally on every update
      // (Beneficiary.cs), so omitting this field silently wiped it on every edit.
      dateOfBirth: f.dateOfBirth || null,
      notes: f.notes.trim() || null,
    };
    this.savingInfo.set(true);
    this.infoError.set(null);
    try {
      await firstValueFrom(this.api.update(id, request));
      this.toast.show('تم الحفظ.', 'success');
      this.editingInfo.set(false);
      // M9 F17/F22: invalidate `ReferenceStore`'s cache so the beneficiary's own name/status
      // changes are visible everywhere else that reads it this session.
      this.referenceStore.invalidateAll();
      this.saved.emit();
    } catch (error: unknown) {
      this.infoError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.savingInfo.set(false);
    }
  }

  protected async toggleActive(): Promise<void> {
    const id = this.beneficiaryId();
    const d = this.beneficiary();
    if (!id || !d) return;
    this.togglingActive.set(true);
    try {
      await firstValueFrom(this.api.setActive(id, !d.isActive));
      this.toast.show(d.isActive ? 'تم إيقاف المستفيد.' : 'تم تفعيل المستفيد.', 'success');
      this.referenceStore.invalidateAll();
      this.saved.emit();
    } catch (error: unknown) {
      this.toast.show(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.', 'danger');
    } finally {
      this.togglingActive.set(false);
    }
  }

  // ─── delete (BS-A4, BR-007 exception #1) ──────────────────────────────────────────────────
  private readonly router = inject(Router);
  private readonly deleteDialog = viewChild.required(AmsConfirmDialog);
  protected readonly usageText = usageText;
  /** «حذف المستفيد» exists only for an INACTIVE beneficiary and a holder of `Inventory.Beneficiaries.Delete` (Admin). */
  protected readonly canDelete = computed(() => {
    const d = this.beneficiary();
    return !!d && !d.isActive && this.permissions.has(BeneficiariesPermissions.Beneficiaries.Delete);
  });
  protected readonly deleting = signal(false);
  protected readonly deleteError = signal<string | null>(null);
  protected readonly deleteUsages = signal<readonly BeneficiaryUsage[]>([]);

  protected async deleteBeneficiary(): Promise<void> {
    const id = this.beneficiaryId();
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
      this.deleteError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.deleting.set(false);
    }
  }

  // ─── distributions tab (M3) ───────────────────────────────────────────────────────────────
  /** W2 (DS-W W5): the history's «المصدر» — the supplier's name or the source's Arabic label. */
  protected sourceOf(row: DistributionSummary): string {
    if (row.source === 'Supplier' && row.sourceSupplierId) return this.referenceStore.suppliers().get(row.sourceSupplierId)?.nameAr ?? '—';
    return row.source === 'Association' ? 'مخزون الجمعية' : 'أي مصدر';
  }
  protected readonly distributionsHistory = signal<readonly DistributionSummary[] | null>(null);
  protected readonly loadingDistributions = signal(false);

  protected loadDistributions(): void {
    const id = this.beneficiaryId();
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
