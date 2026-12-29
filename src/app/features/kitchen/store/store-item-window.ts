import { Component, computed, effect, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatInstantCairo } from '@core/date/date';
import { money, number, qty } from '@core/format/format';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import { LineNamesStore } from '@data/kitchen/line-names.store';
import type { KitchenStoreItem } from '@data/kitchen/models/kv2.model';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsTableCards } from '@ui/table/table-cards';
import { enumLabel } from '@util/enum-labels';
import { safeRxResource } from '@util/safe-resource';
import type { ItemLeft } from './store-left';

/** The most movements the API sends (`Supply.cs`, `Take(200)`). */
const MOVES_LIMIT = 200;

/**
 * One item of the kitchen's store in its side window (association_docs#96): its figures, what closed lines still hold of it,
 * each with «إرجاع للمخزن», and its movements in the chosen warehouse. The list hands its row over. The API's movements are
 * those of the production lines: what only the shared stock took or gave has none.
 */
@Component({
  selector: 'app-kitchen-store-item-window',
  imports: [AmsTableCards, AmsButton, AmsDrawer, AmsLoadError, AmsLoading, RouterLink],
  template: `
    <ams-drawer sizeKey="kitchen-store-item" [open]="!!itemId()" [title]="title()" [meta]="warehouseName()" [band]="true" [tallOnPhone]="true" (closed)="closed.emit()">
      <div class="record" data-testid="store-item-window">
        @if (item(); as i) {
          <dl class="facts">
            <dt>الرصيد</dt>
            <dd>{{ qty(i.qty, unit()) }}</dd>
            <dt>مخصص للبنود</dt>
            <dd>{{ qty(i.attributed, unit()) }}</dd>
            <dt>مشترك</dt>
            <dd>{{ qty(i.shared, unit()) }}</dd>
            <dt>في الطريق</dt>
            <dd>{{ qty(i.inTransit, unit()) }}</dd>
            <dt>السعر</dt>
            <dd>{{ money(i.qty > 0 ? i.rate : null) }}</dd>
            <dt>القيمة</dt>
            <dd>{{ money(i.value) }}</dd>
          </dl>
        } @else if (!loading()) {
          <p class="note">هذا الصنف ليس في هذا المخزن الآن.</p>
        }
        @if (left(); as l) {
          <section aria-label="متبقٍ على بنود مغلقة">
            <h2 class="section-h">متبقٍ على بنود مغلقة</h2>
            <p class="muted">يبقى محجوزًا لبنده حتى تُرجعه للمخزن.</p>
            <ul class="rows" data-testid="store-item-left">
              @for (line of l.lines; track line.lineId) {
                <li class="row">
                  <div class="row__text">
                    <strong><a [routerLink]="['/kitchen/lines', line.lineId]">{{ line.name }}</a></strong>
                    <span><bdi dir="ltr">{{ line.number }}</bdi> · {{ qty(line.qty, l.unit) }}</span>
                  </div>
                  @if (canReturn()) {
                    <ams-button variant="secondary" (click)="returned.emit(line.lineId)" [attr.data-testid]="'store-return-' + line.number">إرجاع للمخزن</ams-button>
                  }
                </li>
              }
            </ul>
          </section>
        }
        <section aria-label="الحركات" data-testid="store-item-moves">
          <h2 class="section-h">الحركات</h2>
          @if (moves.value()?.movements; as rows) {
            @if (rows.length) {
              @if (rows.length >= limit) {
                <p class="muted">آخر {{ limit }} حركة.</p>
              }
              <table amsCards class="lines">
                <thead>
                  <tr>
                    <th scope="col">الحركة</th>
                    <th scope="col">التاريخ</th>
                    <th scope="col" class="num">الكمية</th>
                    <th scope="col" class="num">القيمة</th>
                  </tr>
                </thead>
                <tbody>
                  @for (m of rows; track $index) {
                    <tr>
                      <th scope="row">
                        <div class="cell">
                          <strong>{{ kind(m.kind) }}</strong>
                          <span>
                            <bdi>{{ lineNames.label(m.lineId, m.lineNumber) }}</bdi>
                            @if (m.documentNumber) {
                              · <bdi dir="ltr">{{ m.documentNumber }}</bdi>
                            }
                          </span>
                        </div>
                      </th>
                      <td>{{ formatInstantCairo(m.atUtc) }}</td>
                      <td class="num">{{ number(m.qty) }}</td>
                      <td class="num">{{ money(m.value) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            } @else {
              <p class="note">لا حركات لهذا الصنف على بنود الإنتاج في هذا المخزن.</p>
            }
          } @else if (moves.error()) {
            <ams-load-error [compact]="true" message="تعذّر تحميل الحركات." (retried)="moves.reload()" />
          } @else {
            <ams-loading [compact]="true" />
          }
        </section>
      </div>
    </ams-drawer>
  `,
  styleUrl: '../shared/kitchen-records.scss',
})
export class StoreItemWindow {
  private readonly api = inject(KitchenProductionApiService);
  protected readonly lineNames = inject(LineNamesStore);

  readonly itemId = input<string | null>(null);
  /** Its row in the store; none when the store has none of it now. */
  readonly item = input<KitchenStoreItem | null>(null);
  readonly unit = input<string | null>(null);
  /** The list is still reading the store. */
  readonly loading = input(false);
  readonly warehouseId = input<string | null>(null);
  readonly warehouseName = input<string | null>(null);
  readonly left = input<ItemLeft | null>(null);
  readonly canReturn = input(false);
  readonly closed = output<void>();
  /** «إرجاع للمخزن» on one of its lines. */
  readonly returned = output<string>();

  protected readonly limit = MOVES_LIMIT;
  protected readonly qty = qty;
  protected readonly money = money;
  protected readonly number = number;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected kind(kind: string): string {
    return enumLabel('lineMaterialKind', kind);
  }

  protected readonly moves = safeRxResource({
    params: () => {
      const [itemId, warehouseId] = [this.itemId(), this.warehouseId()];
      return itemId && warehouseId ? { itemId, warehouseId } : undefined;
    },
    stream: ({ params }) => this.api.storeItem(params.itemId, params.warehouseId),
  });
  protected readonly title = computed(() => this.item()?.itemNameAr ?? this.moves.value()?.itemNameAr ?? 'صنف');

  constructor() {
    effect(() => this.lineNames.resolve((this.moves.value()?.movements ?? []).map((m) => m.lineId)));
  }
}
