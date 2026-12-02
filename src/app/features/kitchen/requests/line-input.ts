import { Component, computed, inject, model } from '@angular/core';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsField, type FieldOption } from '@ui/field/field';

/** One new production line as the form edits it (`NewProductionLine` before the null defaults). */
export interface LineDraft {
  readonly mealId: string | null;
  readonly servings: number | null;
  readonly plannedDate: string | null;
  /** The line's own name (optional) - without one the line is shown by its meal's name. */
  readonly nameAr?: string | null;
}

/**
 * KW3 / KPW-1: one line of a production request - meal, servings, production date and an optional name (planning is
 * gone, so a line names no plan). Used by the request's create window and by «+ بند» on the request page.
 */
@Component({
  selector: 'app-kitchen-line-input',
  imports: [AmsField],
  template: `
    <div class="row">
      <ams-field kind="select" label="الوجبة" [options]="mealOptions()" [value]="value().mealId" (valueChange)="patch({ mealId: $any($event)})" />
      <ams-field kind="number" label="عدد الحصص" [step]="1" [minValue]="1" [value]="value().servings" (valueChange)="patch({ servings: $any($event) })" />
      <ams-field kind="date" label="تاريخ الإنتاج" [value]="value().plannedDate" (valueChange)="patch({ plannedDate: $any($event)})" />
      <ams-field kind="text" label="اسم البند (اختياري)" placeholder="اسم الوجبة" [value]="value().nameAr ?? ''" (valueChange)="patch({ nameAr: $any($event) })" />
    </div>
  `,
  styles: `
    .row {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: var(--s3);
      align-items: end;
    }
  `,
})
export class LineInput {
  private readonly reference = inject(ReferenceStore);

  readonly value = model.required<LineDraft>();

  protected readonly mealOptions = computed<readonly FieldOption[]>(() =>
    [...this.reference.activeMeals().values()].map((m) => ({ value: m.id, label: m.nameAr })),
  );

  protected patch(change: Partial<LineDraft>): void {
    this.value.update((v) => ({ ...v, ...change }));
  }
}

/** The name a draft sends: trimmed, null when empty (the API then shows the meal's name). */
export function lineDraftName(line: LineDraft): string | null {
  return (line.nameAr ?? '').trim() || null;
}

/** A draft's own check: meal, whole servings ≥ 1 and a date. */
export function lineDraftError(line: LineDraft): string | null {
  if (!line.mealId) return 'اختر الوجبة لكل بند.';
  if (!line.servings || line.servings < 1 || !Number.isInteger(line.servings)) return 'عدد الحصص يجب أن يكون عددًا صحيحًا أكبر من صفر.';
  if (!line.plannedDate) return 'اختر تاريخ الإنتاج لكل بند.';
  if ((line.nameAr ?? '').trim().length > 120) return 'اسم البند لا يزيد عن 120 حرفًا.';
  return null;
}
