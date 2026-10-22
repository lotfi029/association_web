import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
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
import type { CaseTypeLookupItem, PriorityLookupItem, SocialStatusLookupItem } from '@data/beneficiaries/models/beneficiary.model';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsCheckList, CheckListOption } from '@ui/check-list/check-list';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill, priorityVariant } from '@ui/pill/pill';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { BeneficiaryDrawer } from '../drawer/beneficiary-drawer';

const COLUMNS: readonly TableColumn[] = [
  { key: 'beneficiaryNumber', label: 'الرقم' },
  { key: 'fullNameAr', label: 'الاسم' },
  { key: 'priority', label: 'الأولوية' },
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
  /** BS-W2: 1..10 case types (the API's `caseTypeIds`). */
  caseTypeIds: readonly string[];
  priorityId: string;
  householdSize: number | null;
  address: string;
  dateOfBirth: string;
  notes: string;
}

/** BS-A2: a beneficiary holds 1..10 case types. */
export const CASE_TYPES_MIN = 1;
export const CASE_TYPES_MAX = 10;

const EMPTY_FORM: CreateFormModel = {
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
};

/** M2 — `/beneficiaries/list` (prototype `vBens`). The social status name comes from `BeneficiaryLookupsApiService`
 * directly (not `ReferenceStore`, which has no cache for it); BS-W2: the case types and the priority come with the row
 * (`caseTypes[]`, `priority`), and the list filters by case type / priority and sorts by the priority's rank
 * (`sort=priorityRank`, the server's order: rank ascending, no priority last). */
@Component({
  selector: 'app-beneficiaries-list-page',
  imports: [AmsButton, AmsCard, AmsCheckList, AmsEmpty, AmsField, AmsPill, AmsPagedTable, AmsCellTemplateDirective, BeneficiaryDrawer],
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
  /** BS-W2 filters: any match among the beneficiary's case types; one priority; the priority-rank order. */
  protected readonly caseTypeFilter = signal('');
  protected readonly priorityFilter = signal('');
  protected readonly sortByPriority = signal(false);
  protected readonly priorityVariant = priorityVariant;
  protected readonly caseTypesMin = CASE_TYPES_MIN;
  protected readonly caseTypesMax = CASE_TYPES_MAX;

  protected readonly beneficiaries = httpResource<readonly BeneficiarySummary[]>(() => ({
    url: '/api/beneficiaries',
    params: {
      includeInactive: this.includeInactive(),
      ...(this.searchText() ? { searchText: this.searchText() } : {}),
      ...(this.caseTypeFilter() ? { caseTypeId: this.caseTypeFilter() } : {}),
      ...(this.priorityFilter() ? { priorityId: this.priorityFilter() } : {}),
      ...(this.sortByPriority() ? { sort: 'priorityRank' } : {}),
    },
  }));
  protected readonly items = computed(() => this.beneficiaries.value() ?? []);

  /** UIA-P: the API answers the whole list, so it pages here (search and filters first) — server paging later. */
  protected readonly paging = new PagingQuery(() => [this.includeInactive(), this.searchText(), this.caseTypeFilter(), this.priorityFilter(), this.sortByPriority()], { total: (): number => this.items().length });
  protected readonly pageRows = computed(() => clientPage(this.items(), this.paging.page(), this.paging.pageSize()));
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
  protected readonly priorities = rxResource<readonly PriorityLookupItem[], void>({
    stream: () => this.lookupsApi.priorityLookups(true),
  });

  protected readonly socialStatusOptions = computed<readonly FieldOption[]>(() =>
    (this.socialStatuses.value() ?? []).filter((s) => s.isActive).map((s) => ({ value: s.id, label: s.nameAr })),
  );
  /** A new beneficiary's case types: active ones only (a new pick must be active — 409 `CaseType.Inactive`). */
  protected readonly caseTypeOptions = computed<readonly CheckListOption[]>(() =>
    (this.caseTypes.value() ?? []).filter((c) => c.isActive).map((c) => ({ value: c.id, label: c.nameAr })),
  );
  /** The priority select: active ones, sorted by rank; optional («بدون»). */
  protected readonly priorityOptions = computed<readonly FieldOption[]>(() =>
    [...(this.priorities.value() ?? [])]
      .filter((p) => p.isActive)
      .sort((a, b) => a.rank - b.rank)
      .map((p) => ({ value: p.id, label: p.nameAr })),
  );
  /** The filters list every case type / priority (inactive ones still label held rows). */
  protected readonly caseTypeFilterOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الأنواع' },
    ...(this.caseTypes.value() ?? []).map((c) => ({ value: c.id, label: c.isActive ? c.nameAr : `${c.nameAr} (غير مفعّل)` })),
  ]);
  protected readonly priorityFilterOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الأولويات' },
    ...[...(this.priorities.value() ?? [])]
      .sort((a, b) => a.rank - b.rank)
      .map((p) => ({ value: p.id, label: p.isActive ? p.nameAr : `${p.nameAr} (غير مفعّلة)` })),
  ]);

  protected socialStatusName(id: string): string {
    return this.socialStatuses.value()?.find((s) => s.id === id)?.nameAr ?? '—';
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
        return caseTypeNames(row);
      case 'priority':
        return row.priority?.nameAr ?? '—';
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
  protected readonly triedCreate = signal(false);

  protected openCreateForm(): void {
    this.createForm.set({
      ...EMPTY_FORM,
      socialStatusId: this.socialStatusOptions()[0]?.value ?? '',
    });
    this.triedCreate.set(false);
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
    this.triedCreate.set(true);
    if (!f.fullNameAr.trim() || !socialStatusId || f.caseTypeIds.length < CASE_TYPES_MIN) {
      this.createError.set('الاسم بالعربية والحالة الاجتماعية ونوع حالة واحد على الأقل حقول مطلوبة.');
      return;
    }
    if (f.caseTypeIds.length > CASE_TYPES_MAX) {
      this.createError.set(`أنواع الحالة ${CASE_TYPES_MAX} على الأكثر.`);
      return;
    }
    const command: CreateBeneficiaryCommand = {
      fullNameAr: f.fullNameAr.trim(),
      nationalId: f.nationalId.trim() || null,
      phone: f.phone.trim() || null,
      socialStatusId,
      caseTypeIds: f.caseTypeIds,
      priorityId: f.priorityId || null,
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

/** BS-W2: a beneficiary's case type names, «، »-joined (they come with the row — never an id). */
export function caseTypeNames(b: Pick<BeneficiarySummary, 'caseTypes'>): string {
  return b.caseTypes?.length ? b.caseTypes.map((c) => c.nameAr).join('، ') : '—';
}
