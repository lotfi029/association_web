import { INVENTORY_SETTING_KEYS as KEYS } from '@data/inventory/models/inventory.model';
import { isMoney } from '@util/money';

/** `SettingKeys.None`: a setting that is not set. */
const NONE = '(none)';

/** What a setting is on the page: a tick, a number (`null` = empty) or a warehouse (`''` = none). */
export type SettingValue = boolean | number | string | null;

interface Named {
  readonly key: string;
  readonly label: string;
  readonly hint?: string;
}
interface NumberSetting extends Named {
  readonly kind: 'number';
  /** The API's own bounds (`UpdateInventorySetting.cs`), checked here first so the card says which field and why. */
  readonly min: number;
  readonly max: number;
}
interface OtherSetting extends Named {
  /** An amount of money or a warehouse may be left empty: the API keeps `(none)`. */
  readonly kind: 'bool' | 'warehouse' | 'money';
}
/** One setting as the page shows it. The API's own `description` is English, and its key is never shown. */
export type SettingField = NumberSetting | OtherSetting;

/** One card, with its one save button. */
export interface SettingGroup {
  readonly id: string;
  readonly heading: string;
  readonly saveLabel: string;
  readonly fields: readonly SettingField[];
}

/** The settings of the inventory (`/api/inventory/settings`), a card each group (association_docs#247). */
export const SETTING_GROUPS: readonly SettingGroup[] = [
  {
    id: 'stock',
    heading: 'المخزون',
    saveLabel: 'حفظ إعدادات المخزون',
    fields: [
      {
        key: KEYS.DefaultWarehouseId,
        label: 'المخزن الافتراضي للاحتياجات',
        hint: 'يبدأ به كل احتياج جديد. عند التنفيذ يُكمَّل الناقص من المخازن الأخرى.',
        kind: 'warehouse',
      },
      { key: KEYS.LowStockCheckIntervalMinutes, label: 'فحص حد الطلب كل (دقيقة)', hint: 'يبحث عن الأصناف التي نزلت تحت حد الطلب وينبّه بها.', kind: 'number', min: 0, max: 10080 },
      { key: KEYS.RequireDistributionProof, label: 'إثبات الاستلام مطلوب قبل الصرف لأسرة', kind: 'bool' },
    ],
  },
  {
    id: 'lending',
    heading: 'الإعارة',
    saveLabel: 'حفظ إعدادات الإعارة',
    fields: [
      { key: KEYS.LendingDefaultPeriodDays, label: 'المدة المعتادة (يوم)', kind: 'number', min: 1, max: 3650 },
      { key: KEYS.LendingDueSoonDays, label: '«قرب الموعد» قبل (يوم)', kind: 'number', min: 0, max: 365 },
      { key: KEYS.LendingOpenFollowUpDays, label: '«مفتوحة منذ مدة طويلة» بعد (يوم)', kind: 'number', min: 1, max: 3650 },
      { key: KEYS.LendingPledgeRequired, label: 'الإقرار الموقّع مطلوب قبل التسليم', kind: 'bool' },
    ],
  },
  {
    id: 'kitchen',
    heading: 'المطبخ',
    saveLabel: 'حفظ إعدادات المطبخ',
    fields: [{ key: KEYS.KitchenMealCostTarget, label: 'تكلفة الوجبة المستهدفة (ج.م)', hint: 'تُقارن بها تكلفة الوجبة في صفحة المطبخ وملخصه. فارغ = بلا هدف.', kind: 'money' }],
  },
];

/** The card of the check, which has no settings and is for who may see balances (`Inventory.Stock.View`). */
export const BALANCE_CHECK = 'مطابقة الأرصدة';

/** What the search finds the settings' section by, beside its name: every card's name and every setting's. */
export const SETTING_NAMES: readonly string[] = SETTING_GROUPS.flatMap((g) => [g.heading, ...g.fields.map((f) => f.label)]);

/** Why the API would refuse the value, or `null`. */
export function settingProblem(field: SettingField, value: SettingValue): string | null {
  if (field.kind === 'money') return value === null || (isMoney(Number(value)) && Number(value) <= 1_000_000_000) ? null : `${field.label}: مبلغ من 0 إلى 1,000,000,000، بخانتين عشريتين على الأكثر.`;
  if (field.kind !== 'number') return null;
  return typeof value === 'number' && Number.isInteger(value) && value >= field.min && value <= field.max ? null : `${field.label}: عدد صحيح من ${field.min} إلى ${field.max}.`;
}

/** The API keeps every setting as a text: `true` / `True`, `90`, a warehouse's id, or `(none)`. */
export function readSetting(field: SettingField, stored: string): SettingValue {
  if (field.kind === 'bool') return stored.toLowerCase() === 'true';
  if (field.kind === 'number') return Number(stored);
  const chosen = stored === NONE ? '' : stored;
  return field.kind === 'money' ? (chosen ? Number(chosen) : null) : chosen;
}

/** The value as the API takes it. */
export function writeSetting(value: SettingValue): string {
  if (typeof value === 'boolean') return value ? 'True' : 'False';
  return value === null || value === '' ? NONE : String(value);
}
