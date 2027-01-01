import { HttpErrorResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { TokenStore } from '@core/auth/token-store';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { NotificationNumber } from '@core/notifications/notification-number';
import type { NotificationsWindow } from '@core/notifications/notifications-window';
import { LIST } from '@core/notifications/push-click';
import { allowedActions, allowedInforms } from '@data/notifications/notification.model';
import { NotificationsApiService } from '@data/notifications/notifications-api.service';
import { notificationKinds } from './notification-kinds';
import { sideWindowHost } from './window-host';

/**
 * The app root's `NOTIFICATIONS_WINDOW` (association_docs#293): the list, and what one of them opens. One sent with a single record
 * goes straight to what is to be done with it; any other shows the records that still wait, and the window of the action opens over
 * them. Opening one marks it read for this person.
 */
export function notificationsWindow(): NotificationsWindow {
  const api = inject(NotificationsApiService);
  const number = inject(NotificationNumber);
  const errors = inject(ErrorDisplayService);
  const tokens = inject(TokenStore);
  const kinds = notificationKinds();
  const host = sideWindowHost();
  const changed = () => number.askAfterSave();

  /** `wanted`: the person did not go on to something else while it was read. */
  const openOne = async (id: string, isUnread: boolean, wanted: () => boolean): Promise<void> => {
    const [detail, { NotificationRecordsWindow }] = await Promise.all([firstValueFrom(api.get(id)), import('@features/notifications/notification-records')]);
    if (!wanted()) return;
    // Lost, it only stays unread.
    if (isUnread) api.markRead(id).subscribe({ next: () => number.ask(), error: () => undefined });
    const kind = kinds[detail.kind] ?? null;
    const main = allowedActions(kind)[0] ?? allowedInforms(kind);
    if (detail.total === 1 && detail.records.length === 1 && main) {
      host.close();
      main.open(detail.records[0].recordId, changed);
      return;
    }
    const { instance } = host.show(NotificationRecordsWindow, { detail, kind });
    instance.closed.subscribe(() => host.close());
    instance.acted.subscribe(({ recordId, action }) => action.open(recordId, changed));
  };

  const open = async (): Promise<void> => {
    const left = host.ask();
    const { NotificationListWindow } = await import('@features/notifications/notification-list');
    if (left()) return;
    const list = host.show(NotificationListWindow, { kinds });
    list.instance.closed.subscribe(() => host.close());
    list.instance.picked.subscribe((row) =>
      openOne(row.id, row.isUnread, () => host.isOpen(list)).catch((error: unknown) => {
        fail(error);
        if (host.isOpen(list)) list.instance.reload();
      }),
    );
  };
  const fail = (error: unknown) => errors.toastFailure(error, 'تعذّر فتح الإشعارات.');

  /** Signed out, here or in another window, or a password must be changed first. */
  const sessionStopped = (error?: unknown) => !tokens.isAuthenticated() || tokens.changedElsewhere() || (error instanceof HttpErrorResponse && error.status === 401);

  return {
    open: () => void open().catch(fail),
    close: () => host.close(),
    async follow(target) {
      const left = host.ask();
      try {
        // The list says itself what goes wrong with it, but not whether the session is over: that is asked first.
        if (target === LIST) await firstValueFrom(api.list({ page: 0, pageSize: 1 }));
        // Whether it is read already is not known here: marked again, it stays read.
        else await openOne(target, true, () => !left());
      } catch (error) {
        if (sessionStopped(error)) return false;
        if (left()) return true;
        if (target !== LIST) fail(error);
        await open().catch(fail);
        return true;
      }
      if (target === LIST && !left()) await open().catch(fail);
      return !sessionStopped();
    },
  };
}
