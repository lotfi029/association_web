import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
} from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { KitchenPlanningApiService } from '@data/kitchen/kitchen-planning-api.service';
import type { MealPlanSummary } from '@data/kitchen/models/kv2.model';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField } from '@ui/field/field';
import { ToastBus } from '@util/toast-bus';
import { count } from './plan-text';

/**
 * KW2 (BRD MP-3): the one «تغيير المستهدف» form — season planning rows and the meal plan page. Any value with a reason
 * (`PUT /meal-plans/{id}/target`, `Kitchen.Plans.Update`); empty clears the target. D3: below the actual or the committed
 * quantity is allowed - the form only warns.
 */
@Component({
  selector: 'app-kitchen-meal-plan-target-dialog',
  imports: [AmsDialog, AmsField],
  template: `
    <ams-dialog
      [(open)]="open"
      title="تغيير المستهدف"
      [subtitle]="mealPlan()?.mealNameAr ?? null"
      saveLabel="حفظ"
      [busy]="busy()"
      testId="kmealplan-target"
      (saved)="save()"
    >
      <div class="form">
        <ams-field
          label="المستهدف"
          hint="اتركه فارغًا لإزالة المستهدف"
          kind="number"
          [step]="1"
          [minValue]="1"
          [value]="$any(target())"
          (valueChange)="target.set($any($event))"
        />
        <ams-field
          label="سبب التغيير"
          kind="textarea"
          [value]="reason()"
          (valueChange)="reason.set($any($event) ?? '')"
        />
        @if (warning(); as w) {
          <p class="warn">{{ w }}</p>
        }
        @if (error(); as e) {
          <p class="inline-error" role="alert">{{ e }}</p>
        }
      </div>
    </ams-dialog>
  `,
  styles: `
    .form {
      display: flex;
      flex-direction: column;
      gap: var(--s3);
    }
    .warn {
      margin: 0;
      padding: var(--s2) var(--s3);
      border-radius: var(--r-sm);
      background: var(--warning-bg, var(--subsurface));
      color: var(--warning, var(--text-1));
      font-size: 13px;
    }
    .inline-error {
      margin: 0;
      font-size: 13px;
      color: var(--danger);
    }
  `,
})
export class MealPlanTargetDialog {
  private readonly api = inject(KitchenPlanningApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  readonly open = model(false);
  readonly mealPlan = input<MealPlanSummary | null>(null);
  readonly saved = output<void>();

  protected readonly target = signal<number | null>(null);
  protected readonly reason = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly warning = computed(() => {
    const mp = this.mealPlan();
    const t = this.target();
    if (!mp || t === null || t === undefined) return null;
    if (t < mp.figures.actual)
      return `المستهدف أقل من الفعلي (${count(mp.figures.actual)}) — مسموح، ويظهر كزيادة عن المستهدف.`;
    if (t < mp.figures.committed)
      return `المستهدف أقل من الملتزم به (${count(mp.figures.committed)}) — مسموح.`;
    return null;
  });

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.target.set(this.mealPlan()?.target ?? null);
        this.reason.set('');
        this.error.set(null);
      });
    });
  }

  protected async save(): Promise<void> {
    const mp = this.mealPlan();
    const t = this.target() ?? null;
    if (!mp) return;
    if (t !== null && (!Number.isInteger(t) || t < 1)) {
      this.error.set('المستهدف عدد صحيح أكبر من صفر.');
      return;
    }
    if (!this.reason().trim()) {
      this.error.set('سبب تغيير المستهدف مطلوب.');
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(
        this.api.setMealPlanTarget(mp.id, { target: t, reason: this.reason().trim() }),
      );
      this.toast.show('حُفظ المستهدف.', 'success');
      this.open.set(false);
      this.saved.emit();
    } catch (e) {
      this.error.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'حدث خطأ.');
    } finally {
      this.busy.set(false);
    }
  }
}
