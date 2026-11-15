import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { SettingsPermissions } from '@core/permissions/permissions';
import { InventorySettingsApiService } from '@data/inventory/inventory-settings-api.service';
import { INVENTORY_SETTING_KEYS, InventorySettingItem } from '@data/inventory/models/inventory.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsField, FieldOption } from '@ui/field/field';
import { safeHttpResource } from '@util/safe-resource';

type SettingEditorKind = 'bool' | 'number' | 'managed-from';

const EDITOR_KIND_BY_KEY: Record<string, SettingEditorKind> = {
  [INVENTORY_SETTING_KEYS.RequireDistributionProof]: 'bool',
  [INVENTORY_SETTING_KEYS.AdjustmentApprovalThreshold]: 'number',
  [INVENTORY_SETTING_KEYS.LowStockCheckIntervalMinutes]: 'number',
  [INVENTORY_SETTING_KEYS.KitchenStoreManagedFrom]: 'managed-from',
  [INVENTORY_SETTING_KEYS.KitchenExtraApprovalLimit]: 'number',
  [INVENTORY_SETTING_KEYS.KitchenExtraApprovalPercent]: 'number',
};

/**
 * W4 (KS-W1 W1/W4, prototype v3.5 `SETAR` + `SETTINGS`): the Arabic name, group and description of each key — the API's
 * own `description` is English, and the raw key is never shown (Arabic-only). A key the server adds later falls back to
 * «إعداد آخر» and no description, never to its Latin text.
 */
const SETTING_TEXT: Record<string, { readonly label: string; readonly group: string; readonly description: string }> = {
  [INVENTORY_SETTING_KEYS.RequireDistributionProof]: {
    label: 'إلزام إثبات الاستلام',
    group: 'الصرف',
    description: 'يمنع تأكيد الصرف للمستفيد قبل رفع إثبات الاستلام.',
  },
  [INVENTORY_SETTING_KEYS.AdjustmentApprovalThreshold]: {
    label: 'حد اعتماد التسويات',
    group: 'التسويات',
    description: 'إذا تجاوز إجمالي فروق التسوية هذا الحد لا يؤكّدها منشئها بنفسه. صفر = معطّل. الحد الأقصى 1,000,000,000.',
  },
  [INVENTORY_SETTING_KEYS.LowStockCheckIntervalMinutes]: {
    label: 'دورية فحص الحد الأدنى (دقيقة)',
    group: 'المهام الآلية',
    description: 'دورية فحص الأصناف تحت الحد الأدنى، من 0 إلى 10080 دقيقة (أسبوع).',
  },
  [INVENTORY_SETTING_KEYS.KitchenStoreManagedFrom]: {
    label: 'مكان إدارة مخزن المطبخ',
    group: 'المطبخ',
    description: 'من أين يُدار مخزن المطبخ (الاستلام، الصرف، التسوية): من وحدة المطبخ، أو من وحدة المخازن، أو من الاثنين. الخادم يفرضه.',
  },
  [INVENTORY_SETTING_KEYS.KitchenExtraApprovalLimit]: {
    label: 'حد اعتماد المادة الإضافية (ج.م.)',
    group: 'المطبخ',
    description: 'تحتاج المادة الإضافية اعتماد المدير المالي إذا تجاوزت قيمتها هذا الحد، أو كانت قيمتها غير معروفة.',
  },
  [INVENTORY_SETTING_KEYS.KitchenExtraApprovalPercent]: {
    label: 'نسبة اعتماد المادة الإضافية (٪)',
    group: 'المطبخ',
    description: 'وتحتاج اعتمادًا أيضًا إذا تجاوزت قيمتها هذه النسبة من تكلفة خامات أمر الإنتاج (من 0 إلى 100).',
  },
};

/** W11: the client mirror of `UpdateInventorySetting.cs` for the two extras keys — the API parses an invariant decimal
 * (limit ≥ 0, percent 0–100); the value is sent as that invariant string. Other keys: the server decides. */
export function settingValueError(key: string, value: string): string | null {
  const numeric: readonly string[] = [
    INVENTORY_SETTING_KEYS.KitchenExtraApprovalLimit,
    INVENTORY_SETTING_KEYS.KitchenExtraApprovalPercent,
    INVENTORY_SETTING_KEYS.AdjustmentApprovalThreshold,
    INVENTORY_SETTING_KEYS.LowStockCheckIntervalMinutes,
  ];
  if (!numeric.includes(key)) return null;
  const v = value.trim();
  const n = /^\d+(\.\d+)?$/.test(v) ? Number(v) : NaN;
  if (Number.isNaN(n)) return 'أدخل رقمًا (مثل 300 أو 12.5).';
  if (key === INVENTORY_SETTING_KEYS.KitchenExtraApprovalPercent && n > 100) return 'النسبة من 0 إلى 100.';
  // INV3: the API's own bounds (`UpdateInventorySetting`), checked first so the row says why.
  if (key === INVENTORY_SETTING_KEYS.LowStockCheckIntervalMinutes && (!Number.isInteger(n) || n > 10080)) return 'عدد دقائق صحيح من 0 إلى 10080.';
  if (n > 1_000_000_000) return 'القيمة أكبر من الحد المسموح (1,000,000,000).';
  return null;
}

