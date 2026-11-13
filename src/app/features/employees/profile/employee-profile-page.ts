import { NgComponentOutlet } from '@angular/common';
import { Component, computed, inject, signal, Type } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { HrPermissions } from '@core/permissions/permissions';
import { PermissionService } from '@core/permissions/permission.service';
import { AmsDrawerPage, DrawerTab } from '@ui/drawer/drawer';
import { AmsIcon } from '@ui/icon/icon';
import { AmsPill, PillVariant } from '@ui/pill/pill';
import { EmployeeDrawer } from '../drawer/employee-drawer';
import { EMPLOYMENT_STATUS_LABELS_AR, EmployeeDetail, EmploymentStatus } from '../models/employee.model';
import { safeHttpResource } from '@util/safe-resource';

/** Route data of the profile page: the lazy «الصلاحيات الخاصة» screen (app-root supplies it — a feature may not import another). */
export interface EmployeeProfileRouteData {
  readonly overrides: () => Promise<Type<unknown>>;
}

const OVERRIDES_TAB: DrawerTab = { id: 'overrides', label: 'الصلاحيات الخاصة' };

/**
 * D3 (design v2, artboard HrEmployee; plan §2 D3, D-4): «ملف الموظف» at `/employees/:id` — a page with every tab of today's
 * employee drawer (البيانات، صلاحية الدخول، الملفات، الإجازات، المطابخ — its forms and actions unchanged, rendered inline
 * through `amsDrawerPage`), plus «الصلاحيات الخاصة» (the per-employee overrides screen on this employee) for
 * `HR.Employees.AssignPermissions`. The header: breadcrumb, initials, name, status, department · title · number.
 * An employee outside the caller's scope reads «غير موجود أو خارج نطاقك» (the API's 404).
 */
@Component({
  selector: 'app-employee-profile-page',
  imports: [NgComponentOutlet, RouterLink, AmsDrawerPage, AmsIcon, AmsPill, EmployeeDrawer],
  templateUrl: './employee-profile-page.html',
  styleUrl: './employee-profile-page.scss',
})
export class EmployeeProfilePage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly permissions = inject(PermissionService);

  protected readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id'))), { initialValue: this.route.snapshot.paramMap.get('id') });

  protected readonly detail = safeHttpResource<EmployeeDetail>(() => {
    const id = this.id();
    return id ? `/api/employees/${id}` : undefined;
  });

  protected readonly name = computed(() => {
    const d = this.detail.value();
    return d ? `${d.firstNameAr} ${d.lastNameAr}` : '';
  });
  protected readonly initials = computed(() => {
    const d = this.detail.value();
    return d ? `${d.firstNameAr.charAt(0)} ${d.lastNameAr.charAt(0)}` : '';
  });
  protected readonly notFound = computed(() => {
    const e = this.detail.error() as { status?: number } | undefined;
    return !!e && (e.status === 404 || e.status === 403);
  });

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

  // The page's own tab after the drawer's (`amsDrawerPage`).
  protected readonly extraTabs: readonly DrawerTab[] = this.permissions.has(HrPermissions.Employees.AssignPermissions) ? [OVERRIDES_TAB] : [];

  protected readonly overrides = signal<Type<unknown> | null>(null);

  constructor() {
    const data = this.route.snapshot.data as Partial<EmployeeProfileRouteData>;
    if (this.extraTabs.length && data.overrides) void data.overrides().then((c) => this.overrides.set(c));
  }

  protected back(): void {
    void this.router.navigateByUrl('/employees');
  }
}
