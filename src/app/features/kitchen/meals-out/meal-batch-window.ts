import { HttpErrorResponse } from '@angular/common/http';
import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { formatInstantCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenLookupsApiService } from '@data/kitchen/kitchen-lookups-api.service';
import { KitchenMealsOutApiService } from '@data/kitchen/kitchen-meals-out-api.service';
import { KitchenRunsApiService } from '@data/kitchen/kitchen-runs-api.service';
import type { MealBatchSummary } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsKpiRow, type KpiItem } from '@ui/kpi-row/kpi-row';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPill } from '@ui/pill/pill';
import { AmsRecordTop } from '@ui/record-top/record-top';
import { AmsUseBy } from '@ui/use-by/use-by';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { KitchenDeleteDialog } from '../shared/kitchen-delete-dialog';
import { kitchenPill } from '../shared/kitchen-pill';
import { canBeHandedOut, handOutQuery, wasteQuery } from './meal-batch';

/** «نقل إلى مخزن» (out of the kitchen) or «إرجاع للمطبخ» (back into it). */
type Move = 'out' | 'back';

/**
 * One batch of ready meals (association_docs#99), the same content in its side window (`?open=<id>`) and, `inPage`, on its own
 * page. «صرف» and «هدر» open their forms with this batch chosen; «نقل إلى مخزن» and «إرجاع للمطبخ» are a section inside the
 * window. The API moves the servings of a production line, not of one batch, so the section counts all the line's batches and
 * says so when there is more than one. Only deleting opens a window on top.
 */
