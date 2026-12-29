import type { HttpResourceRef } from '@angular/common/http';
import { Component, computed, inject, input, signal } from '@angular/core';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsLoadError } from '@ui/load-state/load-state';
import { countAr } from '@util/date';
import { roleLabel } from '@util/enum-labels';
import { safeHttpResource } from '@util/safe-resource';
import type { EmployeeRoleAssignment, RoleEffect } from '../../models/employee.model';
import { EmployeeApiService } from '../../services/employee-api.service';
import { givableRoles } from '../givable-roles';
import { EmployeeStep } from './employee-step';

/** «إسناد دور» (association_docs#179): the roles this reader may give and the person does not hold, and what the chosen one
 * adds to what the person can really do. */
@Component({
  selector: 'app-employee-role-step',
  imports: [AmsField, AmsLoadError],
  template: `
    <p class="step-now">{{ now() }}</p>
    @if (all().error()) {
      <ams-load-error [compact]="true" message="تعذّر تحميل الأدوار." (retried)="all().reload()" />
    } @else if (all().hasValue() && !givable().length) {
      <p class="step-note" role="status">لا يوجد دور آخر يمكنك إسناده.</p>
    } @else {
      <ams-field label="الدور" kind="select" [hint]="chosen()?.description ?? ''" [options]="options()" [value]="roleId()" (valueChange)="choose($event)" />
    }
    @if (chosen()) {
      @if (effect.error()) {
        <ams-load-error [compact]="true" message="تعذّر حساب ما يضيفه هذا الدور." (retried)="effect.reload()" />
      } @else {
        <p class="step-adds" role="status" data-testid="emp-role-effect">{{ adds() }}</p>
      }
    }
    @if (othersLeft()) {
      <p class="step-note">تظهر الأدوار التي يمكنك إسنادها فقط. بقية الأدوار يسندها مدير النظام.</p>
    }
  `,
  styleUrl: './employee-step.scss',
  providers: [{ provide: EmployeeStep, useExisting: EmployeeRoleStep }],
})
export class EmployeeRoleStep extends EmployeeStep {
  private readonly api = inject(EmployeeApiService);
  readonly saveLabel = signal('إسناد الدور');
  readonly held = input.required<readonly EmployeeRoleAssignment[]>();
  /** The record's read of every role, which «منح الدخول» uses too. */
  readonly all = input.required<HttpResourceRef<readonly EmployeeRoleAssignment[] | undefined>>();

  protected readonly now = computed(() => {
    const held = this.held();
    return held.length ? `أدواره الآن: ${held.map((r) => roleLabel(r.name, r.nameAr)).join('، ')}` : 'لا أدوار له الآن';
  });

  protected readonly givable = computed(() => givableRoles(this.all().value() ?? [], this.held()));
  protected readonly othersLeft = computed(() => (this.all().value() ?? []).some((r) => !r.mayGive));
  protected readonly options = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'اختر الدور' },
    ...this.givable().map((r) => ({ value: r.id, label: roleLabel(r.name, r.nameAr) })),
  ]);

  protected readonly roleId = signal('');
  protected readonly chosen = computed(() => this.givable().find((r) => r.id === this.roleId()));
  protected readonly effect = safeHttpResource<RoleEffect>(() => {
    const role = this.chosen();
    return role ? `/api/employees/${this.person().id}/roles/${role.id}/effect` : undefined;
  });
  protected readonly adds = computed(() => {
    const effect = this.effect.value();
    if (!effect) return 'جارٍ حساب ما يضيفه…';
    if (effect.isHeld) return 'هذا الدور عنده بالفعل.';
    const n = effect.permissions.length;
    return n ? `يزيد عنده ${countAr(n, 'صلاحية واحدة', 'صلاحيتان', 'صلاحيات', 'صلاحية')}.` : 'لا يزيد عنده شيء.';
  });

  protected choose(id: string | null): void {
    this.error.set(null);
    this.roleId.set(id ?? '');
  }

  save(): void {
    const role = this.chosen();
    if (!role) {
      this.error.set('اختر الدور.');
      return;
    }
    void this.send(this.api.assignRole(this.person().id, role.id), `أُسند دور «${roleLabel(role.name, role.nameAr)}».`);
  }
}
