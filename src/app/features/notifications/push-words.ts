import type { PushProblem } from '@core/notifications/push-device';
import { inHomeScreenApp } from '@util/apple-device';

/** Why notifications cannot show on this device (association_docs#306, «The words in the app»). */
export const pushProblemText = (problem: PushProblem): string => PUSH_PROBLEMS[problem]();

const PUSH_PROBLEMS: Readonly<Record<PushProblem, () => string>> = {
  'not-on-home-screen': () => 'على الآيفون، أضف النظام إلى الشاشة الرئيسية أولًا لتصلك الإشعارات.',
  unsupported: () => 'هذا المتصفح لا يدعم الإشعارات على الجهاز.',
  // An app on the home screen has no settings of a browser.
  blocked: () => `الإشعارات محظورة على هذا الجهاز. اسمح بها من إعدادات ${inHomeScreenApp() ? 'الآيفون' : 'المتصفح'}، ثم عد إلى هنا.`,
  failed: () => 'تعذّر تفعيل الإشعارات. حاول مرة أخرى.',
};
