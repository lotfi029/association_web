import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, effect, inject, input, linkedSignal, output, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { mayBeDone, noAnswer, SAFE_TO_REPEAT } from '@core/errors/lost-answer';
import type { RequestKey } from '@core/errors/request-key';
import { number } from '@core/format/format';
import { KitchenLookupsApiService } from '@data/kitchen/kitchen-lookups-api.service';
import { KitchenRunsApiService } from '@data/kitchen/kitchen-runs-api.service';
import type { MoveMealsToWarehouseRequest } from '@data/kitchen/models/kv2.model';
import { AmsButton } from '@ui/button/button';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsLoadError } from '@ui/load-state/load-state';
import { RecordCalls } from '@util/record-calls';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';

/** «نقل إلى مخزن» (out of the kitchen) or «إرجاع للمطبخ» (back into it). */
export type MealMoveWay = 'out' | 'back';

/** What a move asks of a batch. The card of a line names no status: the API then decides what is still in date. */
export interface MovableBatch {
  readonly remaining: number;
  readonly inWarehouse: number;
  readonly status?: string;
}
const movable = (batches: readonly MovableBatch[], way: MealMoveWay) =>
  batches.filter((b) => (way === 'out' ? b.remaining > 0 && (b.status ?? 'Available') === 'Available' : b.inWarehouse > 0));
export const servingsToMove = (batches: readonly MovableBatch[], way: MealMoveWay): number =>
  movable(batches, way).reduce((n, b) => n + (way === 'out' ? b.remaining : b.inWarehouse), 0);

/**
 * Ready meals of a production line, moved to a warehouse or back to the kitchen: a section inside the line's window and the
 * batch's. The API moves the servings of the line, not of one batch, so all its batches count, and the section says so when
 * there is more than one. A refusal keeps what was typed.
 */
@Component({
  selector: 'app-kitchen-meal-move',
  imports: [AmsButton, AmsField, AmsLoadError],
  template: `
    <section class="move" [attr.aria-label]="heading()" [attr.data-testid]="testId()">
      <h3 class="section-h">{{ heading() }}</h3>
      <p class="muted">
        {{ way() === 'out' ? 'المتاح للنقل' : 'في المخازن' }} {{ number(most()) }} حصة
        @if (several()) {
          من كل دفعات البند. تُؤخذ الدفعة الأقرب انتهاءً أولًا.
        }
      </p>
      @if (warehouses.error()) {
        <ams-load-error message="تعذّر تحميل المخازن." (retried)="warehouses.reload()" />
      }
      <div class="fields">
        <ams-field kind="number" label="عدد الحصص" [minValue]="1" [maxValue]="most()" [step]="1" [value]="quantity()" (valueChange)="typed.set($event)" />
        <ams-field kind="select" label="المخزن" emptyLabel="اختر المخزن" [options]="warehouseOptions()" [value]="warehouseId()" (valueChange)="warehouseId.set($event || null)" />
        <ams-field label="ملاحظات (اختياري)" [value]="notes()" (valueChange)="notes.set($event ?? '')" />
      </div>
      @if (refusal(); as why) {
        <p class="refusal" role="alert">{{ why }}</p>
      }
      <div class="foot">
        <ams-button variant="primary" [disabled]="busy()" [attr.data-testid]="testId() + '-save'" (click)="save()">{{ way() === 'out' ? 'تأكيد النقل' : 'تأكيد الإرجاع' }}</ams-button>
        <ams-button variant="secondary" [disabled]="busy()" (click)="closed.emit()">رجوع</ams-button>
      </div>
    </section>
  `,
  styleUrl: './kitchen-records.scss',
  styles: `.move { display: grid; gap: var(--s3); }`,
})
export class KitchenMealMove {
  private readonly api = inject(KitchenRunsApiService);
  private readonly lookups = inject(KitchenLookupsApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly destroyed = inject(DestroyRef);
  protected readonly number = number;

  readonly lineId = input.required<string>();
  readonly way = input.required<MealMoveWay>();
  /** Its one-time number, held by the window that opened it: a read that failed takes this section away for a moment. */
  readonly once = input.required<RequestKey>();
  /** The line's batches. */
  readonly batches = input.required<readonly MovableBatch[]>();
  /** The servings to begin with; none = all there is. */
  readonly servings = input<number | null>(null);
  readonly testId = input('meal-move');
  /** Called after every answer, a refusal too: a lost one may still have been done. It is a function and not an output, because
   * the answer may come when this section is gone and the list still has to be read again. */
  readonly answered = input.required<() => void>();
  /** It was done, or taken back. */
  readonly closed = output<void>();

  protected readonly heading = computed(() => (this.way() === 'out' ? 'نقل وجبات إلى مخزن' : 'إرجاع وجبات للمطبخ'));
  protected readonly most = computed(() => servingsToMove(this.batches(), this.way()));
  protected readonly several = computed(() => movable(this.batches(), this.way()).length > 1);

  // ─── what is typed, for one line and one way ────────────────────────────────────────────────
  private readonly key = computed(() => `${this.lineId()} ${this.way()}`);
  protected readonly typed = linkedSignal<string, number | null | undefined>({ source: this.key, computation: () => undefined });
  protected readonly quantity = computed(() => {
    const typed = this.typed();
    return typed === undefined ? (this.servings() ?? this.most()) : typed;
  });
  protected readonly warehouseId = linkedSignal<string, string | null>({ source: this.key, computation: () => null });
  protected readonly notes = linkedSignal<string, string>({ source: this.key, computation: () => '' });
  protected readonly refusal = linkedSignal<string, string | null>({ source: this.key, computation: () => null });

  protected readonly warehouses = safeRxResource({ params: () => true, stream: () => this.lookups.warehouses('Main') });
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() =>
    (this.warehouses.value() ?? []).filter((w) => w.isActive).map((w) => ({ value: w.id, label: w.nameAr })),
  );

