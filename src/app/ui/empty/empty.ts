import { Component, input } from '@angular/core';

/** Ported from the prototype's .empty — used by every G8 shell and any empty list state. */
@Component({
  selector: 'ams-empty',
  template: `
    <div class="ams-empty">
      {{ message() }}
      <ng-content />
    </div>
  `,
  styleUrl: './empty.scss',
  host: { style: 'display: block' },
})
export class AmsEmpty {
  readonly message = input<string>('');
}
