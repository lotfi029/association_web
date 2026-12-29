import { HttpErrorResponse } from '@angular/common/http';
import { afterNextRender, Component, computed, ElementRef, inject, Injector, output, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { mayBeDone, noAnswer } from '@core/errors/lost-answer';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { LendingApiService } from '@data/inventory/lending-api.service';
import type { LendingDetail, ReturnOutcome, UnitCondition } from '@data/inventory/models/lending.model';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField } from '@ui/field/field';
import { AmsSegmented, type SegmentOption } from '@ui/segmented/segmented';
import { addDays, formatDateOnly, isolate, todayCairo } from '@util/date';
import { checkedOf, showFirstProblem } from '@util/dom';
import { enumLabel } from '@util/enum-labels';
import { safeRxResource } from '@util/safe-resource';
import { type ToastAction, ToastBus } from '@util/toast-bus';
import { dueText, type LendingStep } from './lending-now';
import { extendsTo } from './lending-rules';
import { CONDITION_OPTIONS, lendingWarehouses, RETURN_OUTCOME_OPTIONS } from './lending-shared';
import { PledgeField } from './pledge-field';

/** A form of a loan: the two of a row, and the two of a draft. */
export type LendingForm = LendingStep | 'cancel' | 'handover';

interface ReturnRow {
  readonly itemId: string;
  readonly label: string;
  readonly number: string;
  readonly included: boolean;
  /** How it was when it left, in words. */
  readonly conditionOut: string;
  readonly conditionIn: UnitCondition;
  readonly outcome: ReturnOutcome;
  readonly note: string;
}

/** A sentence for each field that is not filled right. */
type Missing = Readonly<Record<string, string>>;

/** The button of «تعديل المدة» names what it does. */
const PERIOD_SAVE: Readonly<Record<string, string>> = { Extend: 'تمديد', ToOpen: 'تحويل إلى مفتوحة', SetEndDate: 'تحديد الموعد' };
const FORMS: Readonly<Record<Exclude<LendingForm, 'period'>, { readonly title: string; readonly save: string }>> = {
  return: { title: 'إرجاع الأجهزة', save: 'إرجاع' },
  cancel: { title: 'إلغاء المسودة', save: 'إلغاء المسودة' },
  handover: { title: 'تسليم الأجهزة', save: 'تسليم' },
};

/**
 * The steps of a loan, each in one window (association_docs#244): «إرجاع» of all its devices or some, each with its condition; «تمديد»; «تسليم» of
 * a draft with the signed pledge; and «إلغاء المسودة». A row of a list and the loan's own window open the same ones: `start(form, id)` reads the
 * loan, so the form always has its devices as they are now. Every call is `Inventory.Lending.Manage`; the gate is the caller's button.
 */