/** KS-W1 W4: the three `KitchenStoreManagedFrom` values as a radio group (prototype `KMFT`). */
export const MANAGED_FROM_OPTIONS: readonly FieldOption[] = [
  { value: 'Kitchen', label: 'المطبخ' },
  { value: 'Inventory', label: 'المخازن' },
  { value: 'Both', label: 'كلاهما' },
];

/** M9 F5/C5/R8: the server stores/returns bools as `"True"`/`"False"` (`InvariantCulture`), so the
 * options — and everything compared against `item.value` — use that exact casing; the displayed
 * labels read "نعم"/"لا" rather than the raw English word. */
const BOOL_OPTIONS: readonly FieldOption[] = [
  { value: 'True', label: 'نعم' },
  { value: 'False', label: 'لا' },
];

/** M1 — `/inventory/settings` (prototype `vInvSettings`). Edited key-by-key: each row keeps its
 * own pending value and its own save button, matching the server's own `PUT /{key}` per-key
 * contract exactly (there is no bulk-update endpoint). */
@Component({
  selector: 'app-inventory-settings-page',
  imports: [AmsButton, AmsCard, AmsField],
  templateUrl: './inventory-settings-page.html',
  styleUrl: './inventory-settings-page.scss',
})
export class InventorySettingsPage {
  private readonly api = inject(InventorySettingsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly SettingsPermissions = SettingsPermissions;
  protected readonly referenceStore = inject(ReferenceStore);

  protected readonly settings = safeHttpResource<readonly InventorySettingItem[]>(() => '/api/inventory/settings');
  /** Kitchen-group keys last (prototype order: the kitchen setting sits under «المطبخ»). */
  protected readonly items = computed(() =>
    [...(this.settings.value() ?? [])].sort((a, b) => Number(a.category === 'Kitchen') - Number(b.category === 'Kitchen')),
  );
  protected readonly managedFromOptions = MANAGED_FROM_OPTIONS;

  protected textFor(key: string): { readonly label: string; readonly group: string; readonly description: string } {
    return SETTING_TEXT[key] ?? { label: 'إعداد آخر', group: '—', description: '' };
  }

  protected editorKindFor(key: string): SettingEditorKind {
    return EDITOR_KIND_BY_KEY[key] ?? 'number';
  }

  protected optionsFor(key: string): readonly FieldOption[] {
    const kind = this.editorKindFor(key);
    if (kind === 'bool') return BOOL_OPTIONS;
    return [];
  }

  private readonly pendingValues = signal<ReadonlyMap<string, string>>(new Map());
  protected readonly savingKey = signal<string | null>(null);
  protected readonly rowError = signal<ReadonlyMap<string, string>>(new Map());

  /** M9 F5/R8: normalizes a bool-kind setting's raw value to the exact `'True'`/`'False'` casing
   * `BOOL_OPTIONS` uses, comparing case-insensitively — without this, a `<select>` bound to the
   * server's own literal casing could fail to match either option and show nothing selected. */
  protected valueFor(item: InventorySettingItem): string {
    const raw = this.pendingValues().get(item.key) ?? item.value;
    if (this.editorKindFor(item.key) === 'bool') {
      return raw.toLowerCase() === 'true' ? 'True' : 'False';
    }
    return raw;
  }

  protected setValue(key: string, value: string): void {
    const next = new Map(this.pendingValues());
    next.set(key, value);
    this.pendingValues.set(next);
  }

  protected isDirty(item: InventorySettingItem): boolean {
    const pending = this.pendingValues().get(item.key);
    return pending !== undefined && pending !== item.value;
  }

  protected async save(item: InventorySettingItem): Promise<void> {
    const value = this.valueFor(item);
    const clientError = settingValueError(item.key, value);
    if (clientError) {
      this.rowError.set(new Map(this.rowError()).set(item.key, clientError));
      return;
    }
    this.savingKey.set(item.key);
    const errors = new Map(this.rowError());
    errors.delete(item.key);
    this.rowError.set(errors);
    try {
      await firstValueFrom(this.api.update(item.key, value));
      if (item.key === INVENTORY_SETTING_KEYS.KitchenStoreManagedFrom) {
        const where = { Kitchen: 'وحدة المطبخ', Inventory: 'وحدة المخازن', Both: 'الوحدتين معًا' }[value] ?? '—';
        this.toast.show(`مخزن المطبخ يُدار الآن من ${where} — الخادم يرفض العمليات من الوحدة الأخرى.`, 'success');
      } else {
        this.toast.show('تم الحفظ.', 'success');
      }
      this.settings.reload();
    } catch (error: unknown) {
      const message = error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.';
      const next = new Map(this.rowError());
      next.set(item.key, message);
      this.rowError.set(next);
    } finally {
      this.savingKey.set(null);
    }
  }
}
