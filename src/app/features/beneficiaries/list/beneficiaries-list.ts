import { formatDateOnly } from '@core/date/date';
import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { rxResource } from '@angular/core/rxjs-interop';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { BeneficiariesApiService } from '@data/beneficiaries/beneficiaries-api.service';
import type { BeneficiarySummary, CreateBeneficiaryCommand } from '@data/beneficiaries/models/beneficiary.model';
import { BeneficiaryLookupsApiService } from '@data/beneficiaries/beneficiary-lookups-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import type { CaseTypeLookupItem, SocialStatusLookupItem } from '@data/beneficiaries/models/beneficiary.model';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { BeneficiaryDrawer } from '../drawer/beneficiary-drawer';

const COLUMNS: readonly TableColumn[] = [
  { key: 'beneficiaryNumber', label: 'الرقم' },
  { key: 'fullNameAr', label: 'الاسم' },
  { key: 'socialStatus', label: 'الحالة الاجتماعية' },
  { key: 'caseType', label: 'نوع الحالة' },
  { key: 'householdSize', label: '#أفراد الأسرة', numeric: true },
  { key: 'registeredOn', label: 'التسجيل' },
  { key: 'isActive', label: 'الحالة' },
];

interface CreateFormModel {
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

const EMPTY_FORM: CreateFormModel = {
  fullNameAr: '',
  nationalId: '',
  phone: '',
  socialStatusId: '',
  caseTypeId: '',
  householdSize: null,
  address: '',
  dateOfBirth: '',
  notes: '',
};

/** M2 — `/beneficiaries/list` (prototype `vBens`). Names for `socialStatusId`/`caseTypeId` come
 * from `BeneficiaryLookupsApiService` directly (not `ReferenceStore`, which has no cache for these
 * two — they're specific to this module and small enough to fetch plainly here). */
@Component({
  selector: 'app-beneficiaries-list-page',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill, AmsTable, AmsCellTemplateDirective, BeneficiaryDrawer],
  templateUrl: './beneficiaries-list.html',
  styleUrl: './beneficiaries-list.scss',
})
export class BeneficiariesListPage {
  private readonly api = inject(BeneficiariesApiService);
  private readonly referenceStore = inject(ReferenceStore);
  private readonly lookupsApi = inject(BeneficiaryLookupsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly BeneficiariesPermissions = BeneficiariesPermissions;
  protected readonly columns = COLUMNS;
  protected readonly drawer = drawerParam();
  private readonly router = inject(Router);

  /** D5 (artboard Beneficiaries → Beneficiary): a row opens «ملف المستفيد»; `?open=<id>` deep links keep the drawer. */
  protected openProfile(id: string): void {
    void this.router.navigate(['/beneficiaries', id]);
  }

  protected readonly includeInactive = signal(false);
  protected readonly searchText = signal('');

  protected readonly beneficiaries = httpResource<readonly BeneficiarySummary[]>(() => ({
    url: '/api/beneficiaries',
    params: {
      includeInactive: this.includeInactive(),
      ...(this.searchText() ? { searchText: this.searchText() } : {}),
    },
  }));
  protected readonly items = computed(() => this.beneficiaries.value() ?? []);

  protected readonly allBeneficiaries = httpResource<readonly BeneficiarySummary[]>(() => '/api/beneficiaries?includeInactive=true');
  protected readonly openBeneficiary = computed(() => (this.allBeneficiaries.value() ?? []).find((b) => b.id === this.drawer.id()) ?? null);

  /** M9 F5/R7 (B1.2-2): the role-safe lookups, not the `Settings.View`-gated admin routes — a
   * Storekeeper/InventoryManager registering a beneficiary holds `Inventory.Beneficiaries.View`
   * but not `Settings.View`, so the old routes 403'd and left both dropdowns empty. `rxResource`,
   * not `httpResource`, since the loader is an arbitrary Observable-returning API-service call, not
   * a plain URL string (`httpResource` can't take a Promise/Observable-returning function). */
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

  protected readonly rowId = (row: BeneficiarySummary) => row.id;
  protected readonly cellText = (row: BeneficiarySummary, key: string): string => {
    switch (key) {
      case 'beneficiaryNumber':
        return row.beneficiaryNumber;
      case 'fullNameAr':
        return row.fullNameAr;
      case 'socialStatus':
        return this.socialStatusName(row.socialStatusId);
      case 'caseType':
        return this.caseTypeName(row.caseTypeId);
      case 'householdSize':
        return row.householdSize == null ? '—' : String(row.householdSize);
      case 'registeredOn':
        return formatDateOnly(row.registeredOn);
      case 'isActive':
        return row.isActive ? 'نشط' : 'غير نشط';
      default:
        return '';
    }
  };

  // ─── create ───────────────────────────────────────────────────────────────────────────────
  protected readonly showCreateForm = signal(false);
  protected readonly createForm = signal<CreateFormModel>(EMPTY_FORM);
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);

  protected openCreateForm(): void {
    this.createForm.set({
      ...EMPTY_FORM,
      socialStatusId: this.socialStatusOptions()[0]?.value ?? '',
      caseTypeId: this.caseTypeOptions()[0]?.value ?? '',
    });
    this.createError.set(null);
    this.showCreateForm.set(true);
  }

  protected updateCreateField<K extends keyof CreateFormModel>(key: K, value: CreateFormModel[K]): void {
    this.createForm.set({ ...this.createForm(), [key]: value });
  }

  protected async submitCreate(): Promise<void> {
    const f = this.createForm();
    // Falls back to the live options' first value — same reasoning as `SupplierDrawer.submitLink`'s
    // own doc comment (seeded once, when the form opens; the lookup fetch may still be in flight).
    const socialStatusId = f.socialStatusId || this.socialStatusOptions()[0]?.value;
    const caseTypeId = f.caseTypeId || this.caseTypeOptions()[0]?.value;
    if (!f.fullNameAr.trim() || !socialStatusId || !caseTypeId) {
      this.createError.set('الاسم بالعربية والحالة الاجتماعية ونوع الحالة حقول مطلوبة.');
      return;
    }
    const command: CreateBeneficiaryCommand = {
      fullNameAr: f.fullNameAr.trim(),
      fullNameEn: null,
      nationalId: f.nationalId.trim() || null,
      phone: f.phone.trim() || null,
      socialStatusId,
      caseTypeId,
      householdSize: f.householdSize,
      address: f.address.trim() || null,
      dateOfBirth: f.dateOfBirth || null,
      notes: f.notes.trim() || null,
    };
    this.creating.set(true);
    this.createError.set(null);
    try {
      const { id } = await firstValueFrom(this.api.create(command));
      this.toast.show('تم تسجيل المستفيد.', 'success');
      this.showCreateForm.set(false);
      this.createForm.set(EMPTY_FORM);
      this.beneficiaries.reload();
      this.allBeneficiaries.reload();
      this.referenceStore.invalidateAll();
      this.drawer.open(id);
    } catch (error: unknown) {
      this.createError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.creating.set(false);
    }
  }

  protected onBeneficiarySaved(): void {
    this.beneficiaries.reload();
    this.allBeneficiaries.reload();
  }
}