@Component({
  selector: 'app-meal-batch-window',
  imports: [AmsButton, AmsDrawer, AmsField, AmsKpiRow, AmsLoadError, AmsLoading, AmsPill, AmsRecordTop, AmsUseBy, KitchenDeleteDialog, NgTemplateOutlet, RouterLink],
  template: `
    <ng-template #status let-b>
      <ams-pill [variant]="pill(b.status).variant">{{ pill(b.status).label }}</ams-pill>
    </ng-template>
    <ng-template #mainAction let-b>
      @if (move(); as m) {
        <ams-button variant="primary" [disabled]="busy()" (click)="saveMove(b, m)" data-testid="kmb-move-save">{{ m === 'out' ? 'تأكيد النقل' : 'تأكيد الإرجاع' }}</ams-button>
      } @else if (canHandOut() && ready(b)) {
        <ams-button variant="primary" (click)="go(handOutQuery(b))" data-testid="kmb-give">صرف</ams-button>
      }
      <!-- With the main button, so on a phone the reason is beside the button that was pressed. -->
      @if (error(); as e) {
        <p class="refusal" role="alert">{{ e }}</p>
      }
    </ng-template>
    <ng-template #otherActions let-b>
      @if (move()) {
        <ams-button variant="secondary" [disabled]="busy()" (click)="stopMove()">رجوع</ams-button>
      } @else {
        @if (b.remaining > 0 && canWaste()) {
          <ams-button variant="secondary" (click)="go(wasteQuery(b))" data-testid="kmb-waste">هدر</ams-button>
        }
        @if (canMove() && ready(b)) {
          <ams-button variant="secondary" (click)="startMove('out', b.remaining)" data-testid="kmb-move-out">نقل إلى مخزن</ams-button>
        }
        @if (canMove() && b.inWarehouse > 0) {
          <ams-button variant="secondary" (click)="startMove('back', b.inWarehouse)" data-testid="kmb-move-back">إرجاع للمطبخ</ams-button>
        }
        @if (canDelete) {
          <ams-button variant="ghost" (click)="deleteDialog().start()" data-testid="kmb-delete">حذف</ams-button>
        }
      }
    </ng-template>

    @if (inPage()) {
      <ams-record-top [heading]="b() ? title() : ''" backLabel="الوجبات الجاهزة" backLink="/kitchen/meals" [backQuery]="{ tab: 'batches' }">
        @if (b(); as b) {
          <ng-container recordStatus [ngTemplateOutlet]="status" [ngTemplateOutletContext]="{ $implicit: b }" />
        }
        @if (b(); as b) {
          <bdi recordMeta dir="ltr">{{ b.number }}</bdi>
        }
        @if (b(); as b) {
          <ng-container recordMain [ngTemplateOutlet]="mainAction" [ngTemplateOutletContext]="{ $implicit: b }" />
        }
        @if (b(); as b) {
          <ng-container recordActions [ngTemplateOutlet]="otherActions" [ngTemplateOutletContext]="{ $implicit: b }" />
        }
      </ams-record-top>
    }

    <ams-drawer sizeKey="meal-batch" [open]="!!batchId()" [title]="title()" [band]="true" [tallOnPhone]="true" [pageLink]="pageLink()" (closed)="closed.emit()">
      @if (b(); as b) {
        <div amsDrawerSub class="head">
          <ng-container [ngTemplateOutlet]="status" [ngTemplateOutletContext]="{ $implicit: b }" />
          <bdi dir="ltr">{{ b.number }}</bdi>
        </div>
      }
      <div class="record" data-testid="meal-batch-window">
        @if (b(); as b) {
          @if (move(); as m) {
            <section [attr.aria-label]="m === 'out' ? 'نقل إلى مخزن' : 'إرجاع للمطبخ'" data-testid="meal-batch-move">
              <h2 class="section-h">{{ m === 'out' ? 'نقل إلى مخزن' : 'إرجاع للمطبخ' }}</h2>
              <p class="muted">
                {{ m === 'out' ? 'المتاح للنقل' : 'في المخازن' }} {{ number(most()) }} حصة
                @if (severalBatches()) {
                  من كل دفعات البند. تُؤخذ الدفعة الأقرب انتهاءً أولًا.
                }
              </p>
              @if (warehouses.error()) {
                <ams-load-error message="تعذّر تحميل المخازن." (retried)="warehouses.reload()" />
              }
              <div class="fields">
                <ams-field label="عدد الحصص" kind="number" [minValue]="1" [maxValue]="most()" [step]="1" [value]="quantity()" (valueChange)="quantity.set($event)" />
                <ams-field label="المخزن" kind="select" [options]="warehouseOptions()" [value]="warehouseId()" (valueChange)="warehouseId.set($event ?? '')" />
              </div>
              <ams-field label="ملاحظات" [value]="notes()" (valueChange)="notes.set($event ?? '')" />
            </section>
          }

          <ams-kpi-row label="حصص الدفعة" [items]="figures()" />

          <dl class="facts" data-testid="meal-batch-facts">
            <dt>الصلاحية</dt>
            <dd>
              @if (b.status !== 'Depleted') {
                <ams-use-by [useBy]="b.useByUtc" />
              }
              {{ formatInstantCairo(b.useByUtc) }}
            </dd>
            <dt>وقت الإنتاج</dt>
            <dd>{{ formatInstantCairo(b.producedAtUtc) }}</dd>
            <dt>من بند</dt>
            <dd>
              @if (canOpenLine()) {
                <a [routerLink]="['/kitchen/lines', b.lineId]"><ng-container [ngTemplateOutlet]="line" [ngTemplateOutletContext]="{ $implicit: b }" /></a>
              } @else {
                <ng-container [ngTemplateOutlet]="line" [ngTemplateOutletContext]="{ $implicit: b }" />
              }
            </dd>
            @if (b.sponsorSupplierId; as sponsor) {
              <dt>الراعي</dt>
              <dd>{{ sponsorName(sponsor) }}</dd>
            }
            <dt>تكلفة الحصة</dt>
            <dd>{{ money(b.unitCost) }}</dd>
            <!-- The two parts of the cost, only where the API sends them. -->
            @if (b.materialsUnitCost !== null) {
              <dt>منها مواد</dt>
              <dd>{{ money(b.materialsUnitCost) }}</dd>
            }
            @if (b.otherUnitCost !== null) {
              <dt>منها تكاليف أخرى</dt>
              <dd>{{ money(b.otherUnitCost) }}</dd>
            }
          </dl>
        } @else if (detail.isLoading()) {
          <ams-loading />
        } @else if (notFound()) {
          <p class="note">هذه الدفعة غير موجودة.</p>
        } @else if (detail.error()) {
          <ams-load-error message="تعذّر تحميل الدفعة." (retried)="detail.reload()" />
        }
      </div>
      @if (!inPage() && b(); as b) {
        <div amsDrawerFoot class="foot">
          <ng-container [ngTemplateOutlet]="mainAction" [ngTemplateOutletContext]="{ $implicit: b }" />
          <ng-container [ngTemplateOutlet]="otherActions" [ngTemplateOutletContext]="{ $implicit: b }" />
        </div>
      }
    </ams-drawer>
    <ng-template #line let-b>
      @if (b.lineNameAr) {
        {{ b.lineNameAr }}
      } @else {
        <bdi dir="ltr">{{ b.lineNumber ?? '—' }}</bdi>
      }
    </ng-template>

    <app-kitchen-delete-dialog kind="batch" label="دفعة الوجبات" [id]="batchId()" (deleted)="deleted.emit()" />
  `,
  styleUrl: './hand-out.scss',
})
export class MealBatchWindow {
  private readonly api = inject(KitchenMealsOutApiService);
  private readonly runs = inject(KitchenRunsApiService);
  private readonly lookups = inject(KitchenLookupsApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly reference = inject(ReferenceStore);
  private readonly permissions = inject(PermissionService);
  private readonly router = inject(Router);

  readonly batchId = input<string | null>(null);
  /** Rendered on the batch's own page (inside `amsDrawerPage`). */
  readonly inPage = input(false);
  readonly closed = output<void>();
  /** Servings were moved: the list reads itself again. */
  readonly changed = output<void>();
  readonly deleted = output<void>();

  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly money = money;
  protected readonly number = number;
  protected readonly ready = canBeHandedOut;
  protected readonly handOutQuery = handOutQuery;
  protected readonly wasteQuery = wasteQuery;
  protected readonly canHandOut = computed(() => this.permissions.has(KitchenPermissions.MealDistributions.Create));
  protected readonly canWaste = computed(() => this.permissions.has(KitchenPermissions.MealWaste.Create));
  /** Both moves are the API's `MealDistributions.Confirm`. */
  protected readonly canMove = computed(() => this.permissions.has(KitchenPermissions.MealDistributions.Confirm));
  protected readonly canOpenLine = computed(() => this.permissions.has(KitchenPermissions.Production.View));
  protected readonly canDelete = KitchenDeleteDialog.allowed(this.permissions, 'batch');
  protected readonly deleteDialog = viewChild.required(KitchenDeleteDialog);

  protected readonly detail = safeRxResource({
    params: () => this.batchId() ?? undefined,
    stream: ({ params }) => this.api.batch(params),
  });
  protected readonly b = computed(() => (this.detail.hasValue() ? this.detail.value() : null));
  protected readonly notFound = computed(() => {
    const e = this.detail.error();
    return e instanceof HttpErrorResponse && (e.status === 404 || e.status === 400);
  });
  protected readonly title = computed(() => this.b()?.mealNameAr ?? 'دفعة وجبات');
  protected readonly pageLink = computed(() => (this.inPage() || !this.batchId() ? null : `/kitchen/meal-batches/${this.batchId()}`));
  protected readonly figures = computed<readonly KpiItem[]>(() => {
    const b = this.b();
    if (!b) return [];
    return [
      { key: 'remaining', label: 'بقي', value: number(b.remaining), tone: 'accent' },
      { key: 'distributed', label: 'صُرف', value: number(b.distributed) },
      { key: 'wasted', label: 'هُدر', value: number(b.wasted) },
      ...(b.inWarehouse > 0 ? [{ key: 'warehouse', label: 'في المخازن', value: number(b.inWarehouse) }] : []),
      { key: 'produced', label: 'أُنتج', value: number(b.produced) },
    ];
  });

  constructor() {
    effect(() => {
      const sponsor = this.b()?.sponsorSupplierId;
      if (sponsor) this.reference.resolveSuppliers([sponsor]);
    });
    // Another batch: nothing typed or refused in the one before follows it.
    effect(() => {
      this.batchId();
      this.stopMove();
    });
  }

  protected pill(status: string) {
    return kitchenPill('mealBatchStatus', status);
  }

  protected sponsorName(id: string): string {
    return this.reference.suppliers().get(id)?.nameAr ?? '—';
  }

  protected go(queryParams: Record<string, string>): void {
    void this.router.navigate(['/kitchen/meals'], { queryParams });
  }

  // ─── «نقل إلى مخزن» / «إرجاع للمطبخ» ─────────────────────────────────────────────────────────────────────────────────
  protected readonly move = signal<Move | null>(null);
  protected readonly quantity = signal<number | null>(null);
  protected readonly warehouseId = signal('');
  protected readonly notes = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly warehouses = safeRxResource({
    params: () => (this.move() ? {} : undefined),
    stream: () => this.lookups.warehouses('Main'),
  });
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() =>
    (this.warehouses.hasValue() ? this.warehouses.value() : []).filter((w) => w.isActive).map((w) => ({ value: w.id, label: w.nameAr })),
  );
  private readonly lineBatches = safeRxResource({
    params: () => (this.move() ? this.b()?.lineId : undefined),
    stream: ({ params }) => this.api.batches({ lineId: params }),
  });
  /** The batches this move may take from (or give back to); this one alone until the line's are read. */
  private readonly from = computed<readonly MealBatchSummary[]>(() => {
    const own = this.b();
    const all = this.lineBatches.hasValue() ? this.lineBatches.value() : own ? [own] : [];
    return all.filter((b) => (this.move() === 'out' ? canBeHandedOut(b) : b.inWarehouse > 0));
  });
  protected readonly most = computed(() => this.from().reduce((n, b) => n + (this.move() === 'out' ? b.remaining : b.inWarehouse), 0));
  protected readonly severalBatches = computed(() => this.from().length > 1);

