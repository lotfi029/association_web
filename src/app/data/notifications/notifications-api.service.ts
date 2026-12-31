import { HttpClient, type HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { type Observable, map } from 'rxjs';
import { totalCount } from '@util/server-paging';
import type { MyNotificationKind, NotificationDetail, NotificationKindDays, NotificationList } from './notification.model';

const NOTIFICATIONS = '/api/notifications';

export interface NotificationQuery {
  readonly unread?: boolean;
  /** Only those not done. */
  readonly waiting?: boolean;
  readonly module?: string;
  /** 0-based. */
  readonly page: number;
  readonly pageSize: number;
}
export interface NotificationPage extends NotificationList {
  readonly total: number;
}

/** The caller's own notifications. The number on the bell is `core/notifications/notification-number.ts`. */
@Injectable({ providedIn: 'root' })
export class NotificationsApiService {
  private readonly http = inject(HttpClient);

  /** Newest first. */
  list({ unread, waiting, module, page, pageSize }: NotificationQuery): Observable<NotificationPage> {
    const params = { ...(unread ? { unread } : {}), ...(waiting ? { waiting } : {}), ...(module ? { module } : {}), page, pageSize };
    return this.http
      .get<NotificationList>(NOTIFICATIONS, { params, observe: 'response' })
      .pipe(map(({ body, headers }) => ({ items: body!.items, modules: body!.modules, total: totalCount(headers, body!.items.length) })));
  }

  /** `context`: `sessionNeutral()` where the page asks by itself. */
  get(id: string, context?: HttpContext): Observable<NotificationDetail> {
    return this.http.get<NotificationDetail>(`${NOTIFICATIONS}/${id}`, { context });
  }

  markRead(id: string): Observable<void> {
    return this.http.put<void>(`${NOTIFICATIONS}/${id}/read`, null);
  }

  markAllRead(): Observable<void> {
    return this.http.put<void>(`${NOTIFICATIONS}/read`, null);
  }

  /** The kinds the caller can receive now, in the order of the owner's list. */
  myKinds(): Observable<readonly MyNotificationKind[]> {
    return this.http.get<readonly MyNotificationKind[]>(`${NOTIFICATIONS}/kinds`);
  }

  /** For the caller alone. */
  turn(kind: number, isOn: boolean): Observable<void> {
    return this.http.put<void>(`${NOTIFICATIONS}/kinds/${kind}`, { isOn });
  }

  /** `Notifications.Settings.Manage`. */
  days(): Observable<readonly NotificationKindDays[]> {
    return this.http.get<readonly NotificationKindDays[]>(`${NOTIFICATIONS}/days`);
  }

  /** `Notifications.Settings.Manage`: for everyone, from the next check. */
  setDays(kind: number, days: number): Observable<void> {
    return this.http.put<void>(`${NOTIFICATIONS}/days/${kind}`, { days });
  }
}
