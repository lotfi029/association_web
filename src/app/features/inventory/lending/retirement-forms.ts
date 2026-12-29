import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { LendingApiService } from '@data/inventory/lending-api.service';
import type { RetirementSummary } from '@data/inventory/models/lending.model';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField } from '@ui/field/field';
import { isolate } from '@util/date';
import { ToastBus } from '@util/toast-bus';
import { DISPOSAL_OPTIONS } from './lending-shared';
import { requestItems, type RetirementForm } from './retirement-rules';

/**
 * The two forms of a retirement request (association_docs#245), for a row of the list and for its window: «تكهين» carries it out in one step
 * (NOAPP), «إلغاء الطلب» gives the devices back. Both are `Inventory.Retirement.Request`; the gate is the caller's button.
 */
@Component({
  selector: 'app-retirement-forms',
  imports: [AmsDialog, AmsField],
  template: `
    <ams-dialog
      [open]="form() !== null"
      [title]="label()"
      [subtitle]="subtitle()"
      [saveLabel]="label()"
      cancelLabel="رجوع"
      [danger]="form() === 'cancel'"
      [busy]="busy()"
      [dirty]="!!note()"
      testId="rtr-form"
      (closed)="form.set(null)"
      (saved)="save()"
    >
      <div class="form">
        @if (form() === 'cancel') {
          <p class="say">تعود الأجهزة كما كانت قبل الطلب، ويبقى الطلب في السجل.</p>
        } @else {
          <p class="say">يخرج من المخزون نهائيًا، ولا يعود إلى الإعارة: <strong>{{ items() }}</strong></p>
          <ams-field label="طريقة التصرف (اختياري)" kind="select" emptyLabel="بلا تحديد" [optional]="true" [options]="disposals" [value]="disposal()" (valueChange)="disposal.set($event ?? '')" />
          <ams-field label="ملاحظة (اختياري)" kind="textarea" [value]="note()" (valueChange)="note.set($event ?? '')" />
        }
        @if (error(); as said) {
          <p class="refusal" role="alert">{{ said }}</p>
        }
      </div>
    </ams-dialog>
  `,
  styles: `
    .form { display: grid; gap: var(--s3); min-width: 0; }
    .say { margin: 0; overflow-wrap: anywhere; }
    .refusal { margin: 0; color: var(--danger); }
  `,
})
export class RetirementForms {
  private readonly api = inject(LendingApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  /** A form was saved. */
  readonly done = output<void>();

  protected readonly disposals = DISPOSAL_OPTIONS;
  protected readonly form = signal<RetirementForm | null>(null);
  private readonly request = signal<RetirementSummary | null>(null);
  protected readonly label = computed(() => (this.form() === 'cancel' ? 'إلغاء الطلب' : 'تكهين'));
  protected readonly subtitle = computed(() => {
    const r = this.request();
    return r ? `طلب ${isolate(r.number)}` : null;
  });
  protected readonly items = computed(() => {
    const r = this.request();
    return r ? requestItems(r) : '';
  });
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly disposal = signal('');
  protected readonly note = signal('');

  start(form: RetirementForm, request: RetirementSummary): void {
    this.request.set(request);
    this.error.set(null);
    this.disposal.set(request.disposalMethod ?? '');
    this.note.set('');
    this.form.set(form);
  }

  protected async save(): Promise<void> {
    const form = this.form();
    const id = this.request()?.id;
    if (!form || !id || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(form === 'cancel' ? this.api.cancelRetirement(id) : this.api.approveRetirement(id, this.note().trim() || null, this.disposal() || null));
      this.toast.show(form === 'cancel' ? 'أُلغي الطلب' : 'تم التكهين', 'success');
      this.form.set(null);
      this.done.emit();
    } catch (e) {
      this.error.set(this.errors.refusalFor(e as HttpErrorResponse));
    } finally {
      this.busy.set(false);
    }
  }
}
