import { InjectionToken } from '@angular/core';

/** Opens «الإشعارات» over the current page. The window lives in its feature, which the shell may not import (boundaries), so the app
 * root provides it (`app.config.ts`). */
export interface NotificationsWindow {
  open(): void;
}

export const NOTIFICATIONS_WINDOW = new InjectionToken<NotificationsWindow>('NOTIFICATIONS_WINDOW');
