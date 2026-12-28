import { HrPermissions, IdentityPermissions } from '@core/permissions/permissions';
import type { PermissionService } from '@core/permissions/permission.service';
import { cairoDateOf, formatDateOnly, formatDayMonth } from '@util/date';

/** What decides a person's needs: a row of the list has it all, their window adds the exception to what it read of them. */
export interface NeedFacts {
  readonly id: string;
  readonly hasSystemAccess: boolean;
  readonly lockoutEnd: string | null;
  readonly mustChangePassword: boolean;
  readonly mayManage: boolean;
  /** Null when the reader may read neither the roles nor who holds them: nothing is then said of them. */
  readonly roleNamesAr: readonly string[] | null;
  /** The nearest end of an exception within the notice period. */
  readonly exceptionEndsAt: string | null;
  /** The permission of that exception, where it is known. */
  readonly exceptionLabel?: string | null;
}

export interface EmployeeNeed {
  readonly kind: 'locked' | 'noRole' | 'exception' | 'temporaryPassword';
  /** In a row, and in a sentence at the top of the person's window. */
  readonly short: string;
  readonly text: string;
  /** The button; null when there is nothing to press, or the reader may not. */
  readonly action: string | null;
}

/** Five wrong tries lock an account for half an hour; it matters only to who can sign in. */
export function isLocked(p: Pick<NeedFacts, 'hasSystemAccess' | 'lockoutEnd'>): boolean {
  return p.hasSystemAccess && !!p.lockoutEnd && new Date(p.lockoutEnd).getTime() > Date.now();
}

/**
 * What a person needs now, the most urgent first (association_docs#182): the row of «الموظفون» shows the first, the person's
 * window all of them. A need stays when the reader may not act on it; only its button goes.
 */
export function employeeNeeds(p: NeedFacts, reader: Pick<PermissionService, 'employeeId' | 'has'>): readonly EmployeeNeed[] {
  const isSelf = reader.employeeId() === p.id;
  const mayChange = p.mayManage !== false || isSelf;
  const needs: EmployeeNeed[] = [];
  if (isLocked(p)) {
    const may = mayChange && reader.has(HrPermissions.Employees.Unlock);
    needs.push({ kind: 'locked', short: 'الحساب مقفل', text: 'الحساب مقفل بعد محاولات دخول خاطئة', action: may ? 'فك القفل' : null });
  }
  if (p.hasSystemAccess && p.roleNamesAr?.length === 0) {
    const may = mayChange && !isSelf && reader.has(HrPermissions.Employees.AssignRoles) && reader.has(IdentityPermissions.Roles.View);
    needs.push({ kind: 'noRole', short: 'دخول بلا دور', text: 'له دخول بلا دور، فلا يرى أي صفحة', action: may ? 'إسناد دور' : null });
  }
  if (p.exceptionEndsAt) {
    const day = cairoDateOf(p.exceptionEndsAt);
    const which = p.exceptionLabel ? `استثناء «${p.exceptionLabel}»` : 'استثناء';
    const may = reader.has(HrPermissions.Employees.AssignPermissions);
    needs.push({ kind: 'exception', short: `استثناء ينتهي ${formatDayMonth(day)}`, text: `${which} ينتهي ${formatDateOnly(day)}`, action: may ? 'عرض' : null });
  }
  if (p.hasSystemAccess && p.mustChangePassword) {
    needs.push({ kind: 'temporaryPassword', short: 'كلمة مرور مؤقتة', text: 'لم يغيّر كلمة المرور المؤقتة بعد', action: null });
  }
  return needs;
}
