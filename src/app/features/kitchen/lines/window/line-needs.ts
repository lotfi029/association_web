import { Component, computed, inject, input } from '@angular/core';
import { money, number } from '@core/format/format';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import { AmsCard } from '@ui/card/card';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsTableCards } from '@ui/table/table-cards';
import { LineStore } from './line-store';
import { lineRead } from './row-edits';

/**
 * «المواد» of a line: while it is open, what each item needs, has, has coming and still lacks; once it is closed the API plans
 * nothing for it, so what it used and what is left of it. Values only for who may see costs.
 */
@Component({
  selector: 'app-kitchen-line-needs',
  imports: [AmsCard, AmsLoadError, AmsLoading, AmsTableCards],
  template: `
    <ams-card heading="المواد">
      @if (!store.isOpen()) {
        <table amsCards class="lines ams-cards-phone" data-testid="line-materials-table">
          <thead>
            <tr>
              <th scope="col">الصنف</th>
              <th scope="col" class="num">المطلوب</th>
              <th scope="col" class="num">المستهلك</th>
              <th scope="col" class="num">الهدر</th>
              <th scope="col" class="num">المتبقي</th>
            </tr>
          </thead>
          <tbody>
            @for (m of store.card()!.materials; track m.itemId) {
              <tr>
                <th scope="row">
                  <div class="cell">
                    <strong>{{ m.itemNameAr ?? '—' }}</strong>
                    <span>{{ about(m.itemId) }}</span>
                  </div>
                </th>
                <td class="num" data-label="المطلوب">{{ number(m.plannedTotal) }}</td>
                <td class="num" data-label="المستهلك">{{ number(m.consumed) }}</td>
                <td class="num" data-label="الهدر">{{ number(m.wasted) }}</td>
                <td class="num" data-label="المتبقي">{{ number(left().get(m.itemId) ?? 0) }}</td>
              </tr>
            } @empty {
              <tr><td colspan="5" class="muted">لا مواد لهذا البند.</td></tr>
            }
          </tbody>
        </table>
      } @else if (needs.hasValue()) {
        @let view = needs.value()!;
        @if (!view.approved) {
          <p class="muted">البند غير مفعّل: الكميات محسوبة من نسخة الوصفة الحالية.</p>
        }
        <table amsCards class="lines ams-cards-phone" data-testid="line-materials-table">
          <thead>
            <tr>
              <th scope="col">الصنف</th>
              <th scope="col" class="num">المطلوب</th>
              <th scope="col" class="num">المتاح</th>
              <th scope="col" class="num">في الطريق</th>
              <th scope="col" class="num">ينقص</th>
              @if (store.seesCost()) {
                <th scope="col" class="num">القيمة</th>
              }
            </tr>
          </thead>
          <tbody>
            @for (i of view.items; track i.itemId) {
              <tr>
                <th scope="row">
                  <div class="cell">
                    <strong>{{ i.itemNameAr ?? '—' }}</strong>
                    <span>{{ about(i.itemId) }}</span>
                  </div>
                </th>
                <td class="num" data-label="المطلوب">{{ number(i.needed) }}</td>
                <td class="num" data-label="المتاح">{{ number(i.fromStore + i.fromWarehouse) }}</td>
                <td class="num" data-label="في الطريق">{{ number(i.onOrder) }}</td>
                <td class="num" data-label="ينقص"><span [class.short]="i.toBuy > 0">{{ number(i.toBuy) }}</span></td>
                @if (store.seesCost()) {
                  <td class="num" data-label="القيمة">
                    <div class="cell">
                      {{ money(i.value) }}
                      @if (i.unitPrice !== null) {
                        <span>{{ money(i.unitPrice) }} للوحدة</span>
                      }
                    </div>
                  </td>
                }
              </tr>
            } @empty {
              <tr><td [attr.colspan]="store.seesCost() ? 6 : 5" class="muted">لا مواد لهذا البند.</td></tr>
            }
          </tbody>
        </table>
        @if (store.seesCost() && view.items.length) {
          <p class="total">قيمة المواد المطلوبة: <strong>{{ money(view.totalValue) }}</strong></p>
        }
      } @else if (needs.error()) {
        <ams-load-error [compact]="true" message="تعذّر تحميل المواد." (retried)="needs.reload()" />
      } @else {
        <ams-loading [compact]="true" />
      }
    </ams-card>
  `,
  styleUrl: './line-rows.scss',
  styles: `.total { margin: var(--s3) 0 0; }`,
})
export class LineNeeds {
  protected readonly store = inject(LineStore);
  private readonly api = inject(KitchenProductionApiService);
  protected readonly number = number;
  protected readonly money = money;

  /** The tab was opened: only then are the materials read. */
  readonly on = input(false);
  protected readonly needs = lineRead((id) => this.api.lineMaterials(id), () => this.on() && this.store.isOpen());

  /** What is left of each item now: the card of a produced line stays as it finished. */
  protected readonly left = computed(() => new Map(this.store.leftovers().map((m) => [m.itemId, m.retained])));

  /** The unit, and whether the line has the item only as an extra. */
  private readonly onCard = computed(() => new Map((this.store.card()?.materials ?? []).map((m) => [m.itemId, m])));
  protected about(itemId: string): string {
    const m = this.onCard().get(itemId);
    return [m?.unitNameAr, m?.isExtra ? 'إضافي' : null].filter(Boolean).join(' · ');
  }
}
