import type { ErrorDisplayService } from '@core/errors/error-display.service';
import { financeErrorMessage, problemCode } from '../shared/finance-errors';

/**
 * R2W6: the entry codes with a way out (plan §2.5) — the text names what to do next; any other code shows the server's
 * Arabic `detail` (`financeErrorMessage`; 404 = «غير موجود أو خارج صناديقك»).
 */
export const ENTRY_WAY_OUT: Readonly<Record<string, string>> = {
  'Entry.OpeningClosed': 'أرصدة البداية مقفلة — اطلب من المدير المالي تحديد التاريخ في إعدادات الحسابات.',
  'Entry.HasSettlements': 'سُدد جزء منها — اعكس السداد أولًا.',
  'Entry.OverSettled': 'المبلغ أكبر من المتبقي على المستحق (بعد السدادات التي تنتظر الترحيل) — أدخل مبلغًا أقل.',
  'Entry.SettlementInvalid': 'لا يمكن ربط هذا المستند بالمستحق — يجب أن يكون المستحق مُرحّلًا ومن نفس الصندوق، وأن يكون الحساب من صندوقه.',
  'Entry.InvalidPlaces': 'الخانتان لا تصلحان معًا لهذا القالب — راجع «من» و«إلى» واذكر الطرف للمستحقات.',
  'Entry.SelfApproval': 'لا يمكن تنفيذ هذا الإجراء على تسوية أنشأتها أنت.',
  'Entry.AttachmentRequired': 'هذه التسوية تحتاج مستندًا — أرفق صورة المستند ثم رحّلها.',
  'Entry.CategoryMismatch': 'النوع المختار لا يناسب هذه الخانة أو الصندوق — اختر نوعًا آخر.',
  'Entry.RetypeExceedsOriginal': 'المبلغ أكبر مما تبقى من العملية الأصلية بلا تصحيح — أدخل مبلغًا أقل.',
  'Entry.WriteOffOnLoan': 'هذه التسوية أعفت قرضًا — اعكس الإعفاء من نافذة القرض نفسه.',
  'Entry.NotPermitted': 'هذا القالب للمدير المالي فقط.',
  'Finance.PeriodReconciled': 'الفترة مقفلة بجرد أو مطابقة — اختر تاريخًا بعدها، أو اعكس ثم سجّل من جديد.',
  'Finance.SystemCategory': 'هذا النوع خاص بالنظام (قروض أو سداد مستحقات) — اختر نوعًا عاديًا.',
  'Finance.CategoryReserved': 'هذا النوع محجوز لمستندات النظام — اختر نوعًا آخر.',
};

/** The Arabic message of a failed entry call. */
export function entryErrorMessage(error: unknown, errorDisplay: ErrorDisplayService): string {
  const code = problemCode(error);
  return (code ? ENTRY_WAY_OUT[code] : undefined) ?? financeErrorMessage(error, errorDisplay);
}

/** An entry status's pill (local — C6: `STATUS_MAP` stays shared and untouched). */
export function entryStatusPill(status: string): 'neutral' | 'warning' | 'success' | 'danger' | 'archived' {
  switch (status) {
    case 'Pending':
      return 'warning';
    case 'Approved':
      return 'success';
    case 'Rejected':
      return 'danger';
    case 'Cancelled':
    case 'Reversed':
      return 'archived';
    default:
      return 'neutral';
  }
}
