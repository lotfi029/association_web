import { Component, input } from '@angular/core';
import { number } from '@core/format/format';
import type { LineMaterialItem } from '@data/kitchen/models/kv2.model';

/** Items and one quantity each: what is still to buy, or (`coming`) what is on its way. */
@Component({
  selector: 'app-kitchen-line-short-list',
  template: `
    <ul>
      @for (i of items(); track i.itemId) {
        <li><span>{{ i.itemNameAr ?? '—' }}</span><span class="num" dir="ltr">{{ number(coming() ? i.onOrder : i.toBuy) }}</span></li>
      }
    </ul>
  `,
  styles: `
    ul { list-style: none; margin: 0; padding: 0; }
    li { display: flex; justify-content: space-between; gap: var(--s3); padding: var(--s2) 0; border-block-end: 1px solid var(--border); }
  `,
})
export class LineShortList {
  readonly items = input.required<readonly LineMaterialItem[]>();
  readonly coming = input(false);
  protected readonly number = number;
}
