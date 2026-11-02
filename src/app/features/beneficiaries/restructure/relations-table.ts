import { Component, input, model } from '@angular/core';
import {
  NON_HEAD_RELATIONS,
  RELATION_LABELS,
  type FamilyRelation,
} from '@data/beneficiaries/models/family-member.model';
import { AmsButton } from '@ui/button/button';
import { AmsField, type FieldOption } from '@ui/field/field';
import { relationRowComplete, sameRelation, type RelationDraft } from './relation-prefill';

/** The label of one row: who the member is and what they were before (relative to the old head). */
export interface RelationRowLabel {
  readonly name: string;
  readonly number: string;
  readonly before: string;
  /** E2: the old relation itself, for «نفس الصلة». */
  readonly relation?: FamilyRelation;
  readonly relationOther?: string | null;
}

/**
 * FAM-W2: every affected member's relation to the (new) head — prefilled, confirmed by the user row by row. Never offers
 * «رب الأسرة»; «أخرى» asks for its text. The API rejects an incomplete list (400 `Family.RelationsIncomplete`); this
 * table only shows which rows are still incomplete after a first attempt.
 */
@Component({
  selector: 'app-relations-table',
  imports: [AmsButton, AmsField],
  template: `
    <div class="table-wrap">
      <table class="rel-table" [attr.data-testid]="testId()">
        <caption class="sr-only">
          {{
            caption()
          }}
        </caption>
        <thead>
          <tr>
            <th scope="col">الفرد</th>
            <th scope="col">كان</th>
            <th scope="col">{{ caption() }}</th>
          </tr>
        </thead>
        <tbody>
          @for (row of rows(); track row.beneficiaryId; let i = $index) {
            <tr [attr.data-member-id]="row.beneficiaryId">
              <td>
                {{ labels()[row.beneficiaryId]?.name ?? '—' }}
                <div class="muted" dir="ltr">{{ labels()[row.beneficiaryId]?.number ?? '' }}</div>
              </td>
              <td>{{ labels()[row.beneficiaryId]?.before ?? '—' }}</td>
              <td>
                <ams-field
                  [aria-label]="'صلة ' + (labels()[row.beneficiaryId]?.name ?? '')"
                  kind="select"
                  [options]="options"
                  [value]="row.relation"
                  (valueChange)="setRelation(i, $any($event))"
                />
                @if (choose()) {
                  <div class="muted">
                    كان: {{ labels()[row.beneficiaryId]?.before ?? '—' }} لرب الأسرة السابق
                    <ams-button variant="ghost" size="sm" (click)="keepOld(i)" [attr.data-testid]="'same-relation-' + row.beneficiaryId">نفس الصلة</ams-button>
                  </div>
                }
                @if (row.relation === 'Other') {
                  <ams-field
                    [aria-label]="'صلة أخرى: ' + (labels()[row.beneficiaryId]?.name ?? '')"
                    placeholder="اكتب صلة القرابة"
                    [value]="row.relationOther ?? ''"
                    (valueChange)="setOther(i, $any($event))"
                  />
                }
                @if (showErrors() && !complete(row)) {
                  <p class="inline-error">أكمل صلة القرابة.</p>
                }
              </td>
            </tr>
          } @empty {
            <tr>
              <td colspan="3" class="muted">لا أفراد آخرون.</td>
            </tr>
          }
        </tbody>
      </table>
    </div>
  `,
  styleUrl: '../family-shared.scss',
})
export class RelationsTable {
  readonly rows = model.required<readonly RelationDraft[]>();
  readonly labels = input.required<Readonly<Record<string, RelationRowLabel>>>();
  readonly caption = input('صلته برب الأسرة الجديد');
  readonly showErrors = input(false);
  readonly testId = input('relations-table');
  /** E2: joining ANOTHER family's head — rows start unset; each shows its old relation and «نفس الصلة». */
  readonly choose = input(false);

  protected readonly options: readonly FieldOption[] = NON_HEAD_RELATIONS.map((r) => ({
    value: r,
    label: RELATION_LABELS[r],
  }));
  protected readonly complete = relationRowComplete;

  protected setRelation(i: number, relation: FamilyRelation | ''): void {
    this.rows.set(
      this.rows().map((r, j) =>
        j === i
          ? { ...r, relation, relationOther: relation === 'Other' ? r.relationOther : null }
          : r,
      ),
    );
  }

  protected keepOld(i: number): void {
    const row = this.rows()[i];
    const label = this.labels()[row.beneficiaryId];
    if (!label?.relation) return;
    const next = sameRelation({ id: row.beneficiaryId, relation: label.relation, relationOther: label.relationOther ?? null });
    this.rows.set(this.rows().map((r, j) => (j === i ? next : r)));
  }

  protected setOther(i: number, text: string): void {
    this.rows.set(this.rows().map((r, j) => (j === i ? { ...r, relationOther: text } : r)));
  }
}
