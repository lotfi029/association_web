import type { ErrorDisplayService } from '@core/errors/error-display.service';
import { financeErrorMessage, problemCode } from '../shared/finance-errors';

/**
 * R2W7: the asset codes with a way out (plan §2.6); anything else shows the server's Arabic `detail` (404 = «غير موجود
 * أو خارج صناديقك»). `Asset.BelowMinValue` names the minimum when the caller knows it (`Finance.Assets.MinValue`).
 */
export const ASSET_WAY_OUT: Readonly<Record<string, string>> = {
  'Asset.BelowMinValue': 'القيمة أقل من الحد الأدنى للأصل الثابت — سجّلها مصروفًا عاديًا، لا أصلًا.',
  'Asset.PurchaseAlreadyLinked': 'هذه المشتريات مسجلة أصلًا بالفعل — افتح الأصل من «الأصول».',
  'Asset.NotAssetPurchase': 'المستند ليس مصروف «شراء أصل» معتمدًا وغير معكوس — اختر مصروفًا آخر.',
  'Asset.HasDepreciation': 'للأصل نقص قيمة محسوب — لا يُحذف ولا تتغير تكلفته أو تاريخه أو عمره. استبعده بدل الحذف.',
  'Asset.MonthNotClosed': 'الشهر لم يكتمل بعد — نقص القيمة يُحسب للشهور المكتملة فقط.',
  'Asset.NotLatestRun': 'يُلغى آخر شهر محسوب فقط — ألغِ الشهور الأحدث أولًا.',
  'Asset.NothingToUndo': 'لا يوجد شهر محسوب لإلغائه.',
  'Asset.SaleInvalid': 'مستند البيع يجب أن يكون إيرادًا معتمدًا من صندوق الأصل وغير مستخدم لأصل آخر.',
  'Asset.DateBeforeAcquired': 'التاريخ قبل تاريخ اقتناء الأصل — اختر تاريخًا بعده.',
  'Asset.LaterRunExists': 'حُسب نقص القيمة لشهر بعد الاستبعاد — لا يمكن استعادة الأصل.',
  'Asset.CategoryNameTaken': 'اسم الفئة مستخدم — اختر اسمًا آخر.',
  'Asset.CategoryInactive': 'الفئة موقوفة — اختر فئة نشطة.',
  'Asset.Disposed': 'الأصل مستبعد — استعده أولًا إن كان الاستبعاد خطأ.',
};

export function assetErrorMessage(error: unknown, errorDisplay: ErrorDisplayService, minValue?: string | null): string {
  const code = problemCode(error);
  if (code === 'Asset.BelowMinValue' && minValue) return `القيمة أقل من الحد الأدنى للأصل الثابت (${minValue}) — سجّلها مصروفًا عاديًا، لا أصلًا.`;
  return (code ? ASSET_WAY_OUT[code] : undefined) ?? financeErrorMessage(error, errorDisplay);
}

/** «نقص القيمة الشهري» as the API computes it (`FixedAsset.Monthly`): ROUND(cost ÷ (life × 12), 2), half away from zero. */
export function monthlyDepreciation(cost: number, lifeYears: number): number {
  if (!lifeYears || cost <= 0) return 0;
  const x = cost / (lifeYears * 12);
  return Math.sign(x) * Math.round(Math.abs(x) * 100 + 1e-9) / 100;
}

/** The months until the depreciable value (cost − opening) is used up; `null` for a non-depreciating asset (life 0). */
export function monthsLeft(cost: number, openingDepreciation: number, lifeYears: number): number | null {
  if (!lifeYears) return null;
  const monthly = monthlyDepreciation(cost, lifeYears);
  if (monthly <= 0) return 0;
  return Math.min(lifeYears * 12, Math.ceil(Math.max(0, cost - openingDepreciation) / monthly));
}
