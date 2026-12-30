import type { NotificationKinds } from '@data/notifications/notification.model';
import { employeeNotificationKinds } from './notification-kinds-employees';
import { familyNotificationKinds } from './notification-kinds-families';
import { financeNotificationKinds } from './notification-kinds-finance';
import { informingNotificationKinds } from './notification-kinds-informing';
import { inventoryNotificationKinds } from './notification-kinds-inventory';
import { kitchenLineNotificationKinds } from './notification-kinds-kitchen-lines';
import { kitchenMealNotificationKinds } from './notification-kinds-kitchen-meals';
import { sponsorshipNotificationKinds } from './notification-kinds-sponsorships';

/** What each kind of notification opens, by the number the API gives it; one file for each module. It is at the app root because
 * the windows are the modules' own (boundaries). Call it in an injection context. */
export function notificationKinds(): NotificationKinds {
  return {
    ...sponsorshipNotificationKinds(),
    ...familyNotificationKinds(),
    ...inventoryNotificationKinds(),
    ...informingNotificationKinds(),
    ...kitchenLineNotificationKinds(),
    ...kitchenMealNotificationKinds(),
    ...financeNotificationKinds(),
    ...employeeNotificationKinds(),
  };
}
