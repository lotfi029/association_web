import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { number } from '@core/format/format';
import { AmsCard } from '@ui/card/card';
import { AmsDate } from '@ui/date/date';
import { AmsTableCards } from '@ui/table/table-cards';
import { KitchenMealMove } from '../../shared/meal-move';
import { LineStore } from './line-store';

/** The meals the line made, and moving ready ones to a warehouse and back (opened from «المزيد»). */
@Component({
  selector: 'app-kitchen-line-batches',
  imports: [AmsTableCards, AmsCard, AmsDate, KitchenMealMove, RouterLink],
  template: `
    <ams-card heading="الدفعات">
      <div class="scroll">
        <table amsCards class="mini" data-testid="line-batches">
          <thead><tr><th>الدفعة</th><th class="n">منتج</th><th class="n">في المطبخ</th><th class="n">في المخازن</th><th>تنتهي</th></tr></thead>
          <tbody>
            @for (b of store.batches(); track b.id) {
              <tr>
                <td>
                  @if (store.canOpenBatches()) {
                    <a routerLink="/kitchen/meals" [queryParams]="{ tab: 'batches', open: b.id }" dir="ltr">{{ b.number }}</a>
                  } @else {
                    <bdi dir="ltr">{{ b.number }}</bdi>
                  }
                </td>
                <td class="n" dir="ltr">{{ number(b.produced) }}</td>
                <td class="n" dir="ltr">{{ number(b.remaining) }}</td>
                <td class="n" dir="ltr">{{ number(b.inWarehouse) }}</td>
                <td><ams-date [value]="b.useByUtc" time /></td>
              </tr>
            } @empty {
              <tr><td colspan="5" class="muted">لا دفعات بعد.</td></tr>
            }
          </tbody>
        </table>
      </div>
      @if (store.moving(); as way) {
        <app-kitchen-meal-move class="no-print" testId="line-move" [lineId]="store.id()!" [way]="way" [once]="store.moveOnce(way)" [batches]="store.batches()" [answered]="reread" (closed)="store.moving.set(null)" />
      }
    </ams-card>
  `,
  styleUrl: '../kitchen-page.scss',
})
export class LineBatches {
  protected readonly store = inject(LineStore);
  protected readonly number = number;
  protected readonly reread = () => this.store.reload();
}
