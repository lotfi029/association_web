import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { LoanSetupLine } from '../shared/loan-setup-hints';

/**
 * LOAN-DELIVERY (W-4, C-9): a loan picker's empty state — the matching «ابدأ هنا» line's sentence and link, never an
 * empty select and never the access message.
 */
@Component({
  selector: 'app-loan-setup-hint',
  imports: [RouterLink],
  template: `
    <p class="setup-hint" role="note" [attr.data-testid]="'empty-' + line().key">
      {{ line().text }}
      @if (line().link; as l) {
        — <a [routerLink]="l.path" [queryParams]="l.query">{{ l.label }}</a>
      }
    </p>
  `,
  styles: `
    .setup-hint {
      margin: var(--s2) 0 0;
      padding: var(--s2) var(--s3);
      border: 1px solid var(--warning-bd);
      border-radius: var(--r-input);
      background: var(--warning-bg);
      color: var(--text);
      font-size: var(--fs-sm);
      line-height: 1.7;
    }
  `,
})
export class LoanSetupHint {
  readonly line = input.required<LoanSetupLine>();
}
