import { Component } from '@angular/core';
import { IA_PAGES } from '@core/nav/ia';
import { InventoryReportsPage } from './reports-page';

/** «دفتر حركة المخزون» of the menu: the screen of the reports, fixed to that one report. */
@Component({
  selector: 'app-stock-ledger-page',
  imports: [InventoryReportsPage],
  template: `<app-inventory-reports-page fixed="stock-ledger" [about]="subtitle" />`,
})
export class StockLedgerPage {
  protected readonly subtitle = IA_PAGES.find((p) => p.id === 'ledger')?.subtitle ?? null;
}
