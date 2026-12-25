import { Component, computed, effect, inject, input, model, output, untracked } from '@angular/core';
import { number } from '@core/format/format';
import { AmsDrawer } from '@ui/drawer/drawer';
import { formatDateOnly, isolate } from '@util/date';
import { linePageUrl } from './line-address';
import { LineBody } from './window/line-body';
import { LineMain } from './window/line-main';
import { LineMore } from './window/line-more';
import { LineOnTop } from './window/line-on-top';
import { LineStore, type LineArrival } from './window/line-store';

/**
 * One production line in its side window (association_docs#89), over any page: the lines list, the home, the board, a
 * report's row. Its page (`production-line-page.ts`) shows the same body. A list keeps `tab` in its address
 * (`line-address.ts`); without a binding the window keeps it to itself.
 */
@Component({
  selector: 'app-kitchen-line-window',
  imports: [AmsDrawer, LineBody, LineMain, LineMore, LineOnTop],
  providers: [LineStore],
  template: `
    <ams-drawer
      [open]="!!lineId()"
      [title]="store.line() ? store.name() : 'بند الإنتاج'"
      [band]="true"
      [chips]="chips()"
      [meta]="meta()"
      [pageLink]="pageLink()"
      sizeKey="kitchen-line"
      [fullOnPhone]="true"
      (closed)="closed.emit()"
    >
      @if (store.menu().length) {
        <app-kitchen-line-more amsDrawerFigure [onTop]="top" />
      }
      <app-kitchen-line-body />
      @if (store.main()) {
        <app-kitchen-line-main amsDrawerFoot />
      }
    </ams-drawer>
    <app-kitchen-line-on-top #top (deleted)="closed.emit()" />
  `,
})
export class KitchenLineWindow {
  protected readonly store = inject(LineStore);
  readonly lineId = input<string | null>(null);
  /** The open tab; none, or one the caller may not see, is «الآن». */
  readonly tab = model<string | null>(null);
  /** The run to show under «الإنتاج والسجل». */
  readonly run = input<string | null>(null);
  /** A card's button (`lineNow`'s action id): pressed once, when the line has loaded and still waits for it. */
  readonly startAction = input<string | null>(null);
  /** Of a line just made (`new-line.ts`): what is still missing. */
  readonly arrival = input<LineArrival | null>(null);
  readonly closed = output<void>();

  protected readonly chips = computed(() => {
    if (!this.store.line()) return [];
    const { label, variant } = this.store.pill();
    return [{ label, tone: variant }, ...(this.store.card()?.frozen ? [{ label: 'مجمّد' }] : [])];
  });
  protected readonly meta = computed(() => {
    const l = this.store.line();
    return l && `${isolate(l.number)} · ${number(l.plannedServings)} حصة · ${formatDateOnly(l.plannedDate)}`;
  });
  protected readonly pageLink = computed(() => {
    const id = this.lineId();
    return id && linePageUrl(id, this.store.tab(), this.store.tab() === 'log' ? this.store.run() : null);
  });

  constructor() {
    this.store.tabMoved = (tab) => this.tab.set(tab);
    effect(() => {
      const [id, run] = [this.lineId(), this.run()];
      untracked(() => this.store.show(id, run, this.startAction(), this.arrival()));
    });
    effect(() => this.store.asked.set(this.tab()));
  }
}
