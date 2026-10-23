import { HttpParams, httpResource } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { openOnNewParam } from '@core/router/new-param';
import { beneficiaryListParams } from '@data/beneficiaries/beneficiaries-api.service';
import { BeneficiaryLookupsApiService } from '@data/beneficiaries/beneficiary-lookups-api.service';
import { FamilyLookupsApiService } from '@data/beneficiaries/family-lookups-api.service';
import type { BeneficiaryListQuery, BeneficiarySummary } from '@data/beneficiaries/models/beneficiary.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { totalCount } from '@util/server-paging';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill, priorityVariant } from '@ui/pill/pill';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { FamilyCreate } from '../create/family-create';
import { BeneficiaryDrawer } from '../drawer/beneficiary-drawer';
import { caseTypeNames } from '../family/case-type-names';

const COLUMNS: readonly TableColumn[] = [
  { key: 'beneficiaryNumber', label: 'الرقم' },
  { key: 'fullNameAr', label: 'اسم الأسرة' },
  { key: 'head', label: 'رب الأسرة' },
  { key: 'members', label: 'الأفراد (مسجَّل / معلن)' },
  { key: 'socialStatus', label: 'الحالة الاجتماعية' },
  { key: 'caseType', label: 'نوع الحالة' },
  { key: 'priority', label: 'الأولوية' },
  { key: 'income', label: 'حالة الدخل' },
  { key: 'isActive', label: 'الحالة' },
];

type SortKey = '' | 'priorityRank' | 'membersCount';

/**
 * M2 — `/beneficiaries/list` (prototype `vBens`); FAM-W1 (plan §7): «الأسر». The family is the beneficiary row (same
 * id, `BEN_` number). Server-paged (`page` 0-based, `X-Total-Count`); the search also matches a member's name,
 * `BEN_FAM_` number or national id, and a member match shows «تطابق: …» under its row. The «إعاقة» filter and badge
 * exist only with `Members.Health` (the filter is a 403 without it — never sent).
 */
@Component({
  selector: 'app-beneficiaries-list-page',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill, AmsPagedTable, AmsCellTemplateDirective, BeneficiaryDrawer, FamilyCreate],
  templateUrl: './beneficiaries-list.html',
  styleUrl: './beneficiaries-list.scss',
})
export class BeneficiariesListPage {
  private readonly lookupsApi = inject(BeneficiaryLookupsApiService);
  private readonly familyLookups = inject(FamilyLookupsApiService);
  private readonly referenceStore = inject(ReferenceStore);
  private readonly toast = inject(ToastBus);
  private readonly router = inject(Router);
  protected readonly permissions = inject(PermissionService);
  protected readonly BeneficiariesPermissions = BeneficiariesPermissions;
  protected readonly columns = COLUMNS;
  protected readonly drawer = drawerParam();
  protected readonly priorityVariant = priorityVariant;
  protected readonly canHealth = computed(() => this.permissions.has(BeneficiariesPermissions.Members.Health));
  protected readonly canCreate = computed(() => this.permissions.has(BeneficiariesPermissions.Beneficiaries.Create));

  /** D5: a row opens «ملف الأسرة»; `?open=<id>` deep links keep the drawer. */
  protected openProfile(id: string): void {
    void this.router.navigate(['/beneficiaries', id]);
  }

  protected readonly includeInactive = signal(false);
  protected readonly searchText = signal('');
  protected readonly caseTypeFilter = signal('');
  protected readonly priorityFilter = signal('');
  protected readonly incomeFilter = signal('');
  protected readonly educationFilter = signal('');
  protected readonly orphansOnly = signal(false);
  protected readonly disabledOnly = signal(false);
  protected readonly sort = signal<SortKey>('');

  private readonly query = computed<BeneficiaryListQuery>(() => ({
    includeInactive: this.includeInactive(),
    searchText: this.searchText(),
    caseTypeId: this.caseTypeFilter() || undefined,
    priorityId: this.priorityFilter() || undefined,
    incomeStatusId: this.incomeFilter() || undefined,
    educationStatusId: this.educationFilter() || undefined,
    hasOrphans: this.orphansOnly() || undefined,
    // Health data (plan §6): only ever sent by a holder of Members.Health — a 403 otherwise.
    hasDisabledMember: (this.canHealth() && this.disabledOnly()) || undefined,
    sort: this.sort() || undefined,
  }));

