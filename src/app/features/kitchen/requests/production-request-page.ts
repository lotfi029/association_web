import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom, map } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import type { LineSupplyPlan, ProductionRequestDetail, RequestMaterials } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDate } from '@ui/date/date';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { AmsTabs, type TabItem } from '@ui/tabs/tabs';
import { todayCairo } from '@util/date';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { RequestMaterialsDialog } from '../lines/request-materials-dialog';
import { KitchenDeleteDialog } from '../shared/kitchen-delete-dialog';
import { kitchenPill } from '../shared/kitchen-pill';
import { KitchenWriteGate } from '../shared/kitchen-write-gate';
import { LineInput, lineDraftError, type LineDraft } from './line-input';
import { RequestCostTab } from './tabs/request-cost-tab';
import { RequestMaterialsTab } from './tabs/request-materials-tab';
import { RequestSupplyTab } from './tabs/request-supply-tab';
import { RequestTimelineTab } from './tabs/request-timeline-tab';

const FINAL = new Set(['Completed', 'PartiallyCompleted', 'Cancelled']);
const LINE_CLOSED = new Set(['Produced', 'ClosedShort', 'Cancelled']);

/**
 * KW3 (BRD §9, PQ-1..PQ-7): one production request (`/kitchen/requests/:id`). Header (edit while the request is not
 * final), its lines (each to the line card), «+ بند», «اعتماد» (freezes each Draft line's recipe and estimates and shows
 * the supply plans the API answers), «طلب المواد» for every approved open line at once, and delete.
 */
