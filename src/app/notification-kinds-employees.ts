import { HttpErrorResponse } from '@angular/common/http';
import { EnvironmentInjector, inject, runInInjectionContext } from '@angular/core';
import { Router } from '@angular/router';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { HrPermissions, IdentityPermissions } from '@core/permissions/permissions';
import type { NotificationAction, NotificationKinds } from '@data/notifications/notification.model';
import { ToastBus } from '@util/toast-bus';

const { AssignPermissions, AssignRoles, ResetPassword, Unlock, View } = HrPermissions.Employees;

/** The kinds of «الموظفون» and of the person alone (34 to 40; association_docs#303). Call it in an injection context. */
export function employeeNotificationKinds(): NotificationKinds {
  const injector = inject(EnvironmentInjector);
  const permissions = inject(PermissionService);
  const errors = inject(ErrorDisplayService);
  const toast = inject(ToastBus);
  const router = inject(Router);

  /** Opens the person on the employees page, at what they need (`employee-start.ts`). */
  const person = (label: string, at: string, needed: readonly string[]): NotificationAction => ({
    label,
    allowed: () => [View, ...needed].every((p) => permissions.has(p)),
    open: (open) => void router.navigate(['/employees'], { queryParams: { open, do: at } }),
  });

  /** Opens the person's own draft where «أكمل ما بدأته» does. */
  const finish = async (id: string, changed: () => void): Promise<void> => {
    const { draftFinder } = await import('@features/home/drafts/my-drafts');
    const draft = await runInInjectionContext(injector, draftFinder)(id);
    if (draft?.path) {
      await router.navigate([draft.path], { queryParams: draft.query });
      return;
    }
    toast.show(draft ? 'ليس لك إكمال هذه المسودة.' : 'لم تعد هذه المسودة بانتظارك.');
    changed();
  };

  return {
    // A locked account.
    34: { pageLabel: 'الموظفون', actions: [person('فك القفل', 'unlock', [Unlock])] },
    // A sign-in with no role.
    35: { pageLabel: 'الموظفون', actions: [person('إسناد دور', 'role', [AssignRoles, IdentityPermissions.Roles.View])] },
    // A temporary password that its owner did not change.
    36: { pageLabel: 'الموظفون', actions: [person('إعادة تعيين كلمة المرور', 'password', [ResetPassword])] },
    // An exception that ends soon.
    37: { pageLabel: 'الموظفون', actions: [person('عرض الاستثناء', 'exceptions', [AssignPermissions])] },
    // The person's own exception ends soon: it only informs, and there is no page of one's own permissions to open.
    40: { pageLabel: 'صلاحياتك', actions: [] },
    // The person's own password.
    38: {
      pageLabel: 'كلمة المرور',
      actions: [{ label: 'تغيير كلمة المرور', allowed: () => true, open: () => void router.navigateByUrl('/change-password') }],
    },
    // The person's own unfinished drafts.
    39: {
      pageLabel: 'أكمل ما بدأته',
      actions: [
        {
          label: 'إكمال',
          allowed: () => true,
          open: (id, changed) =>
            void finish(id, changed).catch((error: unknown) =>
              toast.show(error instanceof HttpErrorResponse ? errors.messageFor(error) : 'تعذّر فتح المسودة.', 'danger'),
            ),
        },
      ],
    },
  };
}
