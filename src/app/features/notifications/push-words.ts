import type { PushProblem } from '@core/notifications/push-device';

/** Why notifications cannot show on this device (association_docs#306, «The words in the app»). */
export const PUSH_PROBLEMS: Readonly<Record<PushProblem, string>> = {
  unsupported: 'هذا المتصفح لا يدعم الإشعارات على الجهاز.',
  blocked: 'الإشعارات محظورة على هذا الجهاز. اسمح بها من إعدادات المتصفح، ثم عد إلى هنا.',
  failed: 'تعذّر تفعيل الإشعارات. حاول مرة أخرى.',
};
