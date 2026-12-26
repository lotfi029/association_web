import { Component, ElementRef, Injector, afterNextRender, computed, forwardRef, inject, signal } from '@angular/core';
import { number, qty } from '@core/format/format';
import { KitchenRunsApiService } from '@data/kitchen/kitchen-runs-api.service';
import { AmsEntryRow } from '@ui/entry-row/entry-row';
import { AmsField } from '@ui/field/field';
import { LineMade } from '../line-made';
import { LineState } from '../line-state';
import { LINE_STEP, LineStore, type LineStep } from '../line-store';

/** Produced, and the line still holds materials: rows filled with what is left, a smaller quantity allowed. Returned by hand
 * only (owner's decision); what goes back is shared stock of the line's warehouse. Under it, what the line made. */
@Component({
  selector: 'app-kitchen-return-step',
  imports: [AmsEntryRow, AmsField, LineMade, LineState],
  providers: [{ provide: LINE_STEP, useExisting: forwardRef(() => ReturnStep) }],
  template: `
    <app-kitchen-line-state [waits]="true" [heading]="heading()" text="تبقى محجوزة للبند حتى تُرجعها للمخزن لتصبح متاحة لبنود أخرى." />
    <div data-testid="line-leftovers">
      @for (r of rows(); track r.itemId) {
        <ams-entry-row [name]="r.name" [note]="r.note">
          @if (store.action()) {
            <ams-field
              kind="number"
              label="يُرجع"
              [step]="0.001"
              [minValue]="0"
              [maxValue]="r.held"
              [disabled]="store.busy()"
              [error]="problem()?.itemId === r.itemId ? problem()!.text : null"
              [value]="r.back"
              (valueChange)="type(r.itemId, $event)"
            />
          }
        </ams-entry-row>
      }
    </div>
    <app-kitchen-line-made [handOutHere]="true" />
  `,
  styles: `:host { display: grid; gap: var(--s3); }`,
})
export class ReturnStep implements LineStep {
  readonly filled = true;
  protected readonly store = inject(LineStore);
  private readonly api = inject(KitchenRunsApiService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  protected readonly heading = computed(() => `أُنتجت ${number(this.store.line()?.producedServings)} حصة، وبقيت مواد`);

  private readonly typed = signal<Readonly<Record<string, number | null>>>({});
  protected readonly problem = signal<{ readonly itemId: string; readonly text: string } | null>(null);
  protected readonly rows = computed(() =>
    this.store.leftovers().map((m) => {
      const typed = this.typed()[m.itemId];
      return { itemId: m.itemId, name: m.itemNameAr ?? '—', note: `متبقٍ ${qty(m.retained, m.unitNameAr)}`, held: m.retained, back: typed === undefined ? m.retained : typed };
    }),
  );

  protected type(itemId: string, value: number | null): void {
    this.typed.update((all) => ({ ...all, [itemId]: value }));
    this.problem.set(null);
  }

  async run(): Promise<void> {
    const rows = this.rows().map((r) => ({ ...r, qty: Math.round((r.back ?? 0) * 1000) / 1000 }));
    const wrong = rows.find((r) => r.qty < 0 || r.qty > r.held);
    if (wrong) return this.refuse(wrong.itemId, `كمية «${wrong.name}» بين صفر و${number(wrong.held)}.`);
    const items = rows.filter((r) => r.qty > 0).map((r) => ({ itemId: r.itemId, qty: r.qty }));
    if (!items.length) return this.refuse(rows[0].itemId, 'أدخل كمية صنف واحد على الأقل.');
    this.problem.set(null);
    const left = () => this.store.leftovers().reduce((sum, m) => sum + m.retained, 0);
    const before = left();
    await this.store.act(() => this.api.returnLeftover(this.store.id()!, { items }), 'أُرجعت المواد للمخزن.', 'الإرجاع تم', {
      done: () => this.typed.set({}),
      reread: () => {
        if (left() >= before) return false;
        this.typed.set({});
        return true;
      },
    });
  }

  private refuse(itemId: string, text: string): void {
    this.problem.set({ itemId, text });
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(), { injector: this.injector });
  }
}
