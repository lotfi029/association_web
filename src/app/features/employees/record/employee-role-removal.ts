import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { countAr } from '@util/date';
import { enumLabel, roleLabel } from '@util/enum-labels';
import type { EmployeeDetail, EmployeeRoleAssignment, RoleEffect } from '../models/employee.model';
import { EmployeeApiService } from '../services/employee-api.service';

/** Removing a role from a person (association_docs#179): `ask()` reads what they would lose, then the question names it. */
@Component({
  selector: 'app-employee-role-removal',
  imports: [AmsConfirmDialog],
  template: `
    <ams-confirm-dialog
      [open]="!!asked()"
      (openChange)="!$event && asked.set(null)"
      [title]="'إزالة دور «' + roleName() + '»'"
      [description]="loses()"
      confirmLabel="إزالة الدور"
      [busy]="busy()"
      (confirmed)="remove()"
    >
      @if (lost().length) {
        <div class="lost" data-testid="emp-role-lost">
          @for (group of lost(); track group.module) {
            <section>
              <h3>{{ group.label }}</h3>
              <ul>
                @for (p of group.permissions; track p.permission) {
                  <li>{{ p.labelAr }}</li>
                }
              </ul>
            </section>
          }
        </div>
      }
      @if (refusal(); as msg) {
        <p class="refusal" role="alert">{{ msg }}</p>
      }
    </ams-confirm-dialog>
  `,
  styles: `
    .lost {
      display: grid;
      gap: var(--s4);
    }
    h3,
    ul,
    .refusal {
      margin: 0;
    }
    h3 {
      font-size: var(--fs-sm);
      color: var(--text-2);
    }
    ul {
      padding-inline-start: var(--s5);
    }
    .refusal {
      color: var(--danger);
    }
  `,
})
export class EmployeeRoleRemoval {
  private readonly api = inject(EmployeeApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);

  readonly person = input.required<EmployeeDetail>();
  /** Removed: what to say. */
  readonly removed = output<string>();
  /** Why there is no question, for the record to show by its roles. */
  readonly problem = signal<string | null>(null);

  protected readonly asked = signal<{ readonly role: EmployeeRoleAssignment; readonly effect: RoleEffect } | null>(null);
  protected readonly busy = signal(false);
  protected readonly refusal = signal<string | null>(null);
  private reading = false;
  private gone = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.gone = true));
  }

  protected readonly roleName = computed(() => {
    const role = this.asked()?.role;
    return role ? roleLabel(role.name, role.nameAr) : '';
  });
  protected readonly loses = computed(() => {
    const p = this.person();
    const name = `${p.firstNameAr} ${p.lastNameAr}`;
    const n = this.asked()?.effect.permissions.length ?? 0;
    return n ? `يفقد ${name} ${countAr(n, 'صلاحية واحدة', 'صلاحيتين', 'صلاحيات', 'صلاحية')}:` : `لا يفقد ${name} شيئًا.`;
  });
  protected readonly lost = computed(() => {
    const all = this.asked()?.effect.permissions ?? [];
    return [...new Set(all.map((p) => p.module))].map((module) => ({
      module,
      label: enumLabel('permissionModule', module),
      permissions: all.filter((p) => p.module === module),
    }));
  });

  async ask(role: EmployeeRoleAssignment): Promise<void> {
    if (this.reading) return;
    this.reading = true;
    this.problem.set(null);
    this.refusal.set(null);
    try {
      const effect = await firstValueFrom(this.api.roleEffect(this.person().id, role.id));
      if (this.gone) return;
      if (effect.isHeld) this.asked.set({ role, effect });
      else this.problem.set('لم يعد هذا الدور عند الموظف.');
    } catch (e: unknown) {
      this.problem.set(this.said(e));
    } finally {
      this.reading = false;
    }
  }

  protected async remove(): Promise<void> {
    const role = this.asked()?.role;
    if (!role) return;
    this.busy.set(true);
    this.refusal.set(null);
    try {
      await firstValueFrom(this.api.removeRole(this.person().id, role.id));
    } catch (e: unknown) {
      this.refusal.set(this.said(e));
      return;
    } finally {
      this.busy.set(false);
    }
    if (this.gone) return;
    this.asked.set(null);
    this.removed.emit(`أُزيل دور «${roleLabel(role.name, role.nameAr)}».`);
  }

  private said(e: unknown): string {
    return e instanceof HttpErrorResponse ? this.errorDisplay.refusalFor(e) : 'حدث خطأ.';
  }
}
