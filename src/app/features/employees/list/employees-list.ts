import { PagingQuery } from '@core/paging/paging-query';
import { drawerParam } from '@core/router/drawer-param';
import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { HrPermissions } from '@core/permissions/permissions';
import { PermissionService } from '@core/permissions/permission.service';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsPager } from '@ui/pager/pager';
import { AmsPill, PillVariant } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { EmployeeCreateForm } from '../create/employee-create-form';
import { EmployeeDrawer } from '../drawer/employee-drawer';
import { AmsField } from '@ui/field/field';
import {
  DepartmentSummary,
  EMPLOYEES_DEFAULT_PAGE_SIZE,
  EMPLOYMENT_STATUSES,
  EMPLOYMENT_STATUS_LABELS_AR,
  EmployeeListItem,
  EmployeeListPage,
  EmploymentStatus,
} from '../models/employee.model';
import { safeHttpResource } from '@util/safe-resource';

// D3 (artboard HrEmployees): «الموظف» = initials + name + number, «القسم والمسمى» = title over department.
const COLUMNS: readonly TableColumn[] = [
  { key: 'fullNameAr', label: 'الموظف' },
  { key: 'departmentNameAr', label: 'القسم والمسمى' },
  { key: 'employmentStatus', label: 'الحالة' },
  { key: 'hasSystemAccess', label: 'صلاحية الدخول' },
];

/**
 * G6's employee list — the first real consumer of two parallel authenticated GETs
 * (`/api/employees`, `/api/departments/lookup`), and this session's vehicle for G8's step 4
 * verification: force the access token to expire, load this page, confirm exactly one
 * `/api/auth/refresh` fires for both requests together (see PROGRESS.md).
 *
 * Now built on `ams-table` — bulk-select, column customization, and the R3 responsive
 * card-list all come from the shared component rather than being reimplemented per screen.
 */
@Component({
  selector: 'app-employees-list-page',
  imports: [
    AmsButton,
    AmsCard,
    AmsEmpty,
    AmsField,
    AmsPager,
    AmsPill,
    AmsTable,
    AmsCellTemplateDirective,
    AmsQuickCreate,
    EmployeeCreateForm,
    EmployeeDrawer,
  ],
  templateUrl: './employees-list.html',
  styleUrl: './employees-list.scss',
})
export class EmployeesListPage {
  protected readonly permissions = inject(PermissionService);
  protected readonly HrPermissions = HrPermissions;

  protected readonly columns = COLUMNS;
  protected readonly employmentStatuses = EMPLOYMENT_STATUSES;
  protected readonly statusLabelsMap = EMPLOYMENT_STATUS_LABELS_AR;

  protected readonly selectedIds = signal<ReadonlySet<string>>(new Set());
  /** W4 (web chain): `?open=<id>` like every other list/drawer pair (the HR «المطابخ» proof deep-links here). */
  private readonly drawer = drawerParam();
  protected readonly openEmployeeId = this.drawer.id;
  protected readonly showCreateForm = signal(false);
  protected readonly createDetailed = signal(false);
  protected readonly empForm = viewChild(EmployeeCreateForm);

  protected onEmployeeCreated(): void {
    this.showCreateForm.set(false);
    this.employees.reload();
  }

  // GetEmployeesQuery filters — searchText/departmentId/status/hasSystemAccess, mirrored
  // verbatim from the query's param names (GetEmployees.cs). Any filter change goes back to the first page.
  protected readonly searchText = signal('');
  protected readonly departmentFilter = signal('');
  protected readonly statusFilter = signal<EmploymentStatus | ''>('');
  protected readonly accessFilter = signal<'' | 'true' | 'false'>('');
  /** UIA-P: 1-based in the URL (`page`, `pageSize`), 0-based on the wire. */
  protected readonly paging = new PagingQuery(
    () => [this.searchText(), this.departmentFilter(), this.statusFilter(), this.accessFilter()],
    { defaultSize: EMPLOYEES_DEFAULT_PAGE_SIZE, total: (): number => this.totalCount() },
  );

  protected onSearchChange(value: string): void {
    this.searchText.set(value);
  }

  protected onDepartmentChange(value: string): void {
    this.departmentFilter.set(value);
  }

  protected onStatusChange(value: string): void {
    this.statusFilter.set(value as EmploymentStatus | '');
  }

  protected onAccessChange(value: string): void {
    this.accessFilter.set(value as '' | 'true' | 'false');
  }

  private readonly router = inject(Router);

  /** D3: a row opens «ملف الموظف» (`/employees/:id`); `?open=<id>` deep links keep opening the drawer. */
  protected openDrawer(row: EmployeeListItem): void {
    void this.router.navigate(['/employees', row.id]);
  }

  protected initials(name: string): string {
    return name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w.charAt(0))
      .join(' ');
  }

  protected closeDrawer(): void {
    this.drawer.close();
  }

  protected onDrawerSaved(): void {
    this.employees.reload();
  }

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

  protected readonly departments = safeHttpResource<readonly DepartmentSummary[]>(() => ({
    url: '/api/departments/lookup',
  }));

  protected readonly items = computed(() => this.employees.value()?.items ?? []);
  protected readonly totalCount = computed(() => this.employees.value()?.totalCount ?? 0);

  protected readonly rowId = (row: EmployeeListItem) => row.id;
  protected readonly cellText = (row: EmployeeListItem, key: string): string => {
    switch (key) {
      case 'employmentStatus':
        return this.statusLabel(row.employmentStatus);
      case 'fullNameAr':
        return `${row.fullNameAr} ${row.employeeNumber}`;
      case 'departmentNameAr':
        return `${row.jobTitleNameAr} — ${row.departmentNameAr}`;
      case 'hasSystemAccess':
        return row.hasSystemAccess ? 'مفعّلة' : 'بلا صلاحية';
      default:
        return String((row as unknown as Record<string, unknown>)[key] ?? '');
    }
  };

  protected statusLabel(status: string): string {
    return EMPLOYMENT_STATUS_LABELS_AR[status as EmploymentStatus] ?? status;
  }

  protected statusVariant(status: string): PillVariant {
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