  protected startMove(move: Move, servings: number): void {
    this.quantity.set(servings);
    this.warehouseId.set('');
    this.notes.set('');
    this.error.set(null);
    this.move.set(move);
  }

  protected stopMove(): void {
    this.move.set(null);
    this.error.set(null);
  }

  protected async saveMove(b: MealBatchSummary, move: Move): Promise<void> {
    if (this.busy()) return;
    const quantity = this.quantity();
    if (quantity === null || !Number.isInteger(quantity) || quantity < 1 || quantity > this.most()) {
      this.error.set(`أدخل عدد حصص صحيحًا من 1 إلى ${number(this.most())}.`);
      return;
    }
    if (!this.warehouseId()) {
      this.error.set('اختر المخزن.');
      return;
    }
    const request = { quantity, warehouseId: this.warehouseId(), notes: this.notes().trim() || null };
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(move === 'out' ? this.runs.mealsToWarehouse(b.lineId, request) : this.runs.mealsFromWarehouse(b.lineId, request));
      this.toast.show(move === 'out' ? 'نُقلت الحصص إلى المخزن.' : 'أُرجعت الحصص للمطبخ.', 'success');
      this.stopMove();
    } catch (e) {
      this.error.set(e instanceof HttpErrorResponse ? this.errors.refusalFor(e) : 'تعذّر نقل الحصص.');
    } finally {
      this.busy.set(false);
      // Read again whatever the answer: a lost answer may still have been done.
      this.detail.reload();
      this.changed.emit();
    }
  }
}
