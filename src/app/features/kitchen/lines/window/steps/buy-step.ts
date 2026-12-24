import { Component, computed, forwardRef, inject } from '@angular/core';
import { countAr } from '@util/date';
import { LineShortList } from '../line-short-list';
import { LineState } from '../line-state';
import { LINE_STEP, LineStore, type LineStep } from '../line-store';

/** Short, nothing ordered. The buying itself is `line-buying.ts`, which «المزيد» and the receive step open too. */
@Component({
  selector: 'app-kitchen-buy-step',
  imports: [LineShortList, LineState],
  providers: [{ provide: LINE_STEP, useExisting: forwardRef(() => BuyStep) }],
  template: `
    <app-kitchen-line-state [waits]="true" [heading]="heading()" text="اشترِ ما ينقص ليصبح البند جاهزًا للإنتاج." />
    <app-kitchen-line-short-list [items]="store.toBuy()" />
  `,
  styles: `:host { display: grid; gap: var(--s3); }`,
})
export class BuyStep implements LineStep {
  protected readonly store = inject(LineStore);
  protected readonly heading = computed(() => {
    const n = this.store.toBuy().length;
    return n ? `ينقص ${countAr(n, 'صنف واحد', 'صنفان', 'أصناف', 'صنفًا')}` : 'البند بانتظار المواد';
  });

  run(): void {
    this.store.buying.set(true);
  }
}
