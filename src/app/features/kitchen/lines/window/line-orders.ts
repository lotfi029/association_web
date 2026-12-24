import { Component, inject } from '@angular/core';
import { PURCHASE_ORDER_WINDOW } from '@core/kitchen/purchase-order-window';
import { LineStore } from './line-store';

/** The purchase orders the line waits for, each opening its own window. */
@Component({
  selector: 'app-kitchen-line-orders',
  template: `
    <ul>
      @for (o of store.orders(); track o.id) {
        <li>
          <button type="button" class="linklike" [attr.data-testid]="'line-order-' + o.id" (click)="open(o.id)">
            أمر الشراء <span dir="ltr">{{ o.number ?? '—' }}</span>
          </button>
          <span class="muted">{{ words[o.state] }}</span>
        </li>
      }
    </ul>
  `,
  styleUrl: '../kitchen-page.scss',
  styles: `
    ul { list-style: none; margin: 0; padding: 0; }
    li { display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--s2); padding: var(--s2) 0; border-block-end: 1px solid var(--border); }
  `,
})
export class LineOrders {
  protected readonly store = inject(LineStore);
  private readonly window = inject(PURCHASE_ORDER_WINDOW);
  protected readonly words = { pending: 'يُنشأ الآن', draft: 'لم يبدأ', open: 'في الطريق', arrived: 'استُلم' } as const;

  open(id: string): void {
    this.window.open(id, { changed: () => this.store.reload(), closed: () => this.store.reload() });
  }
}
