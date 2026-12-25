import { HttpErrorResponse } from '@angular/common/http';
import { type ComponentRef, EnvironmentInjector, Injector, type OutputRef, type Type, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { Router } from '@angular/router';
import { PURCHASE_ORDER_WINDOW } from '@core/kitchen/purchase-order-window';
import type { RecordRef, RecordWindow } from '@core/nav/record-window';
import { DocumentsApiService } from '@data/inventory/documents-api.service';
import { WarehousesApiService } from '@data/inventory/warehouses-api.service';
import { SuppliersApiService } from '@data/suppliers/suppliers-api.service';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { ToastBus } from '@util/toast-bus';
import { windowHost } from './window-host';

/** A record's window that needs its id and nothing else. */
interface PlainWindow {
  readonly closed: OutputRef<void>;
  readonly changed: OutputRef<void>;
  /** Another record of the same kind is to open in its place. */
  readonly openOther?: OutputRef<string>;
}

const PLAIN: Readonly<Record<'transaction' | 'account' | 'fund', { readonly input: string; readonly load: () => Promise<Type<PlainWindow>> }>> = {
  transaction: { input: 'transactionId', load: () => import('@features/finance/transactions/transaction-drawer').then((m) => m.TransactionDrawer) },
  account: { input: 'accountId', load: () => import('@features/finance/accounts/account-drawer').then((m) => m.AccountDrawer) },
  fund: { input: 'fundId', load: () => import('@features/finance/funds/fund-drawer').then((m) => m.FundDrawer) },
};

/**
 * The app root's `RECORD_WINDOW`: the record's own window, as its list opens it, created on demand over the current page
 * and destroyed when it closes or the page is left. Each is loaded lazily, so it stays in its feature's chunk.
 */
export function recordWindow(): RecordWindow {
  const environmentInjector = inject(EnvironmentInjector);
  const errors = inject(ErrorDisplayService);
  const toast = inject(ToastBus);
  const router = inject(Router);
  const purchaseOrders = inject(PURCHASE_ORDER_WINDOW);
  // The windows built on `ams-dialog` open at the side here too.
  const host = windowHost(Injector.create({ providers: [{ provide: AMS_WINDOW_PLACEMENT, useValue: 'side' }], parent: environmentInjector }));
  const { show, close } = host;

  const fail = (error: unknown) =>
    toast.show(error instanceof HttpErrorResponse ? errors.messageFor(error) : 'تعذّر فتح السجل.', 'danger');

  const open = async (ref: RecordRef, changed: () => void): Promise<void> => {
    const left = host.ask();
    const { id } = ref;
    switch (ref.kind) {
      case 'transaction':
      case 'account':
      case 'fund': {
        const { input, load } = PLAIN[ref.kind];
        const type = await load();
        if (left()) return;
        const { instance } = show(type, { [input]: id });
        instance.closed.subscribe(close);
        instance.changed.subscribe(changed);
        instance.openOther?.subscribe((other) => start({ kind: ref.kind, id: other }, changed));
        return;
      }
      case 'partyAccount': {
        const [{ PartyAccountWindow }, { PartyStatementWindow }] = await Promise.all([
          import('@features/finance/party-accounts/party-account-window'),
          import('@features/finance/party-accounts/party-statement-window'),
        ]);
        if (left()) return;
        const { instance } = show(PartyAccountWindow, { accountId: id });
        instance.closed.subscribe(close);
        instance.changed.subscribe(changed);
        instance.statement.subscribe((accountId) => show(PartyStatementWindow, { accountId }).instance.closed.subscribe(close));
        return;
      }
      case 'kitchenLine': {
        const { KitchenLineWindow } = await import('@features/kitchen/lines/line-window');
        if (left()) return;
        // The line's page tells no one what it did, so the report is read again when it closes.
        show(KitchenLineWindow, { lineId: id }).instance.closed.subscribe(() => {
          close();
          changed();
        });
        return;
      }
      case 'kitchenPurchaseOrder':
        purchaseOrders.open(id, { changed });
        return;
      case 'mealBatch': {
        const { MealBatchWindow } = await import('@features/kitchen/meals-out/meal-batch-window');
        if (left()) return;
        const { instance } = show(MealBatchWindow, { batchId: id });
        instance.closed.subscribe(close);
        instance.changed.subscribe(changed);
        instance.deleted.subscribe(() => {
          close();
          changed();
        });
        return;
      }
      case 'meal':
        await router.navigate(['/kitchen/masters/meals', id]);
        return;
      case 'item':
        await router.navigate(['/inventory/items', id]);
        return;
      case 'document': {
        const [{ DocumentRecordWindow }, { header }] = await Promise.all([
          import('@features/inventory/documents/list/document-record-window'),
          firstValueFrom(environmentInjector.get(DocumentsApiService).getById(id)),
        ]);
        if (left()) return;
        const { instance } = show(DocumentRecordWindow, { row: header, open: true });
        instance.open.subscribe((stays) => {
          if (!stays) close();
        });
        instance.changed.subscribe(changed);
        return;
      }
      // Neither has a read of one record: the window takes its row from the list, and again after a save.
      case 'supplier': {
        const read = async () => (await firstValueFrom(environmentInjector.get(SuppliersApiService).list(true))).find((s) => s.id === id) ?? null;
        const [{ SupplierDrawer }, supplier] = await Promise.all([import('@features/suppliers/drawer/supplier-drawer'), read()]);
        if (left()) return;
        const window = show(SupplierDrawer, { supplierId: id, supplier });
        window.instance.closed.subscribe(close);
        window.instance.saved.subscribe(() => refresh(window, 'supplier', read, changed));
        return;
      }
      case 'warehouse': {
        const read = async () => (await firstValueFrom(environmentInjector.get(WarehousesApiService).list(true, 'All'))).find((w) => w.id === id) ?? null;
        const [{ WarehouseDrawer }, warehouse] = await Promise.all([import('@features/inventory/warehouses/drawer/warehouse-drawer'), read()]);
        if (left()) return;
        const window = show(WarehouseDrawer, { warehouseId: id, warehouse });
        window.instance.closed.subscribe(close);
        window.instance.saved.subscribe(() => refresh(window, 'warehouse', read, changed));
        return;
      }
    }
  };

  const refresh = (window: ComponentRef<unknown>, input: string, read: () => Promise<unknown>, changed: () => void) => {
    changed();
    read().then((row) => {
      if (host.isOpen(window)) window.setInput(input, row);
    }, fail);
  };
  const start = (ref: RecordRef, changed: () => void) => void open(ref, changed).catch(fail);

  return { open: start };
}
