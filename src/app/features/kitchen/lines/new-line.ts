import { NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, linkedSignal, output, signal, viewChild } from '@angular/core';
import { firstValueFrom, switchMap, timer } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { mayBeMade, NO_ANSWER, noAnswer, SAFE_TO_REPEAT } from '@core/errors/lost-answer';
import { RequestKey } from '@core/errors/request-key';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenLookupsApiService } from '@data/kitchen/kitchen-lookups-api.service';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import type { CreateProductionLineCommand, ProductionLinePreview, ProductionLinePreviewItem } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsLoadError } from '@ui/load-state/load-state';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { countAr, todayCairo } from '@util/date';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { KitchenPurchaseRows, type PurchaseEntry, type PurchaseFill, type PurchaseTarget } from './purchase-rows';
import type { SentPurchase } from './sent-purchase';
import type { LineArrival } from './window/line-store';

/** The line that was made, and what its own window has to say of the steps after it (null = nothing). */
export interface NewLineMade {
  readonly id: string;
  readonly arrival: LineArrival | null;
}

/** What the warehouse cannot cover of an item (`enough` is the API's own answer to the same sum). */
const lacks = (i: ProductionLinePreviewItem): number => (i.enough ? 0 : Math.round((i.needed - i.inStore - i.inWarehouse) * 1000) / 1000);

/**
 * The window of «بند إنتاج جديد» (association_docs#93): the meal, the servings and the date. The rest is under «المزيد من
 * التفاصيل», filled from the defaults; a fund or a warehouse with no default is asked for first, as the API activates no line
 * without them. The materials check follows what is typed, and what is short shows as a purchase in the same window.
 *
 * «إنشاء وشراء المواد» is three calls and not one transaction: create, activate, buy. Once the line is made this window is
 * done with, whatever came of the other two: `made` carries what is missing to the line's own window, where the next step is
 * waiting, so trying again never makes a second line. `start` opens it.
 */
