import { httpResource } from '@angular/common/http';
import { Component, computed, signal } from '@angular/core';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsPill, PillVariant } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { EmployeeDrawer } from '../drawer/employee-drawer';
import {
  DepartmentSummary,
  EMPLOYEES_DEFAULT_PAGE_SIZE,
  EMPLOYMENT_STATUS_LABELS_AR,
  EmployeeListItem,
  EmployeeListPage,
  EmploymentStatus,
} from '../models/employee.model';

const COLUMNS: readonly TableColumn[] = [
  { key: 'fullNameAr', label: 'الاسم' },
  { key: 'employeeNumber', label: 'الرقم الوظيفي' },
  { key: 'departmentNameAr', label: 'القسم' },
  { key: 'jobTitleNameAr', label: 'المسمى الوظيفي' },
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
  imports: [AmsCard, AmsEmpty, AmsPill, AmsTable, AmsCellTemplateDirective, EmployeeDrawer],
  templateUrl: './employees-list.html',
})
export class EmployeesListPage {
  protected readonly columns = COLUMNS;

  protected readonly page = signal(0);
  protected readonly pageSize = signal(EMPLOYEES_DEFAULT_PAGE_SIZE);
  protected readonly selectedIds = signal<ReadonlySet<string>>(new Set());
  protected readonly openEmployeeId = signal<string | null>(null);

  protected openDrawer(row: EmployeeListItem): void {
    this.openEmployeeId.set(row.id);
  }

  protected closeDrawer(): void {
    this.openEmployeeId.set(null);
  }

  protected onDrawerSaved(): void {
    this.employees.reload();
  }

  protected readonly employees = httpResource<EmployeeListPage>(() => ({
    url: '/api/employees',
    params: { page: this.page(), pageSize: this.pageSize() },
  }));

  protected readonly departments = httpResource<readonly DepartmentSummary[]>(() => ({
    url: '/api/departments/lookup',
  }));

  protected readonly items = computed(() => this.employees.value()?.items ?? []);
  protected readonly totalCount = computed(() => this.employees.value()?.totalCount ?? 0);

  protected readonly rowId = (row: EmployeeListItem) => row.id;
  protected readonly cellText = (row: EmployeeListItem, key: string): string => {
    switch (key) {
      case 'employmentStatus':
        return this.statusLabel(row.employmentStatus);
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
