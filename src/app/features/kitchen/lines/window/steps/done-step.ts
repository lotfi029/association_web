import { Component, computed, forwardRef, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { number } from '@core/format/format';
import { AmsDate } from '@ui/date/date';
import { LineState } from '../line-state';
import { LINE_STEP, LineStore, type LineStep } from '../line-store';

/** Produced and nothing left on the line: its batches, and «صرف» while meals remain. */
@Component({
  selector: 'app-kitchen-done-step',
  imports: [AmsDate, LineState, RouterLink],
  providers: [{ provide: LINE_STEP, useExisting: forwardRef(() => DoneStep) }],
  template: `
    <app-kitchen-line-state heading="اكتمل البند" [text]="text()" />
    @for (b of store.card()?.batches; track b.id) {
      <a routerLink="/kitchen/meals" [queryParams]="{ tab: 'batches', open: b.id }" data-testid="line-batch">
        <strong>الوجبات الجاهزة</strong>
        <span>بقي {{ number(b.remaining) }} من {{ number(b.produced) }} · تنتهي <ams-date [value]="b.useByUtc" time /></span>
      </a>
    }
  `,
  styles: `
    :host { display: grid; gap: var(--s3); }
    a { display: grid; gap: var(--s1); padding: var(--s3) var(--s4); border: 1px solid var(--border); border-radius: var(--r-input); color: var(--text); text-decoration: none; }
    a:hover { border-color: var(--accent); }
    a > span { color: var(--text-2); }
  `,
})
export class DoneStep implements LineStep {
  protected readonly store = inject(LineStore);
  private readonly router = inject(Router);
  protected readonly number = number;
  protected readonly text = computed(() => `أُنتجت ${number(this.store.line()?.producedServings)} حصة ولا مواد متبقية.`);

  run(): void {
    void this.router.navigate(['/kitchen/meals'], { queryParams: { tab: 'distributions', new: '1' } });
  }
}
