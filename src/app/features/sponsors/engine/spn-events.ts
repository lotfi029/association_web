import { Component, input } from '@angular/core';
import type { SpnEventItem } from '@data/sponsors/models/spn.model';
import { AmsDate } from '@ui/date/date';
import { spnLabel } from './spn-shared';

/** SPN: a record's history (insert-only `spn.Events`), newest first, the event word from `spnEvent`. */
@Component({
  selector: 'app-spn-events',
  imports: [AmsDate],
  template: `
    @if (events().length) {
      <ul class="events">
        @for (e of events(); track e.id) {
          <li><ams-date [value]="e.atUtc" [time]="true" /> — {{ label('spnEvent', e.kind) }}@if (e.noteAr) { : {{ e.noteAr }} }</li>
        }
      </ul>
    } @else {
      <p class="muted">لا سجل.</p>
    }
  `,
  styleUrl: './spn.scss',
})
export class SpnEvents {
  readonly events = input<readonly SpnEventItem[]>([]);
  protected readonly label = spnLabel;
}
