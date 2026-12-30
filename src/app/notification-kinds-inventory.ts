import { HttpErrorResponse } from '@angular/common/http';
import { EnvironmentInjector, createEnvironmentInjector, inject, runInInjectionContext } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { filter, firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { StockReportsApiService } from '@data/inventory/stock-reports-api.service';
import type { NotificationKinds } from '@data/notifications/notification.model';
import { ToastBus } from '@util/toast-bus';

const { PurchaseOrders, Reports, Stock } = InventoryPermissions;

/** The kinds of «المخزون». Call it in an injection context. */
export function inventoryNotificationKinds(): NotificationKinds {
  const parent = inject(EnvironmentInjector);
  const permissions = inject(PermissionService);
  const reports = inject(StockReportsApiService);
  const errors = inject(ErrorDisplayService);
  const toast = inject(ToastBus);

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

  return {
    // An item under its reorder level.
    11: {
      pageLabel: 'الأصناف',
      action: 'شراء',
      allowed: () => permissions.has(PurchaseOrders.Manage) && permissions.hasAny([Reports.View, Stock.View]),
      open: (itemId, changed) =>
        void buy(itemId, changed).catch((error: unknown) =>
          toast.show(error instanceof HttpErrorResponse ? errors.messageFor(error) : 'تعذّر فتح أمر الشراء.', 'danger'),
        ),
    },
  };
}
