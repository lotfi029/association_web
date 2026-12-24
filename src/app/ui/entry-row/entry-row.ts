import { Component, input } from '@angular/core';

/** One item typed about in its own row: its name and a line about it, then its fields (projected), named by the item. */
@Component({
  selector: 'ams-entry-row',
  template: `
    <div class="ams-entry-row__item">
      <strong>{{ name() }}</strong>
      @if (note()) {
        <span>{{ note() }}</span>
      }
    </div>
    <ng-content />
  `,
  styleUrl: './entry-row.scss',
  host: { role: 'group', '[attr.aria-label]': 'name()' },
})
export class AmsEntryRow {
  readonly name = input.required<string>();
  readonly note = input<string | null>(null);
}
