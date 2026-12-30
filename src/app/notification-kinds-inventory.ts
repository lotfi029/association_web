import { HttpErrorResponse } from '@angular/common/http';
import { EnvironmentInjector, createEnvironmentInjector, inject, runInInjectionContext } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { type Params, Router } from '@angular/router';
import { filter, firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PURCHASE_ORDER_READ } from '@core/nav/record-pages';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions, type Permission } from '@core/permissions/permissions';
import { receiptOfOrder } from '@data/inventory/order-step';
import { StockReportsApiService } from '@data/inventory/stock-reports-api.service';
import type { NotificationAction, NotificationKinds } from '@data/notifications/notification.model';
import { ToastBus } from '@util/toast-bus';

const { Lending, PurchaseOrders, Reports, Retirement, Stock, StockEntries } = InventoryPermissions;

/** The kinds of «المخزون». Call it in an injection context. */
export function inventoryNotificationKinds(): NotificationKinds {
  const parent = inject(EnvironmentInjector);
  const permissions = inject(PermissionService);
  const reports = inject(StockReportsApiService);
  const errors = inject(ErrorDisplayService);
  const toast = inject(ToastBus);
  const router = inject(Router);

  /** «شراء», as on the item's own page: a new order filled with what is short of it now. */
  const buy = async (itemId: string, changed: () => void): Promise<void> => {
    const [{ itemBuying }, { items: rows }] = await Promise.all([import('@features/inventory/items/item-buy'), firstValueFrom(reports.lowStock({ itemIds: [itemId] }))]);
    if (rows.length === 0) {
      toast.show('لم يعد الصنف تحت حد الطلب.');
      changed();
      return;
    }
    const injector = createEnvironmentInjector([], parent);
    try {
      await runInInjectionContext(injector, async () => {
        const buying = itemBuying(() => rows, changed);
        await firstValueFrom(toObservable(buying.settled).pipe(filter(Boolean)));
        const shortages = buying.buyable(rows);
        if (shortages.length) buying.buy(shortages);
        else toast.show('ليس لك مخزن تشتري له هذا الصنف.');
      });
    } finally {
      injector.destroy();
    }
  };

  /** Opens the loan on the lending page, at one of its forms (`lending-address.ts`). */
  const loanForm = (form: 'return' | 'period', label: string): NotificationAction => ({
    label,
    allowed: () => permissions.has(Lending.View) && permissions.has(Lending.Manage),
    open: (open) => void router.navigate(['/inventory/lending'], { queryParams: { open, do: form } }),
  });

  /** A button that only goes to the page where it is done: `needs` are all of them, `reads` any one. */
  const goTo = (label: string, needs: readonly string[], path: string, query: (id: string) => Params, reads: readonly Permission[] = []): NotificationAction => ({
    label,
    allowed: () => needs.every((p) => permissions.has(p)) && (!reads.length || permissions.hasAny(reads)),
    open: (id) => void router.navigate([path], { queryParams: query(id) }),
  });

  return {
    // An item under its reorder level.
    11: {
      pageLabel: 'الأصناف',
      actions: [
        {
          label: 'شراء',
          allowed: () => permissions.has(PurchaseOrders.Manage) && permissions.hasAny([Reports.View, Stock.View]),
          open: (itemId, changed) =>
            void buy(itemId, changed).catch((error: unknown) =>
              toast.show(error instanceof HttpErrorResponse ? errors.messageFor(error) : 'تعذّر فتح أمر الشراء.', 'danger'),
            ),
        },
      ],
    },
    // A transfer on its way. Who receives for the kitchen only may not read it on that page: they are told, with no button.
    12: {
      pageLabel: 'المستندات',
      actions: [goTo('استلام', [StockEntries.View, StockEntries.Receive], '/inventory/documents', (open) => ({ open, do: 'receive' }))],
    },
    // A loan whose return is near, or late.
    13: { pageLabel: 'الإعارات', actions: [loanForm('return', 'إرجاع'), loanForm('period', 'تمديد')] },
    // An open loan that needs follow-up.
    14: { pageLabel: 'الإعارات', actions: [loanForm('return', 'إرجاع'), loanForm('period', 'تحديد موعد')] },
    // An order whose goods are due, or late: the receipt filled with what is left of it, as «استلام» of its page. The receipt reads the order.
    15: { pageLabel: 'أوامر الشراء', actions: [goTo('استلام', [StockEntries.Create], '/inventory/documents/new', receiptOfOrder, PURCHASE_ORDER_READ)] },
    // A request to take devices out for good.
    17: {
      pageLabel: 'التكهين',
      actions: [goTo('تكهين', [Retirement.Request], '/inventory/lending', (open) => ({ tab: 'retirement', open, do: 'retire' }))],
    },
    // A person who holds a loan died, or left the family: it only informs, and opens the loan.
    18: {
      pageLabel: 'الإعارات',
      actions: [],
      informs: { allowed: () => permissions.has(Lending.View), open: (open) => void router.navigate(['/inventory/lending'], { queryParams: { open } }) },
    },
  };
}
