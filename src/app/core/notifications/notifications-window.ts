import { InjectionToken } from '@angular/core';

/** Opens «الإشعارات» over the current page. The window lives in its feature, which the shell may not import (boundaries), so the app
 * root provides it (`app.config.ts`). */
export interface NotificationsWindow {
  open(): void;
  close(): void;
  /** What a pressed push leads to (`PushClick.waiting`): one of them, as its row in the list opens it, or the list. One that cannot be read
   * says why, and the list opens. False when the session is over, or waits for a new password: nothing opened, and nothing was said. */
  follow(target: string): Promise<boolean>;
}

export const NOTIFICATIONS_WINDOW = new InjectionToken<NotificationsWindow>('NOTIFICATIONS_WINDOW');
