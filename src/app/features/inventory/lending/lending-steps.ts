import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { LendingApiService } from '@data/inventory/lending-api.service';
import type { LendingDetail, ReturnOutcome, UnitCondition } from '@data/inventory/models/lending.model';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsFileDrop } from '@ui/file-drop/file-drop';
import { isolate, todayCairo } from '@util/date';
import { checkedOf } from '@util/dom';
import { ToastBus } from '@util/toast-bus';
import type { LendingStep } from './lending-now';
import { CONDITION_OPTIONS, RETURN_OUTCOME_OPTIONS } from './lending-shared';

/** A form of a loan: the two of a row, and the two of a draft. */
export type LendingForm = LendingStep | 'cancel' | 'handover';

interface ReturnRow {
  readonly itemId: string;
  readonly label: string;
  readonly number: string;
  readonly included: boolean;
  readonly conditionIn: UnitCondition;
  readonly outcome: ReturnOutcome;
  readonly note: string;
}

const PERIOD_CHANGES: readonly FieldOption[] = [
  { value: 'Extend', label: 'تمديد' },
  { value: 'ToOpen', label: 'تحويل إلى مفتوحة حتى الإرجاع' },
  { value: 'SetEndDate', label: 'تحديد تاريخ إرجاع' },
];
const FORMS: Readonly<Record<LendingForm, { readonly title: string; readonly save: string }>> = {
  return: { title: 'استلام مرتجع', save: 'حفظ' },
  period: { title: 'تعديل المدة', save: 'حفظ' },
  cancel: { title: 'إلغاء المسودة', save: 'إلغاء المسودة' },
  handover: { title: 'التسليم', save: 'حفظ' },
};

/**
 * The forms of a loan (association_docs#243 moved them here as they were; #244 replaces them): «استلام مرتجع», «تعديل المدة», «التسليم» with the
 * signed pledge, and «إلغاء المسودة». A row of a list and the loan's own window open the same ones: `start(form, id)` reads the loan, so the
 * form always has its devices as they are now. Every call is `Inventory.Lending.Manage`; the gate is the caller's button.
 */
