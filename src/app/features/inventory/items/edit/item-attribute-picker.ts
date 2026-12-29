import { Component, computed, inject, input, model } from '@angular/core';
import { ItemAttributesApiService } from '@data/inventory/item-attributes-api.service';
import type { ItemAttributeRef } from '@data/inventory/models/item.model';
import { AmsCheckList, type CheckListOption } from '@ui/check-list/check-list';
import { AmsLoadError } from '@ui/load-state/load-state';
import { safeRxResource } from '@util/safe-resource';

/** The API's limit (`CreateItemValidator`, `Item.TooManyAttributes`). */
const MOST = 5;

/**
 * The attributes of an item, picked in «صنف جديد» and in their own window: the active ones of the setup, five at most, of which one may
 * name the unit of each variant. One that a variant uses is held.
 */
@Component({
  selector: 'app-item-attribute-picker',
  imports: [AmsCheckList, AmsLoadError],
  template: `
    @if (allRes.error()) {
      <ams-load-error message="تعذّر تحميل السمات." [compact]="true" (retried)="allRes.reload()" />
    } @else {
      <ams-check-list label="السمات" [emptyText]="allRes.isLoading() ? 'جارٍ التحميل…' : 'لا توجد سمات نشطة. أضف سمة من «الإعدادات» أولًا.'" [options]="options()" [error]="error()" [max]="most" [(value)]="value" />
      @if (unitAttribute()) {
        <p class="says">كل متغير يأخذ وحدته من سمة الوحدة. وحدة المخزون للصنف نفسه فقط.</p>
      }
    }
  `,
  styleUrl: './item-edit.scss',
})
export class ItemAttributePicker {
  private readonly api = inject(ItemAttributesApiService);

  readonly value = model<readonly string[]>([]);
  /** The attributes the item has now. */
  readonly held = input<readonly ItemAttributeRef[]>([]);
  readonly error = input<string | null>(null);

  protected readonly most = MOST;
  protected readonly allRes = safeRxResource({ params: () => true, stream: () => this.api.list() });
  /** The setup's active attributes, and one of the item's that was stopped since. */
  private readonly all = computed(() => {
    const active = (this.allRes.value() ?? []).filter((a) => a.isActive);
    const stopped = this.allRes.hasValue() ? this.held().filter((h) => !active.some((a) => a.id === h.attributeId)) : [];
    return [...active.map(({ id, nameAr, isUnit }) => ({ id, nameAr, isUnit, stopped: false })), ...stopped.map((h) => ({ id: h.attributeId, nameAr: h.nameAr, isUnit: h.isUnit, stopped: true }))];
  });
  /** The picked attribute whose values are units of measure. */
  protected readonly unitAttribute = computed(() => this.all().find((a) => a.isUnit && this.value().includes(a.id))?.id ?? null);
  protected readonly options = computed<readonly CheckListOption[]>(() => {
    const used = new Set(this.held().filter((a) => a.inUse).map((a) => a.attributeId));
    return this.all().map((a) => ({
      value: a.id,
      label: a.isUnit ? `${a.nameAr} (وحدة قياس)` : a.nameAr,
      disabled: a.stopped || (!!a.isUnit && this.unitAttribute() !== null),
      ...(used.has(a.id) ? { locked: true, note: 'تستخدمها متغيرات' } : {}),
    }));
  });
}
