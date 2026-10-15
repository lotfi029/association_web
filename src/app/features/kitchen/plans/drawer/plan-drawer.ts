import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { formatDateOnly } from '@core/date/date';
import { number } from '@core/format/format';
import { MaterialRequestsApiService } from '@data/kitchen/material-requests-api.service';
import type { MaterialRequestStatus } from '@data/kitchen/models/material-request.model';
import { ProductionPlansApiService } from '@data/kitchen/production-plans-api.service';
import type { ClosePlanResult, ProductionPlanDetail, ProductionPlanRequirementItem } from '@data/kitchen/models/production-plan.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { useResolvedNames } from '@data/reference/use-resolved-names';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer, DrawerTab } from '@ui/drawer/drawer';
import { AmsField, FieldOption } from '@ui/field/field';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { AmsStepper, StepperStep } from '@ui/stepper/stepper';
import { errorCode } from '@core/errors/api-error';
import { KitExtraForm } from '../../extras/form/kit-extra-form';
import { kitchenExtraErrorMessage } from '../../extras/kitchen-extra-errors';
import { KitExtrasSection } from '../../extras/shared/extras-section/extras-section';
import { KitchenWriteGate } from '../../shared/kitchen-write-gate';
import { wholeNumberError } from '@util/quantity';

const TABS: readonly DrawerTab[] = [
  { id: 'plan', label: 'الخطة' },
  { id: 'requirements', label: 'الاحتياج' },
  { id: 'outputs', label: 'المخرجات' },
];

/** Requests a live generated request may be in — mirrors `GenerateShortageRequestHandler`'s own
 * `hasLiveRequest` check (`Draft`/`Submitted`/`PartiallyIssued`). */
const LIVE_REQUEST_STATUSES: readonly MaterialRequestStatus[] = ['Draft', 'Submitted', 'PartiallyIssued'];

interface LineFormModel {
  mealId: string;
  plannedServings: number | null;
}

interface OutputRequestRow {
  readonly id: string;
  readonly number: string;
  readonly status: MaterialRequestStatus;
}

interface OutputOrderRow {
  readonly id: string;
  readonly number: string;
  readonly mealId: string;
  readonly status: string;
}

/** M7 — the production-plan drawer (K9), 3 tabs. "requirements" is viewable in any status
 * (D-KIT-21); "outputs" resolves generated requests/orders client-side, since neither
 * `GetMaterialRequestsQuery` nor `GetProductionOrdersQuery` takes a plan filter — this drawer
 * fetches every request/order for the plan's own kitchen and keeps only the ones whose
 * `sourcePlanId`/`planLineId` match this plan, an N+1 the cross-cutting rule accepts rather than
 * asking for a new endpoint. That same resolved set also backs the "requirements" tab's
 * live-request note (`GenerateShortageRequestHandler`'s own idempotency check, mirrored
 * client-side so the button can be replaced by a note before the user clicks it). */
