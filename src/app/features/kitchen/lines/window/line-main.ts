import { Component, inject } from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { LineStore } from './line-store';

/** The one main button, in the window's footer and at the top of the page (at the bottom on a phone). */
@Component({
  selector: 'app-kitchen-line-main',
  imports: [AmsButton],
  template: `
    @if (store.main(); as action) {
      <ams-button variant="primary" [disabled]="store.settling()" data-testid="line-main" (click)="store.runStep()">{{ action.label }}</ams-button>
    }
  `,
  host: { style: 'display: contents' },
})
export class LineMain {
  protected readonly store = inject(LineStore);
}
