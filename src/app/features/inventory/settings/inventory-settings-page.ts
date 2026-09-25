import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { SettingsPermissions } from '@core/permissions/permissions';
import { InventorySettingsApiService } from '@data/inventory/inventory-settings-api.service';
import { INVENTORY_SETTING_KEYS, InventorySettingItem, NO_DEFAULT_WAREHOUSE } from '@data/inventory/models/inventory.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsField, FieldOption } from '@ui/field/field';

type SettingEditorKind = 'bool' | 'enum-anchor' | 'warehouse' | 'number';

const EDITOR_KIND_BY_KEY: Record<string, SettingEditorKind> = {
  [INVENTORY_SETTING_KEYS.RequireDistributionProof]: 'bool',
  [INVENTORY_SETTING_KEYS.NeedPeriodAnchor]: 'enum-anchor',
  [INVENTORY_SETTING_KEYS.DefaultWarehouseId]: 'warehouse',
  [INVENTORY_SETTING_KEYS.ExpiryWarningDays]: 'number',
  [INVENTORY_SETTING_KEYS.AdjustmentApprovalThreshold]: 'number',
  [INVENTORY_SETTING_KEYS.LowStockCheckIntervalMinutes]: 'number',
  [INVENTORY_SETTING_KEYS.TransactionRetentionYears]: 'number',
};

/** M9 F5/C5/R8: the server stores/returns bools as `"True"`/`"False"` (`InvariantCulture`), so the
 * options — and everything compared against `item.value` — use that exact casing; the displayed
 * labels read "نعم"/"لا" rather than the raw English word. */
const BOOL_OPTIONS: readonly FieldOption[] = [
  { value: 'True', label: 'نعم' },
  { value: 'False', label: 'لا' },
];

const ANCHOR_OPTIONS: readonly FieldOption[] = [
  { value: 'Calendar', label: 'Calendar' },
  { value: 'Rolling', label: 'Rolling' },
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

  protected readonly settings = httpResource<readonly InventorySettingItem[]>(() => '/api/inventory/settings');
  protected readonly items = computed(() => this.settings.value() ?? []);

  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() => [
    { value: NO_DEFAULT_WAREHOUSE, label: 'بلا افتراضي' },
    ...[...this.referenceStore.activeWarehouses().values()].map((w) => ({ value: w.id, label: w.nameAr })),
  ]);

  protected editorKindFor(key: string): SettingEditorKind {
    return EDITOR_KIND_BY_KEY[key] ?? 'number';
  }

  protected optionsFor(key: string): readonly FieldOption[] {
    const kind = this.editorKindFor(key);
    if (kind === 'bool') return BOOL_OPTIONS;
    if (kind === 'enum-anchor') return ANCHOR_OPTIONS;
    if (kind === 'warehouse') return this.warehouseOptions();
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
    this.savingKey.set(item.key);
    const errors = new Map(this.rowError());
    errors.delete(item.key);
    this.rowError.set(errors);
    try {
      await firstValueFrom(this.api.update(item.key, value));
      this.toast.show('تم الحفظ.', 'success');
      this.settings.reload();
      if (item.key === INVENTORY_SETTING_KEYS.DefaultWarehouseId) {
        this.referenceStore.invalidateAll();
      }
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
