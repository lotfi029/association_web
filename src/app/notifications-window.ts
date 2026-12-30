import { HttpErrorResponse } from '@angular/common/http';
import { type ComponentRef, EnvironmentInjector, Injector, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { NotificationNumber } from '@core/notifications/notification-number';
import type { NotificationsWindow } from '@core/notifications/notifications-window';
import { allowedActions, allowedInforms, type NotificationRow } from '@data/notifications/notification.model';
import { NotificationsApiService } from '@data/notifications/notifications-api.service';
import type { NotificationListWindow } from '@features/notifications/notification-list';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { ToastBus } from '@util/toast-bus';
import { notificationKinds } from './notification-kinds';
import { windowHost } from './window-host';

/**
 * The app root's `NOTIFICATIONS_WINDOW` (association_docs#293): the list, and what one of them opens. One sent with a single record
 * goes straight to what is to be done with it; any other shows the records that still wait, and the window of the action opens over
 * them. Opening one marks it read for this person.
 */
export function notificationsWindow(): NotificationsWindow {
  const api = inject(NotificationsApiService);
  const number = inject(NotificationNumber);
  const errors = inject(ErrorDisplayService);
  const toast = inject(ToastBus);
  const kinds = notificationKinds();
  const host = windowHost(Injector.create({ providers: [{ provide: AMS_WINDOW_PLACEMENT, useValue: 'side' }], parent: inject(EnvironmentInjector) }));
  const changed = () => number.askAfterSave();

  const pick = async (list: ComponentRef<NotificationListWindow>, { id, isUnread }: NotificationRow): Promise<void> => {
    const [detail, { NotificationRecordsWindow }] = await Promise.all([firstValueFrom(api.get(id)), import('@features/notifications/notification-records')]);
    // Closed, or another one was pressed first.
    if (!host.isOpen(list)) return;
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
      pick(list, row).catch((error: unknown) => {
        fail(error);
        if (host.isOpen(list)) list.instance.reload();
      }),
    );
  };
  const fail = (error: unknown) => toast.show(error instanceof HttpErrorResponse ? errors.messageFor(error) : 'تعذّر فتح الإشعارات.', 'danger');

  return { open: () => void open().catch(fail) };
}
