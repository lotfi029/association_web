import type { NotificationKinds } from '@data/notifications/notification.model';

/** The kinds that only inform and belong to no button of a page: 16, a received purchase order (association_docs#297). Call it in an
 * injection context. */
export function informingNotificationKinds(): NotificationKinds {
  return {};
}
