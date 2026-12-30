import { Component, forwardRef, inject } from '@angular/core';
import { KitchenRunsApiService } from '@data/kitchen/kitchen-runs-api.service';
import { LineState } from '../line-state';
import { LINE_STEP, LineStore, type LineStep } from '../line-store';

@Component({
  selector: 'app-kitchen-start-step',
  imports: [LineState],
  providers: [{ provide: LINE_STEP, useExisting: forwardRef(() => StartStep) }],
  template: `<app-kitchen-line-state heading="كل المواد في المخزن" text="ابدأ الإنتاج عندما يبدأ المطبخ." />`,
})
export class StartStep implements LineStep {
  private readonly store = inject(LineStore);
  private readonly api = inject(KitchenRunsApiService);

  async run(): Promise<void> {
    await this.store.act(() => this.api.start(this.store.id()!), 'بدأ إنتاج البند.', 'إنتاج البند بدأ', {
      plain: 'start',
      reread: () => ['InProduction', 'Produced'].includes(this.store.status()),
    });
  }
}
