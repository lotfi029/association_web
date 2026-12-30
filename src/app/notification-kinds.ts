import type { NotificationKinds } from '@data/notifications/notification.model';
import { inventoryNotificationKinds } from './notification-kinds-inventory';

/** What each kind of notification opens, by the number the API gives it; one file for each module. It is at the app root because
 * the windows are the modules' own (boundaries). Call it in an injection context. */
export function notificationKinds(): NotificationKinds {
  return { ...inventoryNotificationKinds() };
}