@Component({
  selector: 'app-kitchen-new-line',
  imports: [AmsField, AmsLoadError, AmsQuickCreate, AmsSupplierLookupPicker, KitchenPurchaseRows, NgTemplateOutlet],
  template: `
    <ng-template #fundField>
      <ams-field kind="select" label="الصندوق" [options]="fundOptions()" [disabled]="busy()" [value]="fundId() ?? ''" (valueChange)="chooseFund($event)" />
    </ng-template>
    <ng-template #warehouseField>
      <ams-field kind="select" label="المخزن" [options]="warehouseOptions()" [disabled]="busy()" [value]="warehouseId() ?? ''" (valueChange)="chooseWarehouse($event)" />
    </ng-template>
    <ams-quick-create
      [(open)]="open"
      title="بند إنتاج جديد"
      formKey="kitchen-line"
      testId="line-create"
      [secondLabel]="buyLabel()"
      [saveLabel]="buyLabel() ? 'إنشاء فقط' : 'إنشاء'"
      [busy]="busy()"
      [dirty]="touched() || !!rows()?.dirty()"
      (second)="create(true)"
      (saved)="create(false)"
    >
      <div class="fields">
        <ams-field kind="select" label="الوجبة" [options]="mealOptions()" [disabled]="busy()" [value]="mealId()" (valueChange)="chooseMeal($event)" />
        <ams-field kind="number" label="عدد الحصص" [step]="1" [minValue]="1" [disabled]="busy()" [value]="servings()" (valueChange)="edit(servings, $event)" />
        <ams-field kind="date" label="تاريخ الإنتاج" [disabled]="busy()" [value]="plannedDate()" (valueChange)="edit(plannedDate, $event)" />
        @if (asksFund()) {
          <ng-container [ngTemplateOutlet]="fundField" />
        }
        @if (asksWarehouse()) {
          <ng-container [ngTemplateOutlet]="warehouseField" />
        }
      </div>
      <section aria-label="فحص المواد" data-testid="line-check" [attr.aria-busy]="checking()">
        <h3>فحص المواد</h3>
        @if (preview.error(); as e) {
          <ams-load-error [compact]="true" [message]="wordsOf(e)" (retried)="preview.reload()" />
        } @else if (checked(); as c) {
          @if (checking()) {
            <p class="muted" role="status">جارٍ فحص المواد…</p>
          } @else if (!c.items.length) {
            <p class="muted" role="status">لا مكونات في وصفة هذه الوجبة.</p>
          } @else if (short().length) {
            <p class="short" role="status">ينقص {{ shortText() }}{{ canBuy() ? '' : '، ويشتريها من له صلاحية الشراء' }}.</p>
          } @else {
            <p class="enough" role="status">كل المواد متاحة في المخزن.</p>
          }
          @if (c.items.length) {
            <div class="scroll">
              <table>
                <thead>
                  <tr><th scope="col">الصنف</th><th scope="col">المطلوب</th><th scope="col">المتاح</th><th scope="col">ينقص</th></tr>
                </thead>
                <tbody>
                  @for (i of c.items; track i.itemId) {
                    <tr>
                      <td><strong>{{ i.itemNameAr ?? '—' }}</strong><span class="muted">{{ i.unitNameAr }}</span></td>
                      <td><bdi>{{ number(i.needed) }}</bdi></td>
                      <td><bdi>{{ number(i.inStore + i.inWarehouse) }}</bdi></td>
                      <td [class.short]="!i.enough"><bdi>{{ i.enough ? '—' : number(lacks(i)) }}</bdi></td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
          @if (c.estimatedPerServing !== null) {
            <p class="muted">تكلفة الوجبة التقديرية {{ money(c.estimatedPerServing) }}، وتكلفة البند {{ money(c.estimatedTotal) }}</p>
          }
        } @else {
          <p class="muted" role="status">{{ checking() ? 'جارٍ فحص المواد…' : 'اختر الوجبة وعدد الحصص لنعرف ما يكفي وما ينقص.' }}</p>
        }
      </section>
      <!-- Hidden, not removed, while nothing is short: what was typed in it stays as the servings change. -->
      @if (open() && canBuy()) {
        <section aria-label="شراء ما ينقص" data-testid="line-buy" [hidden]="!short().length">
          <h3>شراء ما ينقص</h3>
          <app-kitchen-purchase-rows [items]="fills()" [target]="target()" [loading]="checking()" [disabled]="busy()" />
        </section>
      }
      @if (error(); as e) {
        <p class="refusal" role="alert">{{ e }}</p>
      }
      <div qcDetails class="fields">
        <ams-field label="اسم البند (اختياري)" hint="يظهر بدل اسم الوجبة." [disabled]="busy()" [value]="nameAr()" (valueChange)="edit(nameAr, $event)" />
        <ams-supplier-lookup-picker label="الكفيل (اختياري)" [disabled]="busy()" [search]="searchSponsors" [selectedLabel]="sponsorLabel()" [value]="sponsorId()" (valueChange)="chooseSponsor($event)" />
        @if (!asksFund()) {
          <ng-container [ngTemplateOutlet]="fundField" />
        }
        @if (!asksWarehouse()) {
          <ng-container [ngTemplateOutlet]="warehouseField" />
        }
        <ams-field class="wide" kind="textarea" label="ملاحظات (اختياري)" [disabled]="busy()" [value]="notes()" (valueChange)="edit(notes, $event)" />
      </div>
    </ams-quick-create>
  `,
  styleUrl: './new-line.scss',
})
export class NewLine {
  private readonly api = inject(KitchenProductionApiService);
  private readonly lookups = inject(KitchenLookupsApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly permissions = inject(PermissionService);
  private readonly reference = inject(ReferenceStore);
  private readonly toast = inject(ToastBus);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly made = output<NewLineMade>();
  /** No answer came about the line: it may be in the list now. */
  readonly unsure = output<void>();
  private gone = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.gone = true));
  }

  protected readonly number = number;
  protected readonly money = money;
  protected readonly lacks = lacks;

  protected readonly open = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** Something was typed or chosen here (what the window opened with is not that). */
  protected readonly touched = signal(false);

  protected readonly mealId = signal('');
  protected readonly servings = signal<number | null>(null);
  protected readonly plannedDate = signal('');
  protected readonly nameAr = signal('');
  protected readonly notes = signal('');
  protected readonly sponsorId = signal<string | null>(null);
  /** What was chosen in place of the default; null = the default. */
  private readonly chosenFund = signal<string | null>(null);
  private readonly chosenWarehouse = signal<string | null>(null);

  protected readonly mealOptions = computed<readonly FieldOption[]>(() => [...this.reference.activeMeals().values()].map((m) => ({ value: m.id, label: m.nameAr })));
  protected readonly searchSponsors = this.reference.searchSuppliers;
  protected readonly sponsorLabel = computed(() => {
    const id = this.sponsorId();
    return id ? (this.reference.suppliers().get(id)?.nameAr ?? '—') : null;
  });

  // ─── the fund and the warehouse ─────────────────────────────────────────────────────────────
  private readonly settings = safeRxResource({
    params: () => (this.open() && this.permissions.has(KitchenPermissions.Settings.View)) || undefined,
    stream: () => this.api.settings(),
  });
  private readonly funds = safeRxResource({ params: () => this.open() || undefined, stream: () => this.lookups.funds() });
  /** «مخازن المطبخ»: the only warehouses a line may use. */
  private readonly warehouses = safeRxResource({ params: () => this.open() || undefined, stream: () => this.api.kitchenWarehouses() });

  protected readonly fundOptions = computed<readonly FieldOption[]>(() => (this.funds.value() ?? []).filter((f) => f.isActive).map((f) => ({ value: f.id, label: f.nameAr })));
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() =>
    (this.warehouses.value() ?? []).filter((w) => w.warehouseIsActive).map((w) => ({ value: w.warehouseId, label: w.warehouseNameAr ?? '—' })),
  );
  private readonly defaultFund = computed(() => this.settings.value()?.defaultFundId ?? null);
  private readonly defaultWarehouse = computed(() => this.settings.value()?.defaultWarehouseId ?? this.warehouses.value()?.find((w) => w.isDefault)?.warehouseId ?? null);
  protected readonly fundId = computed(() => this.chosenFund() ?? this.defaultFund());
  protected readonly warehouseId = computed(() => this.chosenWarehouse() ?? this.defaultWarehouse());
  /** With no default they are asked for beside the meal, and stay there once chosen. */
  protected readonly asksFund = computed(() => !this.settings.isLoading() && !this.defaultFund());
  protected readonly asksWarehouse = computed(() => !this.settings.isLoading() && !this.warehouses.isLoading() && !this.defaultWarehouse());

  // ─── the materials check ────────────────────────────────────────────────────────────────────
  protected readonly preview = safeRxResource({
    params: () => {
      const [mealId, servings] = [this.mealId(), this.servings()];
      return this.open() && mealId && this.wholeServings(servings) ? { mealId, servings, warehouseId: this.warehouseId() } : undefined;
    },
    // It waits for the typing to stop.
    stream: ({ params: p }) => timer(300).pipe(switchMap(() => this.api.linePreview(p.mealId, p.servings, null, p.warehouseId))),
  });
  protected readonly checking = this.preview.isLoading;
  /** The last answer stays on screen while the same meal is checked again. */
  protected readonly checked = linkedSignal<{ readonly mealId: string; readonly now: ProductionLinePreview | undefined; readonly checking: boolean }, ProductionLinePreview | null>({
    source: () => ({ mealId: this.mealId(), now: this.preview.value(), checking: this.checking() }),
    computation: ({ mealId, now, checking }, last) => now ?? (checking && last?.source.mealId === mealId ? last.value : null),
  });
  protected readonly short = computed(() => (this.checked()?.items ?? []).filter((i) => !i.enough));
  protected readonly shortText = computed(() => countAr(this.short().length, 'صنف واحد', 'صنفان', 'أصناف', 'صنفًا'));

  // ─── buying what is short ───────────────────────────────────────────────────────────────────
  protected readonly canBuy = computed(() => this.permissions.has(KitchenPermissions.Production.Create) && this.permissions.has(KitchenPermissions.MaterialRequests.Submit));
  protected readonly rows = viewChild(KitchenPurchaseRows);
  protected readonly fills = computed<readonly PurchaseFill[]>(() =>
    this.short().map((i) => ({ itemId: i.itemId, nameAr: i.itemNameAr ?? '—', quantity: lacks(i), unitPrice: i.unitPrice, lineId: null })),
  );
  protected readonly target = computed<PurchaseTarget>(() => {
    const warehouseId = this.warehouseId();
    return { lineId: null, warehouseId, warehouseNameAr: this.warehouseOptions().find((w) => w.value === warehouseId)?.label ?? null, fundId: this.fundId() };
  });
  protected readonly buyLabel = computed(() => {
    if (!this.canBuy() || !this.short().length) return null;
    return this.rows()?.draft() ? 'إنشاء وإضافة إلى أمر الشراء' : 'إنشاء وشراء المواد';
  });

  /** Opens the window empty. */
  start(): void {
    this.mealId.set('');
    this.servings.set(null);
    this.plannedDate.set(todayCairo());
    this.nameAr.set('');
    this.notes.set('');
    this.sponsorId.set(null);
    this.chosenFund.set(null);
    this.chosenWarehouse.set(null);
    this.error.set(null);
    this.touched.set(false);
    this.open.set(true);
  }

  protected edit<T>(target: { set(value: T): void }, value: T): void {
    target.set(value);
    this.touched.set(true);
    this.error.set(null);
  }
  /** What was typed in the purchase was for the last meal's items. */
  protected chooseMeal(id: string | null): void {
    this.edit(this.mealId, id ?? '');
    this.rows()?.reset();
  }
  /** The only fund or warehouse picks itself: that is not something typed here. */
  protected chooseFund(id: string | null): void {
    this.chosenFund.set(id);
    this.error.set(null);
    if (this.fundOptions().length > 1) this.touched.set(true);
  }
  protected chooseWarehouse(id: string | null): void {
    this.chosenWarehouse.set(id);
    this.error.set(null);
    if (this.warehouseOptions().length > 1) this.touched.set(true);
  }
  protected chooseSponsor(id: string | null): void {
    this.edit(this.sponsorId, id);
    if (id) this.reference.resolveSuppliers([id]);
  }

  // ─── writing it ─────────────────────────────────────────────────────────────────────────────
  private wholeServings(n: number | null): n is number {
    return n !== null && n >= 1 && Number.isInteger(n);
  }

  /** What is still missing or wrong, in words; null when the line can be sent. */
  private missing(): string | null {
    if (!this.mealId()) return 'اختر الوجبة.';
    if (!this.wholeServings(this.servings())) return 'أدخل عدد الحصص، عددًا صحيحًا أكبر من صفر.';
    if (!this.plannedDate()) return 'اختر تاريخ الإنتاج.';
    if (!this.fundId()) return 'اختر الصندوق.';
    if (!this.warehouseId()) return 'اختر المخزن.';
    return null;
  }

  private command(): CreateProductionLineCommand {
    return {
      mealId: this.mealId(),
      servings: this.servings()!,
      plannedDate: this.plannedDate(),
      recipeVersionId: null,
      sponsorSupplierId: this.sponsorId(),
      fundId: this.fundId(),
      warehouseId: this.warehouseId(),
      nameAr: this.nameAr().trim() || null,
      notes: this.notes().trim() || null,
    };
  }

  /** Everything is read before the first call, so nothing typed or read meanwhile changes what is sent. */
  protected async create(buying: boolean): Promise<void> {
    if (this.busy() || !this.open()) return;
    // The rows are on their way: what they would buy is not on screen.
    if (buying && this.checking()) return;
    const missing = this.missing();
    this.error.set(missing);
    if (missing) return this.showWhy();
    const purchase = buying ? (this.rows()?.read() ?? null) : null;
    if (buying && !purchase) return this.showWhy();
    const draft = purchase && (this.rows()?.draft() ?? null);
    const sent = { stock: this.rows()?.stock() ?? null, orderId: draft?.id ?? null, alreadyOrdered: draft?.orderedQuantity ?? 0 };

    this.busy.set(true);
    try {
      const { id } = await firstValueFrom(this.api.createLine(this.command()));
      const arrival = purchase && (await this.complete(id, purchase, sent));
      this.finish({ id, arrival }, !purchase ? 'أُنشئ بند الإنتاج.' : draft ? 'أُنشئ البند وأُضيفت مواده إلى أمر الشراء.' : 'أُنشئ البند وأمر شراء مواده.');
    } catch (e) {
      const unsure = noAnswer(e);
      this.error.set(unsure ? mayBeMade('البند', 'قائمة البنود') : this.wordsOf(e));
      if (this.gone) this.toast.show(this.error()!, 'danger');
      else {
        if (unsure) this.unsure.emit();
        this.showWhy();
      }
    } finally {
      this.busy.set(false);
    }
  }

  /** The steps after the line: activate, then buy. It never throws, for the line is made. */
  private async complete(id: string, purchase: PurchaseEntry, sent: SentPurchase): Promise<LineArrival | null> {
    try {
      await firstValueFrom(this.api.activateLine(id));
    } catch (e) {
      return { lineId: id, missing: `أُنشئ البند، ولم يكتمل تفعيله ولا شراء مواده: ${this.wordsOf(e)}`, joining: null, purchase: null };
    }
    // One purchase of one line: its number goes on to the line's own window when it is not known to be made.
    const once = new RequestKey();
    // Each item names the line, as the line's own window does: sent again from there it is the same request.
    const items = purchase.items.map((item) => ({ ...item, lineId: id }));
    try {
      const bought = await firstValueFrom(once.send((key) => this.api.createLinePurchaseOrder(id, { lineIds: null, destinationWarehouseId: null, ...purchase, items }, key)));
      if (!bought.appended) return null;
      return { lineId: id, missing: null, joining: { orderId: bought.purchaseOrderId, total: bought.lines.reduce((sum, l) => sum + l.quantity, sent.alreadyOrdered) }, purchase: null };
    } catch (e) {
      // With this page gone no window holds the number, so nothing says that trying again is safe.
      const why = noAnswer(e) && !this.gone ? SAFE_TO_REPEAT : this.wordsOf(e);
      const done = purchase.purchaseOrderId ? 'طلب المواد أُضيف إلى أمر الشراء' : 'أمر الشراء أُنشئ';
      return { lineId: id, missing: `أُنشئ البند وفُعّل، ولم يكتمل شراء مواده: ${why}`, joining: null, purchase: { once, sent, done } };
    }
  }

  private finish(made: NewLineMade, done: string): void {
    const missing = made.arrival?.missing;
    if (!missing) this.toast.show(done, 'success');
    // The page was left while the calls went on: there is no window to say it in.
    else if (this.gone) this.toast.show(missing, 'danger');
    if (this.gone) return;
    this.open.set(false);
    this.made.emit(made);
  }

  protected wordsOf(e: unknown): string {
    if (noAnswer(e)) return `${NO_ANSWER}.`;
    return e instanceof HttpErrorResponse ? this.errors.refusalFor(e) : 'حدث خطأ.';
  }

  /** The button is at the window's foot: why it did nothing may be above what a phone shows. */
  private showWhy(): void {
    afterNextRender({ read: () => this.host.nativeElement.querySelector('p[role="alert"]')?.scrollIntoView?.({ block: 'center' }) }, { injector: this.injector });
  }
}
