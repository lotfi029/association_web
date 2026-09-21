import { httpResource } from '@angular/common/http';
import { Component, computed, signal } from '@angular/core';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsPill, PillVariant } from '@ui/pill/pill';
import {
  DepartmentSummary,
  EMPLOYEES_DEFAULT_PAGE_SIZE,
  EMPLOYMENT_STATUS_LABELS_AR,
  EmployeeListPage,
  EmploymentStatus,
} from '../models/employee.model';

/**
 * G6's employee list — the first real consumer of two parallel authenticated GETs
 * (`/api/employees`, `/api/departments/lookup`), which is also this session's vehicle for G8's
 * step 4 verification: force the access token to expire, load this page, and confirm exactly one
 * `/api/auth/refresh` fires for both requests together.
 *
 * `ams-table`'s bulk-select/column-customization/responsive-card-list are not built yet (see
 * PROGRESS.md) — this renders a plain table against the same tokens as a working placeholder,
 * not a finished G6.
 */
@Component({
  selector: 'app-employees-list-page',
  imports: [AmsCard, AmsEmpty, AmsPill],
  templateUrl: './employees-list.html',
  styleUrl: './employees-list.scss',
})
export class EmployeesListPage {
  protected readonly page = signal(0);
  protected readonly pageSize = signal(EMPLOYEES_DEFAULT_PAGE_SIZE);

  protected readonly employees = httpResource<EmployeeListPage>(() => ({
    url: '/api/employees',
    params: { page: this.page(), pageSize: this.pageSize() },
  }));

  protected readonly departments = httpResource<readonly DepartmentSummary[]>(() => ({
    url: '/api/departments/lookup',
  }));

  protected readonly items = computed(() => this.employees.value()?.items ?? []);
  protected readonly totalCount = computed(() => this.employees.value()?.totalCount ?? 0);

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