@Component({
  selector: 'app-plan-drawer',
  imports: [AmsButton, AmsDrawer, AmsField, AmsStepper, KitExtraForm, KitExtrasSection],
  templateUrl: './plan-drawer.html',
  styleUrl: './plan-drawer.scss',
})
export class PlanDrawer {
  private readonly api = inject(ProductionPlansApiService);
  private readonly requestsApi = inject(MaterialRequestsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly router = inject(Router);
  protected readonly permissions = inject(PermissionService);
  protected readonly KitchenPermissions = KitchenPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly gate = inject(KitchenWriteGate);
  /** KXW-1 (FR-017, review W3): «طلب مادة إضافية» for one of the plan's open orders, stacked over this drawer. */
  protected readonly extraFormOpen = signal(false);
  /** KXW-2: «مواد إضافية» with the meal column (`Kitchen.Extras.View`). */
  private readonly extrasSection = viewChild(KitExtrasSection);
  protected readonly canViewExtras = computed(() => this.permissions.has(KitchenPermissions.Extras.View));
  /** KXW-2 (K4): `Extra.PendingOnPlan` on close → the pending KXR numbers as links to their rows. */
  protected readonly blockingExtras = signal<readonly string[]>([]);
  protected readonly docStatusPill = docStatusPill;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly number = number;

  readonly planId = input.required<string | null>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly tabs = TABS;
  protected readonly activeTabId = signal('plan');

  protected readonly detail = httpResource<ProductionPlanDetail>(() => {
    const id = this.planId();
    return id ? `/api/production-plans/${id}` : undefined;
  });

  /**
   * D6 (KitPlan «تقدّم الخطة»): the plan's progress from its own status and its lines' live orders — approved,
   * turned into orders, materials in, produced, closed. Issue and receipt of the materials are one step (the plan detail
   * carries the orders' statuses, not the requests'); meal distribution is per batch, not per plan, so it is not a step.
   */
  protected readonly progress = computed<readonly StepperStep[]>(() => {
    const d = this.detail.value();
    if (!d) return [];
    const orders = d.lines.map((l) => l.orderStatus).filter((s): s is string => !!s && s !== 'Cancelled');
    const done = [
      d.status !== 'Draft',
      orders.length > 0,
      orders.length > 0 && orders.every((s) => s === 'Ready' || s === 'Produced'),
      orders.length > 0 && orders.every((s) => s === 'Produced'),
      d.status === 'Closed',
    ];
    const labels = ['اعتماد الخطة', 'تحويل إلى أوامر إنتاج', 'المواد والاستلام', 'الإنتاج', 'إغلاق الخطة'];
    const current = done.findIndex((x) => !x);
    return labels.map((label, i) => ({ label, state: done[i] ? 'done' : i === current ? 'current' : 'todo' }));
  });

  protected readonly requirements = httpResource<readonly ProductionPlanRequirementItem[]>(() => {
    const id = this.planId();
    return id ? `/api/production-plans/${id}/requirements` : undefined;
  });

  protected mealName(mealId: string): string {
    return this.referenceStore.meals().get(mealId)?.nameAr ?? '—'; // R1: never the id, even before the list loads (D8)
  }

  protected productName(productId: string): string {
    return this.referenceStore.products().get(productId)?.nameAr ?? '—'; // R1: never the id, even before the list loads (D8)
  }

  // ─── plan tab: lines (Draft only) ────────────────────────────────────────────────────────
  protected readonly showLineForm = signal(false);
  protected readonly lineForm = signal<LineFormModel>({ mealId: '', plannedServings: null });
  protected readonly addingLine = signal(false);
  protected readonly lineError = signal<string | null>(null);
  protected readonly removingLineId = signal<string | null>(null);

  protected readonly mealOptions = computed<readonly FieldOption[]>(() =>
    [...this.referenceStore.activeMeals().values()].map((m) => ({ value: m.id, label: m.nameAr })),
  );

  protected openLineForm(): void {
    this.lineForm.set({ mealId: this.mealOptions()[0]?.value ?? '', plannedServings: null });
    this.lineError.set(null);
    this.showLineForm.set(true);
  }

  protected updateLineField<K extends keyof LineFormModel>(key: K, value: LineFormModel[K]): void {
    this.lineForm.set({ ...this.lineForm(), [key]: value });
  }

  protected async submitLine(): Promise<void> {
    const planId = this.planId();
    const f = this.lineForm();
    // Same cold-cache fallback as `distribution-drawer.ts`'s own `submitLine()` — see its comment.
    const mealId = f.mealId || this.mealOptions()[0]?.value;
    if (!planId || !mealId || !f.plannedServings || f.plannedServings <= 0) {
      this.lineError.set('الوجبة وعدد الحصص المخطط حقلان مطلوبان.');
      return;
    }
    const servingsError = wholeNumberError(f.plannedServings, { label: 'عدد الحصص المخطط' }); // W1 (M9.5 G5)
    if (servingsError) {
      this.lineError.set(servingsError);
      return;
    }
    this.addingLine.set(true);
    this.lineError.set(null);
    try {
      await firstValueFrom(this.api.addLine(planId, { mealId, plannedServings: f.plannedServings }));
      this.toast.show('تمت إضافة السطر.', 'success');
      this.showLineForm.set(false);
      this.detail.reload();
      this.requirements.reload();
    } catch (error: unknown) {
      this.lineError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.addingLine.set(false);
    }
  }

  protected async removeLine(lineId: string): Promise<void> {
    this.removingLineId.set(lineId);
    this.lineError.set(null);
    try {
      await firstValueFrom(this.api.removeLine(lineId));
      this.toast.show('تم حذف السطر.', 'success');
      this.detail.reload();
      this.requirements.reload();
    } catch (error: unknown) {
      this.lineError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.removingLineId.set(null);
    }
  }

  // ─── plan tab: approve / close ────────────────────────────────────────────────────────────
  protected readonly approving = signal(false);
  protected readonly closing = signal(false);
  /** W3 (FIX-1 A5): the last close's result — its open purchase orders are listed with links. */
  protected readonly closeResult = signal<ClosePlanResult | null>(null);

  protected openPurchaseOrder(id: string): void {
    void this.router.navigate(['/kitchen/purchase-orders'], { queryParams: { open: id } });
  }
  protected readonly actionError = signal<string | null>(null);

  protected async approvePlan(): Promise<void> {
    const id = this.planId();
    if (!id) return;
    this.approving.set(true);
    this.actionError.set(null);
    try {
      await firstValueFrom(this.api.approve(id));
      this.toast.show('تم اعتماد الخطة.', 'success');
      this.detail.reload();
      this.saved.emit();
    } catch (error: unknown) {
      this.actionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.approving.set(false);
    }
  }

  protected async closePlan(): Promise<void> {
    const id = this.planId();
    if (!id) return;
    this.closing.set(true);
    this.actionError.set(null);
    this.blockingExtras.set([]);
    try {
      const result = await firstValueFrom(this.api.close(id));
      // FIX-1 (A5): the plan's Draft/Submitted requests were cancelled; its open POs are only listed.
      this.closeResult.set(result);
      this.toast.show(
        result.cancelledRequestIds.length > 0
          ? `أُغلقت الخطة — أُلغي ${result.cancelledRequestIds.length} طلب مواد مسودة/مُرسل.`
          : 'أُغلقت الخطة.',
        'success',
      );
      this.detail.reload();
      this.saved.emit();
    } catch (error: unknown) {
      if (errorCode(error) === 'Extra.PendingOnPlan') {
        this.actionError.set(kitchenExtraErrorMessage(error, this.errorDisplay));
        const section = this.extrasSection();
        await section?.reload();
        this.blockingExtras.set(section?.pendingNumbers() ?? []);
      } else {
        this.actionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
      }
    } finally {
      this.closing.set(false);
    }
  }

  // ─── outputs: generated requests/orders, resolved client-side (see class doc) ───────────────
  protected readonly outputsLoading = signal(false);
  protected readonly outputsError = signal<string | null>(null);
  protected readonly outputRequests = signal<readonly OutputRequestRow[]>([]);
  protected readonly outputOrders = signal<readonly OutputOrderRow[]>([]);
  protected readonly hasLiveRequest = computed(() => this.outputRequests().some((r) => LIVE_REQUEST_STATUSES.includes(r.status)));
  /** W1 (M9.5 G9): the plan id the outputs were (or are being) loaded for — a result for another plan is dropped. */
  private outputsFor: string | null = null;

  constructor() {
    // W1 (M9.5 G9): the N+1 outputs read runs lazily — only when «المخرجات» (or «الاحتياج», whose shortage button
    // needs `hasLiveRequest`) is opened, once per plan — not on every drawer open.
    effect(() => {
      const d = this.detail.value();
      const tab = this.activeTabId();
      if (d && (tab === 'outputs' || tab === 'requirements') && this.outputsFor !== d.id) void this.loadOutputs(d);
    });
    effect(() => {
      const d = this.detail.value();
      if (d) this.planDateDraft.set(d.planDate);
    });
    useResolvedNames(
      computed(() => [...new Set((this.requirements.value() ?? []).map((r) => r.productId))]),
      'product',
    );
  }

  /** M9 F8/R13: a Cook holds `MaterialRequests.View` but not `Production.View` (and the reverse
   * never happens in practice, but the check is symmetric anyway) — each half of "outputs" only
   * loads if the caller actually holds the permission its own read requires, instead of both
   * 403ing together (or one silently dragging the other down inside the same `Promise.all`). */
  private async loadOutputs(plan: ProductionPlanDetail): Promise<void> {
    this.outputsFor = plan.id;
    this.outputsLoading.set(true);
    this.outputsError.set(null);
    const stale = () => this.outputsFor !== plan.id || this.planId() !== plan.id;
    try {
      const canViewRequests = this.permissions.has(KitchenPermissions.MaterialRequests.View);
      const canViewOrders = this.permissions.has(KitchenPermissions.Production.View);

      if (canViewRequests) {
        const requestSummaries = await firstValueFrom(this.requestsApi.list(plan.kitchenId));
        const requestDetails = await Promise.all(requestSummaries.map((r) => firstValueFrom(this.requestsApi.get(r.id))));
        if (stale()) return;
        this.outputRequests.set(
          requestDetails.filter((r) => r.sourcePlanId === plan.id).map((r) => ({ id: r.id, number: r.number, status: r.status })),
        );
      } else {
        this.outputRequests.set([]);
      }

      if (canViewOrders) {
        // W3 (KW-A K8): each plan line carries its live order — no order list / detail reads any more.
        this.outputOrders.set(
          plan.lines
            .filter((l) => l.orderId && l.orderNumber)
            .map((l) => ({ id: l.orderId as string, number: l.orderNumber as string, mealId: l.mealId, status: l.orderStatus ?? 'Draft' })),
        );
      } else {
        this.outputOrders.set([]);
      }
    } catch (error: unknown) {
      if (!stale()) {
        this.outputsFor = null; // a later tab switch retries
        this.outputsError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'تعذّر تحميل المخرجات.');
      }
    } finally {
      if (!stale() || this.outputsFor === null) this.outputsLoading.set(false);
    }
  }

