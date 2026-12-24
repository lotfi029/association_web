import { Component, inject } from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { LineStore } from './line-store';

/** The one main button, in the window's footer and at the top of the page (at the bottom on a phone). */
@Component({
  selector: 'app-kitchen-line-main',
  imports: [AmsButton],
  template: `
    @if (store.main(); as action) {
      <ams-button variant="primary" [disabled]="store.settling()" data-testid="line-main" (click)="press($event)">{{ store.asking() ?? action.label }}</ams-button>
      @if (store.asking()) {
        <ams-button [disabled]="store.settling()" data-testid="line-main-back" (click)="store.asking.set(null)">تعديل</ams-button>
      }
    }
  `,
  host: { style: 'display: contents' },
})
export class LineMain {
  protected readonly store = inject(LineStore);

  /** The confirmation takes the button's own place, so the second click of a double click never gives it. */
  protected press(event: MouseEvent): void {
    if (event.detail < 2) this.store.runStep();
  }
}
