import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal, viewChild, type WritableSignal } from '@angular/core';
import { Observable, firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import type { AsksBeforeLeaving } from '@core/router/leave-guard';
import { ReferenceStore } from '@data/reference/reference-store';
import { InventoryPermissions } from '@core/permissions/permissions';
import { ItemAttributesApiService } from '@data/inventory/item-attributes-api.service';
import type { ItemAttributeSummary, ItemAttributeValueItem } from '@data/inventory/models/item.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsLeaveConfirm } from '@ui/leave-confirm/leave-confirm';
import { AmsListFrame } from '@ui/list-frame/list-frame';
import { AmsOrderCell, swapOrders } from '@ui/order-cell/order-cell';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { checkedOf } from '@util/dom';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';

const COLUMNS: readonly TableColumn[] = [
  { key: 'value', label: 'القيمة', stackRole: 'main' },
  { key: 'code', label: 'الرمز' },
  { key: 'order', label: 'الترتيب', numeric: true },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
];
const UNIT: TableColumn = { key: 'unit', label: 'الوحدة' };
const ACTIONS: TableColumn = { key: 'actions', label: 'إجراءات', stackRole: 'action' };

/** Two forms of a window hold the same: nothing was typed. */
const same = <T extends object>(a: T, b: T): boolean => (Object.keys(a) as (keyof T)[]).every((k) => a[k] === b[k]);

interface AttributeForm {
  readonly id: string | null;
  readonly nameAr: string;
  readonly isActive: boolean;
  readonly isUnit: boolean;
  /** U3: the kind is fixed once the attribute has values. */
  readonly hasValues: boolean;
}

interface ValueForm {
  readonly attributeId: string;
  readonly id: string | null;
  readonly value: string;
  readonly code: string;
  readonly sortOrder: number | null;
  readonly isActive: boolean;
  readonly uomId: string;
}

/**
 * INV3-W3: «السمات» — item attributes (الحجم، الماركة…) and their values (`/api/inventory/item-attributes`). A template
 * item names its attributes; each variant picks one value of each, and the value's code becomes part of the variant's
 * code. Nothing is deleted: an attribute or a value is deactivated (BR-007). Gates: read `ItemAttributes.View` or
 * `Products.View`; add `ItemAttributes.Create`; edit `ItemAttributes.Update`. INV3-UA: «سمة وحدة قياس» - each value
 * names a unit, and a variant built from it is stocked in that unit (U1/U2/U5); the kind is fixed once values exist (U3).
 */
@Component({
  selector: 'app-item-attributes-tab',
  imports: [AmsButton, AmsCard, AmsCellTemplateDirective, AmsDialog, AmsField, AmsLeaveConfirm, AmsListFrame, AmsOrderCell, AmsPageFrame, AmsPill, AmsTable],
  templateUrl: './attributes-tab.html',
  styleUrl: './attributes-tab.scss',
})
export class ItemAttributesTab implements AsksBeforeLeaving {
  private readonly api = inject(ItemAttributesApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly reference = inject(ReferenceStore);
  private readonly permissions = inject(PermissionService);
  protected readonly checkedOf = checkedOf;
  protected readonly canCreate = computed(() => this.permissions.has(InventoryPermissions.ItemAttributes.Create));
  protected readonly canEdit = computed(() => this.permissions.has(InventoryPermissions.ItemAttributes.Update));
  protected readonly columns = computed(() => [...COLUMNS, ...(this.canEdit() ? [ACTIONS] : [])]);
  /** «الوحدة» after the code, for an attribute whose values are units. */
  protected readonly unitColumns = computed(() => this.columns().flatMap((c) => (c.key === 'code' ? [c, UNIT] : [c])));
  protected readonly rowId = (v: ItemAttributeValueItem): string => v.id;
  protected readonly cellText = (v: ItemAttributeValueItem, key: string): string => (key === 'order' ? String(v.sortOrder) : v.value);

  protected readonly res = safeRxResource({ stream: () => this.api.list(true) });
  protected readonly attributes = computed<readonly ItemAttributeSummary[]>(() => this.res.value() ?? []);
  protected readonly saving = signal(false);

  protected sortedValues(a: ItemAttributeSummary): readonly ItemAttributeValueItem[] {
    return [...a.values].sort((x, y) => x.sortOrder - y.sortOrder || x.value.localeCompare(y.value, 'ar'));
  }

  // ─── J (D-7): display order (attributes, and each attribute's values) ───
  protected readonly reordering = signal(false);

  protected async moveAttribute(index: number, delta: -1 | 1): Promise<void> {
    await this.reorder(swapOrders(this.attributes(), index, delta), (b) => this.api.reorder(b));
  }

  protected async moveValue(a: ItemAttributeSummary, index: number, delta: -1 | 1): Promise<void> {
    await this.reorder(swapOrders(this.sortedValues(a), index, delta), (b) => this.api.reorderValues(a.id, b));
  }

  private async reorder(
    body: { id: string; sortOrder: number }[] | null,
    call: (b: { id: string; sortOrder: number }[]) => Observable<void>,
  ): Promise<void> {
    if (!body) return;
    this.reordering.set(true);
    try {
      await firstValueFrom(call(body));
      this.res.reload();
    } catch (error: unknown) {
      this.toast.show(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.', 'danger');
    } finally {
      this.reordering.set(false);
    }
  }

  // ─── attribute ───
  protected readonly attrOpen = signal(false);
  protected readonly attr = signal<AttributeForm>({ id: null, nameAr: '', isActive: true, isUnit: false, hasValues: false });
  private readonly attrAsOpened = signal(this.attr());
  protected readonly attrTyped = computed(() => !same(this.attr(), this.attrAsOpened()));
  protected readonly attrError = signal<string | null>(null);

  protected openAttribute(a: ItemAttributeSummary | null): void {
    this.attr.set(
      a
        ? { id: a.id, nameAr: a.nameAr, isActive: a.isActive, isUnit: !!a.isUnit, hasValues: a.values.length > 0 }
        : { id: null, nameAr: '', isActive: true, isUnit: false, hasValues: false },
    );
    this.attrAsOpened.set(this.attr());
    this.attrError.set(null);
    this.attrOpen.set(true);
  }

  protected patchAttr(p: Partial<AttributeForm>): void {
    this.attr.update((a) => ({ ...a, ...p }));
  }

  protected async saveAttribute(): Promise<void> {
    const a = this.attr();
    if (!a.nameAr.trim()) return this.attrError.set('اسم السمة مطلوب.');
    await this.run(this.attrError, async () => {
      if (a.id) await firstValueFrom(this.api.update(a.id, a.nameAr.trim(), a.isActive, a.hasValues ? undefined : a.isUnit));
      else await firstValueFrom(this.api.create(a.nameAr.trim(), a.isUnit));
      this.toast.show(a.id ? 'تم حفظ السمة.' : 'تمت إضافة السمة.', 'success');
      this.attrOpen.set(false);
    });
  }

  // ─── value ───
  protected readonly valueOpen = signal(false);
  protected readonly val = signal<ValueForm>({ attributeId: '', id: null, value: '', code: '', sortOrder: null, isActive: true, uomId: '' });
  private readonly valueAsOpened = signal(this.val());
  protected readonly valueTyped = computed(() => !same(this.val(), this.valueAsOpened()));
  protected readonly valueError = signal<string | null>(null);
  private readonly valueAttribute = computed(() => this.attributes().find((a) => a.id === this.val().attributeId));
  protected readonly valueAttributeName = computed(() => this.valueAttribute()?.nameAr ?? '');
  protected readonly valueIsUnit = computed(() => !!this.valueAttribute()?.isUnit);
  /** Active units, plus the value's own unit when it was deactivated since (shown, kept). */
  protected readonly unitOptions = computed<readonly FieldOption[]>(() => {
    const active = [...this.reference.activeUnits().values()].map((u) => ({ value: u.id, label: u.nameAr }));
    const own = this.val().uomId;
    if (!own || active.some((o) => o.value === own)) return active;
    const unit = this.reference.units().get(own);
    return [...active, { value: own, label: unit?.nameAr ?? '—' }];
  });

  protected openValue(a: ItemAttributeSummary, v: ItemAttributeValueItem | null): void {
    const next = a.values.reduce((m, x) => Math.max(m, x.sortOrder), 0) + 1;
    this.val.set(
      v
        ? { attributeId: a.id, id: v.id, value: v.value, code: v.code, sortOrder: v.sortOrder, isActive: v.isActive, uomId: v.uomId ?? '' }
        : { attributeId: a.id, id: null, value: '', code: '', sortOrder: next, isActive: true, uomId: '' },
    );
    this.valueAsOpened.set(this.val());
    this.valueError.set(null);
    this.valueOpen.set(true);
  }

  protected patchVal(p: Partial<ValueForm>): void {
    this.val.update((v) => ({ ...v, ...p }));
  }

  /** A unit pick fills «القيمة» with the unit's name while the value is empty or still the previous unit's name. */
  protected pickUnit(uomId: string): void {
    const v = this.val();
    const units = this.reference.units();
    const previous = v.uomId ? units.get(v.uomId)?.nameAr : undefined;
    const name = units.get(uomId)?.nameAr ?? '';
    this.patchVal({ uomId, value: !v.value.trim() || v.value === previous ? name : v.value });
  }

  protected async saveValue(): Promise<void> {
    const v = this.val();
    if (!v.value.trim()) return this.valueError.set('القيمة مطلوبة.');
    if (!v.code.trim()) return this.valueError.set('الرمز مطلوب (يدخل في رمز المتغير).');
    if (this.valueIsUnit() && !v.uomId) return this.valueError.set('اختر وحدة القياس لهذه القيمة.');
    const sort = v.sortOrder ?? 0;
    const uomId = this.valueIsUnit() ? v.uomId : null;
    await this.run(this.valueError, async () => {
      if (v.id) await firstValueFrom(this.api.updateValue(v.attributeId, v.id, v.value.trim(), v.code.trim(), sort, v.isActive, uomId));
      else await firstValueFrom(this.api.addValue(v.attributeId, v.value.trim(), v.code.trim(), sort, uomId));
      this.toast.show(v.id ? 'تم حفظ القيمة.' : 'تمت إضافة القيمة.', 'success');
      this.valueOpen.set(false);
    });
  }

  private readonly leave = viewChild.required(AmsLeaveConfirm);

  /** The route's `leaveGuard` asks here, about the open window. */
  mayLeave(): boolean | Promise<boolean> {
    return this.leave().mayLeave({ saving: this.saving(), changed: (this.attrOpen() && this.attrTyped()) || (this.valueOpen() && this.valueTyped()) });
  }

  private async run(error: WritableSignal<string | null>, action: () => Promise<void>): Promise<void> {
    this.saving.set(true);
    error.set(null);
    try {
      await action();
      this.res.reload();
    } catch (e: unknown) {
      error.set(e instanceof HttpErrorResponse ? this.errorDisplay.messageFor(e) : 'حدث خطأ.');
    } finally {
      this.saving.set(false);
    }
  }
}
