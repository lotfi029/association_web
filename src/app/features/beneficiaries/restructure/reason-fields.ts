import { Component, computed, input, model } from '@angular/core';
import {
  REASON_KIND_LABELS,
  REASON_TEXT_MAX,
  REASON_TEXT_MIN,
  type FamilyReasonKind,
} from '@data/beneficiaries/models/family-restructure.model';
import { AmsField, type FieldOption } from '@ui/field/field';

/** The input-shape rule the API's validator applies (3..500); the screen only says so before sending. */
export function reasonTextValid(text: string): boolean {
  const n = text.trim().length;
  return n >= REASON_TEXT_MIN && n <= REASON_TEXT_MAX;
}

/** FAM-W2: every structural change needs a reason kind and a 3..500 reason text (plan §2.4). */
@Component({
  selector: 'app-reason-fields',
  imports: [AmsField],
  template: `
    <div class="formgrid">
      <ams-field
        label="نوع السبب"
        kind="select"
        [options]="options"
        [value]="kind()"
        (valueChange)="kind.set($any($event))"
      />
      <div class="span-all">
        <ams-field
          label="السبب"
          kind="textarea"
          [hint]="'من ' + min + ' إلى ' + max + ' حرف'"
          [value]="text()"
          (valueChange)="text.set($any($event))"
        />
        @if (error()) {
          <p class="inline-error">السبب من {{ min }} إلى {{ max }} حرف.</p>
        }
      </div>
    </div>
  `,
  styleUrl: '../family-shared.scss',
})
export class ReasonFields {
  readonly kind = model.required<FamilyReasonKind>();
  readonly text = model.required<string>();
  readonly showErrors = input(false);

  protected readonly min = REASON_TEXT_MIN;
  protected readonly max = REASON_TEXT_MAX;
  protected readonly options: readonly FieldOption[] = (
    Object.keys(REASON_KIND_LABELS) as FamilyReasonKind[]
  ).map((k) => ({
    value: k,
    label: REASON_KIND_LABELS[k],
  }));
  protected readonly error = computed(() => this.showErrors() && !reasonTextValid(this.text()));
}
