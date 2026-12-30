import { HttpErrorResponse } from '@angular/common/http';
import { EnvironmentInjector, Injector, type Type, inject } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import type { NotificationAction, NotificationKinds } from '@data/notifications/notification.model';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { pageThrough } from '@util/page-through';
import { ToastBus } from '@util/toast-bus';
import { closeProgram } from './close-program';
import { windowHost } from './window-host';

const { Sponsorships, SponsorOrders, SponsorPayments } = BeneficiariesPermissions;

/** The kinds of «الكفالات» (1 to 6; association_docs#299). The windows open over the current page, except the payout order, which is
 * made on its own page. Call it in an injection context. */
export function sponsorshipNotificationKinds(): NotificationKinds {
  const permissions = inject(PermissionService);
  const api = inject(SpnApiService);
  const errors = inject(ErrorDisplayService);
  const toast = inject(ToastBus);
  const router = inject(Router);
  const program = closeProgram();
  const host = windowHost(Injector.create({ providers: [{ provide: AMS_WINDOW_PLACEMENT, useValue: 'side' }], parent: inject(EnvironmentInjector) }));

  const action = (label: string, permission: string, open: (recordId: string, changed: () => void) => void | Promise<void>): NotificationAction => ({
    label,
    allowed: () => permissions.has(Sponsorships.View) && permissions.has(permission),
    open: (recordId, changed) =>
      void Promise.resolve(open(recordId, changed)).catch((error: unknown) =>
        toast.show(error instanceof HttpErrorResponse ? errors.messageFor(error) : 'تعذّر فتح النافذة.', 'danger'),
      ),
  });

  /** A window that closes itself through its `open`. It says what it saved right after it closes, so it goes a moment later. */
  const show = <T extends { readonly open: { subscribe(next: (open: boolean) => void): unknown } }>(type: Type<T>, inputs: Readonly<Record<string, unknown>>): T => {
    const window = host.show(type, { ...inputs, open: true });
    window.instance.open.subscribe((open) => {
      if (!open) queueMicrotask(() => host.isOpen(window) && host.close());
    });
    return window.instance;
  };

  const recordPayment = async (presetSupplierId: string, changed: () => void): Promise<void> => {
    const left = host.ask();
    const { SpnPaymentForm } = await import('@features/sponsors/engine/payments/spn-payment-form');
    if (!left()) show(SpnPaymentForm, { presetSupplierId }).saved.subscribe(changed);
  };

  const changeEnd = async (sponsorshipId: string, changed: () => void): Promise<void> => {
    const left = host.ask();
    const { SpnSponsorshipForm } = await import('@features/sponsors/engine/sponsorships/spn-sponsorship-form');
    if (!left()) show(SpnSponsorshipForm, { sponsorshipId }).saved.subscribe(changed);
  };

  const finishOrder = async (orderId: string, changed: () => void): Promise<void> => {
    const left = host.ask();
    const { SpnOrderWindow } = await import('@features/sponsors/engine/orders/spn-order-window');
    if (!left()) show(SpnOrderWindow, { orderId }).changed.subscribe(changed);
  };

  /** The payment's sponsor and amount are asked for first: nobody confirms what the window does not say. */
  const confirmPayment = async (paymentId: string, changed: () => void): Promise<void> => {
    const left = host.ask();
    const [{ SpnConfirmWindow }, { confirmedText }, { items }] = await Promise.all([
      import('@features/sponsors/engine/payments/spn-confirm-window'),
      import('@features/sponsors/engine/payments/payment-confirmed'),
      pageThrough((page, pageSize) => firstValueFrom(api.payments({ status: 'Pending', page, pageSize })), { firstPage: 0 }),
    ]);
    if (left()) return;
    const payment = items.find((p) => p.id === paymentId);
    if (!payment) {
      toast.show('لم يعد المبلغ بانتظار التأكيد.');
      changed();
      return;
    }
    const { instance } = host.show(SpnConfirmWindow, { paymentId, amount: payment.amount, sponsorNameAr: payment.supplierNameAr });
    instance.closed.subscribe(() => host.close());
    instance.confirmed.subscribe(() => {
      host.close();
      changed();
      void confirmedText(api, payment).then((text) => toast.show(text, 'success'));
    });
  };

  const linkNeed = async (needId: string, changed: () => void): Promise<void> => {
    const left = host.ask();
    const { SpnLinkWindow } = await import('@features/sponsors/engine/needs/spn-link-window');
    if (left()) return;
    const { instance } = host.show(SpnLinkWindow, { needId });
    instance.closed.subscribe(() => host.close());
    instance.linked.subscribe(() => {
      host.close();
      changed();
    });
  };

  return {
    // A sponsor who pays soon, or is late.
    1: { pageLabel: 'الكفلاء', actions: [action('تسجيل دفعة', SponsorPayments.Record, recordPayment)] },
    // A sponsorship whose payout is due (`spn-due-tab.ts`).
    2: {
      pageLabel: 'المستحقات القادمة',
      actions: [action('إعداد أمر صرف', SponsorOrders.Prepare, (order) => void router.navigate(['/sponsorships'], { queryParams: { tab: 'due', order } }))],
    },
    // A sponsorship that ends soon, or today.
    3: {
      pageLabel: 'الكفالات',
      actions: [
        action('تغيير النهاية', Sponsorships.Manage, changeEnd),
        action('إغلاق البرنامج', Sponsorships.Manage, (sponsorshipId, changed) => program.open({ sponsorshipId }, changed)),
      ],
    },
    // An amount from a sponsor that nobody confirmed.
    4: { pageLabel: 'الدفعات', actions: [action('تأكيد', SponsorPayments.Record, confirmPayment)] },
    // A payout order that is not finished.
    5: { pageLabel: 'أوامر الصرف', actions: [action('إكمال', SponsorOrders.Prepare, finishOrder)] },
    // A need with no sponsorship.
    6: { pageLabel: 'احتياجات الكفالات', actions: [action('ربط بكفالة', Sponsorships.Manage, linkNeed)] },
  };
}