@Component({
  selector: 'app-lending-steps',
  imports: [AmsDialog, AmsField, AmsSegmented, PledgeField],
  template: `
    <ams-dialog
      size="md"
      [open]="form() !== null"
      [title]="shown().title"
      [subtitle]="subtitle()"
      [saveLabel]="shown().save"
      [busy]="busy()"
      [fullOnPhone]="form() === 'return'"
      testId="lnd-form"
      (closed)="form.set(null)"
      (saved)="save()"
    >
      <div class="form">
        @switch (form()) {
          @case ('period') {
            @if (loan()?.lending; as l) {
              <p class="hint">الموعد الحالي: {{ l.expectedReturnDate ? formatDateOnly(l.expectedReturnDate) : 'مفتوحة حتى الإرجاع' }}@if (l.expectedReturnDate) {، {{ dueText(l, today) }}}</p>
            }
            @if (change() !== 'SetEndDate') {
              <ams-segmented label="التعديل" [options]="changes" [value]="change()" (valueChange)="change.set($event)" />
            }
            @if (change() !== 'ToOpen') {
              <ams-field label="الموعد الجديد" kind="date" [minDate]="earliest()" [error]="missing()['date'] ?? null" [value]="newDate()" (valueChange)="newDate.set($event ?? '')" />
            }
            <ams-field label="السبب" [maxChars]="500" [error]="missing()['reason'] ?? null" [value]="reason()" (valueChange)="typedReason.set($event ?? '')" />
          }
          @case ('return') {
            <div class="devices" data-testid="lnd-return-rows">
              @for (r of devices(); track r.itemId; let i = $index) {
                <fieldset class="device">
                  <label class="pick">
                    <input type="checkbox" [checked]="r.included" (change)="set(i, { included: checkedOf($event) })" />
                    <span><strong>{{ r.label }}</strong><span class="under"><bdi dir="ltr">{{ r.number }}</bdi> · {{ r.included ? 'سُلِّم بحالة: ' + r.conditionOut : 'يبقى لدى الأسرة' }}</span></span>
                  </label>
                  @if (r.included) {
                    <div class="pair">
                      <ams-field label="الحالة عند الإرجاع" kind="select" [options]="conditions" [value]="r.conditionIn" (valueChange)="setCondition(i, $event)" />
                      <ams-field label="إلى أين" kind="select" [options]="outcomes" [value]="r.outcome" (valueChange)="setOutcome(i, $event)" />
                    </div>
                    <ams-field label="ملاحظة (اختياري)" [maxChars]="500" [value]="r.note" (valueChange)="set(i, { note: $event ?? '' })" />
                  }
                </fieldset>
              }
            </div>
            @if (missing()['devices']; as said) {
              <p class="refusal" role="alert">{{ said }}</p>
            }
            @if (retires()) {
              <p class="note">يُنشأ طلب تكهين من نفسه لكل ما اخترت له «للتكهين» أو «مفقود».</p>
            }
            <ams-field label="اسم من أعاد الأجهزة" [maxChars]="150" [error]="missing()['by'] ?? null" [value]="returnedBy()" (valueChange)="returnedBy.set($event ?? '')" />
            <div class="pair">
              <ams-field label="إلى مخزن" kind="select" [error]="missing()['warehouse'] ?? null" [options]="warehouses()" [value]="warehouse()" (valueChange)="pickedWarehouse.set($event)" />
              <ams-field label="تاريخ الإرجاع" kind="date" [minDate]="loan()?.lending?.lentOn ?? null" [maxDate]="today" [error]="missing()['on'] ?? null" [value]="returnedOn()" (valueChange)="returnedOn.set($event ?? '')" />
            </div>
          }
          @case ('cancel') {
            <ams-field label="سبب الإلغاء" kind="textarea" [maxChars]="500" [error]="missing()['reason'] ?? null" [value]="reason()" (valueChange)="typedReason.set($event ?? '')" />
          }
          @case ('handover') {
            <p class="hint">تخرج الأجهزة من المخزن وتُسجَّل لدى الأسرة.</p>
            <app-pledge-field [attached]="!!loan()?.pledgeAttachmentId" [required]="pledgeRequired()" [error]="pledge() ? null : (missing()['pledge'] ?? null)" (picked)="pledge.set($event)" />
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
    /* The whole line ticks the device. */
    .pick { display: flex; align-items: center; gap: var(--s3); min-height: var(--ctl-h-touch); cursor: pointer; overflow-wrap: anywhere; }
    .pick input { flex: none; width: 18px; height: 18px; margin: 0; accent-color: var(--accent); }
    .pair { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: var(--s3); }
    .under { display: block; color: var(--text-3); font-size: var(--fs-sm); }
    .note { margin: 0; padding: var(--s3) var(--s4); border: 1px solid var(--warning-bd); border-radius: var(--r-btn); background: var(--warning-bg); color: var(--warning); }
    .hint { margin: 0; color: var(--text-2); }
    .refusal { margin: 0; color: var(--danger); }
  `,
})
export class LendingSteps {
  private readonly api = inject(LendingApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly permissions = inject(PermissionService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastBus);
  private readonly scope = inject(ScopeStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  /** A form was saved: the loan's id. */
  readonly done = output<string>();

  protected readonly checkedOf = checkedOf;
  protected readonly today = todayCairo();
  protected readonly conditions = CONDITION_OPTIONS;
  protected readonly outcomes = RETURN_OUTCOME_OPTIONS;

  protected readonly form = signal<LendingForm | null>(null);
  protected readonly dueText = dueText;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly loan = signal<LendingDetail | null>(null);
  protected readonly shown = computed(() => {
    const form = this.form() ?? 'return';
    return form === 'period' ? { title: 'تعديل المدة', save: PERIOD_SAVE[this.change()] ?? '' } : FORMS[form];
  });
  protected readonly subtitle = computed(() => {
    const l = this.loan()?.lending;
    // The number first: at the start of the line it is never broken in two.
    return l ? `${isolate(l.number)} · ${l.familyNameAr ?? '—'}` : null;
  });
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly missing = signal<Missing>({});

  // ─── what is typed ────────────────────────────────────────────────────────────────────────
  protected readonly change = signal('Extend');
  protected readonly newDate = signal('');
  protected readonly typedReason = signal<string | null>(null);
  /** The server keeps a reason with every change; the usual one is filled, so that the usual «تمديد» needs no typing. */
  protected readonly reason = computed(() => this.typedReason() ?? (this.form() === 'period' && this.change() === 'Extend' ? 'تمديد الإعارة' : ''));
  protected readonly returnedOn = signal('');
  protected readonly returnedBy = signal('');
  protected readonly pickedWarehouse = signal<string | null>(null);
  /** The loan's own warehouse, unless this person does not work in it: they choose then. */
  protected readonly warehouse = computed(() => {
    const id = this.pickedWarehouse() ?? this.loan()?.lending.warehouseId ?? '';
    return this.warehouses().some((w) => w.value === id) ? id : '';
  });
  protected readonly devices = signal<readonly ReturnRow[]>([]);
  /** The server opens one retirement request for these. */
  protected readonly retires = computed(() => this.devices().some((r) => r.included && (r.outcome === 'ToRetirement' || r.outcome === 'Lost')));
  protected readonly pledge = signal<File | null>(null);
  /** Read when a draft is handed over: whether the setting asks for the pledge. Not known = not said here; the server refuses in its own words. */
  private readonly asks = safeRxResource({
    params: () => (this.form() === 'handover' ? this.loan()?.items.map((i) => i.productId) : undefined),
    stream: ({ params }) => this.api.periodDefault(params),
  });
  protected readonly pledgeRequired = computed(() => !!this.asks.value()?.pledgeRequired && !this.loan()?.lending.isHistorical);

  /** A loan with a date is extended or left open; an open one is only given a date (`SetEndDate`). */
  protected readonly changes: readonly SegmentOption[] = ['Extend', 'ToOpen'].map((value) => ({ value, label: enumLabel('periodChangeType', value) }));
  /** The first day the new date can be: after the date it replaces, and never before today. */
  protected readonly earliest = computed(() => {
    const due = this.loan()?.lending.expectedReturnDate;
    return due && due >= this.today ? addDays(due, 1) : this.today;
  });
  protected readonly warehouses = computed(() => lendingWarehouses(this.scope));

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
    this.missing.set({});
    this.typedReason.set(null);
    this.pledge.set(null);
    this.newDate.set(lending.expectedReturnDate ? extendsTo(lending.expectedReturnDate, this.today) : '');
    this.change.set(lending.periodType === 'Open' ? 'SetEndDate' : 'Extend');
    this.returnedOn.set(todayCairo());
    this.returnedBy.set(lending.receiverName);
    this.pickedWarehouse.set(null);
    this.devices.set(
      items
        .filter((i) => i.isOpen)
        .map((i) => ({ itemId: i.id, label: i.productNameAr, number: i.unitNumber, included: true, conditionOut: i.conditionOutAr, conditionIn: i.conditionOut, outcome: 'ToStock', note: '' })),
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

  /** What is still missing, by its field. */
  private check(form: LendingForm): Missing {
    const missing: Record<string, string> = {};
    if (form === 'period') {
      if (this.change() !== 'ToOpen' && !this.newDate()) missing['date'] = `اكتب موعدًا لا يسبق ${formatDateOnly(this.earliest())}.`;
      if (!this.reason().trim()) missing['reason'] = 'اكتب السبب.';
    }
    if (form === 'cancel' && !this.reason().trim()) missing['reason'] = 'اكتب سبب الإلغاء.';
    if (form === 'handover' && this.pledgeRequired() && !this.loan()?.pledgeAttachmentId && !this.pledge()) missing['pledge'] = 'ارفع الإقرار الموقّع قبل التسليم.';
    if (form === 'return') {
      if (!this.devices().some((r) => r.included)) missing['devices'] = 'حدد جهازًا واحدًا على الأقل.';
      if (!this.returnedBy().trim()) missing['by'] = 'اكتب اسم من أعاد الأجهزة.';
      if (!this.warehouse()) missing['warehouse'] = 'اختر المخزن.';
      if (!this.returnedOn()) missing['on'] = 'اكتب تاريخ الإرجاع.';
    }
    return missing;
  }

  /** Sends the form; what it says when it was done. */
  private async send(form: LendingForm, id: string): Promise<{ readonly text: string; readonly action?: ToastAction }> {
    switch (form) {
      case 'period':
        await firstValueFrom(this.api.changePeriod(id, this.change(), this.change() === 'ToOpen' ? null : this.newDate() || null, this.reason()));
        return { text: 'عُدّلت المدة' };
      case 'cancel':
        await firstValueFrom(this.api.cancel(id, this.reason()));
        return { text: 'أُلغيت المسودة' };
      case 'handover': {
        const pledge = this.pledge();
        if (pledge) {
          const { id: pledgeAttachmentId } = await firstValueFrom(this.api.uploadPledge(id, pledge));
          // It is on the loan now: a hand-over refused after this is tried again without sending it twice.
          this.loan.update((l) => l && { ...l, pledgeAttachmentId });
          this.pledge.set(null);
        }
        await firstValueFrom(this.api.handOver(id, null));
        return { text: 'سُلِّمت الأجهزة' };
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
        const taken = `سُجِّل الإرجاع ${isolate(made.number)}`;
        const { retirementRequestId: open, retirementNumber } = made;
        if (!open || !retirementNumber) return { text: taken };
        return {
          text: `${taken}، ونشأ طلب التكهين ${isolate(retirementNumber)}`,
          action: this.permissions.has(InventoryPermissions.Retirement.Request)
            ? { label: 'فتح الطلب', run: () => void this.router.navigate(['/inventory/lending'], { queryParams: { tab: 'retirement', open } }) }
            : undefined,
        };
      }
    }
  }

  protected async save(): Promise<void> {
    const form = this.form();
    const id = this.loan()?.lending.id;
    if (!form || !id || this.busy()) return;
    this.error.set(null);
    this.missing.set(this.check(form));
    if (!Object.keys(this.missing()).length) {
      this.busy.set(true);
      try {
        const { text, action } = await this.send(form, id);
        this.toast.show(text, 'success', action);
        this.form.set(null);
        this.done.emit(id);
        return;
      } catch (e) {
        this.error.set(noAnswer(e) ? mayBeDone('الإجراء تم') : this.errors.refusalFor(e as HttpErrorResponse));
      } finally {
        this.busy.set(false);
      }
    }
    afterNextRender({ read: () => showFirstProblem(this.host.nativeElement) }, { injector: this.injector });
  }
}
