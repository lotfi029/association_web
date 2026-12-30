import { Component, forwardRef, inject } from '@angular/core';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import { LineState } from '../line-state';
import { LINE_STEP, LineStore, type LineStep } from '../line-store';

@Component({
  selector: 'app-kitchen-activate-step',
  imports: [LineState],
  providers: [{ provide: LINE_STEP, useExisting: forwardRef(() => ActivateStep) }],
  template: `<app-kitchen-line-state heading="مسودة: لم يُفعَّل بعد" text="عند التفعيل يُحجز المتاح من المخزن ويظهر ما ينقص." />`,
})
export class ActivateStep implements LineStep {
  private readonly store = inject(LineStore);
  private readonly api = inject(KitchenProductionApiService);

  async run(): Promise<void> {
    await this.store.act(() => this.api.activateLine(this.store.id()!), 'فُعّل البند.', 'البند فُعّل', {
      plain: 'activate',
      reread: () => !['Draft', 'Cancelled'].includes(this.store.status()),
    });
  }
}
