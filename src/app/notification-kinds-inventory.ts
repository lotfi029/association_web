import { HttpErrorResponse } from '@angular/common/http';
import { EnvironmentInjector, createEnvironmentInjector, inject, runInInjectionContext } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { filter, firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { StockReportsApiService } from '@data/inventory/stock-reports-api.service';
import type { NotificationAction, NotificationKinds } from '@data/notifications/notification.model';
import { ToastBus } from '@util/toast-bus';

const { Lending, PurchaseOrders, Reports, Stock } = InventoryPermissions;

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
    // A loan whose return is near, or late.
    13: { pageLabel: 'الإعارات', actions: [loanForm('return', 'إرجاع'), loanForm('period', 'تمديد')] },
    // An open loan that needs follow-up.
    14: { pageLabel: 'الإعارات', actions: [loanForm('return', 'إرجاع'), loanForm('period', 'تحديد موعد')] },
  };
}
