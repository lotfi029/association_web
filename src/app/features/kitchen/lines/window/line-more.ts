import { Component, computed, inject, input } from '@angular/core';
import { injectDocumentsExport } from '@data/exports/documents-export';
import { AmsMenuButton, type MenuItem } from '@ui/menu-button/menu-button';
import { Paper } from '@util/paper';
import type { LineOnTop } from './line-on-top';
import { LineStore, type LineMenuId } from './line-store';

/** «المزيد»: every action but the main one. */
@Component({
  selector: 'app-kitchen-line-more',
  imports: [AmsMenuButton],
  template: `<ams-menu-button label="المزيد" icon="menu" variant="secondary" testId="line-more" [items]="items()" (selected)="choose($event)" />`,
})
export class LineMore {
  private readonly store = inject(LineStore);
  private readonly paper = inject(Paper);
  readonly onTop = input.required<LineOnTop>();
  /** EXP-K: the line's card as one file. */
  private readonly exporting = injectDocumentsExport('production-lines', true);
  protected readonly items = computed<readonly MenuItem[]>(() => [
    ...this.store.menu().map((m) => ({ ...m, path: null, query: null, disabled: m.id === 'print' && this.exporting.printing() })),
    ...this.exporting.items().map((i) => ({ ...i, disabled: this.exporting.busy(), group: 'تصدير' })),
  ]);

  protected choose(id: string): void {
    const { store } = this;
    if (this.exporting.items().some((i) => i.id === id)) return void this.exporting.run([store.line()!.id], id);
    switch (id as LineMenuId) {
      case 'purchase':
        store.goTo('now');
        return store.buying.set(true);
      case 'edit':
        store.goTo('now');
        return store.editing.set(true);
      case 'extra':
        return store.goTo('materials');
      case 'other-cost':
        return store.goTo('cost');
      case 'meals-out':
      case 'meals-back':
        store.goTo('log');
        return store.openMove(id === 'meals-out' ? 'out' : 'back');
      case 'print':
        return this.paper.print(() => void this.exporting.print(store.line()!.id));
      case 'cancel':
        return this.onTop().askCancel();
      case 'delete':
        return this.onTop().askDelete();
    }
  }
}
