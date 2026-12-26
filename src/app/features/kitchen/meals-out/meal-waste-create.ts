import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { noAnswer, SAFE_TO_REPEAT } from '@core/errors/lost-answer';
import { RequestKey, savedBefore } from '@core/errors/request-key';
import { number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenMealsOutApiService } from '@data/kitchen/kitchen-meals-out-api.service';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsLoadError } from '@ui/load-state/load-state';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsUseBy } from '@ui/use-by/use-by';
import { enumLabel } from '@util/enum-labels';
import { safeRxResource } from '@util/safe-resource';

export const WASTE_REASONS: readonly FieldOption[] = ['Expired', 'Spoiled', 'Leftover', 'Other'].map((value) => ({ value, label: enumLabel('mealWasteReason', value) }));

/**
 * The window of new waste (association_docs#99): the batch, the servings and the reason, never more than the batch has left.
 * An expired batch may be chosen too: waste is what becomes of it. `start` opens it, with a batch already chosen.
 */
@Component({
  selector: 'app-meal-waste-create',
  imports: [AmsField, AmsLoadError, AmsQuickCreate, AmsUseBy],
  template: `
    <ams-quick-create [(open)]="open" title="هدر وجبات" formKey="meal-waste" testId="meal-waste-create" saveLabel="حفظ الهدر" [busy]="busy()" [dirty]="touched()" (saved)="save()">
      @if (!seesBatches()) {
        <p class="note note--danger">تسجيل الهدر يبدأ باختيار الدفعة، ورؤية الدفعات تحتاج صلاحية «عرض مخزون المطبخ».</p>
      } @else if (batches.error()) {
        <ams-load-error message="تعذّر تحميل الدفعات." (retried)="batches.reload()" />
      } @else if (gone()) {
        <p class="note note--danger" role="alert">لم يبقَ شيء في الدفعة التي اخترتها. اختر دفعة أخرى.</p>
      } @else if (batches.hasValue() && !options().length) {
        <p class="note">لا توجد دفعة بقيت فيها حصص.</p>
      }
      <ams-field label="الدفعة" kind="select" [options]="options()" [value]="batchId()" (valueChange)="edit(batchId, $event)" />
      @if (chosen(); as b) {
        <p class="note note--accent" data-testid="meal-waste-batch">بقي {{ number(b.remaining) }} حصة <ams-use-by [useBy]="b.useByUtc" /></p>
      }
      <div class="fields">
        <ams-field label="عدد الحصص" kind="number" [minValue]="1" [maxValue]="chosen()?.remaining ?? null" [step]="1" [value]="quantity()" (valueChange)="setQuantity($event)" />
        <ams-field label="السبب" kind="select" [options]="reasons" [value]="reason()" (valueChange)="edit(reason, $event)" />
      </div>
      <div qcDetails>
        <ams-field kind="textarea" label="ملاحظات" [value]="notes()" (valueChange)="edit(notes, $event)" />
      </div>
      @if (error(); as e) {
        <p class="refusal" role="alert">{{ e }}</p>
      }
    </ams-quick-create>
  `,
  styleUrl: '../shared/kitchen-records.scss',
})
export class MealWasteCreate {
  private readonly api = inject(KitchenMealsOutApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly permissions = inject(PermissionService);

  readonly saved = output<void>();
  /** No answer came about the waste, or it was saved before: it may be in the list now. */
  readonly unsure = output<void>();
  private readonly destroyed = inject(DestroyRef);

  protected readonly reasons = WASTE_REASONS;
  protected readonly number = number;
  protected readonly seesBatches = computed(() => this.permissions.has(KitchenPermissions.Stock.View));

  private readonly once = new RequestKey();
  protected readonly open = signal(false);
  protected readonly busy = signal(false);
  protected readonly touched = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly batchId = signal('');
  protected readonly quantity = signal<number | null>(null);
  protected readonly reason = signal('');
  protected readonly notes = signal('');

  protected readonly batches = safeRxResource({
    params: () => (this.open() && this.seesBatches() ? {} : undefined),
    stream: () => this.api.batches(),
  });
  /** What still has servings, the one that expires (or expired) first on top. */
  private readonly left = computed(() =>
    (this.batches.hasValue() ? this.batches.value() : []).filter((b) => b.remaining > 0).sort((a, b) => a.useByUtc.localeCompare(b.useByUtc)),
  );
  protected readonly options = computed<readonly FieldOption[]>(() =>
    this.left().map((b) => ({ value: b.id, label: [b.mealNameAr ?? '—', b.number, `بقي ${number(b.remaining)}`, ...(b.status === 'Expired' ? ['منتهية'] : [])].join(' · ') })),
  );
  protected readonly chosen = computed(() => this.left().find((b) => b.id === this.batchId()) ?? null);
  /** The batch the window was opened from has nothing left. */
  protected readonly gone = computed(() => !!this.batchId() && this.batches.hasValue() && !this.chosen());

  /** Opens the window empty, or with a batch already chosen. */
  start(batchId: string | null = null): void {
    this.once.renew();
    this.batchId.set(batchId ?? '');
    this.quantity.set(null);
    this.reason.set('');
    this.notes.set('');
    this.error.set(null);
    this.touched.set(false);
    this.open.set(true);
  }

  protected edit(target: { set(value: string): void }, value: string | null): void {
    target.set(value ?? '');
    this.touched.set(true);
  }

  protected setQuantity(value: number | null): void {
    this.quantity.set(value);
    this.touched.set(true);
  }

  /** What is still missing or wrong, in words; null when the waste can be sent. */
  private missing(): string | null {
    const batch = this.chosen();
    const quantity = this.quantity();
    if (!batch) return 'اختر الدفعة.';
    if (quantity === null || !Number.isInteger(quantity) || quantity < 1) return 'أدخل عدد الحصص، عددًا صحيحًا أكبر من صفر.';
    if (quantity > batch.remaining) return `بقي في الدفعة ${number(batch.remaining)} حصة فقط.`;
    return this.reason() ? null : 'اختر السبب.';
  }

  protected async save(): Promise<void> {
    const request = { mealBatchId: this.batchId(), quantity: this.quantity() ?? 0, reason: this.reason(), notes: this.notes().trim() || null, lineId: null };
    const missing = this.once.repeats(request) ? null : this.missing();
    this.error.set(missing);
    if (missing || this.busy()) return;
    this.busy.set(true);
    try {
      await firstValueFrom(this.once.send((key) => this.api.createWaste(request, key), request));
      this.open.set(false);
      this.saved.emit();
    } catch (e) {
      this.error.set(noAnswer(e) ? SAFE_TO_REPEAT : e instanceof HttpErrorResponse ? this.errors.refusalFor(e) : 'تعذّر تسجيل الهدر.');
      if ((noAnswer(e) || savedBefore(e)) && !this.destroyed.destroyed) this.unsure.emit();
      // Someone else may have taken from the batch: show what is left now.
      this.batches.reload();
    } finally {
      this.busy.set(false);
    }
  }
}
