import { Component, computed, forwardRef, inject, signal } from '@angular/core';
import { number } from '@core/format/format';
import { ReturnLeftoverDialog } from '../../return-leftover-dialog';
import { LineState } from '../line-state';
import { LINE_STEP, LineStore, type LineStep } from '../line-store';

@Component({
  selector: 'app-kitchen-return-step',
  imports: [LineState, ReturnLeftoverDialog],
  providers: [{ provide: LINE_STEP, useExisting: forwardRef(() => ReturnStep) }],
  template: `
    <app-kitchen-line-state [waits]="true" [heading]="heading()" text="تبقى محجوزة للبند حتى تُرجعها للمخزن لتصبح متاحة لبنود أخرى." />
    <ul data-testid="line-leftovers">
      @for (m of store.leftovers(); track m.itemId) {
        <li><span>{{ m.itemNameAr ?? '—' }}</span><span><span class="num" dir="ltr">{{ number(m.retained) }}</span> {{ m.unitNameAr }}</span></li>
      }
    </ul>
    <app-kitchen-return-leftover-dialog [(open)]="open" [lineId]="store.id()!" [materials]="store.leftovers()" (returned)="store.reload()" />
  `,
  styles: `
    :host { display: grid; gap: var(--s3); }
    ul { list-style: none; margin: 0; padding: 0; }
    li { display: flex; justify-content: space-between; gap: var(--s3); padding: var(--s2) 0; border-block-end: 1px solid var(--border); }
  `,
})
export class ReturnStep implements LineStep {
  protected readonly store = inject(LineStore);
  protected readonly number = number;
  protected readonly open = signal(false);
  protected readonly heading = computed(() => `أُنتجت ${number(this.store.line()?.producedServings)} حصة، وبقيت مواد`);

  run(): void {
    this.open.set(true);
  }
}
