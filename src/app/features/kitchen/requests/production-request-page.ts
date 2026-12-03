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
import { KitchenRunsApiService } from '@data/kitchen/kitchen-runs-api.service';
import type { ProductionRequestDetail, RequestMaterials } from '@data/kitchen/models/kv2.model';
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
import { KitchenDeleteDialog } from '../shared/kitchen-delete-dialog';
import { kitchenPill } from '../shared/kitchen-pill';
import { KitchenWriteGate } from '../shared/kitchen-write-gate';
import { PurchaseOrderDialog, type PurchaseLineChoice } from './purchase-order-dialog';
import { LineInput, lineDraftError, lineDraftName, type LineDraft } from './line-input';
import { RequestCostTab } from './tabs/request-cost-tab';
import { RequestOtherCosts } from './tabs/request-other-costs';
import { RequestMaterialsTab } from './tabs/request-materials-tab';
import { RequestSupplyTab } from './tabs/request-supply-tab';
import { RequestTimelineTab } from './tabs/request-timeline-tab';

const FINAL = new Set(['Completed', 'PartiallyCompleted', 'Cancelled']);

/**
 * KW3 / KD-N: one production request (`/kitchen/requests/:id`), titled by its name. A banner says the next step; three tabs:
 * «البنود» (each to its line card), «المواد والشراء» (what the request needs, what the kitchen store covers, and the one
 * purchase order with its next step in place) and «التكلفة والسجل». «اعتماد» freezes each Draft line's recipe and always asks
 * for what is missing (KD-2/KD-7), then shows «المواد والشراء». Edit (name included) while the request is not final; delete.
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
    RequestCostTab,
    RequestOtherCosts,
    RequestMaterialsTab,
    RequestSupplyTab,
    RequestTimelineTab,
    PurchaseOrderDialog,
  ],
  template: `
    @if (!recordId()) {
    <nav class="crumbs" aria-label="مسار التنقل">
      <a routerLink="/kitchen/requests">طلبات الإنتاج</a>
      <span>/</span>
      <span>{{ detail()?.request?.nameAr ?? '' }}</span>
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
            <span data-testid="request-name">{{ r.nameAr }}</span>
            <ams-pill [variant]="st.variant">{{ st.label }}</ams-pill>
          </h1>
          <p><span dir="ltr">{{ r.number }}</span> · {{ r.kitchenNameAr ?? '—' }} · {{ r.seasonNameAr ?? '—' }}</p>
        </div>
        <div class="actions">
          @if (a.approve) {
            <ams-button variant="primary" data-testid="request-approve" [disabled]="busy()" (click)="startApprove()">اعتماد</ams-button>
          }
          @if (a.startAll) {
            <ams-button variant="primary" data-testid="request-start-all" [disabled]="busy()" (click)="startAll()">إنتاج الكل</ams-button>
          }
          @if (a.purchase) {
            <ams-button variant="secondary" data-testid="request-purchase" (click)="purchaseOpen.set(true)">إنشاء أمر شراء</ams-button>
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
      @if (nextStep(); as n) {
        <p class="note note--info nextstep" role="status" data-testid="request-next-step">
          <strong>الخطوة التالية:</strong> {{ n.text }}
          @if (n.tab && tab() !== n.tab) {
            <button type="button" class="linklike" (click)="tab.set(n.tab)">{{ n.tabLabel }}</button>
          }
        </p>
      }
      <ams-card>
        <dl class="deflist">
          <dt>تاريخ الطلب</dt>
          <dd><ams-date [value]="r.requestedOn" /></dd>
          <dt>فترة الإنتاج</dt>
          <dd><ams-date [value]="r.periodFrom" /> — <ams-date [value]="r.periodTo" /></dd>
          <dt>المورد</dt>
          <dd>{{ supplierName(r.supplierId) }}</dd>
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
            <tr><th>البند</th><th>الوجبة</th><th>تاريخ الإنتاج</th><th class="n">المطلوب</th><th class="n">منتج</th><th class="n">تقدير الحصة</th><th>الحالة</th></tr>
          </thead>
          <tbody>
            @for (l of d.lines; track l.id) {
              @let lp = linePill(l.status);
              <tr>
                <td>
                  <a [routerLink]="['/kitchen/lines', l.id]">{{ l.displayNameAr ?? l.mealNameAr ?? '—' }}</a>
                  <span class="muted sub" dir="ltr">{{ l.number }}</span>
                </td>
                <td>{{ l.mealNameAr ?? '—' }}</td>
                <td><ams-date [value]="l.plannedDate" /></td>
                <td class="n" dir="ltr">{{ number(l.plannedServings) }}</td>
                <td class="n" dir="ltr">{{ number(l.producedServings) }}</td>
                <td class="n">{{ money(l.estPerServing) }}</td>
                <td><ams-pill [variant]="lp.variant">{{ lp.label }}</ams-pill></td>
              </tr>
            } @empty {
              <tr><td colspan="7" class="muted">لا بنود بعد.</td></tr>
            }
          </tbody>
        </table>
        </div>
      </ams-card>
      } @else if (tab() === 'supply') {
        <app-kitchen-request-materials-tab [requestId]="r.id" [open]="!final()" />
        @if (canSeePurchases()) {
          <app-kitchen-request-supply-tab [kitchenId]="r.kitchenId" [seasonId]="r.seasonId" [lineIds]="lineIds()" [lineNames]="lineNames()" [version]="tick()" (changed)="reload()" />
        }
      } @else if (tab() === 'history') {
        @if (canSeeCost()) {
          <app-kitchen-request-cost-tab [requestId]="r.id" [version]="tick()" />
        }
        <app-kitchen-request-other-costs [requestId]="r.id" [kitchenId]="r.kitchenId" [lineNames]="lineNames()" [cancelled]="r.status === 'Cancelled'" [version]="tick()" (changed)="reload()" />
        <app-kitchen-request-timeline-tab [requestId]="r.id" [version]="tick()" />
      }
    } @else {
      <div class="loading">جارٍ التحميل…</div>
    }

    <ams-dialog [(open)]="editOpen" title="تعديل طلب الإنتاج" size="md" saveLabel="حفظ" [busy]="busy()" (saved)="saveEdit()">
      <div class="rows">
        <ams-field kind="text" label="اسم الطلب" [value]="nameAr()" (valueChange)="nameAr.set($any($event) ?? '')" />
        <ams-supplier-lookup-picker label="المورد (اختياري)" type="Vendor" [search]="searchSuppliers" [selectedLabel]="supplierLabel()" [value]="supplierId()" (valueChange)="supplierId.set($event)" />
        <p class="muted">بلا مورد تُنشأ أوامر الشراء باسم «الجمعية»، ويمكن اختيار مورد آخر لكل أمر.</p>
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
      <app-kitchen-line-input [(value)]="newLine" />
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
            <dt>متوفرة في مخزن المطبخ</dt>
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
        @if (toBuyCount() > 0) {
          <p class="muted">لا يُشترى شيء تلقائيًا - بعد الاعتماد أنشئ أمر شراء لما ينقص من «إنشاء أمر شراء».</p>
        }
      </div>
    </ams-dialog>

    @if (detail(); as d) {
      <app-kitchen-purchase-order-dialog
        [(open)]="purchaseOpen"
        [requestId]="d.request.id"
        [kitchenId]="d.request.kitchenId"
        [lines]="purchaseLines()"
        (done)="afterPurchase()"
      />
    }

    <app-kitchen-delete-dialog #del kind="request" [id]="id()" label="طلب الإنتاج" (deleted)="afterDelete()" />
  `,
  styleUrl: '../lines/kitchen-page.scss',
})
export class ProductionRequestPage {
  private readonly router = inject(Router);
  private readonly api = inject(KitchenProductionApiService);
  private readonly runs = inject(KitchenRunsApiService);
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

  protected readonly lineNames = computed(
    () => new Map((this.detail()?.lines ?? []).map((l) => [l.id, l.displayNameAr ?? l.mealNameAr ?? l.number] as const)),
  );

  // ─── tabs (KD-N: three) ──────────────────────────────────────────────────────────────────────
  protected readonly canSeePurchases = computed(() => this.permissions.has(KitchenPermissions.MaterialRequests.View));
  protected readonly canSeeCost = computed(() => this.permissions.has(KitchenPermissions.Costing.View));
  protected readonly tab = signal('lines');
  protected readonly tabs = computed<readonly TabItem[]>(() => [
    { id: 'lines', label: 'البنود', count: this.detail()?.lines.length ?? null },
    { id: 'supply', label: 'المواد والشراء' },
    { id: 'history', label: this.canSeeCost() ? 'التكلفة والسجل' : 'التكاليف والسجل' },
  ]);

  /** KD-N: one sentence on what happens next, read from the lines' statuses (the most urgent wins). */
  protected readonly nextStep = computed<{ text: string; tab: string | null; tabLabel: string } | null>(() => {
    const d = this.detail();
    if (!d || FINAL.has(d.request.status)) return null;
    const has = (st: string) => d.lines.some((l) => l.status === st);
    const supply = { tab: 'supply', tabLabel: 'افتح «المواد والشراء»' };
    if (!d.lines.length) return { text: 'أضف بندًا واحدًا على الأقل (+ بند).', tab: null, tabLabel: '' };
    if (has('Draft')) return { text: 'اعتمد الطلب ليُخصَّص له ما في مخزن المطبخ.', tab: null, tabLabel: '' };
    if (has('AwaitingMaterials')) return { text: 'تنقص بعض البنود مواد - أنشئ أمر شراء، تعتمده المالية ثم يُستلم في مخزن المطبخ.', ...supply };
    if (has('Ready')) return { text: 'بنود جاهزة - ابدأ إنتاجها («إنتاج الكل» أو من صفحة البند).', tab: 'lines', tabLabel: 'افتح «البنود»' };
    if (has('InProduction')) return { text: 'سجّل «تم الإنتاج» من صفحة كل بند قيد الإنتاج.', tab: 'lines', tabLabel: 'افتح «البنود»' };
    return null;
  });

  protected readonly can = computed(() => {
    const d = this.detail();
    const w = !!d && this.gate.canCreateFor(d.request.kitchenId);
    const live = !!d && !FINAL.has(d.request.status);
    const create = this.permissions.has(KitchenPermissions.Production.Create);
    return {
      approve: w && create && !!d?.lines.some((l) => l.status === 'Draft'),
      purchase: w && live && this.permissions.has(KitchenPermissions.MaterialRequests.Submit) && this.purchaseLines().length > 0,
      startAll: w && live && this.permissions.has(KitchenPermissions.Production.Produce) && !!d?.lines.some((l) => l.status === 'Ready'),
      addLine: w && create && live,
      edit: w && create && live,
      delete: KitchenDeleteDialog.allowed(this.permissions, 'request'),
    };
  });

  constructor() {
    effect(() => {
      const r = this.detail()?.request;
      const ids = [r?.sponsorSupplierId, r?.supplierId].filter((x): x is string => !!x);
      if (ids.length) this.reference.resolveSuppliers(ids);
    });
  }

  protected pill(status: string) {
    return kitchenPill('kitchenRequestStatus', status);
  }
  protected linePill(status: string) {
    return kitchenPill('kitchenLineStatus', status);
  }
  protected supplierName(id: string | null): string {
    return id ? (this.reference.suppliers().get(id)?.nameAr ?? '—') : 'الجمعية';
  }
  protected sponsorName(id: string | null): string {
    return id ? (this.reference.suppliers().get(id)?.nameAr ?? '—') : 'بلا راعٍ';
  }
  protected reload(): void {
    this.tick.update((t) => t + 1);
  }

  protected readonly busy = signal(false);

  // ─── KPW-5/6: buying for lines, starting every ready line ──────────────────────────────────
  protected readonly purchaseOpen = signal(false);
  protected readonly purchaseLines = computed<readonly PurchaseLineChoice[]>(() =>
    (this.detail()?.lines ?? [])
      .filter((l) => l.status === 'AwaitingMaterials' || l.status === 'Ready')
      .map((l) => ({
        id: l.id,
        label: l.displayNameAr ?? l.mealNameAr ?? l.number,
        hint: l.status === 'AwaitingMaterials' ? 'تنقصه مواد' : null,
      })),
  );

  protected afterPurchase(): void {
    this.tab.set('supply');
    this.reload();
  }

  protected async startAll(): Promise<void> {
    const d = this.detail();
    if (!d) return;
    this.busy.set(true);
    try {
      const started = await firstValueFrom(this.runs.startRequest(d.request.id));
      this.toast.show(started.length ? `بدأ إنتاج ${number(started.length)} بند.` : 'لا بنود جاهزة للإنتاج.', 'success');
      this.reload();
    } catch (e) {
      this.toast.show(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر بدء الإنتاج.', 'danger');
    } finally {
      this.busy.set(false);
    }
  }

  protected readonly dialogError = signal<string | null>(null);

  // ─── approve ────────────────────────────────────────────────────────────────────────────────
  protected readonly approveOpen = signal(false);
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
      await firstValueFrom(this.api.approveRequest(d.request.id));
      this.toast.show(this.toBuyCount() > 0 ? 'اعتُمد الطلب - أنشئ أمر شراء لما ينقص.' : 'اعتُمد الطلب.', 'success');
      this.approveOpen.set(false);
      this.tab.set(this.toBuyCount() > 0 ? 'supply' : 'lines');
      this.reload();
    } catch (e) {
      this.toast.show(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر الاعتماد.', 'danger');
    } finally {
      this.busy.set(false);
    }
  }

  // ─── edit ───────────────────────────────────────────────────────────────────────────────────
  protected readonly editOpen = signal(false);
  protected readonly nameAr = signal('');
  protected readonly sponsorId = signal<string | null>(null);
  protected readonly supplierId = signal<string | null>(null);
  protected readonly supplierLabel = computed(() => {
    const id = this.supplierId();
    return id ? (this.reference.suppliers().get(id)?.nameAr ?? null) : null;
  });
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
    this.nameAr.set(d.request.nameAr);
    this.sponsorId.set(d.request.sponsorSupplierId);
    this.supplierId.set(d.request.supplierId);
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
    const nameAr = this.nameAr().trim();
    if (!d) return;
    if (!nameAr) return this.dialogError.set('اكتب اسم الطلب.');
    if (nameAr.length > 120) return this.dialogError.set('اسم الطلب أطول من 120 حرفًا.');
    if (!requestedOn) return this.dialogError.set('اختر تاريخ الطلب.');
    const from = this.periodFrom();
    const to = this.periodTo();
    if (from && to && to < from) return this.dialogError.set('نهاية فترة الإنتاج يجب أن تكون في يوم بدايتها أو بعده.');
    await this.run(
      () =>
        firstValueFrom(
          this.api.updateRequest(d.request.id, {
            nameAr,
            sponsorSupplierId: this.sponsorId(),
            supplierId: this.supplierId(),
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
  protected readonly newLine = signal<LineDraft>({ mealId: null, servings: null, plannedDate: todayCairo() });

  protected startAddLine(): void {
    this.newLine.set({ mealId: null, servings: null, plannedDate: todayCairo() });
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
            recipeVersionId: null,
            nameAr: lineDraftName(l),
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
