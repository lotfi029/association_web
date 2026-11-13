import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { formatInstantCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import {
  CANCELLABLE_EXTRA_STATUSES,
  EXTRA_STATUS_TONE,
  hasMoney,
  type ProductionExtraDetail,
  type ProductionExtraSummary,
} from '@data/kitchen/models/production-extra.model';
import { OPEN_ORDER_STATUSES, type ProductionOrderDetail } from '@data/kitchen/models/production-order.model';
import { ProductionExtrasApiService } from '@data/kitchen/production-extras-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { useResolvedNames } from '@data/reference/use-resolved-names';
import { enumLabel } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsField } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { kitchenExtraErrorMessage } from '../kitchen-extra-errors';
import { KitExtraReduceDialog, reduceBounds } from './reduce-dialog';
import { safeHttpResource } from '@util/safe-resource';

/** The one history note the API stores as a key (`ProductionExtra.Create`, "created"); every other note is stored in
 * Arabic and shown as it is. */
export const EXTRA_HISTORY_NOTES: Readonly<Record<string, string>> = { created: 'أُنشئ الطلب' };
export function extraHistoryNote(note: string | null): string | null {
  return note === null ? null : (EXTRA_HISTORY_NOTES[note] ?? note);
}

/** KXW-6 (P3, R2): why a cancel or reduce the caller could otherwise do is not offered. */
export const CANCEL_BLOCKED_TEXT = 'صُرف أو استُلم جزء منها — لا يمكن إلغاؤها';
export const CANCEL_BLOCKED_REDUCE_TEXT = 'صُرف أو استُلم جزء منها — لا يمكن إلغاؤها، ويمكن تخفيض الكمية.';
export const REDUCE_BLOCKED_TEXT = 'لا يمكن التخفيض: الكمية الحالية هي أقل ما يمكن (ما صُرف وما في المطبخ).';

/** What the detail says about the extra's use: in use = anything issued, received or consumed (the API then answers
 * `Extra.AlreadyInUse` to a cancel); reduce room = `reduceMinimum` ≤ quantity − step. Unknown (no detail) = no block. */
export interface ExtraUsage {
  readonly inUse: boolean;
  readonly reduceRoom: boolean;
}

/** W7 + KXW-6 (P3): what the caller may do on this extra — permission AND state, the same gates the endpoints apply,
 * and no button the API would refuse; a hidden cancel / reduce carries its reason line. */
export function extraActions(
  x: Pick<ProductionExtraSummary, 'status' | 'canApprove'>,
  has: (permission: string) => boolean,
  orderOpen: boolean | null,
  usage: ExtraUsage = { inUse: false, reduceRoom: true },
): {
  readonly approve: boolean;
  readonly reject: boolean;
  readonly cancel: boolean;
  readonly reduce: boolean;
  readonly ownRequest: boolean;
  readonly cancelBlocked: string | null;
  readonly reduceBlocked: string | null;
} {
  const pending = x.status === 'PendingApproval';
  const approver = has(KitchenPermissions.Extras.Approve) && pending;
  const mayCancel = has(KitchenPermissions.Extras.Cancel) && CANCELLABLE_EXTRA_STATUSES.includes(x.status);
  const mayReduce = has(KitchenPermissions.Extras.Cancel) && x.status === 'Approved' && orderOpen === true;
  const reduce = mayReduce && usage.reduceRoom;
  return {
    approve: approver && x.canApprove,
    reject: approver && x.canApprove,
    cancel: mayCancel && !usage.inUse,
    reduce,
    // SoD: the requester's own pending extra, seen by someone who otherwise approves
    ownRequest: approver && !x.canApprove,
    cancelBlocked: mayCancel && usage.inUse ? (reduce ? CANCEL_BLOCKED_REDUCE_TEXT : CANCEL_BLOCKED_TEXT) : null,
    reduceBlocked: mayReduce && !usage.reduceRoom ? REDUCE_BLOCKED_TEXT : null,
  };
}

/**
 * KXW-3 (FR-017, W-D3) — one extra: its facts, the split, issued / received / consumed / «مستلم غير محجوز للطلب» (N4),
 * the request and the purchase order by number, the decision and the history. Actions gated like their endpoints (W7):
 * approve / reject (`Extras.Approve`, pending, `canApprove` — SoD: «طلبتها أنت — يعتمدها شخص آخر», no buttons), cancel
 * (`Extras.Cancel`, pending or approved), reduce (`Extras.Cancel`, approved, its order open — the order is read only when
 * that gate otherwise passes). Money only when the API sends it (W-D4). Used by the extras tab, the order / plan
 * sections, Home and search (`?open=`) and the `/kitchen/extras/:id` page.
 */