@Component({
  selector: 'app-kitchen-production-request-page',
  imports: [
    RouterLink,
    AmsButton,
    AmsCard,
    AmsDate,
    AmsDialog,
    AmsField,
    AmsPill,
    AmsSupplierLookupPicker,
    AmsTabs,
    KitchenDeleteDialog,
    LineInput,
    RequestMaterialsDialog,
    RequestCostTab,
    RequestMaterialsTab,
    RequestSupplyTab,
    RequestTimelineTab,
  ],
  template: `
    @if (!recordId()) {
    <nav class="crumbs" aria-label="مسار التنقل">
      <a routerLink="/kitchen/requests">طلبات الإنتاج</a>
      <span>/</span>
      <span dir="ltr">{{ detail()?.request?.number ?? '' }}</span>
    </nav>
    }
    @if (loadError(); as msg) {
      <p class="note note--danger" role="status">{{ msg }}</p>
    } @else if (detail(); as d) {
      @let r = d.request;
      @let st = pill(r.status);
      @let a = can();
      <header class="head" data-testid="request-page">
        <div>
          <h1>
            <span dir="ltr">{{ r.number }}</span>
            <ams-pill [variant]="st.variant">{{ st.label }}</ams-pill>
          </h1>
          <p>{{ r.kitchenNameAr ?? '—' }} · {{ r.seasonNameAr ?? '—' }}</p>
        </div>
        <div class="actions">
          @if (a.approve) {
            <ams-button variant="primary" data-testid="request-approve" [disabled]="busy()" (click)="startApprove()">اعتماد</ams-button>
          }
          @if (a.materials) {
            <ams-button variant="secondary" data-testid="request-materials" (click)="materialsOpen.set(true)">طلب المواد</ams-button>
          }
          @if (a.addLine) {
            <ams-button variant="secondary" data-testid="request-add-line" (click)="startAddLine()">+ بند</ams-button>
          }
          @if (a.edit) {
            <ams-button variant="secondary" data-testid="request-edit" (click)="startEdit()">تعديل</ams-button>
          }
          @if (a.delete) {
            <ams-button variant="danger" data-testid="request-delete" (click)="del.start()">حذف</ams-button>
          }
        </div>
      </header>
      <ams-card>
        <dl class="deflist">
          <dt>تاريخ الطلب</dt>
          <dd><ams-date [value]="r.requestedOn" /></dd>
          <dt>فترة الإنتاج</dt>
          <dd><ams-date [value]="r.periodFrom" /> — <ams-date [value]="r.periodTo" /></dd>
          <dt>الراعي</dt>
          <dd>{{ sponsorName(r.sponsorSupplierId) }}</dd>
          <dt>الحصص</dt>
          <dd dir="ltr">{{ number(r.producedServings) }} / {{ number(r.plannedServings) }}</dd>
          <dt>الوصف</dt>
          <dd>{{ d.notes ?? '—' }}</dd>
        </dl>
      </ams-card>
      <ams-tabs label="أقسام الطلب" idPrefix="kreq-" [tabs]="tabs()" [(active)]="tab" [phoneSelect]="true" />
      @if (tab() === 'lines') {
      <ams-card heading="البنود">
        <div class="scroll">
        <table class="mini" data-testid="request-lines">
          <thead>
            <tr><th>البند</th><th>الوجبة</th><th>التاريخ</th><th>الخطة</th><th class="n">مخطط</th><th class="n">منتج</th><th class="n">تقدير الحصة</th><th>الحالة</th></tr>
          </thead>
          <tbody>
            @for (l of d.lines; track l.id) {
              @let lp = linePill(l.status);
              <tr>
                <td><a [routerLink]="['/kitchen/lines', l.id]" dir="ltr">{{ l.number }}</a></td>
                <td>{{ l.mealNameAr ?? '—' }}</td>
                <td><ams-date [value]="l.plannedDate" /></td>
                <td dir="ltr">{{ l.operationalPlanNumber ?? '—' }}</td>
                <td class="n" dir="ltr">{{ number(l.plannedServings) }}</td>
                <td class="n" dir="ltr">{{ number(l.producedServings) }}</td>
                <td class="n">{{ money(l.estPerServing) }}</td>
                <td><ams-pill [variant]="lp.variant">{{ lp.label }}</ams-pill></td>
              </tr>
            } @empty {
              <tr><td colspan="8" class="muted">لا بنود بعد.</td></tr>
            }
          </tbody>
        </table>
        </div>
      </ams-card>
      } @else if (tab() === 'materials') {
        <app-kitchen-request-materials-tab [requestId]="r.id" [open]="!final()" />
      } @else if (tab() === 'supply') {
        <app-kitchen-request-supply-tab [kitchenId]="r.kitchenId" [seasonId]="r.seasonId" [lineIds]="lineIds()" [version]="tick()" />
      } @else if (tab() === 'cost') {
        <app-kitchen-request-cost-tab [requestId]="r.id" [version]="tick()" />
      } @else if (tab() === 'timeline') {
        <app-kitchen-request-timeline-tab [requestId]="r.id" [version]="tick()" />
      }
      <app-kitchen-request-materials-dialog [(open)]="materialsOpen" [requestId]="r.id" (done)="reload()" />
    } @else {
      <div class="loading">جارٍ التحميل…</div>
    }

    <ams-dialog [(open)]="editOpen" title="تعديل طلب الإنتاج" size="md" saveLabel="حفظ" [busy]="busy()" (saved)="saveEdit()">
      <div class="rows">
        <ams-supplier-lookup-picker label="الراعي (اختياري)" [search]="searchSuppliers" [selectedLabel]="sponsorLabel()" [value]="sponsorId()" (valueChange)="sponsorId.set($event)" />
        <div class="formgrid">
          <ams-field kind="date" label="تاريخ الطلب" [value]="requestedOn()" (valueChange)="requestedOn.set($any($event))" />
          <span></span>
          <ams-field kind="date" label="فترة الإنتاج من" [value]="periodFrom()" (valueChange)="periodFrom.set($any($event))" />
          <ams-field kind="date" label="إلى" [value]="periodTo()" (valueChange)="periodTo.set($any($event))" />
        </div>
        <ams-field kind="textarea" label="الوصف" [value]="notes()" (valueChange)="notes.set($any($event) ?? '')" />
      </div>
      @if (dialogError(); as e) {
        <p class="error" role="alert">{{ e }}</p>
      }
    </ams-dialog>

    <ams-dialog [(open)]="lineOpen" title="بند جديد" size="md" saveLabel="إضافة" [busy]="busy()" (saved)="saveLine()">
      <app-kitchen-line-input [(value)]="newLine" [seasonId]="detail()?.request?.seasonId ?? null" />
      @if (dialogError(); as e) {
        <p class="error" role="alert">{{ e }}</p>
      }
    </ams-dialog>

    <ams-dialog [(open)]="approveOpen" title="اعتماد طلب الإنتاج" size="md" saveLabel="اعتماد" [busy]="busy()" testId="request-approve-dialog" (saved)="approve()">
      <div class="rows">
        <p>يثبّت الاعتماد نسخة الوصفة وتقدير التكلفة لكل بند مسودة.</p>
        @if (approvePlan(); as m) {
          <dl class="deflist">
            <dt>الأصناف المطلوبة</dt>
            <dd dir="ltr">{{ number(m.items.length) }}</dd>
            <dt>من مخزن المطبخ أو المخازن</dt>
            <dd dir="ltr">{{ number(coveredCount()) }}</dd>
            <dt>للشراء</dt>
            <dd dir="ltr">{{ number(toBuyCount()) }}</dd>
            @if (m.totalValue !== null) {
              <dt>التكلفة التقديرية</dt>
              <dd>{{ money(m.totalValue) }}</dd>
            }
            @if (m.toBuyValue !== null && toBuyCount() > 0) {
              <dt>قيمة الشراء التقديرية</dt>
              <dd>{{ money(m.toBuyValue) }}</dd>
            }
          </dl>
        } @else if (approvePlanError()) {
          <p class="muted">تعذّر حساب المواد الآن - يمكنك الاعتماد ومراجعة «المواد» بعده.</p>
        } @else {
          <div class="loading">جارٍ حساب المواد…</div>
        }
        <label class="check">
          <input type="checkbox" [checked]="supply()" (change)="supply.set($any($event.target).checked)" data-testid="request-approve-supply" />
          اطلب المواد الآن: تحويل من كل مخزن، وأمر شراء واحد لما ينقص
        </label>
      </div>
    </ams-dialog>

    <ams-dialog [(open)]="plansOpen" title="خطط التوريد بعد الاعتماد" size="lg" saveLabel="تم" [showSave]="false" cancelLabel="إغلاق">
      @for (p of supplyPlans(); track p.lineId) {
        <h3 class="sechead" dir="ltr">{{ p.lineNumber }}</h3>
        <table class="mini">
          <thead><tr><th>الصنف</th><th class="n">المطلوب</th><th class="n">من مخزن المطبخ</th><th class="n">من المخزن الرئيسي</th><th class="n">للشراء</th></tr></thead>
          <tbody>
            @for (i of p.items; track i.itemId) {
              <tr>
                <td>{{ i.itemNameAr ?? '—' }}</td>
                <td class="n" dir="ltr">{{ number(i.required) }}</td>
                <td class="n" dir="ltr">{{ number(i.fromStore) }}</td>
                <td class="n" dir="ltr">{{ number(i.fromMain) }}</td>
                <td class="n" dir="ltr">{{ number(i.purchase) }}</td>
              </tr>
            } @empty {
              <tr><td colspan="5" class="muted">لا شيء ينقص هذا البند.</td></tr>
            }
          </tbody>
        </table>
      }
      @if (supplied()) {
        <p class="muted">أُرسلت طلبات المواد وأمر الشراء - تابعها في «التوريد».</p>
      } @else {
        <p class="muted">لإرسال الطلب إلى المخزن استخدم «طلب المواد».</p>
      }
    </ams-dialog>

    <app-kitchen-delete-dialog #del kind="request" [id]="id()" label="طلب الإنتاج" (deleted)="afterDelete()" />
  `,
  styleUrl: '../lines/kitchen-page.scss',
})
export class ProductionRequestPage {
  private readonly router = inject(Router);
  private readonly api = inject(KitchenProductionApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly gate = inject(KitchenWriteGate);
  private readonly permissions = inject(PermissionService);
  private readonly reference = inject(ReferenceStore);
  protected readonly number = number;
  protected readonly money = money;

  /** K-R3: set when the record opens in its list's floating window (`app-kitchen-record-window`); else the route's id. */
  readonly recordId = input<string | null>(null);
  /** K-R3: the record left its window (deleted) - the list closes the window and reloads. */
  readonly left = output<void>();
  private readonly routeId = toSignal(inject(ActivatedRoute).paramMap.pipe(map((p) => p.get('id'))), { initialValue: null });
  protected readonly id = computed(() => this.recordId() ?? this.routeId());
  protected readonly tick = signal(0);
  private readonly res = safeRxResource({
    params: () => (this.id() ? { id: this.id()!, t: this.tick() } : undefined),
    stream: ({ params }) => this.api.request(params.id),
  });
  protected readonly detail = computed<ProductionRequestDetail | null>(() => (this.res.hasValue() ? (this.res.value() ?? null) : null));
  protected readonly loadError = computed(() => {
    const e = this.res.error();
    if (!e) return null;
    return e instanceof HttpErrorResponse && e.status === 404 ? 'الطلب غير موجود أو خارج صلاحياتك.' : 'تعذّر تحميل الطلب.';
  });

  protected readonly final = computed(() => FINAL.has(this.detail()?.request.status ?? ''));
  protected readonly lineIds = computed(() => this.detail()?.lines.map((l) => l.id) ?? []);

  // ─── tabs (KD) ─────────────────────────────────────────────────────────────────────────────
  protected readonly tab = signal('lines');
  protected readonly tabs = computed<readonly TabItem[]>(() => {
    const out: TabItem[] = [{ id: 'lines', label: 'البنود', count: this.detail()?.lines.length ?? null }, { id: 'materials', label: 'المواد' }];
    if (this.permissions.has(KitchenPermissions.MaterialRequests.View)) out.push({ id: 'supply', label: 'التوريد' });
    if (this.permissions.has(KitchenPermissions.Costing.View)) out.push({ id: 'cost', label: 'التكلفة' });
    out.push({ id: 'timeline', label: 'السجل' });
    return out;
  });

  protected readonly can = computed(() => {
    const d = this.detail();
    const w = !!d && this.gate.canCreateFor(d.request.kitchenId);
    const live = !!d && !FINAL.has(d.request.status);
    const create = this.permissions.has(KitchenPermissions.Production.Create);
    return {
      approve: w && create && !!d?.lines.some((l) => l.status === 'Draft'),
      materials: w && this.permissions.has(KitchenPermissions.MaterialRequests.Submit) && !!d?.lines.some((l) => l.status !== 'Draft' && !LINE_CLOSED.has(l.status)),
      addLine: w && create && live,
      edit: w && create && live,
      delete: KitchenDeleteDialog.allowed(this.permissions, 'request'),
    };
  });

  constructor() {
    effect(() => {
      const id = this.detail()?.request.sponsorSupplierId;
      if (id) this.reference.resolveSuppliers([id]);
    });
  }

  protected pill(status: string) {
    return kitchenPill('kitchenRequestStatus', status);
  }
  protected linePill(status: string) {
    return kitchenPill('kitchenLineStatus', status);
  }
  protected sponsorName(id: string | null): string {
    return id ? (this.reference.suppliers().get(id)?.nameAr ?? '—') : 'بلا راعٍ';
  }
  protected reload(): void {
    this.tick.update((t) => t + 1);
  }

  protected readonly busy = signal(false);
  protected readonly dialogError = signal<string | null>(null);

  // ─── approve ────────────────────────────────────────────────────────────────────────────────
  protected readonly plansOpen = signal(false);
  protected readonly supplyPlans = signal<readonly LineSupplyPlan[]>([]);
  protected readonly materialsOpen = signal(false);

  protected readonly approveOpen = signal(false);
  protected readonly supply = signal(true);
  protected readonly supplied = signal(false);
  protected readonly approvePlan = signal<RequestMaterials | null>(null);
  protected readonly approvePlanError = signal(false);
  protected readonly coveredCount = computed(() => this.approvePlan()?.items.filter((i) => i.toBuy <= 0).length ?? 0);
  protected readonly toBuyCount = computed(() => this.approvePlan()?.items.filter((i) => i.toBuy > 0).length ?? 0);

  /** KD-2: approval opens a window with what the request needs before anything is sent. */
  protected async startApprove(): Promise<void> {
    const d = this.detail();
    if (!d) return;
    this.approvePlan.set(null);
    this.approvePlanError.set(false);
    this.supply.set(true);
    this.approveOpen.set(true);
    try {
      this.approvePlan.set(await firstValueFrom(this.api.requestMaterialPlan(d.request.id)));
    } catch {
      this.approvePlanError.set(true);
    }
  }

  protected async approve(): Promise<void> {
    const d = this.detail();
    if (!d) return;
    this.busy.set(true);
    try {
      const supply = this.supply();
      const plans = await firstValueFrom(this.api.approveRequest(d.request.id, supply));
      this.toast.show(supply ? 'اعتُمد الطلب وطُلبت المواد.' : 'اعتُمد الطلب.', 'success');
      this.approveOpen.set(false);
      this.supplied.set(supply);
      this.supplyPlans.set(plans);
      if (plans.length) this.plansOpen.set(true);
      this.reload();
    } catch (e) {
      this.toast.show(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر الاعتماد.', 'danger');
    } finally {
      this.busy.set(false);
    }
  }

  // ─── edit ───────────────────────────────────────────────────────────────────────────────────
  protected readonly editOpen = signal(false);
  protected readonly sponsorId = signal<string | null>(null);
  protected readonly requestedOn = signal<string | null>(null);
  protected readonly periodFrom = signal<string | null>(null);
  protected readonly periodTo = signal<string | null>(null);
  protected readonly notes = signal('');
  protected readonly searchSuppliers = this.reference.searchSuppliers;
  protected readonly sponsorLabel = computed(() => {
    const id = this.sponsorId();
    return id ? (this.reference.suppliers().get(id)?.nameAr ?? null) : null;
  });

  protected startEdit(): void {
    const d = this.detail();
    if (!d) return;
    this.sponsorId.set(d.request.sponsorSupplierId);
    this.requestedOn.set(d.request.requestedOn);
    this.periodFrom.set(d.request.periodFrom);
    this.periodTo.set(d.request.periodTo);
    this.notes.set(d.notes ?? '');
    this.dialogError.set(null);
    this.editOpen.set(true);
  }

  protected async saveEdit(): Promise<void> {
    const d = this.detail();
    const requestedOn = this.requestedOn();
    if (!d || !requestedOn) return this.dialogError.set('اختر تاريخ الطلب.');
    const from = this.periodFrom();
    const to = this.periodTo();
    if (from && to && to < from) return this.dialogError.set('نهاية فترة الإنتاج يجب أن تكون في يوم بدايتها أو بعده.');
    await this.run(
      () =>
        firstValueFrom(
          this.api.updateRequest(d.request.id, {
            sponsorSupplierId: this.sponsorId(),
            requestedOn,
            periodFrom: from,
            periodTo: to,
            responsibleEmployeeId: d.responsibleEmployeeId,
            notes: this.notes().trim() || null,
          }),
        ),
      'حُفظ الطلب.',
      () => this.editOpen.set(false),
    );
  }

  // ─── add a line ─────────────────────────────────────────────────────────────────────────────
  protected readonly lineOpen = signal(false);
  protected readonly newLine = signal<LineDraft>({ mealId: null, servings: null, plannedDate: todayCairo(), operationalPlanId: null });

  protected startAddLine(): void {
    this.newLine.set({ mealId: null, servings: null, plannedDate: todayCairo(), operationalPlanId: null });
    this.dialogError.set(null);
    this.lineOpen.set(true);
  }

  protected async saveLine(): Promise<void> {
    const d = this.detail();
    const l = this.newLine();
    const e = lineDraftError(l);
    if (!d || e) return this.dialogError.set(e ?? null);
    await this.run(
      () =>
        firstValueFrom(
          this.api.addLine(d.request.id, {
            mealId: l.mealId!,
            servings: l.servings!,
            plannedDate: l.plannedDate!,
            sponsorSupplierId: d.request.sponsorSupplierId,
            operationalPlanId: l.operationalPlanId,
            recipeVersionId: null,
          }),
        ),
      'أُضيف البند.',
      () => this.lineOpen.set(false),
    );
  }

  protected afterDelete(): void {
    if (this.recordId()) {
      this.left.emit();
      return;
    }
    void this.router.navigate(['/kitchen/production'], { queryParams: { tab: 'requests' } });
  }

  private async run(call: () => Promise<unknown>, success: string, after: () => void): Promise<void> {
    this.busy.set(true);
    this.dialogError.set(null);
    try {
      await call();
      this.toast.show(success, 'success');
      after();
      this.reload();
    } catch (e) {
      this.dialogError.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر الحفظ.');
    } finally {
      this.busy.set(false);
    }
  }
}
