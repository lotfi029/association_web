import { Component, input, model } from '@angular/core';
import type { CreateMealCommand, MealSummary } from '@data/kitchen/models/kv2.model';
import { AmsField, type FieldOption } from '@ui/field/field';
import { enumOptions } from '@util/enum-labels';

/** A meal's own data, as it is typed. */
export interface MealForm {
  readonly nameAr: string;
  readonly unitLabel: string;
  readonly shelfLife: number | null;
  readonly shelfLifeUnit: string;
  readonly categoryId: string;
  readonly description: string;
}

export const NEW_MEAL: MealForm = { nameAr: '', unitLabel: 'حصة', shelfLife: null, shelfLifeUnit: 'Hours', categoryId: '', description: '' };

export function mealFormOf(m: MealSummary): MealForm {
  return {
    nameAr: m.nameAr,
    unitLabel: m.unitLabel ?? '',
    shelfLife: m.shelfLife,
    shelfLifeUnit: m.shelfLifeUnit,
    categoryId: m.categoryId ?? '',
    description: m.description ?? '',
  };
}

/** What is sent, for a new meal and for a changed one; or, as text, what is still wrong. */
export function mealRequest(f: MealForm): CreateMealCommand | string {
  if (!f.nameAr.trim() || !f.unitLabel.trim() || f.shelfLife === null) return 'الاسم والوحدة ومدة الصلاحية حقول مطلوبة.';
  if (!Number.isInteger(f.shelfLife) || f.shelfLife <= 0) return 'مدة الصلاحية عدد صحيح أكبر من صفر.';
  return {
    nameAr: f.nameAr.trim(),
    unitLabel: f.unitLabel.trim(),
    shelfLife: f.shelfLife,
    shelfLifeUnit: f.shelfLifeUnit,
    categoryId: f.categoryId || null,
    description: f.description.trim() || null,
  };
}

/** The fields of a meal: `main` = what a new meal needs, `more` = the rest. A new meal and the meal's window share them. */
@Component({
  selector: 'app-meal-fields',
  imports: [AmsField],
  template: `
    <div class="fields">
      @if (part() === 'main') {
        <ams-field label="اسم الوجبة" [value]="form().nameAr" (valueChange)="patch({ nameAr: $event ?? '' })" />
        <ams-field label="الوحدة" hint="حصة، علبة، وجبة…" [value]="form().unitLabel" (valueChange)="patch({ unitLabel: $event ?? '' })" />
        <ams-field label="مدة الصلاحية" kind="number" [step]="1" [minValue]="1" [value]="form().shelfLife" (valueChange)="patch({ shelfLife: $event })" />
        <ams-field label="وحدة الصلاحية" kind="select" [options]="shelfLifeUnits" [value]="form().shelfLifeUnit" (valueChange)="patch({ shelfLifeUnit: $event ?? 'Hours' })" />
      } @else {
        <ams-field
          label="التصنيف"
          kind="select"
          [optional]="true"
          emptyLabel="بلا تصنيف"
          [options]="categories()"
          [value]="form().categoryId"
          (valueChange)="patch({ categoryId: $event ?? '' })"
        />
        <ams-field class="wide" label="الوصف" kind="textarea" [value]="form().description" (valueChange)="patch({ description: $event ?? '' })" />
      }
    </div>
  `,
  styles: `
    :host { display: block; }
    .fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: var(--s3); }
    .wide { grid-column: 1 / -1; }
  `,
})
export class MealFields {
  readonly form = model.required<MealForm>();
  readonly part = input.required<'main' | 'more'>();
  /** For `more`: the categories a meal may take. */
  readonly categories = input<readonly FieldOption[]>([]);
  protected readonly shelfLifeUnits = enumOptions('shelfLifeUnit');

  protected patch(change: Partial<MealForm>): void {
    this.form.update((f) => ({ ...f, ...change }));
  }
}