@Component({
  selector: 'app-lending-steps',
  imports: [AmsDialog, AmsField, AmsFileDrop],
  template: `
    <ams-dialog
      size="md"
      [open]="form() !== null"
      [title]="shown().title"
      [subtitle]="subtitle()"
      [saveLabel]="shown().save"
      [busy]="busy()"
      testId="lnd-form"
      (closed)="form.set(null)"
      (saved)="save()"
    >
      <div class="form">
        @switch (form()) {
          @case ('period') {
            <ams-field label="نوع التعديل" kind="select" [options]="changes()" [value]="change()" (valueChange)="change.set($event || 'Extend')" />
            @if (change() !== 'ToOpen') {
              <ams-field label="تاريخ الإرجاع الجديد" kind="date" [minDate]="today" [value]="newDate()" (valueChange)="newDate.set($event ?? '')" />
            }
            <ams-field label="السبب" kind="textarea" [value]="reason()" (valueChange)="reason.set($event ?? '')" />
          }
          @case ('return') {
            <ams-field label="تاريخ الإرجاع" kind="date" [maxDate]="today" [value]="returnedOn()" (valueChange)="returnedOn.set($event ?? '')" />
            <ams-field label="سلّمه" [value]="returnedBy()" (valueChange)="returnedBy.set($event ?? '')" />
            <ams-field label="مخزن الاستلام" kind="select" [options]="warehouses()" [value]="warehouse()" (valueChange)="warehouse.set($event ?? '')" />
            <div class="devices" data-testid="lnd-return-rows">
              @for (r of devices(); track r.itemId; let i = $index) {
                <fieldset class="device">
                  <legend>
                    <label class="pick"><input type="checkbox" class="ams-checkbox" [checked]="r.included" (change)="set(i, { included: checkedOf($event) })" /> {{ r.label }} <bdi dir="ltr">{{ r.number }}</bdi></label>
                  </legend>
                  @if (r.included) {
                    <ams-field label="الحالة عند الإرجاع" kind="select" [options]="conditions" [value]="r.conditionIn" (valueChange)="setCondition(i, $event)" />
                    <ams-field label="النتيجة" kind="select" [options]="outcomes" [value]="r.outcome" (valueChange)="setOutcome(i, $event)" />
                    <ams-field label="ملاحظة" [value]="r.note" (valueChange)="set(i, { note: $event ?? '' })" />
                  }
                </fieldset>
              }
            </div>
          }
          @case ('cancel') {
            <ams-field label="سبب الإلغاء" kind="textarea" [value]="reason()" (valueChange)="reason.set($event ?? '')" />
          }
          @case ('handover') {
            <p class="hint">بالتسليم تخرج الأجهزة من المخزن وتُسجَّل لدى الأسرة. ارفع الإقرار الموقّع (مطلوب إذا كان الإعداد يطلبه).</p>
            <ams-file-drop label="الإقرار الموقّع (PDF أو صورة)" [allowedExtensions]="pledgeFiles" (fileSelected)="pledge.set($event)" (cleared)="pledge.set(null)" />
          }
        }
        @if (error(); as said) {
          <p class="refusal" role="alert">{{ said }}</p>
        }
      </div>
    </ams-dialog>
  `,
  styles: `
    .form, .devices, .device { display: grid; gap: var(--s3); min-width: 0; }
    .device { margin: 0; padding: var(--s3); border: 1px solid var(--border); border-radius: var(--r-input); }
    .pick { display: inline-flex; align-items: center; gap: var(--s2); min-height: var(--ctl-h-row-auto); font-weight: 700; }
    .hint { margin: 0; color: var(--text-2); }
    .refusal { margin: 0; color: var(--danger); }
  `,
})
export class LendingSteps {
  private readonly api = inject(LendingApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly scope = inject(ScopeStore);

  /** A form was saved: the loan's id. */
  readonly done = output<string>();

  protected readonly checkedOf = checkedOf;
  protected readonly today = todayCairo();
  protected readonly conditions = CONDITION_OPTIONS;
  protected readonly outcomes = RETURN_OUTCOME_OPTIONS;
  protected readonly pledgeFiles = ['.pdf', '.jpg', '.jpeg', '.png'];

  protected readonly form = signal<LendingForm | null>(null);
  private readonly loan = signal<LendingDetail | null>(null);
  protected readonly shown = computed(() => FORMS[this.form() ?? 'return']);
  protected readonly subtitle = computed(() => {
    const l = this.loan()?.lending;
    // The number first: at the start of the line it is never broken in two.
    return l ? `${isolate(l.number)} · ${l.familyNameAr ?? '—'}` : null;
  });
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  // ─── what is typed ────────────────────────────────────────────────────────────────────────
  protected readonly change = signal('Extend');
  protected readonly newDate = signal('');
  protected readonly reason = signal('');
  protected readonly returnedOn = signal('');
  protected readonly returnedBy = signal('');
  protected readonly warehouse = signal('');
  protected readonly devices = signal<readonly ReturnRow[]>([]);
  protected readonly pledge = signal<File | null>(null);

  /** Only the changes the API takes for this loan: a date is extended or dropped, an open loan is given one. */
  protected readonly changes = computed(() => {
    const open = this.loan()?.lending.periodType === 'Open';
    return PERIOD_CHANGES.filter((c) => (c.value === 'SetEndDate') === open);
  });
  protected readonly warehouses = computed<readonly FieldOption[]>(() =>
    this.scope
      .warehouseScope()
      .warehouses.filter((w) => w.isActive && !w.isKitchenStore && this.scope.canOperateWarehouse(w.id))
      .map((w) => ({ value: w.id, label: w.nameAr })),
  );

  constructor() {
    this.scope.ensureWarehouseScopeLoaded();
  }

  private asked = 0;

  /** Opens `form` for the loan, read now. The last press wins. */
  async start(form: LendingForm, id: string): Promise<void> {
    const mine = ++this.asked;
    try {
      const loan = await firstValueFrom(this.api.lending(id));
      if (mine !== this.asked) return;
      this.fill(loan);
      this.form.set(form);
    } catch (e) {
      if (mine === this.asked) this.errors.toastFor(e as HttpErrorResponse);
    }
  }

  private fill(loan: LendingDetail): void {
    const { lending, items } = loan;
    this.loan.set(loan);
    this.error.set(null);
    this.reason.set('');
    this.pledge.set(null);
    this.newDate.set('');
    this.change.set(lending.periodType === 'Open' ? 'SetEndDate' : 'Extend');
    this.returnedOn.set(todayCairo());
    this.returnedBy.set(lending.receiverName);
    this.warehouse.set(lending.warehouseId);
    this.devices.set(
      items
        .filter((i) => i.isOpen)
        .map((i) => ({ itemId: i.id, label: i.productNameAr, number: i.unitNumber, included: true, conditionIn: i.conditionOut, outcome: 'ToStock', note: '' })),
    );
  }

  protected set(index: number, patch: Partial<ReturnRow>): void {
    this.devices.update((rows) => rows.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  }
  protected setCondition(index: number, value: string | null): void {
    if (value) this.set(index, { conditionIn: value as UnitCondition });
  }
  protected setOutcome(index: number, value: string | null): void {
    if (value) this.set(index, { outcome: value as ReturnOutcome });
  }

  /** Sends the form; what it says when it was done. */
  private async send(form: LendingForm, id: string): Promise<string> {
    switch (form) {
      case 'period':
        await firstValueFrom(this.api.changePeriod(id, this.change(), this.change() === 'ToOpen' ? null : this.newDate() || null, this.reason()));
        return 'عُدّلت المدة';
      case 'cancel':
        await firstValueFrom(this.api.cancel(id, this.reason()));
        return 'أُلغيت المسودة';
      case 'handover': {
        const pledge = this.pledge();
        if (pledge) await firstValueFrom(this.api.uploadPledge(id, pledge));
        await firstValueFrom(this.api.handOver(id, null));
        return 'تم التسليم';
      }
      case 'return': {
        const made = await firstValueFrom(
          this.api.recordReturn(id, {
            returnedOn: this.returnedOn(),
            returnedByName: this.returnedBy(),
            warehouseId: this.warehouse(),
            notes: null,
            lines: this.devices()
              .filter((r) => r.included)
              .map((r) => ({ lendingItemId: r.itemId, conditionIn: r.conditionIn, outcome: r.outcome, note: r.note || null })),
          }),
        );
        const taken = `استُلم المرتجع ${isolate(made.number)}`;
        return made.retirementNumber ? `${taken} وأُنشئ طلب التكهين ${isolate(made.retirementNumber)}` : taken;
      }
    }
  }

  protected async save(): Promise<void> {
    const form = this.form();
    const id = this.loan()?.lending.id;
    if (!form || !id || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      this.toast.show(await this.send(form, id), 'success');
      this.form.set(null);
      this.done.emit(id);
    } catch (e) {
      this.error.set(this.errors.refusalFor(e as HttpErrorResponse));
    } finally {
      this.busy.set(false);
    }
  }
}
