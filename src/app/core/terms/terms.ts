/**
 * RD2 (redesign v2, A5; plan §2.1): the module's wording in ONE place, so a future change of a term is one file.
 * The household (API `Family`) is «المستفيد», a person in it (API `Beneficiary`) is «الفرد», the head is «العائل».
 * The data layer keeps the API names (`family`, `beneficiary`); only what the user reads goes through here. Stored record
 * names («أسرة محمد أحمد») are data and stay as typed. `scripts/rd2/check-terms.mjs` fails on a key nothing uses.
 */
export const TERMS = {
  // the household
  household: 'المستفيد',
  households: 'المستفيدون',
  householdNumber: 'رقم المستفيد',
  householdName: 'اسم المستفيد',
  householdData: 'بيانات المستفيد',
  householdStatus: 'حالة المستفيد',
  householdFile: 'ملف المستفيد',
  householdHistory: 'سجل المستفيد',
  registerHousehold: 'تسجيل مستفيد جديد',
  editHousehold: 'تعديل بيانات المستفيد',
  deleteHousehold: 'حذف المستفيد',
  // the person
  person: 'الفرد',
  persons: 'الأفراد',
  members: 'أفراد الأسرة',
  addPerson: 'إضافة فرد',
  personSpecific: 'فرد محدد (اختياري)',
  // the head
  head: 'العائل',
  headData: 'بيانات العائل',
  setHead: 'تعيين عائلًا',
  changeHead: 'تغيير العائل',
  newHead: 'العائل الجديد',
  currentHead: 'العائل الحالي',
  relationToHead: 'الصلة بالعائل',
  // statuses (the household)
  statusActive: 'نشط',
  statusWaiting: 'قائمة انتظار',
  statusSuspended: 'موقوف',
  statusInactive: 'غير نشط',
  // module
  module: 'المستفيدون والكفلاء',
  sponsors: 'الكفلاء والمتبرعون',
  moduleSettings: 'إعدادات المستفيدين والكفلاء',
  waitingList: 'قائمة الانتظار',
} as const;

export type TermKey = keyof typeof TERMS;

/** The household status label (the four API statuses), from the one map. */
export function householdStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case 'Active':
      return TERMS.statusActive;
    case 'Waiting':
      return TERMS.statusWaiting;
    case 'Suspended':
      return TERMS.statusSuspended;
    case 'Inactive':
      return TERMS.statusInactive;
    default:
      return '—';
  }
}
