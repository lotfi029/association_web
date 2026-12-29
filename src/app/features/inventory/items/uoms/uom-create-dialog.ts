import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, model, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import type { UnitOfMeasureSummary } from '@data/inventory/models/item.model';
import { UomsApiService } from '@data/inventory/uoms-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsField } from '@ui/field/field';
import { checkedOf } from '@util/dom';
import { ToastBus } from '@util/toast-bus';

/** INV3-W3: the one unit form (`/api/inventory/uoms`). «وحدة جديدة» on the units tab and «+ وحدة جديدة» in the item
 * window (`Inventory.Units.Create`) open it; with `unit` set it edits that unit (`Units.Update`) and shows every field.
 * `created` carries the new unit's id after the reference list was refreshed. */
@Component({
  selector: 'app-uom-create-dialog',
  imports: [AmsQuickCreate, AmsField],
  template: `
    <ams-quick-create
      [(open)]="open"
      [title]="unit() ? 'تعديل الوحدة' : 'وحدة قياس جديدة'"
      [startDetailed]="!!unit()"
      [busy]="saving()"
      [dirty]="typed()"
      testId="unit-create-dialog"
      (saved)="save()"
    >
      <div class="form">
        <ams-field label="الاسم بالعربية" [value]="nameAr()" (valueChange)="nameAr.set($event ?? '')" />
        <label class="check">
          <input type="checkbox" [checked]="allowsFractions()" (change)="allowsFractions.set(checkedOf($event))" />
          تسمح بالكسور
        </label>
        <p class="note">تحدد الوحدة هل تُقبل الكسور في كميات الصنف.</p>
      </div>
      @if (error(); as msg) {
        <p class="refusal" role="alert">{{ msg }}</p>
      }
      <ams-field qcDetails label="الرمز" [optional]="true" [value]="symbol()" (valueChange)="symbol.set($event ?? '')" />
    </ams-quick-create>
  `,
  styleUrl: '../../settings/_section.scss',
})
export class UomCreateDialog {
  private readonly api = inject(UomsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly referenceStore = inject(ReferenceStore);
  private readonly toast = inject(ToastBus);

  readonly open = model(false);
  /** Set → edit this unit; null → a new one. */
  readonly unit = input<UnitOfMeasureSummary | null>(null);
  readonly created = output<string>();

  protected readonly nameAr = signal('');
  protected readonly symbol = signal('');
  protected readonly allowsFractions = signal(false);
  readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly checkedOf = checkedOf;
  /** Something differs from the unit as it is saved, or from an empty form. */
  readonly typed = computed(() => {
    const u = this.unit();
    return this.nameAr() !== (u?.nameAr ?? '') || this.symbol() !== (u?.symbol ?? '') || this.allowsFractions() !== (u?.allowsFractions ?? false);
  });

  constructor() {
    // A fresh form on every opening.
    effect(() => {
      if (this.open()) {
        const u = this.unit();
        this.nameAr.set(u?.nameAr ?? '');
        this.symbol.set(u?.symbol ?? '');
        this.allowsFractions.set(u?.allowsFractions ?? false);
        this.error.set(null);
      }
    });
  }

  protected async save(): Promise<void> {
    if (!this.nameAr().trim()) {
      this.error.set('الاسم بالعربية مطلوب.');
      return;
    }
    const nameAr = this.nameAr().trim();
    const symbol = this.symbol().trim() || null;
    this.saving.set(true);
    this.error.set(null);
    try {
      const editing = this.unit();
      let id: string;
      if (editing) {
        await firstValueFrom(this.api.update(editing.id, nameAr, symbol, this.allowsFractions()));
        id = editing.id;
      } else {
        id = (await firstValueFrom(this.api.create(nameAr, symbol, this.allowsFractions()))).id;
      }
      this.referenceStore.invalidateUnits(); // RVF: only what changed (invalidateAll reset the whole session mid-form)
      this.referenceStore.invalidateItems(); // a unit's fraction rule shows on every item using it
      this.toast.show(editing ? 'تم حفظ الوحدة.' : 'تمت إضافة الوحدة.', 'success');
      this.open.set(false);
      this.created.emit(id);
    } catch (e: unknown) {
      this.error.set(e instanceof HttpErrorResponse ? this.errorDisplay.messageFor(e) : 'حدث خطأ.');
    } finally {
      this.saving.set(false);
    }
  }
}
