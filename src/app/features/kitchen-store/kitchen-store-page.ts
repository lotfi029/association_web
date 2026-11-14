import { Component } from '@angular/core';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';

/**
 * INV3-KITCHEN-DEFERRED (web V3 plan WD3). Inventory V3 has no kitchen-store read: the kitchen-store overview, the stock
 * list, the kitchen requests and the stock-entry/count routes this dashboard was built on are gone, and a stock issue
 * to a kitchen is refused until the kitchen plan reconnects the two modules (API `Issue.KitchenNotAvailable`). The page
 * stays mounted on both routes (`/inventory/purchase-orders?tab=kitchen-stores`, `/kitchen/store`) and says so, rather than
 * calling routes that answer 404. The kitchen plan rebuilds it.
 */
@Component({
  selector: 'app-kitchen-store-page',
  imports: [AmsCard, AmsEmpty],
  template: `
    <ams-card>
      <ams-empty message="متاح بعد ربط المطبخ">
        <p class="deferred">
          مخزن المطبخ وطلبات المطبخ والصرف إلى المطبخ متوقفة مؤقتًا حتى يُربط المطبخ بالمخزن الجديد.
          أوامر الشراء ما زالت متاحة من تبويب «أوامر الشراء».
        </p>
      </ams-empty>
    </ams-card>
  `,
  styles: `
    .deferred {
      margin: var(--s2) 0 0;
      color: var(--text-3);
      font-size: 13px;
    }
  `,
})
export class KitchenStorePage {}
