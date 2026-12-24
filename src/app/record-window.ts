import { HttpErrorResponse } from '@angular/common/http';
import { ApplicationRef, ComponentRef, EnvironmentInjector, Injector, Type, createComponent, inject } from '@angular/core';
import { NavigationStart, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import type { RecordRef, RecordWindow } from '@core/nav/record-window';
import { DocumentsApiService } from '@data/inventory/documents-api.service';
import { WarehousesApiService } from '@data/inventory/warehouses-api.service';
import { SuppliersApiService } from '@data/suppliers/suppliers-api.service';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { ToastBus } from '@util/toast-bus';

/**
 * The app root's `RECORD_WINDOW`: the record's own window, as its list opens it, created on demand over the current page
 * and destroyed when it closes or the page is left. Each is loaded lazily, so it stays in its feature's chunk.
 */
export function recordWindow(): RecordWindow {
  const appRef = inject(ApplicationRef);
  const environmentInjector = inject(EnvironmentInjector);
  const errors = inject(ErrorDisplayService);
  const toast = inject(ToastBus);
  // The windows built on `ams-dialog` open at the side here too.
  const elementInjector = Injector.create({ providers: [{ provide: AMS_WINDOW_PLACEMENT, useValue: 'side' }], parent: environmentInjector });
  let current: ComponentRef<unknown> | null = null;
  /** Counts what was asked for: a window still loading when another is opened, or the page is left, never appears. */
  let asked = 0;

  const close = () => {
    asked++;
    if (!current) return;
    appRef.detachView(current.hostView);
    current.destroy();
    current = null;
  };
  inject(Router).events.subscribe((event) => {
    if (event instanceof NavigationStart) close();
  });

  const show = <T>(type: Type<T>, inputs: Readonly<Record<string, unknown>>): ComponentRef<T> => {
    close();
    const ref = createComponent(type, { environmentInjector, elementInjector });
    for (const [name, value] of Object.entries(inputs)) ref.setInput(name, value);
    appRef.attachView(ref.hostView);
    document.body.appendChild(ref.location.nativeElement as HTMLElement);
    current = ref;
    return ref;
  };

  const fail = (error: unknown) =>
    toast.show(error instanceof HttpErrorResponse ? errors.messageFor(error) : 'تعذّر فتح السجل.', 'danger');

  const open = async (ref: RecordRef, changed: () => void): Promise<void> => {
    close();
    const mine = asked;
    const left = () => mine !== asked;
    const { id } = ref;
    switch (ref.kind) {
      case 'transaction': {
        const { TransactionDrawer } = await import('@features/finance/transactions/transaction-drawer');
        if (left()) return;
        const { instance } = show(TransactionDrawer, { transactionId: id });
        instance.closed.subscribe(close);
        instance.changed.subscribe(changed);
        instance.openOther.subscribe((other) => start({ kind: 'transaction', id: other }, changed));
        return;
      }
      case 'account': {
        const { AccountDrawer } = await import('@features/finance/accounts/account-drawer');
        if (left()) return;
        const { instance } = show(AccountDrawer, { accountId: id });
        instance.closed.subscribe(close);
        instance.changed.subscribe(changed);
        return;
      }
      case 'fund': {
        const { FundDrawer } = await import('@features/finance/funds/fund-drawer');
        if (left()) return;
        const { instance } = show(FundDrawer, { fundId: id });
        instance.closed.subscribe(close);
        instance.changed.subscribe(changed);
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
      if (current === window) window.setInput(input, row);
    }, fail);
  };
  const start = (ref: RecordRef, changed: () => void) => void open(ref, changed).catch(fail);

  return { open: start };
}