@Component({
  selector: 'app-kit-extra-drawer',
  imports: [AmsButton, AmsDrawer, AmsField, AmsPill, AmsReasonDialog, KitExtraReduceDialog],
  templateUrl: './kit-extra-drawer.html',
  styleUrl: './kit-extra-drawer.scss',
})
export class KitExtraDrawer {
  private readonly api = inject(ProductionExtrasApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly router = inject(Router);
  private readonly permissions = inject(PermissionService);
  private readonly referenceStore = inject(ReferenceStore);
  protected readonly KitchenPermissions = KitchenPermissions;
  protected readonly money = money;
  protected readonly number = number;
  protected readonly hasMoney = hasMoney;
  protected readonly enumLabel = enumLabel;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly statusVariant = EXTRA_STATUS_TONE;
  protected readonly docStatusPill = docStatusPill;
  protected readonly historyNote = extraHistoryNote;

  readonly extraId = input.required<string | null>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly detail = safeHttpResource<ProductionExtraDetail>(() => {
    const id = this.extraId();
    return id ? `/api/kitchen/extras/${id}` : undefined;
  });
  protected readonly x = computed(() => this.detail.value()?.extra ?? null);

  /** The order's state for «تخفيض» — read only when the caller could otherwise reduce (R2: Production.View). */
  private readonly order = safeHttpResource<ProductionOrderDetail>(() => {
    const x = this.x();
    if (!x || x.status !== 'Approved' || !this.permissions.has(KitchenPermissions.Extras.Cancel)) return undefined;
    if (!this.permissions.has(KitchenPermissions.Production.View)) return undefined;
    return `/api/production-orders/${x.productionOrderId}`;
  });
  private readonly orderOpen = computed(() => {
    const o = this.order.value();
    return o ? OPEN_ORDER_STATUSES.includes(o.status) : null;
  });
  protected readonly can = computed(() => {
    const d = this.detail.value();
    if (!d) return null;
    const usage: ExtraUsage = {
      inUse: d.issuedQty + d.receivedQty + d.consumedQty > 0,
      reduceRoom: this.bounds().minimum <= this.bounds().maximum,
    };
    return extraActions(d.extra, (p) => this.permissions.has(p), this.orderOpen(), usage);
  });

  // the unit's fractions rule for the reduce step (names, never ids — resolved through the lookups)
  // R2: only a caller who may reduce needs it (the lookups need a Kitchen write permission — the FinanceManager has none)
  private readonly productIds = computed(() => (this.x() && this.permissions.has(KitchenPermissions.Extras.Cancel) ? [this.x()!.productId] : []));
  protected readonly bounds = computed(() => {
    const d = this.detail.value();
    if (!d) return { minimum: 0, maximum: 0, step: 1 };
    const fractions = this.referenceStore.products().get(d.extra.productId)?.allowsFractions ?? false;
    return reduceBounds(d.extra.quantity, d.reduceMinimum, fractions);
  });

  protected readonly approveNote = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly rejectOpen = signal(false);
  protected readonly cancelOpen = signal(false);
  protected readonly reduceOpen = signal(false);

  constructor() {
    useResolvedNames(this.productIds, 'product');
  }

  protected async approve(): Promise<void> {
    const id = this.extraId();
    if (!id) return;
    const note = this.approveNote().trim();
    if (note.length > 500) {
      this.error.set('الملاحظة 500 حرف على الأكثر.');
      return;
    }
    await this.run(async () => {
      const r = await firstValueFrom(this.api.approve(id, note || null));
      this.toast.show(`اعتُمدت المادة الإضافية ${r.number}.`, 'success');
    });
  }

  protected async reject(note: string): Promise<void> {
    const id = this.extraId();
    if (!id) return;
    await this.run(async () => {
      await firstValueFrom(this.api.reject(id, note));
      this.toast.show('رُفضت المادة الإضافية.', 'success');
    });
  }

  protected async cancel(reason: string): Promise<void> {
    const id = this.extraId();
    if (!id) return;
    await this.run(async () => {
      await firstValueFrom(this.api.cancel(id, reason));
      this.toast.show('أُلغيت المادة الإضافية.', 'success');
    });
  }

  protected onReduced(): void {
    this.toast.show('خُفّضت كمية المادة الإضافية.', 'success');
    this.detail.reload();
    this.order.reload();
    this.saved.emit();
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await action();
      this.approveNote.set('');
      this.detail.reload();
      this.saved.emit();
    } catch (error: unknown) {
      this.error.set(error instanceof HttpErrorResponse ? kitchenExtraErrorMessage(error, this.errorDisplay) : 'حدث خطأ.');
    } finally {
      this.busy.set(false);
    }
  }

  protected openOrder(id: string): void {
    void this.router.navigate(['/kitchen/production'], { queryParams: { tab: 'orders', open: id } });
  }

  protected openRequest(id: string): void {
    void this.router.navigate(['/kitchen/requests'], { queryParams: { open: id } });
  }

  protected openPurchaseOrder(id: string): void {
    void this.router.navigate(['/kitchen/purchase-orders'], { queryParams: { open: id } });
  }

  protected readonly canOpenOrder = computed(() => this.permissions.has(KitchenPermissions.Production.View));
  protected readonly canOpenRequest = computed(() => this.permissions.has(KitchenPermissions.MaterialRequests.View));
  protected readonly canOpenPo = computed(() => this.permissions.has(KitchenPermissions.Store.View));

  protected onClose(): void {
    this.error.set(null);
    this.approveNote.set('');
    this.closed.emit();
  }
}