  protected readonly paging = new PagingQuery(() => this.query(), { firstPage: 0, total: (): number => this.total() });
  protected readonly families = httpResource<readonly BeneficiarySummary[]>(() => ({
    url: '/api/beneficiaries',
    params: new HttpParams({ fromObject: { ...beneficiaryListParams(this.query()), ...this.paging.params() } }),
  }));
  protected readonly items = computed(() => this.families.value() ?? []);
  protected readonly total = computed(() => totalCount(this.families.headers(), this.items().length));

  /** The drawer's family (`?open=`) is read by id — never the whole list. */
  protected readonly openFamily = httpResource<BeneficiarySummary>(() => {
    const id = this.drawer.id();
    return id ? `/api/beneficiaries/${id}` : undefined;
  });

  protected readonly socialStatuses = rxResource({ stream: () => this.lookupsApi.socialStatusLookups(true) });
  private readonly caseTypes = rxResource({ stream: () => this.lookupsApi.caseTypeLookups(true) });
  private readonly priorities = rxResource({ stream: () => this.lookupsApi.priorityLookups(true) });
  private readonly incomes = rxResource({ stream: () => this.familyLookups.picker('income', true) });
  private readonly educations = rxResource({ stream: () => this.familyLookups.picker('education', true) });

  private static filterOptions(all: string, items: readonly { id: string; nameAr: string; isActive: boolean }[]): readonly FieldOption[] {
    return [{ value: '', label: all }, ...items.map((i) => ({ value: i.id, label: i.isActive ? i.nameAr : `${i.nameAr} (غير مفعّل)` }))];
  }
  protected readonly caseTypeFilterOptions = computed(() => BeneficiariesListPage.filterOptions('كل الأنواع', this.caseTypes.value() ?? []));
  protected readonly priorityFilterOptions = computed(() =>
    BeneficiariesListPage.filterOptions('كل الأولويات', [...(this.priorities.value() ?? [])].sort((a, b) => a.rank - b.rank)),
  );
  protected readonly incomeFilterOptions = computed(() => BeneficiariesListPage.filterOptions('كل حالات الدخل', this.incomes.value() ?? []));
  protected readonly educationFilterOptions = computed(() => BeneficiariesListPage.filterOptions('كل حالات التعليم', this.educations.value() ?? []));
  protected readonly sortOptions: readonly FieldOption[] = [
    { value: '', label: 'الترتيب: الرقم' },
    { value: 'priorityRank', label: 'الترتيب: الأولوية' },
    { value: 'membersCount', label: 'الترتيب: عدد الأفراد' },
  ];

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
      case 'head':
        return row.head ? row.head.fullNameAr : '—';
      case 'members':
        return `${row.membersCount} / ${row.declaredHouseholdSize ?? '—'}`;
      case 'socialStatus':
        return this.socialStatusName(row.socialStatusId);
      case 'caseType':
        return caseTypeNames(row);
      case 'priority':
        return row.priority?.nameAr ?? '—';
      case 'income':
        return row.incomeStatus?.nameAr ?? '—';
      case 'isActive':
        return row.isActive ? 'نشطة' : 'غير نشطة';
      default:
        return '';
    }
  };

  // ─── create ───────────────────────────────────────────────────────────────────────────────
  protected readonly createOpen = signal(false);

  constructor() {
    openOnNewParam(() => this.canCreate(), () => true, () => this.createOpen.set(true));
  }

  protected onCreated(id: string): void {
    this.createOpen.set(false);
    this.toast.show('تم تسجيل الأسرة.', 'success');
    this.families.reload();
    this.referenceStore.invalidateAll();
    void this.router.navigate(['/beneficiaries', id]);
  }

  protected onFamilySaved(): void {
    this.families.reload();
    this.openFamily.reload();
  }
}

export { caseTypeNames };
