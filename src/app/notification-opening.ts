import { HttpErrorResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { type Params, Router } from '@angular/router';
import { type Observable, firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import type { NotificationAction } from '@data/notifications/notification.model';
import { ToastBus } from '@util/toast-bus';

/** What the kinds' files (`notification-kinds-*.ts`) open their records with. */

type Has = (permission: string) => boolean;

/** Makes the buttons that only go to the place where a thing is done, by that page's own address. `needs`: every permission it takes, or
 * the page's own rule. Call it in an injection context. */
export function addressButtons(): (label: string, needs: readonly string[] | ((has: Has) => boolean), page: string, query: (id: string) => Params) => NotificationAction {
  const permissions = inject(PermissionService);
  const router = inject(Router);
  const has: Has = (permission) => permissions.has(permission);
  return (label, needs, page, query) => ({
    label,
    allowed: () => (typeof needs === 'function' ? needs(has) : needs.every(has)),
    open: (id) => void router.navigate([page], { queryParams: query(id) }),
  });
}

/** Opens a record that can be deleted: it is read first. The check has not seen a delete of a moment ago, and what the notification
 * named is then done. Call it in an injection context. */
export function openIfThere(): (read: Observable<unknown>, changed: () => void, open: () => unknown) => Promise<void> {
  const errors = inject(ErrorDisplayService);
  const toast = inject(ToastBus);
  return async (read, changed, open) => {
    try {
      await firstValueFrom(read);
      await open();
    } catch (error: unknown) {
      if (!(error instanceof HttpErrorResponse && error.status === 404)) return errors.toastFailure(error, 'تعذّر الفتح.');
      toast.show('تم، ولا شيء ينتظر هنا.');
      changed();
    }
  };
}
