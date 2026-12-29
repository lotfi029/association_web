import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { LendingApiService } from '@data/inventory/lending-api.service';
import type { LendingDetail, ReturnLineInput } from '@data/inventory/models/lending.model';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsLoading } from '@ui/load-state/load-state';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, type FieldOption } from '@ui/field/field';
import { todayCairo } from '@util/date';
import { enumOptions } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';

type DeviceRow = ReturnLineInput & { readonly label: string; readonly included: boolean };

/**
 * «استلام» from a lending need (association_docs #16): the lending's own return (`…/lendings/{id}/returns`) - the warehouse,
 * who brought the devices back, the date, and each device's condition and what happens to it. A device left out stays with
 * the family.
 */
@Component({
  selector: 'app-need-return',
  imports: [AmsLoading, AmsDialog, AmsField],
  template: `
    <ams-dialog [open]="lendingId() !== null" (closed)="close()" title="استلام الأجهزة" saveLabel="استلام" [showSave]="detail() !== null" [busy]="busy()" size="md" testId="need-return" (saved)="save()">
      @if (detail(); as d) {
        <div class="ret">
          <p>الإعارة <bdi dir="ltr">{{ d.lending.number }}</bdi></p>
          <div class="ret-grid">
            <ams-field label="مخزن الاستلام" kind="select" [options]="warehouses()" [disabled]="busy()" [value]="warehouseId()" (valueChange)="warehouseId.set(text($event))" data-testid="return-warehouse" />
            <ams-field label="سلّمه" [disabled]="busy()" [value]="returnedBy()" (valueChange)="returnedBy.set(text($event))" data-testid="return-by" />
            <ams-field label="تاريخ الاستلام" kind="date" [maxDate]="today" [disabled]="busy()" [value]="returnedOn()" (valueChange)="returnedOn.set(text($event))" data-testid="return-date" />
          </div>
          @for (r of rows(); track r.lendingItemId; let i = $index) {
            <fieldset class="ret-device" [attr.data-testid]="'return-device-' + i">
              <legend>
                <label><input type="checkbox" [disabled]="busy()" [checked]="r.included" (change)="toggle(i)" /> {{ r.label }}</label>
              </legend>
              @if (r.included) {
                <div class="ret-grid">
                  <ams-field label="الحالة عند الاستلام" kind="select" [options]="conditions" [disabled]="busy()" [value]="r.conditionIn" (valueChange)="set(i, 'conditionIn', $event)" />
                  <ams-field label="النتيجة" kind="select" [options]="outcomes" [disabled]="busy()" [value]="r.outcome" (valueChange)="set(i, 'outcome', $event)" />
                  <ams-field label="ملاحظة" [optional]="true" [disabled]="busy()" [value]="r.note ?? ''" (valueChange)="set(i, 'note', $event)" />
                </div>
              } @else {
                <small class="muted">يبقى لدى المستفيد.</small>
              }
            </fieldset>
          }
        </div>
      } @else if (!error()) {
        <ams-loading [compact]="true" />
      }
      @if (error(); as e) {
        <p class="inline-error" role="alert" data-testid="return-error">{{ e }}</p>
      }
    </ams-dialog>
  `,
  styles: `
    .ret {
      display: grid;
      gap: var(--s3);
    }
    .ret p {
      margin: 0;
    }
    .ret-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
      gap: var(--s3);
    }
    .ret-device {
      min-width: 0;
      margin: 0;
      padding: var(--s3);
      border: 1px solid var(--border);
      border-radius: var(--r-input);
    }
  `,
  host: { style: 'display: contents' },
})
export class NeedReturn {
  private readonly api = inject(LendingApiService);
  private readonly scope = inject(ScopeStore);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  readonly done = output<void>();

  protected readonly today = todayCairo();
  protected readonly conditions: readonly FieldOption[] = enumOptions('unitCondition');
  protected readonly outcomes: readonly FieldOption[] = enumOptions('returnOutcome');
  protected readonly lendingId = signal<string | null>(null);
  protected readonly detail = signal<LendingDetail | null>(null);
  protected readonly rows = signal<readonly DeviceRow[]>([]);
  protected readonly warehouseId = signal('');
  protected readonly returnedBy = signal('');
  protected readonly returnedOn = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly warehouses = computed<readonly FieldOption[]>(() =>
    this.scope
      .warehouseScope()
      .warehouses.filter((w) => w.isActive && !w.isKitchenStore && this.scope.canOperateWarehouse(w.id))
      .map((w) => ({ value: w.id, label: w.nameAr })),
  );

  async open(lendingId: string): Promise<void> {
    this.lendingId.set(lendingId);
    this.detail.set(null);
    this.error.set(null);
    this.scope.ensureWarehouseScopeLoaded(); // the shell loads it only inside Inventory
    try {
      const d = await firstValueFrom(this.api.lending(lendingId));
      if (this.lendingId() !== lendingId) return;
      this.returnedOn.set(this.today);
      this.returnedBy.set(d.lending.receiverName);
      this.warehouseId.set(d.lending.warehouseId);
      this.rows.set(
        d.items
          .filter((i) => i.isOpen)
          .map((i) => ({ lendingItemId: i.id, label: `${i.productNameAr} ${i.unitNumber}`, included: true, conditionIn: i.conditionOut, outcome: 'ToStock', note: null })),
      );
      this.detail.set(d);
    } catch (e: unknown) {
      this.error.set(this.message(e));
    }
  }

  protected close(): void {
    if (!this.busy()) this.lendingId.set(null);
  }
  protected text(v: string | number | null): string {
    return String(v ?? '');
  }
  protected toggle(i: number): void {
    this.rows.update((rows) => rows.map((r, k) => (k === i ? { ...r, included: !r.included } : r)));
  }
  protected set(i: number, key: 'conditionIn' | 'outcome' | 'note', v: string | number | null): void {
    this.rows.update((rows) => rows.map((r, k) => (k === i ? ({ ...r, [key]: v } as DeviceRow) : r)));
  }

  protected async save(): Promise<void> {
    const id = this.lendingId();
    if (!id || this.busy()) return;
    const lines = this.rows()
      .filter((r) => r.included)
      .map((r) => ({ lendingItemId: r.lendingItemId, conditionIn: r.conditionIn, outcome: r.outcome, note: r.note?.trim() || null }));
    // The lending's own warehouse may be one this user can't work in: it isn't in the list, so it isn't chosen.
    const warehouse = this.warehouses().some((w) => w.value === this.warehouseId());
    if (!lines.length || !warehouse || !this.returnedBy().trim() || !this.returnedOn()) {
      this.error.set('اختر جهازًا واحدًا على الأقل، وأكمل المخزن ومن سلّمه والتاريخ.');
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const r = await firstValueFrom(
        this.api.recordReturn(id, { returnedOn: this.returnedOn(), returnedByName: this.returnedBy().trim(), warehouseId: this.warehouseId(), notes: null, lines }),
      );
      this.toast.show(r.retirementNumber ? `تم الاستلام ${r.number} وأُنشئ طلب التكهين ${r.retirementNumber}.` : `تم الاستلام ${r.number}.`, 'success');
      this.lendingId.set(null);
      this.done.emit();
    } catch (e: unknown) {
      this.error.set(this.message(e));
    } finally {
      this.busy.set(false);
    }
  }

  private message(e: unknown): string {
    return e instanceof HttpErrorResponse ? this.errorDisplay.messageFor(e) : 'حدث خطأ.';
  }
}
