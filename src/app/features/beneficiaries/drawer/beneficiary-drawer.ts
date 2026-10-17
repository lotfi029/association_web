import { AmsDate } from '@ui/date/date';
import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { todayCairo } from '@core/date/date';
import { Component, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions, FinancePermissions, InventoryPermissions } from '@core/permissions/permissions';
import { BeneficiariesApiService } from '@data/beneficiaries/beneficiaries-api.service';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import { BeneficiaryLookupsApiService } from '@data/beneficiaries/beneficiary-lookups-api.service';
import type {
  BeneficiarySummary,
  CaseTypeLookupItem,
  CreateNeedCommand,
  NeedSummary,
  SocialStatusLookupItem,
  UpdateBeneficiaryRequest,
} from '@data/beneficiaries/models/beneficiary.model';
import { DistributionsApiService } from '@data/inventory/distributions-api.service';
import type { DistributionSummary } from '@data/inventory/models/distribution.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer, DrawerTab } from '@ui/drawer/drawer';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { BeneficiarySponsorships } from './beneficiary-sponsorships';

const TABS: readonly DrawerTab[] = [
  { id: 'info', label: 'البيانات' },
  { id: 'needs', label: 'الاحتياجات' },
  { id: 'dst', label: 'ما صُرف له' },
];
/** W10: «الكفالات» — only with `Finance.Sponsorships.View` (prototype v3.5 `ben` drawer). */
const SPONSORSHIPS_TAB: DrawerTab = { id: 'fin', label: 'الكفالات' };

const FREQUENCY_OPTIONS: readonly FieldOption[] = enumOptions('needFrequency');

interface InfoFormModel {
  fullNameAr: string;
  nationalId: string;
  phone: string;
  socialStatusId: string;
  caseTypeId: string;
  householdSize: number | null;
  address: string;
  dateOfBirth: string;
  notes: string;
}

interface NeedFormModel {
  productId: string;
  requiredQuantity: number | null;
  frequency: string;
  startDate: string;
  notes: string;
}

const EMPTY_NEED_FORM: NeedFormModel = { productId: '', requiredQuantity: null, frequency: 'Monthly', startDate: '', notes: '' };

/** M2 — the beneficiary drawer (prototype `ben` kind), 3 tabs. "ما صُرف له" (distributions) needs
 * `GET /api/inventory/distributions/by-beneficiary/{id}`, which doesn't exist until M3 — shown as a
 * placeholder here rather than guessed at, per the plan's own stop rule (skip only the affected
 * screen/tab, keep going). The needs tab's progress meter (issued vs entitlement) is not rendered —
 * see `NeedSummary`'s own doc comment for why that data isn't available from this module. */
