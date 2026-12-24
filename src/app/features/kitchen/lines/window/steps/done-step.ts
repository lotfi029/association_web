import { Component, computed, forwardRef, inject, viewChild } from '@angular/core';
import { number } from '@core/format/format';
import { LineMade } from '../line-made';
import { LineState } from '../line-state';
import { LINE_STEP, LineStore, type LineStep } from '../line-store';

/** Produced and nothing left on the line: what it made, and «صرف» while meals remain. */
@Component({
  selector: 'app-kitchen-done-step',
  imports: [LineMade, LineState],
  providers: [{ provide: LINE_STEP, useExisting: forwardRef(() => DoneStep) }],
  template: `
    <app-kitchen-line-state heading="اكتمل البند" [text]="text()" />
    <app-kitchen-line-made />
  `,
  styles: `:host { display: grid; gap: var(--s3); }`,
})
export class DoneStep implements LineStep {
  private readonly store = inject(LineStore);
  private readonly made = viewChild.required(LineMade);
  protected readonly text = computed(() => `أُنتجت ${number(this.store.line()?.producedServings)} حصة ولا مواد متبقية.`);

  run(): void {
    this.made().handOut();
  }
}
