import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, output, signal } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { LendingApiService } from '@data/inventory/lending-api.service';
import type { LendableUnitSummary } from '@data/inventory/models/lending.model';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField } from '@ui/field/field';
import { isolate } from '@util/date';
import { ToastBus } from '@util/toast-bus';
import type { DeviceForm } from './device-rules';
import { CONDITION_OPTIONS, firstWarehouse, ownWarehouses } from './lending-shared';

const FORMS: Readonly<Record<DeviceForm, { readonly title: string; readonly done: string }>> = {
  repair: { title: 'إلى الصيانة', done: 'دخل الجهاز الصيانة' },
  repaired: { title: 'انتهت الصيانة', done: 'خرج الجهاز من الصيانة' },
  condition: { title: 'تعديل الحالة الفنية', done: 'حُدّثت الحالة الفنية' },
  found: { title: 'عُثر عليه', done: 'عاد الجهاز إلى المخزن' },
};

/**
 * The forms of one device (association_docs#245): into maintenance and out of it, its condition, and «عُثر عليه». `start(form, device)` opens
 * one. Every call is `Inventory.Lending.Manage`; the gate is the caller's button.
 */
@Component({
  selector: 'app-device-forms',
  imports: [AmsDialog, AmsField],
  template: `
    <ams-dialog
      [open]="form() !== null"
      [title]="shown().title"
      [subtitle]="subtitle()"
      [saveLabel]="shown().title"
      [busy]="busy()"
      [dirty]="!!note()"
      testId="lnd-unit-form"
      (closed)="form.set(null)"
      (saved)="save()"
    >
      <div class="form">
        @if (form() === 'found') {
          <p class="hint">يعود الجهاز إلى المخزن ويُضاف إلى الرصيد. التالف يدخل الصيانة.</p>
          <ams-field label="المخزن" kind="select" [options]="warehouses()" [value]="warehouse()" (valueChange)="warehouse.set($event ?? '')" />
        }
        @if (form() === 'found' || form() === 'condition') {
          <ams-field label="الحالة الفنية" kind="select" [options]="conditions" [value]="condition()" (valueChange)="condition.set($event || 'Good')" />
        }
        <ams-field label="ملاحظة" kind="textarea" [value]="note()" (valueChange)="note.set($event ?? '')" />
        @if (error(); as said) {
          <p class="refusal" role="alert">{{ said }}</p>
        }
      </div>
    </ams-dialog>
  `,
  styles: `
    .form { display: grid; gap: var(--s3); min-width: 0; }
    .hint { margin: 0; color: var(--text-2); }
    .refusal { margin: 0; color: var(--danger); }
  `,
})
export class DeviceForms {
  private readonly api = inject(LendingApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly scope = inject(ScopeStore);

  /** A form was saved. */
  readonly done = output<void>();

  protected readonly form = signal<DeviceForm | null>(null);
  private readonly device = signal<LendableUnitSummary | null>(null);
  protected readonly shown = computed(() => FORMS[this.form() ?? 'repair']);
  protected readonly subtitle = computed(() => {
    const u = this.device();
    // The number first: at the start of the line it is never broken in two.
    return u ? `${isolate(u.unitNumber)} · ${u.productNameAr}` : null;
  });
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly note = signal('');
  protected readonly conditions = CONDITION_OPTIONS;
  protected readonly condition = signal('Good');
  protected readonly warehouses = ownWarehouses();
  protected readonly warehouse = signal('');

  start(form: DeviceForm, device: LendableUnitSummary): void {
    this.device.set(device);
    this.error.set(null);
    this.note.set('');
    this.condition.set(form === 'condition' ? device.condition : 'Good');
    this.warehouse.set(firstWarehouse(this.warehouses(), this.scope.selectedWarehouseId()));
    this.form.set(form);
  }

  private send(form: DeviceForm, id: string): Observable<void> {
    const note = this.note().trim();
    if (form === 'condition') return this.api.setCondition(id, this.condition(), note);
    if (form === 'found') return this.api.markFound(id, { warehouseId: this.warehouse(), condition: this.condition(), note });
    return this.api.setMaintenance(id, form === 'repair', note);
  }

  protected async save(): Promise<void> {
    const form = this.form();
    const device = this.device();
    if (!form || !device || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.send(form, device.id));
      this.toast.show(FORMS[form].done, 'success');
      this.form.set(null);
      this.done.emit();
    } catch (e) {
      this.error.set(this.errors.refusalFor(e as HttpErrorResponse));
    } finally {
      this.busy.set(false);
    }
  }
}
