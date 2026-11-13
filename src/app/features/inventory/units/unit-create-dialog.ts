import { HttpErrorResponse } from '@angular/common/http';
import { Component, effect, inject, model, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import type { CreateUnitOfMeasureCommand } from '@data/inventory/models/inventory.model';
import { UnitsApiService } from '@data/inventory/units-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsField } from '@ui/field/field';
import { ToastBus } from '@util/toast-bus';

/** CAT: the one «وحدة جديدة» form — the units page and the product forms («+ وحدة جديدة», `Inventory.Units.Create`)
 * open it. `created` carries the new unit's id after the reference list was refreshed. */
@Component({
  selector: 'app-unit-create-dialog',
  imports: [AmsQuickCreate, AmsField],
  template: `
    <ams-quick-create [(open)]="open" title="وحدة قياس جديدة" [busy]="saving()" [dirty]="dirty()" testId="unit-create-dialog" (saved)="save()">
      <div class="unit-form">
        <ams-field label="الاسم بالعربية" [value]="nameAr()" (valueChange)="nameAr.set($any($event) ?? '')" />
        <label class="unit-form__check">
          <input type="checkbox" [checked]="allowsFractions()" (change)="allowsFractions.set($any($event.target).checked)" />
          تسمح بالكسور
        </label>
        <p class="unit-form__hint">تحدد الوحدة هل تُقبل الكسور في كميات الصنف.</p>
        @if (error(); as msg) {
          <p class="unit-form__error" role="alert">{{ msg }}</p>
        }
      </div>
      <div qcDetails>
        <ams-field label="الرمز (اختياري)" [value]="symbol()" (valueChange)="symbol.set($any($event) ?? '')" />
      </div>
    </ams-quick-create>
  `,
  styles: `
    .unit-form {
      display: flex;
      flex-direction: column;
      gap: var(--s3);
    }
    .unit-form__check {
      display: flex;
      align-items: center;
      gap: var(--s2);
      font-size: 13px;
      cursor: pointer;
    }
    .unit-form__hint {
      margin: 0;
      font-size: 12px;
      color: var(--text-3);
    }
    .unit-form__error {
      margin: 0;
      font-size: 13px;
      color: var(--danger);
    }
  `,
})
export class UnitCreateDialog {
  private readonly api = inject(UnitsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly referenceStore = inject(ReferenceStore);
  private readonly toast = inject(ToastBus);

  readonly open = model(false);
  readonly created = output<string>();

  protected readonly nameAr = signal('');
  protected readonly symbol = signal('');
  protected readonly allowsFractions = signal(false);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly dirty = (): boolean => !!this.nameAr().trim() || !!this.symbol().trim() || this.allowsFractions();

  constructor() {
    // A fresh form on every opening.
    effect(() => {
      if (this.open()) {
        this.nameAr.set('');
        this.symbol.set('');
        this.allowsFractions.set(false);
        this.error.set(null);
      }
    });
  }

  protected async save(): Promise<void> {
    if (!this.nameAr().trim()) {
      this.error.set('الاسم بالعربية مطلوب.');
      return;
    }
    const command: CreateUnitOfMeasureCommand = {
      nameAr: this.nameAr().trim(),
      symbol: this.symbol().trim() || null,
      allowsFractions: this.allowsFractions(),
    };
    this.saving.set(true);
    this.error.set(null);
    try {
      const { id } = await firstValueFrom(this.api.create(command));
      this.referenceStore.invalidateUnits(); // RVF: only what changed (invalidateAll reset the whole session mid-form)
      this.toast.show('تمت إضافة الوحدة.', 'success');
      this.open.set(false);
      this.created.emit(id);
    } catch (e: unknown) {
      this.error.set(e instanceof HttpErrorResponse ? this.errorDisplay.messageFor(e) : 'حدث خطأ.');
    } finally {
      this.saving.set(false);
    }
  }
}
