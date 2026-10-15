import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { formatDateOnly, todayCairo } from '@core/date/date';
import { money, number } from '@core/format/format';
import { ProductionOrdersApiService } from '@data/kitchen/production-orders-api.service';
import type { ProductionOrderDetail, ProductionOrderLineDetail } from '@data/kitchen/models/production-order.model';
import { OPEN_ORDER_STATUSES } from '@data/kitchen/models/production-order.model';
import type { KitchenDeliverySummary } from '@data/kitchen/models/kitchen-delivery.model';
import type { MaterialRequestDetail } from '@data/kitchen/models/material-request.model';
import type { MealAvailability } from '@data/kitchen/models/meal-availability.model';
import { errorCode } from '@core/errors/api-error';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { useResolvedNames } from '@data/reference/use-resolved-names';
import { enumLabel } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer, DrawerTab } from '@ui/drawer/drawer';
import { MealCostPanel } from './meal-cost-panel';
import { KitExtraForm } from '../../extras/form/kit-extra-form';
import { extraNumbers } from '../../extras/kitchen-extra-errors';
import { KitExtrasSection } from '../../extras/shared/extras-section/extras-section';
import { AmsPill } from '@ui/pill/pill';
import { KitchenWriteGate } from '../../shared/kitchen-write-gate';
import { AmsField } from '@ui/field/field';
import { AmsStatusFlow, docStatusPill } from '@ui/status-flow/status-flow';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { quantityError, quantityRules } from '@util/quantity';

/** M7 — the production-order drawer (K7). Planned vs actual quantity per line, a cost panel once Produced
 * (`totalCost`/`valuedQty`/`unvaluedQty`), and a link to the resulting `MealBatch` once one exists.
 *
 * W3 (KW-W W4, prototype v3.5 `kpo` drawer): a plan order flows AwaitingMaterials → Ready → Produced, a manual one
 * Draft → Produced; rows for the plan, the linked material request(s) with status, and the deliveries; the
 * «بانتظار المواد» note (plus FIX-6's «دفعة تنتهي قبل تاريخ الخطة» way out: re-request by plan when the request is
 * already issued); MaterialsRejected shows the rejection reason and «إعادة طلب المواد»; «إنتاج» is enabled only for
 * Draft or Ready (disabled with a reason otherwise); line edits in every open state; after produce the meal-batch
 * link and «انتقلت إلى الوجبات الجاهزة». A null `totalCost` (no `Kitchen.Costing.View`) hides the cost row. */