  constructor() {
    // A move with no answer yet is shown as it was sent, also when a read that failed took this section away meanwhile: whatever
    // is left now, the same press is the same request.
    effect(() => {
      const sent = this.once().unanswered() as MoveMealsToWarehouseRequest | null;
      if (!sent) return;
      untracked(() => {
        this.typed.set(sent.quantity);
        this.warehouseId.set(sent.warehouseId);
        this.notes.set(sent.notes ?? '');
        this.refusal.set(SAFE_TO_REPEAT);
      });
    });
  }

  private readonly calls = new RecordCalls(this.key);
  protected readonly busy = this.calls.busy;

  protected async save(): Promise<void> {
    if (this.busy()) return;
    const [lineId, way, quantity, once, answered] = [this.lineId(), this.way(), this.quantity() ?? 0, this.once(), this.answered()];
    const request = { quantity, warehouseId: this.warehouseId() ?? '', notes: this.notes().trim() || null };
    if (!once.repeats(request)) {
      if (quantity < 1 || !Number.isInteger(quantity) || quantity > this.most()) {
        return this.refusal.set(`أدخل عدد حصص صحيحًا من 1 إلى ${number(this.most())}.`);
      }
      if (!request.warehouseId) return this.refusal.set('اختر المخزن.');
    }
    const sent = once.number;
    await this.calls.run(async (here) => {
      this.refusal.set(null);
      try {
        const call = (key: string) => (way === 'out' ? this.api.mealsToWarehouse(lineId, request, key) : this.api.mealsFromWarehouse(lineId, request, key));
        await firstValueFrom(once.send(call, request));
        this.toast.show(way === 'out' ? 'نُقلت الحصص إلى المخزن.' : 'أُرجعت الحصص للمطبخ.', 'success');
        if (here() && !this.destroyed.destroyed) this.closed.emit();
      } catch (e) {
        const lost = noAnswer(e);
        if (lost && (!here() || this.destroyed.destroyed || !once.holds(sent))) {
          return this.toast.show(mayBeDone(way === 'out' ? 'النقل تم' : 'الإرجاع تم'), 'danger');
        }
        if (!here()) return;
        this.refusal.set(lost ? SAFE_TO_REPEAT : e instanceof HttpErrorResponse ? this.errors.refusalFor(e) : 'تعذّر نقل الحصص.');
      }
    });
    answered();
  }
}
