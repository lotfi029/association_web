import { Component, computed, inject, input, signal } from '@angular/core';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import type { LineMaterialsView } from '@data/kitchen/models/kv2.model';
import { AmsCard } from '@ui/card/card';
import { safeRxResource } from '@util/safe-resource';

/**
 * «المواد» of one production line: for each item what the line needs, what is already in its warehouse for it, what came
 * from another warehouse, what was used, what is on its way and what is left to buy. Money (unit price, value) only with
 * `Kitchen.Costing.View` - the API sends null otherwise.
 */
@Component({
  selector: 'app-kitchen-line-materials-tab',
  imports: [AmsCard],
  template: `
    @if (res.error()) {
      <p class="note note--danger" role="status">تعذّر تحميل المواد. <button type="button" class="linklike" (click)="reload()">إعادة المحاولة</button></p>
    } @else if (data(); as m) {
      <ams-card heading="المواد المطلوبة">
        @if (!m.approved) {
          <p class="muted">البند غير معتمد: الكميات محسوبة من نسخة الوصفة الحالية.</p>
        }
        <div class="scroll">
          <table class="mini" data-testid="line-materials-table">
            <thead>
              <tr>
                <th>الصنف</th>
                <th class="n">المطلوب</th>
                <th class="n">في المخزن له</th>
                <th class="n">من مخزن آخر</th>
                <th class="n">المستهلك</th>
                <th class="n">في الطريق</th>
                <th class="n">للشراء</th>
                @if (showMoney()) {
                  <th class="n">سعر الوحدة</th>
                  <th class="n">القيمة</th>
                }
              </tr>
            </thead>
            <tbody>
              @for (i of m.items; track i.itemId) {
                <tr>
                  <td>{{ i.itemNameAr ?? '—' }}</td>
                  <td class="n" dir="ltr">{{ number(i.needed) }}</td>
                  <td class="n" dir="ltr">{{ number(i.fromStore) }}</td>
                  <td class="n" dir="ltr">{{ number(i.fromWarehouse) }}</td>
                  <td class="n" dir="ltr">{{ number(i.consumed) }}</td>
                  <td class="n" dir="ltr">{{ number(i.onOrder) }}</td>
                  <td class="n" dir="ltr" [class.buy]="i.toBuy > 0">{{ number(i.toBuy) }}</td>
                  @if (showMoney()) {
                    <td class="n">{{ i.unitPrice === null ? '—' : money(i.unitPrice) }}</td>
                    <td class="n">{{ i.value === null ? '—' : money(i.value) }}</td>
                  }
                </tr>
              } @empty {
                <tr><td [attr.colspan]="showMoney() ? 9 : 7" class="muted">لا مواد لهذا البند.</td></tr>
              }
            </tbody>
            @if (showMoney() && m.items.length) {
              <tfoot>
                <tr>
                  <th colspan="8">الإجمالي</th>
                  <th class="n">{{ m.totalValue === null ? '—' : money(m.totalValue) }}</th>
                </tr>
              </tfoot>
            }
          </table>
        </div>
      </ams-card>
    } @else {
      <div class="loading">جارٍ التحميل…</div>
    }
  `,
  styleUrl: './kitchen-page.scss',
  styles: `
    .scroll { overflow-x: auto; position: relative; }
    .buy { color: var(--warning); font-weight: 600; }
  `,
})
export class LineMaterialsTab {
  private readonly api = inject(KitchenProductionApiService);
  private readonly permissions = inject(PermissionService);
  protected readonly number = number;
  protected readonly money = money;

  readonly lineId = input.required<string>();
  /** Grows when the line changed: the table reads again. */
  readonly version = input(0);

  private readonly tick = signal(0);
  protected readonly res = safeRxResource({
    params: () => ({ id: this.lineId(), v: this.version(), t: this.tick() }),
    stream: ({ params }) => this.api.lineMaterials(params.id),
  });
  protected readonly data = computed<LineMaterialsView | null>(() => (this.res.hasValue() ? (this.res.value() ?? null) : null));
  protected readonly showMoney = computed(() => this.permissions.has(KitchenPermissions.Costing.View));

  reload(): void {
    this.tick.update((t) => t + 1);
  }
}