@Component({
  selector: 'app-beneficiary-drawer',
  imports: [AmsDate, AmsButton, AmsDrawer, AmsField, AmsPill, AmsReasonDialog, BeneficiarySponsorships],
  templateUrl: './beneficiary-drawer.html',
  styleUrl: './beneficiary-drawer.scss',
})
export class BeneficiaryDrawer {
  private readonly api = inject(BeneficiariesApiService);
  private readonly needsApi = inject(NeedsApiService);
  private readonly lookupsApi = inject(BeneficiaryLookupsApiService);
  private readonly distributionsApi = inject(DistributionsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly BeneficiariesPermissions = BeneficiariesPermissions;
  protected readonly InventoryPermissions = InventoryPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly frequencyOptions = FREQUENCY_OPTIONS;
  protected readonly docStatusPill = docStatusPill;

  readonly beneficiaryId = input.required<string | null>();
  readonly beneficiary = input.required<BeneficiarySummary | null>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly canSeeSponsorships = computed(() => this.permissions.has(FinancePermissions.Sponsorships.View));
  protected readonly tabs = computed<readonly DrawerTab[]>(() => (this.canSeeSponsorships() ? [...TABS, SPONSORSHIPS_TAB] : TABS));
  protected readonly activeTabId = signal('info');

  /** M9 F5/R7 (B1.2-2): the role-safe lookups — see `BeneficiariesListPage`'s identical comment. */
  protected readonly socialStatuses = rxResource<readonly SocialStatusLookupItem[], void>({
    stream: () => this.lookupsApi.socialStatusLookups(true),
  });
  protected readonly caseTypes = rxResource<readonly CaseTypeLookupItem[], void>({
    stream: () => this.lookupsApi.caseTypeLookups(true),
  });
  protected readonly socialStatusOptions = computed<readonly FieldOption[]>(() =>
    (this.socialStatuses.value() ?? []).filter((s) => s.isActive).map((s) => ({ value: s.id, label: s.nameAr })),
  );
  protected readonly caseTypeOptions = computed<readonly FieldOption[]>(() =>
    (this.caseTypes.value() ?? []).filter((c) => c.isActive).map((c) => ({ value: c.id, label: c.nameAr })),
  );
  protected socialStatusName(id: string): string {
    return this.socialStatuses.value()?.find((s) => s.id === id)?.nameAr ?? '—';
  }
  protected caseTypeName(id: string): string {
    return this.caseTypes.value()?.find((c) => c.id === id)?.nameAr ?? '—';
  }
  protected frequencyLabel(frequency: string): string {
    return enumLabel('needFrequency', frequency);
  }
  protected productName(productId: string): string {
    return this.referenceStore.products().get(productId)?.nameAr ?? '—';
  }

  protected productOptions = computed<readonly FieldOption[]>(() =>
    [...this.referenceStore.activeProducts().values()].map((p) => ({ value: p.id, label: p.nameAr })),
  );

  constructor() {
    effect(() => {
      this.beneficiaryId();
      this.distributionsHistory.set(null);
    });
  }

  // ─── info tab ─────────────────────────────────────────────────────────────────────────────
  protected readonly editingInfo = signal(false);
  protected readonly infoForm = signal<InfoFormModel>({
    fullNameAr: '',
    nationalId: '',
    phone: '',
    socialStatusId: '',
    caseTypeId: '',
    householdSize: null,
    address: '',
    dateOfBirth: '',
    notes: '',
  });
  protected readonly savingInfo = signal(false);
  protected readonly infoError = signal<string | null>(null);
  protected readonly togglingActive = signal(false);

  /** D8/BR-007: the English name as loaded — never rendered, resent unchanged on update so the stored value is kept. */
  private loadedFullNameEn: string | null = null;

  protected startEditInfo(): void {
    const d = this.beneficiary();
    if (!d) return;
    this.loadedFullNameEn = d.fullNameEn ?? null;
    this.infoForm.set({
      fullNameAr: d.fullNameAr,
      nationalId: d.nationalId ?? '',
      phone: d.phone ?? '',
      socialStatusId: d.socialStatusId,
      caseTypeId: d.caseTypeId,
      householdSize: d.householdSize,
      address: d.address ?? '',
      dateOfBirth: d.dateOfBirth ?? '',
      notes: d.notes ?? '',
    });
    this.infoError.set(null);
    this.editingInfo.set(true);
  }

  protected updateInfoField<K extends keyof InfoFormModel>(key: K, value: InfoFormModel[K]): void {
    this.infoForm.set({ ...this.infoForm(), [key]: value });
  }

  protected async saveInfo(): Promise<void> {
    const id = this.beneficiaryId();
    if (!id) return;
    const f = this.infoForm();
    if (!f.fullNameAr.trim() || !f.socialStatusId || !f.caseTypeId) {
      this.infoError.set('الاسم بالعربية والحالة الاجتماعية ونوع الحالة حقول مطلوبة.');
      return;
    }
    const request: UpdateBeneficiaryRequest = {
      fullNameAr: f.fullNameAr.trim(),
      fullNameEn: this.loadedFullNameEn,
      nationalId: f.nationalId.trim() || null,
      phone: f.phone.trim() || null,
      socialStatusId: f.socialStatusId,
      caseTypeId: f.caseTypeId,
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

  // ─── needs tab ────────────────────────────────────────────────────────────────────────────
  protected readonly needs = httpResource<readonly NeedSummary[]>(() => {
    const id = this.beneficiaryId();
    return id && this.activeTabId() === 'needs' ? `/api/beneficiaries/${id}/needs` : undefined;
  });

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

  protected readonly showNeedForm = signal(false);
  protected readonly needForm = signal<NeedFormModel>(EMPTY_NEED_FORM);
  protected readonly creatingNeed = signal(false);
  protected readonly needError = signal<string | null>(null);

  protected openNeedForm(): void {
    this.needForm.set({ ...EMPTY_NEED_FORM, productId: this.productOptions()[0]?.value ?? '', startDate: todayCairo() });
    this.needError.set(null);
    this.showNeedForm.set(true);
  }

  protected updateNeedField<K extends keyof NeedFormModel>(key: K, value: NeedFormModel[K]): void {
    this.needForm.set({ ...this.needForm(), [key]: value });
  }

  protected async submitNeed(): Promise<void> {
    const beneficiaryId = this.beneficiaryId();
    const f = this.needForm();
    // Falls back to the live options' first value — same reasoning as `SupplierDrawer.submitLink`'s
    // own doc comment (`productId` is only seeded once, when the form opens, and `ReferenceStore`
    // may still have been loading at that exact moment).
    const productId = f.productId || this.productOptions()[0]?.value;
    if (!beneficiaryId || !productId || !f.requiredQuantity || !f.startDate) {
      this.needError.set('الصنف والكمية وتاريخ البداية حقول مطلوبة.');
      return;
    }
    const command: CreateNeedCommand = {
      beneficiaryId,
      productId,
      requiredQuantity: f.requiredQuantity,
      frequency: f.frequency,
      startDate: f.startDate,
      notes: f.notes.trim() || null,
    };
    this.creatingNeed.set(true);
    this.needError.set(null);
    try {
      await firstValueFrom(this.needsApi.create(command));
      this.toast.show('تم إنشاء الاحتياج.', 'success');
      this.showNeedForm.set(false);
      this.needs.reload();
    } catch (error: unknown) {
      this.needError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.creatingNeed.set(false);
    }
  }

  protected readonly needActionId = signal<string | null>(null);
  protected readonly needActionError = signal<string | null>(null);
  protected readonly cancelDialog = viewChild.required(AmsReasonDialog);
  private pendingCancelNeedId: string | null = null;

  protected async pauseNeed(need: NeedSummary): Promise<void> {
    await this.runNeedAction(need.id, () => this.needsApi.pause(need.id));
  }

  protected async resumeNeed(need: NeedSummary): Promise<void> {
    await this.runNeedAction(need.id, () => this.needsApi.resume(need.id));
  }

  protected async completeNeed(need: NeedSummary): Promise<void> {
    await this.runNeedAction(need.id, () => this.needsApi.complete(need.id));
  }

  protected askCancelNeed(need: NeedSummary): void {
    this.pendingCancelNeedId = need.id;
    this.cancelDialog().request().then((reason) => {
      if (reason === null || !this.pendingCancelNeedId) return;
      const id = this.pendingCancelNeedId;
      this.runNeedAction(id, () => this.needsApi.cancel(id, reason));
    });
  }

  private async runNeedAction(id: string, action: () => ReturnType<NeedsApiService['pause']>): Promise<void> {
    this.needActionId.set(id);
    this.needActionError.set(null);
    try {
      await firstValueFrom(action());
      this.needs.reload();
    } catch (error: unknown) {
      this.needActionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.needActionId.set(null);
    }
  }

  protected onClose(): void {
    this.activeTabId.set('info');
    this.editingInfo.set(false);
    this.showNeedForm.set(false);
    this.closed.emit();
  }
}
