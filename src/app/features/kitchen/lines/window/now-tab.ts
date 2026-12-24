import { Component, effect, inject, untracked, viewChild } from '@angular/core';
import { money } from '@core/format/format';
import { LineBuying } from './line-buying';
import { LineData } from './line-data';
import { LINE_STEP, LineStore } from './line-store';
import { ActivateStep } from './steps/activate-step';
import { BuyStep } from './steps/buy-step';
import { CancelledStep } from './steps/cancelled-step';
import { DoneStep } from './steps/done-step';
import { FinishStep } from './steps/finish-step';
import { OrderingStep } from './steps/ordering-step';
import { ReceiveStep } from './steps/receive-step';
import { ReturnStep } from './steps/return-step';
import { StartOrderStep } from './steps/start-order-step';
import { StartStep } from './steps/start-step';

/** «الآن»: the step the line waits for (`lineNow`), the cost of one meal and the line's data. */
@Component({
  selector: 'app-kitchen-line-now-tab',
  imports: [ActivateStep, BuyStep, CancelledStep, DoneStep, FinishStep, LineBuying, LineData, OrderingStep, ReceiveStep, ReturnStep, StartOrderStep, StartStep],
  template: `
    <div class="no-print" data-testid="line-step" [attr.data-step]="store.now().step">
      @switch (store.now().step) {
        @case ('activate') { <app-kitchen-activate-step /> }
        @case ('buy') { <app-kitchen-buy-step /> }
        @case ('ordering') { <app-kitchen-ordering-step /> }
        @case ('start-order') { <app-kitchen-start-order-step /> }
        @case ('receive') { <app-kitchen-receive-step /> }
        @case ('start') { <app-kitchen-start-step /> }
        @case ('finish') { <app-kitchen-finish-step /> }
        @case ('return') { <app-kitchen-return-step /> }
        @case ('done') { <app-kitchen-done-step /> }
        @case ('cancelled') { <app-kitchen-cancelled-step /> }
      }
    </div>
    @if (store.failure(); as sentence) {
      <p class="error" role="alert">{{ sentence }}</p>
    }
    <app-kitchen-line-buying />
    @if (store.seesCost()) {
      <p class="meal" data-testid="line-meal-cost">
        <span>{{ store.card()?.cost?.perServingEstimated ? 'تكلفة الوجبة التقديرية' : 'تكلفة الوجبة الفعلية' }}</span>
        <strong>{{ money(store.card()?.cost?.totalPerServing) }}</strong>
      </p>
    }
    <app-kitchen-line-data />
  `,
  styleUrl: '../kitchen-page.scss',
  styles: `
    .meal { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--s2); margin: 0; padding: var(--s3) var(--s4); border: 1px solid var(--border); border-radius: var(--r-input); }
    .meal strong { font-size: var(--fs-card); }
  `,
})
export class NowTab {
  protected readonly store = inject(LineStore);
  protected readonly money = money;
  private readonly step = viewChild(LINE_STEP);

  constructor() {
    effect(() => {
      const step = this.step();
      if (step) untracked(() => this.store.stepReady(step));
    });
  }
}
