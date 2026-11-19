import { NgComponentOutlet } from '@angular/common';
import { Component, computed, inject, signal, Type } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { HrPermissions } from '@core/permissions/permissions';
import { PermissionService } from '@core/permissions/permission.service';
import { AmsIcon } from '@ui/icon/icon';
import { EmployeeDetail } from '../models/employee.model';
import { safeHttpResource } from '@util/safe-resource';
import { EmployeeProfileBody } from './employee-profile-body';

/** Route data of the profile page: the lazy «الصلاحيات الخاصة» screen (app-root supplies it — a feature may not import another). */
export interface EmployeeProfileRouteData {
  readonly overrides: () => Promise<Type<unknown>>;
}

/**
 * HR-REDESIGN (design B): «ملف الموظف» at `/employees/:id` — the breadcrumb, then the profile body (a side card and section
 * cards, every edit in a floating window), plus a «الصلاحيات الخاصة» section (the per-employee overrides screen) for
 * `HR.Employees.AssignPermissions`. An employee outside the caller's scope reads «غير موجود أو خارج نطاقك» (the API's 404).
 */
@Component({
  selector: 'app-employee-profile-page',
  imports: [NgComponentOutlet, RouterLink, AmsIcon, EmployeeProfileBody],
  templateUrl: './employee-profile-page.html',
  styleUrl: './employee-profile-page.scss',
})
export class EmployeeProfilePage {
  private readonly route = inject(ActivatedRoute);
  private readonly permissions = inject(PermissionService);

  protected readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id'))), { initialValue: this.route.snapshot.paramMap.get('id') });

  protected readonly detail = safeHttpResource<EmployeeDetail>(() => {
    const id = this.id();
    return id ? `/api/employees/${id}` : undefined;
  });

  protected readonly notFound = computed(() => {
    const e = this.detail.error() as { status?: number } | undefined;
    return !!e && (e.status === 404 || e.status === 403);
  });

  protected readonly showOverrides = computed(() => this.permissions.has(HrPermissions.Employees.AssignPermissions));
  protected readonly overrides = signal<Type<unknown> | null>(null);

  constructor() {
    const data = this.route.snapshot.data as Partial<EmployeeProfileRouteData>;
    if (this.showOverrides() && data.overrides) void data.overrides().then((c) => this.overrides.set(c));
  }
}