  // ─── W1 (M9.5 G9): inactive meals on a plan, and the Draft plan date ─────────────────────────
  /** A plan line whose meal was deactivated after it was added: flagged in the list, and «إنشاء أوامر الإنتاج» asks first. */
  protected isInactiveMeal(mealId: string): boolean {
    return this.referenceStore.meals().get(mealId)?.isActive === false;
  }

  protected readonly inactiveMealLines = computed(() => (this.detail.value()?.lines ?? []).filter((l) => this.isInactiveMeal(l.mealId)));
  protected readonly confirmInactiveGenerate = signal(false);

  protected readonly editingDate = signal(false);
  protected readonly planDateDraft = signal('');
  protected readonly savingDate = signal(false);

  protected async savePlanDate(): Promise<void> {
    const id = this.planId();
    const date = this.planDateDraft();
    if (!id || !date) {
      this.actionError.set('تاريخ الخطة مطلوب.');
      return;
    }
    this.savingDate.set(true);
    this.actionError.set(null);
    try {
      await firstValueFrom(this.api.updateHeader(id, date));
      this.toast.show('تم تعديل تاريخ الخطة.', 'success');
      this.editingDate.set(false);
      this.detail.reload();
      this.requirements.reload();
      this.saved.emit();
    } catch (error: unknown) {
      this.actionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.savingDate.set(false);
    }
  }

