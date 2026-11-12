import { Component, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { wholeNumberError } from '@util/quantity';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import type { MealRequestPreset } from './meal-request-drawer';

/**
 * FW (pattern B): «طلب إنتاج وجبة» / «إنتاج هذه الوجبة» opens this window first - the meal (fixed when opened from the
 * meal drawer), the servings and the kitchen. «متابعة» opens the one meal-request drawer with them set; the drawer checks
 * availability and saves.
 */
@Component({
  selector: 'app-meal-request-quick-start',
  imports: [AmsQuickCreate, AmsField],
  template: `
    <ams-quick-create [(open)]="open" [title]="mealId() ? 'إنتاج هذه الوجبة' : 'طلب إنتاج وجبة'" saveLabel="متابعة" [showMore]="false" testId="meal-request-quick-start" (saved)="go()">
      @if (!mealId()) {
        <ams-field label="الوجبة" kind="select" [options]="mealOptions()" [value]="chosenMealId()" (valueChange)="chosenMealId.set($any($event) ?? '')" />
      }
      <ams-field label="عدد الحصص" kind="number" [step]="1" [minValue]="1" [value]="servings()" (valueChange)="servings.set($any($event))" />
      <ams-field label="المطبخ" kind="select" [options]="kitchenOptions()" [value]="kitchenId()" (valueChange)="kitchenId.set($any($event) ?? '')" />
      <p class="qs-hint">يُفحص توفر المكوّنات ويُحدَّد تاريخ الإنتاج والراعي في الخطوة التالية.</p>
      @if (error(); as msg) {
        <p class="inline-error" role="alert">{{ msg }}</p>
      }
    </ams-quick-create>
  `,
  styles: `
    .qs-hint {
      margin: 0;
      font-size: 13px;
      color: var(--text-2);
    }
  `,
})
export class MealRequestQuickStart {
  private readonly scope = inject(ScopeStore);
  private readonly referenceStore = inject(ReferenceStore);

  readonly open = model(false);
  /** Fixed meal (from the meal drawer); null = choose one here. */
  readonly mealId = input<string | null>(null);
  readonly continued = output<MealRequestPreset>();

  protected readonly chosenMealId = signal('');
  protected readonly servings = signal<number | null>(null);
  protected readonly kitchenId = signal('');
  protected readonly error = signal<string | null>(null);

  protected readonly mealOptions = computed<readonly FieldOption[]>(() =>
    [...this.referenceStore.activeMeals().values()].map((m) => ({ value: m.id, label: m.nameAr })),
  );
  /** The drawer's own list: the header's operable, active kitchens. */
  protected readonly kitchenOptions = computed<readonly FieldOption[]>(() =>
    this.scope
      .kitchenScope()
      .kitchens.filter((k) => k.isActive && this.scope.canOperateKitchen(k.id))
      .map((k) => ({ value: k.id, label: k.nameAr })),
  );

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.chosenMealId.set('');
        this.servings.set(null);
        this.error.set(null);
        const selected = this.scope.selectedKitchenId();
        const options = this.kitchenOptions();
        this.kitchenId.set(selected && options.some((o) => o.value === selected) ? selected : (options[0]?.value ?? ''));
      });
    });
  }

  protected go(): void {
    const mealId = this.mealId() ?? this.chosenMealId();
    if (!mealId) return void this.error.set('اختر الوجبة.');
    const servingsError = wholeNumberError(this.servings(), { label: 'عدد الحصص' });
    if (servingsError) return void this.error.set(servingsError);
    if (!this.kitchenId()) return void this.error.set('اختر المطبخ.');
    this.open.set(false);
    this.continued.emit({ mealId, servings: this.servings()!, kitchenId: this.kitchenId() });
  }
}
