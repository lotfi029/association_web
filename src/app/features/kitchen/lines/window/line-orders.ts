import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { kitchenOrderPageLink } from '@core/nav/record-pages';
import { PermissionService } from '@core/permissions/permission.service';
import { LineStore } from './line-store';

/** The purchase orders the line waits for. Each number leads to the order's own page: no record opens on top of another. */
@Component({
  selector: 'app-kitchen-line-orders',
  imports: [RouterLink],
  template: `
    <ul>
      @for (o of orders(); track o.id) {
        <li>
          @if (o.link) {
            <a [routerLink]="o.link" [attr.data-testid]="'line-order-' + o.id">أمر الشراء <span dir="ltr">{{ o.number ?? '—' }}</span></a>
          } @else {
            <span [attr.data-testid]="'line-order-' + o.id">أمر الشراء <span dir="ltr">{{ o.number ?? '—' }}</span></span>
          }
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
  private readonly store = inject(LineStore);
  private readonly permissions = inject(PermissionService);
  protected readonly orders = computed(() => this.store.orders().map((o) => ({ ...o, link: kitchenOrderPageLink(o.id, (p) => this.permissions.has(p)) })));
  protected readonly words = { pending: 'يُنشأ الآن', draft: 'لم يُؤكَّد', open: 'في الطريق', arrived: 'استُلم' } as const;
}
