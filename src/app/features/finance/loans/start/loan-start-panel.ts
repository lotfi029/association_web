import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { LoanSetupHints } from '../shared/loan-setup-hints';

/**
 * LOAN-DELIVERY (review §2.3, LD-4): «ابدأ هنا» on «المطلوب الآن» — the five readiness lines, each ✅ or ⚠️ with what to do
 * next. Shown only when the caller is in the loan fund's scope and a line is ⚠️ (`hints.show`). C-8: a list under a
 * heading, the status also in text («مكتمل» / «ناقص») for screen readers, the links are router links.
 */
@Component({
  selector: 'app-loan-start-panel',
  imports: [RouterLink],
  templateUrl: './loan-start-panel.html',
  styleUrl: './loan-start-panel.scss',
})
export class LoanStartPanel {
  readonly hints = input.required<LoanSetupHints>();
}
