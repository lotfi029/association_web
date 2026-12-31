import type { IconName } from '@ui/icon/icon';

export interface NotificationModule {
  readonly label: string;
  readonly icon: IconName;
}

/** The modules of the notifications, by the id the API gives them (`NotificationModules` there). */
export const NOTIFICATION_MODULES: Readonly<Record<string, NotificationModule>> = {
  sponsorships: { label: 'الكفالات', icon: 'handHeart' },
  families: { label: 'الأسر', icon: 'users' },
  inventory: { label: 'المخزون', icon: 'package' },
  kitchen: { label: 'المطبخ', icon: 'chef' },
  finance: { label: 'الحسابات', icon: 'wallet' },
  employees: { label: 'الموظفون', icon: 'user' },
  me: { label: 'لي', icon: 'bell' },
};