  protected openRequest(id: string): void {
    void this.router.navigate(['/kitchen/requests'], { queryParams: { open: id } });
  }

  protected openOrder(id: string): void {
    void this.router.navigate(['/kitchen/production'], { queryParams: { open: id } });
  }

  // ─── outputs: generate shortage request / generate orders (both Approved-only) ──────────────
  protected readonly generatingRequest = signal(false);
  protected readonly generatingOrders = signal(false);
  protected readonly generateError = signal<string | null>(null);

  protected async generateShortageRequest(): Promise<void> {
    const id = this.planId();
    if (!id) return;
    this.generatingRequest.set(true);
    this.generateError.set(null);
    try {
      const { id: requestId } = await firstValueFrom(this.api.generateShortageRequest(id));
      this.toast.show('تم إنشاء طلب النقص.', 'success');
      const d = this.detail.value();
      if (d) void this.loadOutputs(d);
      this.openRequest(requestId);
    } catch (error: unknown) {
      this.generateError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.generatingRequest.set(false);
    }
  }

  /** W3 (KW-W W5): «تحويل إلى أوامر إنتاج» — the release call (approve a Draft first, orders for lines without one,
   * the shortfall request or PO) replaces M7's «توليد أوامر الإنتاج». */
  protected readonly canRelease = computed(() => {
    const d = this.detail.value();
    return (
      !!d &&
      (d.status === 'Approved' || (d.status === 'Draft' && d.lines.length > 0)) &&
      d.lines.some((l) => !l.orderId) &&
      this.permissions.has(KitchenPermissions.Plans.Approve) &&
      this.scopeStore.canOperateKitchen(d.kitchenId)
    );
  });

