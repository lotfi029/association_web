import { Component, input } from '@angular/core';

/** One figure of the row; `null` is not known («—»), never 0. `tone` colours it only while it is over 0. */
export interface RowFigure {
  readonly key: string;
  readonly label: string;
  readonly value: number | null;
  readonly tone?: 'warning' | 'danger' | null;
}

/**
 * DS (association_docs#243): several figures of a page in one short row of one card, each with its name under it: the state at a glance, above a
 * list that keeps its room. A page whose figures are its content, or open something, uses `ams-stat-card`. On a phone the row goes on to a second line.
 */
@Component({
  selector: 'ams-figure-row',
  template: `
    <dl class="ams-figures" [attr.aria-label]="label()">
      @for (f of figures(); track f.key) {
        <div class="ams-figures__one" [class.is-warning]="f.tone === 'warning' && !!f.value" [class.is-danger]="f.tone === 'danger' && !!f.value" [attr.data-figure]="f.key">
          <dt>{{ f.label }}</dt>
          <dd>{{ f.value ?? '—' }}</dd>
        </div>
      }
    </dl>
  `,
  styleUrl: './figure-row.scss',
  host: { style: 'display: block' },
})
export class AmsFigureRow {
  readonly figures = input.required<readonly RowFigure[]>();
  readonly label = input('الأرقام');
}
