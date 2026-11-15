import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal, type WritableSignal } from '@angular/core';
import { Observable, firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { ItemAttributesApiService } from '@data/inventory/item-attributes-api.service';
import type { ItemAttributeSummary, ItemAttributeValueItem } from '@data/inventory/models/item.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField } from '@ui/field/field';
import { AmsOrderCell, swapOrders } from '@ui/order-cell/order-cell';
import { AmsPill } from '@ui/pill/pill';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';

interface AttributeForm {
  readonly id: string | null;
  readonly nameAr: string;
  readonly isActive: boolean;
}

interface ValueForm {
  readonly attributeId: string;
  readonly id: string | null;
  readonly value: string;
  readonly code: string;
  readonly sortOrder: number | null;
  readonly isActive: boolean;
}

/**
 * INV3-W3: «السمات» — item attributes (الحجم، الماركة…) and their values (`/api/inventory/item-attributes`). A template
 * item names its attributes; each variant picks one value of each, and the value's code becomes part of the variant's
 * code. Nothing is deleted: an attribute or a value is deactivated (BR-007). Gates: read `ItemAttributes.View` or
 * `Products.View`; add `ItemAttributes.Create`; edit `ItemAttributes.Update`.
 */
@Component({
  selector: 'app-item-attributes-tab',
  imports: [AmsButton, AmsCard, AmsDialog, AmsField, AmsOrderCell, AmsPill],
  templateUrl: './attributes-tab.html',
  styleUrl: './attributes-tab.scss',
})
export class ItemAttributesTab {
  private readonly api = inject(ItemAttributesApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly P = InventoryPermissions;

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
  protected readonly attr = signal<AttributeForm>({ id: null, nameAr: '', isActive: true });
  protected readonly attrError = signal<string | null>(null);

  protected openAttribute(a: ItemAttributeSummary | null): void {
    this.attr.set(a ? { id: a.id, nameAr: a.nameAr, isActive: a.isActive } : { id: null, nameAr: '', isActive: true });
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
      if (a.id) await firstValueFrom(this.api.update(a.id, a.nameAr.trim(), a.isActive));
      else await firstValueFrom(this.api.create(a.nameAr.trim()));
      this.toast.show(a.id ? 'تم حفظ السمة.' : 'تمت إضافة السمة.', 'success');
      this.attrOpen.set(false);
    });
  }

  // ─── value ───
  protected readonly valueOpen = signal(false);
  protected readonly val = signal<ValueForm>({ attributeId: '', id: null, value: '', code: '', sortOrder: null, isActive: true });
  protected readonly valueError = signal<string | null>(null);
  protected readonly valueAttributeName = computed(() => this.attributes().find((a) => a.id === this.val().attributeId)?.nameAr ?? '');

  protected openValue(a: ItemAttributeSummary, v: ItemAttributeValueItem | null): void {
    const next = a.values.reduce((m, x) => Math.max(m, x.sortOrder), 0) + 1;
    this.val.set(
      v
        ? { attributeId: a.id, id: v.id, value: v.value, code: v.code, sortOrder: v.sortOrder, isActive: v.isActive }
        : { attributeId: a.id, id: null, value: '', code: '', sortOrder: next, isActive: true },
    );
    this.valueError.set(null);
    this.valueOpen.set(true);
  }

  protected patchVal(p: Partial<ValueForm>): void {
    this.val.update((v) => ({ ...v, ...p }));
  }

  protected async saveValue(): Promise<void> {
    const v = this.val();
    if (!v.value.trim()) return this.valueError.set('القيمة مطلوبة.');
    if (!v.code.trim()) return this.valueError.set('الرمز مطلوب (يدخل في رمز المتغير).');
    const sort = v.sortOrder ?? 0;
    await this.run(this.valueError, async () => {
      if (v.id) await firstValueFrom(this.api.updateValue(v.attributeId, v.id, v.value.trim(), v.code.trim(), sort, v.isActive));
      else await firstValueFrom(this.api.addValue(v.attributeId, v.value.trim(), v.code.trim(), sort));
      this.toast.show(v.id ? 'تم حفظ القيمة.' : 'تمت إضافة القيمة.', 'success');
      this.valueOpen.set(false);
    });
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
