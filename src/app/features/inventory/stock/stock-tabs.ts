import { Component } from '@angular/core';
import { InventoryReportsPage } from '../reports/reports-page';

/**
 * INV3-W5: «الأرصدة والحركة» - each tab is a V3 report embedded through its one registry definition (`report-registry.ts`),
 * so the page and the reports hub never disagree. Gates (AF-7): the balance `Reports.View` or `Stock.View`, the ledger
 * `Reports.View` or `Transactions.View`.
 */
@Component({
  selector: 'app-stock-balance-tab',
  imports: [InventoryReportsPage],
  template: `<app-inventory-reports-page fixedKey="stock-balance" />`,
})
export class StockBalanceTab {}

@Component({
  selector: 'app-stock-ledger-tab',
  imports: [InventoryReportsPage],
  template: `<app-inventory-reports-page fixedKey="stock-ledger" />`,
})
export class StockLedgerTab {}
