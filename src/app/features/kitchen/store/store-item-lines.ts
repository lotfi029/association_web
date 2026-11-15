import { Component, computed, input, model } from '@angular/core';
import { number } from '@core/format/format';
import type { KitchenStoreItem } from '@data/kitchen/models/kv2.model';
import { AmsButton } from '@ui/button/button';
import { AmsField, FieldOption } from '@ui/field/field';

/** One editable row of a kitchen return / write-off: an item from the kitchen store and its quantity (3 decimals). */
export interface StoreItemLine {
  readonly itemId: string;
  readonly qty: number | null;
}

/** The 3-decimal rule every kitchen material quantity follows (API: quantities take 3 decimals). */
export function validQty(q: number | null | undefined): q is number {
  return q !== null && q !== undefined && Number.isFinite(q) && q > 0 && Math.round(q * 1000) === q * 1000;
}

/**
 * KW5: the item lines of a kitchen return or write-off. Items are offered from the kitchen store (`/api/kitchen/store` -
 * what the kitchen actually holds, with its balance), so a line never names an item the store has none of. The server
 * still checks the line's balance (KM-3) and the store.
 */
@Component({
  selector: 'app-store-item-lines',
  imports: [AmsButton, AmsField],
  template: `
    @for (l of lines(); track $index; let i = $index) {
      <div class="line-row">
        <ams-field
          [label]="i === 0 ? 'الصنف' : ''"
          [aria-label]="'الصنف ' + (i + 1)"
          kind="select"
          [options]="itemOptions()"
          [value]="l.itemId"
          (valueChange)="setItem(i, $any($event) ?? '')"
        />
        <ams-field
          [label]="i === 0 ? 'الكمية' : ''"
          [aria-label]="'الكمية ' + (i + 1)"
          kind="number"
          [minValue]="0"
          [step]="0.001"
          [value]="l.qty"
          (valueChange)="setQty(i, $event)"
        />
        <ams-button variant="ghost" size="sm" [disabled]="lines().length === 1" (click)="remove(i)">حذف السطر</ams-button>
      </div>
    }
    <ams-button variant="secondary" size="sm" (click)="add()">+ صنف</ams-button>
  `,
  styleUrl: './kw-tabs.scss',
})
export class StoreItemLines {
  readonly storeItems = input<readonly KitchenStoreItem[]>([]);
  readonly lines = model<readonly StoreItemLine[]>([{ itemId: '', qty: null }]);

  protected readonly itemOptions = computed<readonly FieldOption[]>(() =>
    this.storeItems()
      .filter((i) => i.qty > 0)
      .map((i) => ({ value: i.itemId, label: `${i.itemNameAr ?? '—'} (الرصيد ${number(i.qty)})` })),
  );

  protected setItem(i: number, itemId: string): void {
    this.lines.update((ls) => ls.map((l, j) => (j === i ? { ...l, itemId } : l)));
  }

  protected setQty(i: number, value: string | number | null): void {
    const n = value === null || value === '' ? null : Number(value);
    this.lines.update((ls) => ls.map((l, j) => (j === i ? { ...l, qty: n !== null && Number.isFinite(n) ? n : null } : l)));
  }

  protected add(): void {
    this.lines.update((ls) => [...ls, { itemId: '', qty: null }]);
  }

  protected remove(i: number): void {
    this.lines.update((ls) => ls.filter((_, j) => j !== i));
  }
}
