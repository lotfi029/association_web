import { Component, computed, effect, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { PagingQuery } from '@core/paging/paging-query';
import { HrPermissions } from '@core/permissions/permissions';
import { PermissionService } from '@core/permissions/permission.service';
import { openOnNewParam } from '@core/router/new-param';
import { AmsButton } from '@ui/button/button';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField } from '@ui/field/field';
import { AmsPager } from '@ui/pager/pager';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { EmployeeCreateForm } from '../create/employee-create-form';
import {
  DepartmentSummary,
  EMPLOYEES_DEFAULT_PAGE_SIZE,
  EMPLOYMENT_STATUSES,
  EMPLOYMENT_STATUS_LABELS_AR,
  EmployeeListPage,
  EmploymentStatus,
} from '../models/employee.model';
import { safeHttpResource } from '@util/safe-resource';

/**
 * HR-REDESIGN (design B): «الموظفون» as cards - four counts (on duty, with access, suspended, departments with no
 * manager), department chips, search and two filters, then one card per employee (initials, name, number, department,
 * status). A card opens «ملف الموظف» (`/employees/:id`); an older `?open=<id>` link lands there too. «موظف جديد» is a
 * floating window (FW).
 */
@Component({
  selector: 'app-employees-list-page',
  imports: [RouterLink, AmsButton, AmsEmpty, AmsField, AmsPager, AmsQuickCreate, EmployeeCreateForm],
  templateUrl: './employees-list.html',
  styleUrl: './employees-list.scss',
})
export class EmployeesListPage {
  protected readonly permissions = inject(PermissionService);
  protected readonly HrPermissions = HrPermissions;
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly employmentStatuses = EMPLOYMENT_STATUSES;
  protected readonly statusLabelsMap = EMPLOYMENT_STATUS_LABELS_AR;

  protected readonly showCreateForm = signal(false);
  protected readonly createDetailed = signal(false);
  protected readonly empForm = viewChild(EmployeeCreateForm);

  /** An older `?open=<id>` deep link (the drawer era) now opens the profile page. */
  private readonly openParam = toSignal(this.route.queryParamMap.pipe(map((p) => p.get('open'))), {
    initialValue: this.route.snapshot.queryParamMap.get('open'),
  });

  constructor() {
    effect(() => {
      const id = this.openParam();
      if (id) void this.router.navigate(['/employees', id], { replaceUrl: true });
    });
    openOnNewParam(() => this.permissions.has(HrPermissions.Employees.Create), () => true, () => this.showCreateForm.set(true));
  }

  protected onEmployeeCreated(): void {
    this.showCreateForm.set(false);
    this.employees.reload();
    this.reloadCounts();
  }

  // GetEmployeesQuery filters - searchText/departmentId/status/hasSystemAccess. Any change goes back to page 1.
  protected readonly searchText = signal('');
  protected readonly departmentFilter = signal('');
  protected readonly statusFilter = signal<EmploymentStatus | ''>('');
  protected readonly accessFilter = signal<'' | 'true' | 'false'>('');
  protected readonly paging = new PagingQuery(
    () => [this.searchText(), this.departmentFilter(), this.statusFilter(), this.accessFilter()],
    { defaultSize: EMPLOYEES_DEFAULT_PAGE_SIZE, total: (): number => this.totalCount() },
  );

  protected readonly employees = safeHttpResource<EmployeeListPage>(() => ({
    url: '/api/employees',
    params: {
      ...this.paging.params(),
      ...(this.searchText() ? { searchText: this.searchText() } : {}),
      ...(this.departmentFilter() ? { departmentId: this.departmentFilter() } : {}),
      ...(this.statusFilter() ? { status: this.statusFilter() } : {}),
      ...(this.accessFilter() ? { hasSystemAccess: this.accessFilter() } : {}),
    },
  }));

  protected readonly departments = safeHttpResource<readonly DepartmentSummary[]>(() => ({ url: '/api/departments/lookup' }));
  protected readonly activeDepartments = computed(() => (this.departments.value() ?? []).filter((d) => d.isActive));

  // ---- the four counts: one page-of-one read each (only the total is used) ----
  private readonly activeCount = safeHttpResource<EmployeeListPage>(() => ({ url: '/api/employees', params: { page: 0, pageSize: 1, status: 'Active' } }));
  private readonly accessCount = safeHttpResource<EmployeeListPage>(() => ({ url: '/api/employees', params: { page: 0, pageSize: 1, hasSystemAccess: 'true' } }));
  private readonly suspendedCount = safeHttpResource<EmployeeListPage>(() => ({ url: '/api/employees', params: { page: 0, pageSize: 1, status: 'Suspended' } }));

  protected readonly kpis = computed(() => [
    { label: 'على رأس العمل', value: this.activeCount.value()?.totalCount, tone: 'accent' },
    { label: 'لديهم دخول للنظام', value: this.accessCount.value()?.totalCount, tone: 'info' },
    { label: 'موقوفون', value: this.suspendedCount.value()?.totalCount, tone: 'warning' },
    {
      label: 'أقسام بلا مدير',
      value: this.departments.hasValue() ? this.activeDepartments().filter((d) => !d.managerId).length : undefined,
      tone: 'danger',
    },
  ]);

  private reloadCounts(): void {
    this.activeCount.reload();
    this.accessCount.reload();
    this.suspendedCount.reload();
  }

  protected readonly items = computed(() => this.employees.value()?.items ?? []);
  protected readonly totalCount = computed(() => this.employees.value()?.totalCount ?? 0);

  protected initials(name: string): string {
    return name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w.charAt(0))
      .join('');
  }

  protected statusLabel(status: string): string {
    return EMPLOYMENT_STATUS_LABELS_AR[status as EmploymentStatus] ?? status;
  }

  protected statusTone(status: string): string {
    switch (status as EmploymentStatus) {
      case 'Active':
        return 'success';
      case 'Suspended':
        return 'warning';
      case 'Terminated':
        return 'archived';
      default:
        return 'info';
    }
  }

}
