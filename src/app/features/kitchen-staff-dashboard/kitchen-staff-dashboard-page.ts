import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { formatDateOnly } from '@core/date/date';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import type { KitchenStaffDashboard, KitchenStaffDashboardRow } from '@data/kitchen/models/kitchen-staff.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsMetric } from '@ui/metric/metric';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { safeHttpResource } from '@util/safe-resource';

/** Where the page is mounted: HR «موظفو المطبخ» (`/kitchen-staff`) or Kitchen «لوحة طاقم المطبخ» (`/kitchen/staff`). */
export type StaffDashboardContext = 'hr' | 'kitchen';

const COLUMNS: readonly TableColumn[] = [
  { key: 'kitchen', label: 'المطبخ' },
  { key: 'number', label: 'الرقم الوظيفي' },
  { key: 'name', label: 'الاسم' },
  { key: 'title', label: 'المسمى الوظيفي' },
  { key: 'department', label: 'القسم' },
  { key: 'since', label: 'مُسند منذ' },
  { key: 'status', label: 'حالة الموظف' },
  { key: 'today', label: 'اليوم' },
];

/**
 * W4 (KS-W1 W5, prototype v3.5 `vKStaff`) — the kitchen staff dashboard: one component mounted twice by route
 * `data.context` from `app.routes.ts` (HR `HR.Employees.View`, Kitchen `Kitchen.Kitchens.View`).
 * `GET /api/kitchen/staff-dashboard?kitchenId=` — KPIs + one row per assignment, names resolved server-side; the server
 * limits the rows to the caller's scope (HR and `ViewAll` see every kitchen; FIX-1 A6: a department manager too is
 * scope-limited). The kitchen filter narrows by `kitchenId`. In HR, «إدارة الإسناد من وحدة المطبخ» shows only with
 * `Kitchen.Kitchens.View` (assignment stays in Kitchen).
 */
@Component({
  selector: 'app-kitchen-staff-dashboard-page',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsField, AmsMetric, AmsPill, AmsTable, AmsCellTemplateDirective, RouterLink],
  templateUrl: './kitchen-staff-dashboard-page.html',
  styleUrl: './kitchen-staff-dashboard-page.scss',
})
export class KitchenStaffDashboardPage {
  private readonly route = inject(ActivatedRoute);
  protected readonly permissions = inject(PermissionService);
  protected readonly KitchenPermissions = KitchenPermissions;
  protected readonly columns = COLUMNS;

  protected readonly context = toSignal(this.route.data.pipe(map((d) => (d['context'] as StaffDashboardContext) ?? 'kitchen')), {
    initialValue: 'kitchen' as StaffDashboardContext,
  });

  protected readonly kitchenId = signal('');

  protected readonly dashboard = safeHttpResource<KitchenStaffDashboard>(() => {
    const id = this.kitchenId();
    return id ? `/api/kitchen/staff-dashboard?kitchenId=${id}` : '/api/kitchen/staff-dashboard';
  });

  /** The unfiltered read, for the filter's options (the kitchens the caller can see that have staff). */
  private readonly allRows = signal<readonly KitchenStaffDashboardRow[]>([]);
  protected readonly rows = computed(() => this.dashboard.value()?.rows ?? []);

  constructor() {
    effect(() => {
      const value = this.dashboard.value();
      if (value && !untracked(this.kitchenId)) this.allRows.set(value.rows);
    });
  }
  protected readonly kpis = computed(() => this.dashboard.value()?.kpis ?? null);
  protected readonly inactiveAssigned = computed(() => new Set(this.rows().filter((r) => !r.isActive).map((r) => r.employeeId)).size);

  protected readonly kitchenOptions = computed<readonly FieldOption[]>(() => {
    const seen = new Map<string, string>();
    for (const r of this.allRows()) seen.set(r.kitchenId, r.kitchenNameAr);
    return [{ value: '', label: 'كل المطابخ' }, ...[...seen].map(([value, label]) => ({ value, label }))];
  });

  protected readonly rowId = (row: KitchenStaffDashboardRow) => `${row.kitchenId}:${row.employeeId}`;
  protected readonly cellText = (row: KitchenStaffDashboardRow, key: string): string => {
    switch (key) {
      case 'kitchen':
        return row.kitchenNameAr;
      case 'number':
        return row.employeeNumber;
      case 'name':
        return row.fullNameAr;
      case 'title':
        return row.jobTitleAr ?? '—';
      case 'department':
        return row.departmentAr ?? '—';
      case 'since':
        return formatDateOnly(row.assignedFrom);
      case 'status':
        return row.isActive ? 'نشط' : 'غير نشط';
      case 'today':
        return row.onLeaveToday ? `في إجازة: ${row.leaveTypeNameAr ?? '—'}` : 'حاضر';
      default:
        return '';
    }
  };
}
