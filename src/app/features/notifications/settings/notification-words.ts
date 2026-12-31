import { countAr } from '@util/date';

export const daysAr = (n: number): string => countAr(n, 'يوم واحد', 'يومين', 'أيام', 'يومًا');
const hoursAr = (n: number): string => countAr(n, 'ساعة واحدة', 'ساعتين', 'ساعات', 'ساعة');
/** «بـ» with what follows: «بيومين», «بـ 3 أيام». */
const by = (count: string): string => (/^\d/.test(count) ? `بـ ${count}` : `ب${count}`);

/** When a kind is sent, by the number it follows. The API gives no number (null) for a kind that follows none, or while its module does
 * not say it: the sentence is then true without one. */
type When = (n: number | null) => string;

const at = (words: string): When => () => words;
const beforeDate: When = (n) => (n === null ? 'قبل الموعد، ثم عند التأخر' : n === 0 ? 'في يوم الموعد، ثم عند التأخر' : `قبل الموعد ${by(daysAr(n))}، ثم عند التأخر`);
const after: When = (n) => (n === null ? 'إذا طال انتظاره' : `بعد ${daysAr(n)}`);
const beforeEnd: When = (n) => (n === null ? 'قبل النهاية' : `قبل النهاية ${by(daysAr(n))}`);

export interface KindWords {
  readonly name: string;
  readonly when: When;
}

const words = (name: string, when: When): KindWords => ({ name, when });

/** The kinds as «إعدادات الإشعارات» names them: the module of each, and the number the API gives it (`Notifications.Contracts/Kinds/`). */
export const KINDS_BY_MODULE: Readonly<Record<string, Readonly<Record<number, KindWords>>>> = {
  sponsorships: {
    1: words('موعد دفع الكفيل', beforeDate),
    2: words('كفالة حان صرفها', at('في يومها')),
    3: words('كفالة تنتهي قريبًا', (n) => `${beforeEnd(n)}، ثم في يومها`),
    4: words('مبلغ من كفيل ينتظر التأكيد', after),
    5: words('أمر صرف لم يكتمل', after),
    6: words('احتياج بلا كفالة', after),
  },
  families: {
    7: words('احتياج أصبح متاحًا للتسليم', at('عند وصول المخزون')),
    8: words('احتياج مالي جاهز للصرف', at('عند جاهزيته')),
    9: words('احتياج اقترب موعده', beforeDate),
    10: words('بحث اجتماعي غير مكتمل', after),
  },
  inventory: {
    11: words('صنف تحت حد الطلب', at('عند النقص')),
    12: words('تحويل ينتظر الاستلام', at('عند الإرسال')),
    13: words('موعد إرجاع جهاز', beforeDate),
    14: words('إعارة مفتوحة تحتاج متابعة', after),
    15: words('أمر شراء حان توريده', at('في يومه، ثم عند التأخر')),
    16: words('تم استلام أمر شراء أنشأته', at('عند الاستلام')),
    17: words('طلب تكهين ينتظر التنفيذ', at('عند الطلب')),
    18: words('وفاة أو مغادرة فرد لديه عهدة', at('عند التسجيل')),
  },
  kitchen: {
    19: words('وجبات تنتهي صلاحيتها', (n) => (n === null ? 'قبل انتهائها' : `قبلها ${by(hoursAr(n))}`)),
    20: words('وجبات انتهت وسُجلت هدرًا', at('عند التسجيل')),
    21: words('بند إنتاج تنقصه مواد', (n) => (n === null ? 'قبل موعده' : `قبل موعده ${by(daysAr(n))}`)),
    22: words('بند إنتاج جاهز للتشغيل', at('عند توفر المواد')),
    23: words('بند إنتاج لم يُنهَ', after),
    24: words('مواد متبقية لم تُرجع', at('عند إغلاق البند')),
    25: words('أمر شراء للمطبخ ينتظر التأكيد', after),
    26: words('أمر شراء للمطبخ ينتظر الاستلام', at('عند التأكيد')),
    27: words('وجبات موعد صرفها اليوم', at('في يومها')),
    28: words('أمر شراء لبند أُلغي أو نقص', at('عند حدوثه')),
  },
  finance: {
    29: words('موعد قسط قرض', beforeDate),
    30: words('موعد متابعة حددته', at('في يومه')),
    31: words('حركات تلقائية تنتظر الترحيل', at('عند إنشائها')),
    32: words('حساب لم يُراجَع', after),
    33: words('صندوق رصيده بالسالب', at('عند حدوثه')),
  },
  employees: {
    34: words('حساب موظف مقفل', at('عند القفل')),
    35: words('موظف له دخول بلا دور', after),
    36: words('كلمة مرور مؤقتة لم تتغير', after),
    37: words('استثناء صلاحية ينتهي قريبًا', beforeEnd),
  },
  me: {
    38: words('كلمة مرورك تنتهي قريبًا', beforeEnd),
    39: words('مسوداتك التي لم تكتمل', after),
    // The employee's own copy of 37.
    40: words('استثناء في صلاحياتك ينتهي قريبًا', beforeEnd),
  },
};

export const KIND_WORDS: Readonly<Record<number, KindWords>> = Object.assign({}, ...Object.values(KINDS_BY_MODULE));
