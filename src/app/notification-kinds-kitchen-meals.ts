import { HttpErrorResponse } from '@angular/common/http';
import { EnvironmentInjector, Injector, inject } from '@angular/core';
import { Router } from '@angular/router';
import { type Observable, firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PURCHASE_ORDER_WINDOW } from '@core/kitchen/purchase-order-window';
import { canOpen } from '@core/nav/ia';
import { RECORD_WINDOW, recordAnyOf } from '@core/nav/record-window';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions, type Permission } from '@core/permissions/permissions';
import { KitchenMealsOutApiService } from '@data/kitchen/kitchen-meals-out-api.service';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import type { NotificationAction, NotificationKinds } from '@data/notifications/notification.model';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { ToastBus } from '@util/toast-bus';
import { windowHost } from './window-host';

const { MaterialRequests, MealDistributions, MealWaste, Purchases, Stock } = KitchenPermissions;

/** The kinds of the kitchen's meals and purchases (19, 20 and 25 to 28; association_docs#301). Call it in an injection context. */
export function kitchenMealNotificationKinds(): NotificationKinds {
  const permissions = inject(PermissionService);
  const mealsOut = inject(KitchenMealsOutApiService);
  const production = inject(KitchenProductionApiService);
  const errors = inject(ErrorDisplayService);
  const toast = inject(ToastBus);
  const router = inject(Router);
  // The windows of the app root, asked for when one is to open: they are made beside this one.
  const injector = inject(EnvironmentInjector);
  const host = windowHost(Injector.create({ providers: [{ provide: AMS_WINDOW_PLACEMENT, useValue: 'side' }], parent: injector }));

  const has = (permission: string): boolean => permissions.has(permission as Permission);
  const mealsTab = (tab: 'batches' | 'distributions' | 'waste'): boolean => canOpen('/kitchen/meals', has, tab);
  const readsOrders = (): boolean => recordAnyOf({ kind: 'kitchenPurchaseOrder', id: '' }).some(has);

  /** Opens the action of a record that can be deleted. The check has not seen a delete of a moment ago: what it named is then done. */
  const still = async (read: Observable<unknown>, changed: () => void, open: () => unknown): Promise<void> => {
    try {
      await firstValueFrom(read);
      await open();
    } catch (error: unknown) {
      if (error instanceof HttpErrorResponse && error.status === 404) {
        toast.show('تم، ولا شيء ينتظر هنا.');
        changed();
        return;
      }
      toast.show(error instanceof HttpErrorResponse ? errors.messageFor(error) : 'تعذّر الفتح.', 'danger');
    }
  };

  /** «صرف» and «هدر» of a batch, as on the kitchen's home: a new one with the batch chosen. */
  const ofBatch = (label: string, tab: 'distributions' | 'waste', needs: Permission): NotificationAction => ({
    label,
    allowed: () => has(needs) && has(Stock.View) && mealsTab(tab),
    open: (batch, changed) => void still(mealsOut.batch(batch), changed, () => router.navigate(['/kitchen/meals'], { queryParams: { tab, new: 1, batch } })),
  });

  /** The order's own window, where it is confirmed or received. */
  const ofOrder = (label: string, needs: readonly Permission[]): NotificationAction => ({
    label,
    allowed: () => needs.some(has) && readsOrders(),
    open: (id, changed) => injector.get(PURCHASE_ORDER_WINDOW).open(id, { changed }),
  });

  const buyMaterials = async (lineId: string, changed: () => void): Promise<void> => {
    const left = host.ask();
    const { KitchenLineWindow } = await import('@features/kitchen/lines/line-window');
    if (left()) return;
    // The line's window tells no one what it did, so the notification is read again when it closes.
    host.show(KitchenLineWindow, { lineId, startAction: 'purchase' }).instance.closed.subscribe(() => {
      host.close();
      changed();
    });
  };

  return {
    // A batch of meals near its end.
    19: { pageLabel: 'الوجبات الجاهزة', actions: [ofBatch('صرف', 'distributions', MealDistributions.Create), ofBatch('هدر', 'waste', MealWaste.Create)] },
    // Meals that the system recorded as waste. It only informs: the batch opens as it is.
    20: {
      pageLabel: 'الوجبات الجاهزة',
      actions: [],
      informs: {
        allowed: () => recordAnyOf({ kind: 'mealBatch', id: '' }).some(has),
        open: (id, changed) => void still(mealsOut.batch(id), changed, () => injector.get(RECORD_WINDOW).open({ kind: 'mealBatch', id }, changed)),
      },
    },
    // A draft order that waited too long.
    25: { pageLabel: 'أوامر شراء المطبخ', actions: [ofOrder('تأكيد الأمر', [MaterialRequests.Submit, Purchases.Manage])] },
    // A confirmed order whose goods have not all come.
    26: { pageLabel: 'أوامر شراء المطبخ', actions: [ofOrder('استلام', [Purchases.Receive])] },
    // A document of meals whose day has come.
    27: {
      pageLabel: 'صرف الوجبات',
      actions: [
        {
          label: 'صرف',
          allowed: () => has(MealDistributions.Confirm) && mealsTab('distributions'),
          open: (open, changed) =>
            void still(mealsOut.distribution(open), changed, () => router.navigate(['/kitchen/meals'], { queryParams: { tab: 'distributions', open } })),
        },
      ],
    },
    // A line whose order was cancelled or came short.
    28: {
      pageLabel: 'بنود الإنتاج',
      actions: [
        {
          label: 'شراء المواد',
          allowed: () => has(MaterialRequests.Submit) && canOpen('/kitchen/production', has, 'lines'),
          open: (lineId, changed) => void still(production.line(lineId), changed, () => buyMaterials(lineId, changed)),
        },
      ],
    },
  };
}
