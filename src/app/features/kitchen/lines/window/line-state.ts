import { Component, input } from '@angular/core';

/** The top of a step of «الآن»: where the line stands and what comes next, in amber when it waits for someone. */
@Component({
  selector: 'app-kitchen-line-state',
  template: `
    <strong>{{ heading() }}</strong>
    @if (text()) {
      <span>{{ text() }}</span>
    }
  `,
  styles: `
    :host { display: grid; gap: var(--s1); padding: var(--s3) var(--s4); border: 1px solid var(--accent-bd); border-radius: var(--r-input); background: var(--accent-bg); color: var(--text-strong); }
    strong { font-size: var(--fs-search); color: var(--accent-fg); }
    :host(.waits) { border-color: var(--warning-bd); background: var(--warning-bg); }
    :host(.waits) strong { color: var(--warning); }
  `,
  host: { '[class.waits]': 'waits()' },
})
export class LineState {
  readonly heading = input.required<string>();
  readonly text = input<string | null>(null);
  readonly waits = input(false);
}
