import { Component, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { fieldRefusals } from '@core/errors/field-refusals';
import { number } from '@core/format/format';
import { ItemsApiService } from '@data/inventory/items-api.service';
import type { ItemDetail } from '@data/inventory/models/item.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsConversionPair } from '@ui/conversion-pair/conversion-pair';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { ToastBus } from '@util/toast-bus';

interface UnitForm {
  readonly uomId: string;
  readonly factor: number | null;
}
const EMPTY: UnitForm = { uomId: '', factor: null };
/** The field each refusal of the API is about (`AddItemUomHandler`). */
const REFUSALS: Readonly<Record<string, keyof UnitForm>> = {
  UomId: 'uomId',
  'Item.UomNotFound': 'uomId',
  'ItemUom.IsStockUnit': 'uomId',
  'ItemUom.Duplicate': 'uomId',
  Factor: 'factor',
};

/** A unit of the item's own (association_docs#236, `Inventory.Products.Update`): how many stock units one of it holds, for this item only. */
@Component({
  selector: 'app-item-unit-dialog',
  imports: [AmsConversionPair, AmsField, AmsQuickCreate],
  template: `
    <ams-quick-create title="وحدة خاصة بالصنف" [subtitle]="detail().item.nameAr" formKey="item-unit" testId="item-unit-dialog" [showMore]="false" [(open)]="open" [busy]="saving()" [dirty]="form() !== blank" (saved)="save()">
      <div class="formgrid">
        <ams-field label="الوحدة" kind="select" [error]="wrong().uomId ?? null" [options]="units()" [value]="form().uomId" (valueChange)="patch({ uomId: $event ?? '' })" />
        <ams-field [label]="'كم ' + stockUnit() + ' فيها'" kind="number" [step]="0.0001" [minValue]="0" [error]="wrong().factor ?? null" [value]="form().factor" (valueChange)="patch({ factor: $event })" />
      </div>
      @if (form().uomId && (form().factor ?? 0) > 0) {
        <ams-conversion-pair [fromName]="nameOf(form().uomId)" [toQty]="form().factor!" [toName]="stockUnit()" [format]="number" />
      }
      @if (refusal(); as e) {
        <p class="refusal" role="alert">{{ e }}</p>
      }
    </ams-quick-create>
  `,
  styleUrl: './item-edit.scss',
})
export class ItemUnitDialog {
  private readonly api = inject(ItemsApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly reference = inject(ReferenceStore);

  readonly open = model(false);
  readonly detail = input.required<ItemDetail>();
  /** Something was tried: the item is read again. */
  readonly changed = output<void>();

  protected readonly number = number;
  protected readonly blank = EMPTY;
  protected readonly form = signal<UnitForm>(EMPTY);
  protected readonly wrong = signal<Partial<Record<keyof UnitForm, string>>>({});
  protected readonly refusal = signal<string | null>(null);
  protected readonly saving = signal(false);

  protected readonly stockUnit = computed(() => this.nameOf(this.detail().item.stockUomId));
  /** Not the stock unit, nor one the item has already; a general conversion may be replaced for this item. */
  protected readonly units = computed<readonly FieldOption[]>(() => {
    const taken = new Set(this.detail().uoms.filter((u) => u.source === 'Stock' || u.source === 'Item').map((u) => u.uomId));
    return [...this.reference.activeUnits().values()].filter((u) => !taken.has(u.id)).map((u) => ({ value: u.id, label: u.nameAr }));
  });

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.form.set(EMPTY);
        this.wrong.set({});
        this.refusal.set(null);
      });
    });
  }

  protected nameOf(id: string): string {
    return this.reference.units().get(id)?.nameAr ?? '—';
  }

  protected patch(change: Partial<UnitForm>): void {
    this.form.update((f) => ({ ...f, ...change }));
    this.wrong.update((all) => Object.fromEntries(Object.entries(all).filter(([field]) => !(field in change))));
  }

  protected async save(): Promise<void> {
    const { uomId, factor } = this.form();
    this.refusal.set(null);
    this.wrong.set({ ...(uomId ? {} : { uomId: 'اختر الوحدة.' }), ...(factor && factor > 0 ? {} : { factor: 'اكتب عددًا أكبر من صفر.' }) });
    if (!uomId || !factor || factor <= 0) return;
    this.saving.set(true);
    try {
      await firstValueFrom(this.api.addUom(this.detail().item.id, uomId, factor));
      this.toast.show('أُضيفت الوحدة للصنف.', 'success');
      this.open.set(false);
    } catch (e: unknown) {
      const { wrong, refusal } = fieldRefusals(e, this.errors, REFUSALS);
      this.wrong.set(wrong);
      this.refusal.set(refusal);
    } finally {
      this.saving.set(false);
      this.changed.emit();
    }
  }
}