  protected async generateOrders(): Promise<void> {
    const id = this.planId();
    if (!id) return;
    // W1 (G9): a plan with a deactivated meal asks once before generating.
    if (this.inactiveMealLines().length > 0 && !this.confirmInactiveGenerate()) {
      this.confirmInactiveGenerate.set(true);
      return;
    }
    this.confirmInactiveGenerate.set(false);
    this.generatingOrders.set(true);
    this.generateError.set(null);
    try {
      const result = await firstValueFrom(this.api.release(id));
      // W5 (split release, SE-A2): a release can raise both a request (what the store holds) and a PO (the rest).
      const parts = [
        result.materialRequestNumber ? `طلب المواد ${result.materialRequestNumber} أُرسل للمخزن` : '',
        result.purchaseOrderId ? 'والنواقص بأمر شراء' : '',
      ].filter(Boolean);
      const tail = parts.length ? ` — ${parts.join('، ')}` : ' — لا عجز، الأوامر «جاهز للإنتاج»';
      this.toast.show(`أُنشئ ${result.orderIds.length} أمر إنتاج${tail}.`, 'success');
      this.outputsFor = null;
      this.detail.reload();
      this.saved.emit();
    } catch (error: unknown) {
      this.generateError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.generatingOrders.set(false);
    }
  }

  protected onClose(): void {
    this.activeTabId.set('plan');
    this.outputsFor = null;
    this.closeResult.set(null);
    this.blockingExtras.set([]);
    this.editingDate.set(false);
    this.confirmInactiveGenerate.set(false);
    this.showLineForm.set(false);
    this.closed.emit();
  }

  protected openReport(id: string): void {
    void this.router.navigate(['/kitchen/plans', id, 'report']);
  }

  /** W7: an approved (released) plan, Extras.Create, an operable kitchen and the write gate of THE PLAN'S kitchen (K1). */
  protected canRequestExtra(d: ProductionPlanDetail): boolean {
    return d.status === 'Approved' && this.permissions.has(KitchenPermissions.Extras.Create) && this.scopeStore.canOperateKitchen(d.kitchenId) && this.gate.canCreateFor(d.kitchenId);
  }

  /** KXW-2 (K3): the drawer stays; its extras section refreshes in place. */
  protected onExtraCreated(): void {
    this.extraFormOpen.set(false);
    this.detail.reload();
    void this.extrasSection()?.reload();
    this.saved.emit();
  }

  /** KXW-2: a KXR number from a close error → its row in «مواد إضافية» (KXW-3 opens the extra's drawer). */
  protected showExtra(number: string): void {
    document.querySelector(`[data-testid="extra-row"][data-number="${number}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
}
