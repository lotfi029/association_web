import { Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPill, type PillVariant } from '@ui/pill/pill';
import { enumLabel } from '@util/enum-labels';
import type { RoleMember } from '../models/role.model';

/** Who holds a role, the same at the side and on its page. A name opens the person only where the API says this reader may
 * open them (`mayOpen`): a role's members are read by everyone who reads the role, a person's file is not. */
@Component({
  selector: 'app-role-members',
  imports: [RouterLink, AmsLoadError, AmsLoading, AmsPill],
  template: `
    @if (members(); as list) {
      @if (list.length === 0) {
        <p class="quiet">لا أعضاء. يُسند الدور من ملف الموظف.</p>
      } @else {
        <ul class="people" data-testid="role-members">
          @for (m of list; track m.employeeId) {
            <li>
              <div>
                @if (m.mayOpen) {
                  <a [title]="m.firstNameAr + ' ' + m.lastNameAr" [routerLink]="['/employees', m.employeeId]" [queryParams]="{ tab: 'access' }">{{ m.firstNameAr }} {{ m.lastNameAr }}</a>
                } @else {
                  <b [title]="m.firstNameAr + ' ' + m.lastNameAr">{{ m.firstNameAr }} {{ m.lastNameAr }}</b>
                }
                <small [title]="m.departmentNameAr"><bdi dir="ltr">{{ m.employeeNumber }}</bdi> · {{ m.departmentNameAr }}</small>
              </div>
              <ams-pill [variant]="state(m).tone">{{ state(m).label }}</ams-pill>
            </li>
          }
        </ul>
      }
    } @else if (failed()) {
      <ams-load-error [compact]="true" message="تعذّر تحميل الأعضاء." (retried)="retried.emit()" />
    } @else {
      <ams-loading [compact]="true" />
    }
  `,
  styleUrl: './role-parts.scss',
})
export class RoleMembers {
  readonly members = input.required<readonly RoleMember[] | undefined>();
  readonly failed = input(false);
  readonly retried = output<void>();

  /** Whether they sign in; for who no longer works here, or not now, that status instead. */
  protected state(m: RoleMember): { readonly label: string; readonly tone: PillVariant } {
    if (m.employmentStatus !== 'Active') return { label: enumLabel('employmentStatus', m.employmentStatus), tone: m.employmentStatus === 'Suspended' ? 'warning' : 'neutral' };
    return m.hasSystemAccess ? { label: 'لديه دخول', tone: 'success' } : { label: 'بلا دخول', tone: 'neutral' };
  }
}
