import { Component, computed, inject, input, model } from '@angular/core';
import type { PlanSuggestion } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsField, type FieldOption } from '@ui/field/field';
import { formatDateOnly } from '@util/date';
import { safeHttpResource } from '@util/safe-resource';

/** One new production line as the form edits it (`NewProductionLine` before the null defaults). */
export interface LineDraft {
  readonly mealId: string | null;
  readonly servings: number | null;
  readonly plannedDate: string | null;
  readonly operationalPlanId: string | null;
  /** The line's own name (optional) - without one the line is shown by its meal's name. */
  readonly nameAr?: string | null;
}

/**
 * KW3 (PQ-2/PQ-3): one line of a production request - meal, servings, planned date and, when the season is known, the
 * operational plan picker fed by `/plan-suggestions` (the plan whose period covers the date is marked; the link stays
 * optional). Used by the request's create window and by «+ بند» on the request page.
 */
@Component({
  selector: 'app-kitchen-line-input',
  imports: [AmsField],
  template: `
    <div class="row">
      <ams-field kind="select" label="الوجبة" [options]="mealOptions()" [value]="value().mealId" (valueChange)="patch({ mealId: $any($event), operationalPlanId: null })" />
      <ams-field kind="number" label="عدد الحصص" [step]="1" [minValue]="1" [value]="value().servings" (valueChange)="patch({ servings: $any($event) })" />
      <ams-field kind="date" label="التاريخ المخطط" [value]="value().plannedDate" (valueChange)="patch({ plannedDate: $any($event), operationalPlanId: null })" />
      <ams-field kind="text" label="اسم البند (اختياري)" placeholder="اسم الوجبة" [value]="value().nameAr ?? ''" (valueChange)="patch({ nameAr: $any($event) })" />
      @if (showPlan() && seasonId()) {
        <ams-field
          kind="select"
          label="الخطة التشغيلية (اختياري)"
          [options]="planOptions()"
          emptyLabel="بلا خطة"
          [value]="value().operationalPlanId"
          (valueChange)="patch({ operationalPlanId: $any($event) })"
        />
      }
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
  readonly seasonId = input<string | null>(null);
  readonly showPlan = input(true);

  protected readonly mealOptions = computed<readonly FieldOption[]>(() =>
    [...this.reference.activeMeals().values()].map((m) => ({ value: m.id, label: m.nameAr })),
  );

  private readonly suggestions = safeHttpResource<readonly PlanSuggestion[]>(() => {
    const v = this.value();
    const seasonId = this.seasonId();
    if (!this.showPlan() || !seasonId || !v.mealId || !v.plannedDate) return undefined;
    return { url: '/api/kitchen/plan-suggestions', params: { seasonId, mealId: v.mealId, date: v.plannedDate } };
  });
  protected readonly planOptions = computed<readonly FieldOption[]>(() =>
    (this.suggestions.value() ?? []).map((s) => ({
      value: s.id,
      label: `${s.number} — ${s.nameAr} (${formatDateOnly(s.fromDate)} – ${formatDateOnly(s.toDate)})${s.coversDate ? ' · مقترحة' : ''}`,
    })),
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
  if (!line.plannedDate) return 'اختر التاريخ المخطط لكل بند.';
  if ((line.nameAr ?? '').trim().length > 120) return 'اسم البند لا يزيد عن 120 حرفًا.';
  return null;
}