@Component({
  selector: 'app-production-drawer',
  imports: [AmsButton, AmsDrawer, AmsField, AmsPill, AmsStatusFlow, AmsSupplierLookupPicker, KitExtraForm, KitExtrasSection, MealCostPanel],
  templateUrl: './production-drawer.html',
  styleUrl: './production-drawer.scss',
})
export class ProductionDrawer {
  private readonly api = inject(ProductionOrdersApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly router = inject(Router);
  protected readonly permissions = inject(PermissionService);
  protected readonly KitchenPermissions = KitchenPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly gate = inject(KitchenWriteGate);
  /** KXW-1 (FR-017, review W3): «طلب مادة إضافية» opens stacked over this drawer; focus returns to the button. */
  protected readonly extraFormOpen = signal(false);
  /** KXW-2: the «مواد إضافية» section (`Kitchen.Extras.View`), reloaded after a create. */
  private readonly extrasSection = viewChild(KitExtrasSection);
  protected readonly canViewExtras = computed(() => this.permissions.has(KitchenPermissions.Extras.View));
  /** KXW-2: the KXR numbers a produce error named (`Production.ExtrasPending` / `ExtrasOutstanding`) — linked to their rows. */
  protected readonly blockingExtras = signal<readonly string[]>([]);
  protected readonly docStatusPill = docStatusPill;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly money = money;
  protected readonly number = number;

  readonly orderId = input.required<string | null>();

  /** W7: «الأمر» and, with `Kitchen.Costing.View`, «تكلفة الوجبة». */
  protected readonly tabs = computed<readonly DrawerTab[]>(() =>
    this.permissions.has(KitchenPermissions.Costing.View)
      ? [
          { id: 'order', label: 'الأمر' },
          { id: 'cost', label: 'تكلفة الوجبة' },
        ]
      : [],
  );
  protected readonly activeTab = signal('order');
  /** W3: the plan the order came from (the list's plan index — the detail carries only `planLineId`). */
  readonly plan = input<{ readonly id: string; readonly number: string } | null>(null);
  readonly closed = output<void>();
  readonly saved = output<void>();
  /** API RV4 (KIT-L7): «إطلاق الخطة» on a Draft order from a plan - the list opens its release drawer. */
  readonly releaseRequested = output<void>();

  protected readonly detail = httpResource<ProductionOrderDetail>(() => {
    const id = this.orderId();
    return id ? `/api/production-orders/${id}` : undefined;
  });

  // ─── W3 (KW-W W4): request + deliveries of a plan order ────────────────────────────────────────
  protected readonly enumLabel = enumLabel;
  protected readonly isOpen = computed(() => OPEN_ORDER_STATUSES.includes(this.detail.value()?.status ?? 'Produced'));
  /** API RV4 (KIT-L7): a Draft order that came from a plan (left by the old generate-orders) is produced only after its
   * plan is released - produce answers 409 `Production.MaterialsNotReceived`. A manual Draft still produces directly. */
  protected readonly isUnreleasedPlanDraft = computed(() => {
    const d = this.detail.value();
    return d?.status === 'Draft' && d.planLineId !== null;
  });
  protected readonly canProduceNow = computed(() => {
    const status = this.detail.value()?.status ?? '';
    return status === 'Ready' || (status === 'Draft' && !this.isUnreleasedPlanDraft());
  });
  protected readonly flowSteps = computed(() => {
    const d = this.detail.value();
    if (!d) return ['Draft', 'Produced'];
    if (d.status === 'AwaitingPurchase') return ['AwaitingPurchase', 'AwaitingMaterials', 'Ready', 'Produced'];
    return d.planLineId ? ['AwaitingMaterials', 'Ready', 'Produced'] : ['Draft', 'Produced'];
  });
  protected readonly flowCurrent = computed(() => {
    const s = this.detail.value()?.status ?? 'Draft';
    return s === 'MaterialsRejected' ? 'AwaitingMaterials' : s;
  });
  protected readonly activeRequests = computed(() => (this.detail.value()?.requests ?? []).filter((r) => r.isActive));
  /** The latest active request's detail — its status for the notes, its rejection reason. */
  protected readonly request = httpResource<MaterialRequestDetail>(() => {
    const id = this.detail.value()?.materialRequestId;
    return id && this.permissions.has(KitchenPermissions.MaterialRequests.View) ? `/api/material-requests/${id}` : undefined;
  });
  protected readonly deliveries = httpResource<readonly KitchenDeliverySummary[]>(() => {
    const d = this.detail.value();
    return d && d.materialRequestId && this.permissions.has(KitchenPermissions.Deliveries.View)
      ? { url: '/api/kitchen-deliveries', params: { kitchenId: d.kitchenId } }
      : undefined;
  });
  protected readonly requestDeliveries = computed(() => {
    const ids = new Set(this.activeRequests().map((r) => r.id));
    return (this.deliveries.value() ?? []).filter((dl) => dl.requestId && ids.has(dl.requestId));
  });
  /** FIX-6: the request is already issued (or closed), yet the order still waits — a lot that expires before the plan
   * date was sent; the fix is a re-request (by plan: AwaitingMaterials orders without an open request). */
  protected readonly issuedButWaiting = computed(() => {
    const status = this.request.value()?.status;
    return this.detail.value()?.status === 'AwaitingMaterials' && (status === 'Issued' || status === 'Closed');
  });
  protected readonly reRequesting = signal(false);

  protected async reRequest(): Promise<void> {
    const d = this.detail.value();
    if (!d) return;
    const by =
      d.status === 'MaterialsRejected' && d.materialRequestId
        ? { materialRequestId: d.materialRequestId }
        : this.plan()
          ? { planId: this.plan()!.id }
          : null;
    if (!by) return;
    this.reRequesting.set(true);
    this.actionError.set(null);
    try {
      const result = await firstValueFrom(this.api.reRequest(by));
      this.toast.show(
        result.materialRequestNumber ? `أُعيد طلب المواد — ${result.materialRequestNumber}.` : 'أُعيد طلب المواد.',
        'success',
      );
      this.detail.reload();
      this.saved.emit();
    } catch (error: unknown) {
      this.actionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.reRequesting.set(false);
    }
  }

  // ─── W5 (KS-W2 W9): AwaitingPurchase — live availability, «إرسال طلب للمخزن» ─────────────────────────
  /** P6 for this order (meal × servings in its kitchen, today), only while it waits on a purchase. */
  protected readonly availability = httpResource<MealAvailability>(() => {
    const d = this.detail.value();
    if (!d || d.status !== 'AwaitingPurchase' || !this.permissions.has(KitchenPermissions.Meals.View)) return undefined;
    return { url: `/api/kitchen/meals/${d.mealId}/availability`, params: { kitchenId: d.kitchenId, servings: d.servings, date: todayCairo() } };
  });
  protected readonly nothingMissing = computed(() => {
    const a = this.availability.value();
    return !!a && a.lines.every((l) => l.missing <= 0);
  });
  protected readonly requestingMaterials = signal(false);

  protected async requestMaterials(): Promise<void> {
    const d = this.detail.value();
    if (!d) return;
    this.requestingMaterials.set(true);
    this.actionError.set(null);
    try {
      const result = await firstValueFrom(this.api.requestMaterials(d.id));
      this.toast.show(
        result.materialRequestNumber ? `أُرسل طلب المواد ${result.materialRequestNumber} للمخزن.` : 'المواد في المطبخ — الأمر «جاهز للإنتاج».',
        'success',
      );
      this.detail.reload();
      this.saved.emit();
    } catch (error: unknown) {
      this.actionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
      this.availability.reload();
    } finally {
      this.requestingMaterials.set(false);
    }
  }

  protected openPurchaseOrder(id: string): void {
    void this.router.navigate(['/kitchen/purchase-orders'], { queryParams: { open: id } });
  }

  // ─── W5 (KS-W2 W6): sponsor, overridable on an open order ───────────────────────────────────
  protected readonly editingSponsor = signal(false);
  protected readonly sponsorDraft = signal<string | null>(null);
  protected readonly searchSuppliers = this.referenceStore.searchSuppliers;
  protected readonly sponsorDraftLabel = computed(() => {
    const id = this.sponsorDraft();
    if (!id) return null;
    const d = this.detail.value();
    return id === d?.sponsorSupplierId ? (d.sponsorNameAr ?? null) : (this.referenceStore.suppliers().get(id)?.nameAr ?? null);
  });

  protected startEditSponsor(): void {
    this.sponsorDraft.set(this.detail.value()?.sponsorSupplierId ?? null);
    this.editingSponsor.set(true);
  }

  protected async saveSponsor(): Promise<void> {
    const d = this.detail.value();
    if (!d) return;
    this.actionError.set(null);
    try {
      await firstValueFrom(this.api.setSponsor(d.id, this.sponsorDraft()));
      this.toast.show('حُفظ راعي الأمر.', 'success');
      this.editingSponsor.set(false);
      this.detail.reload();
      this.saved.emit();
    } catch (error: unknown) {
      this.actionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    }
  }

  protected openReport(id: string): void {
    void this.router.navigate(['/kitchen/production', id, 'report']);
  }

  protected openRequest(id: string): void {
    void this.router.navigate(['/kitchen/requests'], { queryParams: { open: id } });
  }

  protected openDelivery(id: string): void {
    void this.router.navigate(['/kitchen/deliveries'], { queryParams: { open: id } });
  }

  constructor() {
    useResolvedNames(
      computed(() => [...new Set((this.detail.value()?.lines ?? []).map((l) => l.productId))]),
      'product',
    );
  }

  protected productName(productId: string): string {
    return this.referenceStore.products().get(productId)?.nameAr ?? '—';
  }

  // ─── line quantities (Draft only) ────────────────────────────────────────────────────────
  protected readonly editingLineId = signal<string | null>(null);
  protected readonly editingQty = signal<number | null>(null);
  protected readonly savingLine = signal(false);
  protected readonly lineError = signal<string | null>(null);

  protected startEditLine(line: ProductionOrderLineDetail): void {
    this.editingLineId.set(line.id);
    this.editingQty.set(line.actualQty);
    this.lineError.set(null);
  }

  /** W1 (M9.5 G5): the step of the line being edited. */
  protected lineStep(productId: string): number {
    return quantityRules(this.referenceStore.products().get(productId)?.allowsFractions).step;
  }

  protected async saveLineQty(): Promise<void> {
    const lineId = this.editingLineId();
    const qty = this.editingQty();
    const line = this.detail.value()?.lines.find((l) => l.id === lineId);
    // W1 (M9.5 G5): the actual quantity follows the product's unit.
    const qtyError = !lineId
      ? 'الكمية الفعلية مطلوبة.'
      : quantityError(qty, line ? this.referenceStore.products().get(line.productId)?.allowsFractions : undefined, { label: 'الكمية الفعلية' });
    if (!lineId || qtyError || qty === null) {
      this.lineError.set(qtyError ?? 'الكمية الفعلية مطلوبة.');
      return;
    }
    this.savingLine.set(true);
    this.lineError.set(null);
    try {
      await firstValueFrom(this.api.updateLineQuantity(lineId, qty));
      this.toast.show('تم تحديث الكمية.', 'success');
      this.editingLineId.set(null);
      this.detail.reload();
    } catch (error: unknown) {
      this.lineError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.savingLine.set(false);
    }
  }

  // ─── produce / cancel (both Draft-only) ──────────────────────────────────────────────────
  protected readonly producing = signal(false);
  protected readonly cancelling = signal(false);
  protected readonly actionError = signal<string | null>(null);

  protected async produce(): Promise<void> {
    const id = this.orderId();
    if (!id) return;
    this.producing.set(true);
    this.actionError.set(null);
    this.blockingExtras.set([]);
    try {
      await firstValueFrom(this.api.produce(id));
      this.toast.show('تم الإنتاج — انتقلت إلى الوجبات الجاهزة.', 'success');
      this.detail.reload();
      this.saved.emit();
    } catch (error: unknown) {
      this.actionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
      // KXW-2: an extra that blocks produce is named by its KXR number — a link to its row in «مواد إضافية»
      this.blockingExtras.set(extraNumbers(error));
      // W3: the order changed state meanwhile (e.g. its materials were rejected) — show the current one.
      if (errorCode(error) === 'Production.MaterialsNotReceived') this.detail.reload();
    } finally {
      this.producing.set(false);
    }
  }

  protected async cancelOrder(): Promise<void> {
    const id = this.orderId();
    if (!id) return;
    this.cancelling.set(true);
    this.actionError.set(null);
    try {
      await firstValueFrom(this.api.cancel(id));
      this.toast.show('تم إلغاء أمر الإنتاج.', 'success');
      this.detail.reload();
      this.saved.emit();
    } catch (error: unknown) {
      this.actionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.cancelling.set(false);
    }
  }

  protected openMealBatch(mealBatchId: string): void {
    void this.router.navigate(['/kitchen/meal-batches'], { queryParams: { open: mealBatchId } });
  }

  protected onClose(): void {
    this.editingLineId.set(null);
    this.blockingExtras.set([]);
    this.activeTab.set('order');
    this.closed.emit();
  }

  /** W7: Extras.Create, an open order, an operable kitchen, and the write gate (active kitchen with an active season). */
  protected canRequestExtra(d: ProductionOrderDetail): boolean {
    return (
      this.isOpen() &&
      this.permissions.has(KitchenPermissions.Extras.Create) &&
      this.scopeStore.canOperateKitchen(d.kitchenId) &&
      this.gate.canCreateFor(d.kitchenId)
    );
  }

  /** KXW-2 (K3): the drawer stays open; its lines and its extras section refresh in place. */
  protected onExtraCreated(): void {
    this.extraFormOpen.set(false);
    this.detail.reload();
    this.extrasSection()?.reload();
    this.saved.emit();
  }

  /** KXW-2: a KXR number from a produce error → its row in «مواد إضافية» (KXW-3 opens the extra's drawer instead). */
  protected showExtra(number: string): void {
    const row = document.querySelector(`[data-testid="extra-row"][data-number="${number}"]`);
    row?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
}
